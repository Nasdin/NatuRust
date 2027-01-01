//! Small coarse-to-fine robust similarity alignment. Always register against
//! the first frame, so a static shot does not accumulate drift. The texture
//! inside the animated region is deliberately excluded from the fit.
use crate::{Camera, Error, Pose};

struct Gray {
    w: usize,
    h: usize,
    pixels: Vec<f32>,
}

impl Gray {
    fn new(camera: Camera, rgba: &[u8]) -> Self {
        let pixels = rgba
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| (p[0] as f32 * 0.299 + p[1] as f32 * 0.587 + p[2] as f32 * 0.114) / 255.)
            .collect();
        Self {
            w: camera.width,
            h: camera.height,
            pixels,
        }
    }
    fn half(&self) -> Self {
        let mut pixels = Vec::with_capacity((self.w / 2) * (self.h / 2));
        for y in 0..self.h / 2 {
            for x in 0..self.w / 2 {
                let a = 2 * (y * self.w + x);
                let b = a + self.w;
                pixels.push(
                    0.25 * (self.pixels[a]
                        + self.pixels[a + 1]
                        + self.pixels[b]
                        + self.pixels[b + 1]),
                );
            }
        }
        Self {
            w: self.w / 2,
            h: self.h / 2,
            pixels,
        }
    }
    fn sample(&self, x: f64, y: f64) -> f64 {
        let (i, j) = (x as usize, y as usize);
        let (a, b) = (x - i as f64, y - j as f64);
        let k = j * self.w + i;
        let mix = |n: usize| self.pixels[n] as f64 * (1. - a) + self.pixels[n + 1] as f64 * a;
        mix(k) * (1. - b) + mix(k + self.w) * b
    }

    fn pyramid(camera: Camera, rgba: &[u8]) -> Vec<Self> {
        let mut level = Self::new(camera, rgba);
        let mut pyramid = vec![];
        while level.w.min(level.h) > 158 {
            let next = level.half();
            pyramid.push(level);
            level = next;
        }
        pyramid.push(level);
        pyramid
    }
}

#[derive(Clone, Copy)]
struct Anchor {
    x: f64,
    y: f64,
    value: f64,
}

impl Gray {
    fn anchors(&self, origin: Pose, span_mm: f64) -> Vec<Anchor> {
        let mut out = Vec::new();
        let cx = origin.u * self.w as f64;
        let cy = origin.v * self.h as f64;
        let ppm = self.w as f64 / span_mm;
        let stride = (ppm * 6.).round().max(1.) as usize;
        for v in (2..self.h - 2).step_by(stride) {
            let y = v as f64 - cy;
            let mm_y = y / ppm;
            if !(-191.0..=158.0).contains(&mm_y) {
                continue;
            }
            for u in (2..self.w - 2).step_by(stride) {
                let x = u as f64 - cx;
                let mm_x = x.abs() / ppm;
                if mm_x > 201. || ((-137.0..=116.0).contains(&mm_y) && mm_x < 135.) {
                    continue;
                }
                // A moving chin and the background above the shoulders are
                // poor proxies for the thorax.
                if mm_y < -125. && !(54.0..=173.0).contains(&mm_x) {
                    continue;
                }
                let k = v * self.w + u;
                let gx = self.pixels[k + 1] - self.pixels[k - 1];
                let gy = self.pixels[k + self.w] - self.pixels[k - self.w];
                if gx.abs() + gy.abs() > 0.012 {
                    out.push(Anchor {
                        x,
                        y,
                        value: self.pixels[k] as f64,
                    });
                }
            }
        }
        out
    }
}

// Score the same first-frame landmarks at both the previous and estimated
// poses. An out-of-view landmark gets the full outlier penalty.
fn quality(level: &Gray, anchors: &[Anchor], pose: Pose) -> (f64, bool) {
    let w = level.w as f64;
    let h = level.h as f64;
    let (s, c) = pose.roll.sin_cos();
    let mut loss = 0.;
    let mut inliers = [0usize; 2];
    for &Anchor { x, y, value } in anchors {
        let u = pose.u * w + (c * x + s * y) * pose.scale;
        let v = pose.v * h + (c * y - s * x) * pose.scale;
        let delta = if u >= 0. && v >= 0. && u < w - 1. && v < h - 1. {
            (value - level.sample(u, v)).abs()
        } else {
            1.
        };
        if delta < 0.10 {
            inliers[usize::from(x > 0.)] += 1;
        }
        loss += delta.min(0.14).powi(2);
    }
    let complete =
        inliers.iter().all(|&n| n >= 8) && inliers.iter().sum::<usize>() * 3 >= anchors.len();
    (loss, complete)
}

fn solve(mut a: [[f64; 5]; 4]) -> [f64; 4] {
    for i in 0..4 {
        let diag = a[i][i];
        if diag.abs() < 1e-12 {
            return [0.; 4];
        }
        for entry in &mut a[i][i..] {
            *entry /= diag;
        }
        let pivot = a[i];
        for (j, row) in a.iter_mut().enumerate() {
            if i == j {
                continue;
            }
            let factor = row[i];
            for (p, v) in row[i..].iter_mut().zip(&pivot[i..]) {
                *p -= factor * v;
            }
        }
    }
    a.map(|row| row[4])
}

fn refine(level: &Gray, anchors: &[Anchor], pose: &mut Pose) {
    let w = level.w as f64;
    let h = level.h as f64;
    for _ in 0..12 {
        let (s, c) = pose.roll.sin_cos();
        let (cx, cy) = (pose.u * w, pose.v * h);
        let mut normal = [[0.; 5]; 4];
        let mut count = 0;
        for &Anchor { x, y, value } in anchors {
            let a = (c * x + s * y) * pose.scale;
            let b = (c * y - s * x) * pose.scale;
            let (u, v) = (cx + a, cy + b);
            if u < 1. || v < 1. || u >= w - 2. || v >= h - 2. {
                continue;
            }
            let residual = value - level.sample(u, v);
            // Cauchy weights reduce the influence of a moving sleeve,
            // isolated highlights and partly occluded features.
            let weight = 1. / (1. + (residual / 0.065).powi(2));
            let dx = 0.5 * (level.sample(u + 1., v) - level.sample(u - 1., v));
            let dy = 0.5 * (level.sample(u, v + 1.) - level.sample(u, v - 1.));
            let jac = [dx, dy, dx * a + dy * b, dx * b - dy * a, residual];
            for (row, k) in normal.iter_mut().zip(jac) {
                for (item, g) in row.iter_mut().zip(jac) {
                    *item += g * k * weight;
                }
            }
            count += 1;
        }
        if count < 24 {
            break;
        }
        for (i, row) in normal.iter_mut().enumerate() {
            row[i] += if i < 2 { 0.0001 } else { 0.03 };
        }
        let [dx, dy, ds, dr] = solve(normal);
        pose.u = (pose.u + dx.clamp(-4., 4.) / w).clamp(0., 1.);
        pose.v = (pose.v + dy.clamp(-4., 4.) / h).clamp(0., 1.);
        pose.scale = (pose.scale * (1. + ds.clamp(-0.045, 0.045))).clamp(0.65, 1.6);
        pose.roll = (pose.roll + dr.clamp(-0.04, 0.04)).clamp(-0.65, 0.65);
        if dx.abs() + dy.abs() + w * (ds.abs() + dr.abs()) < 0.01 {
            break;
        }
    }
}

/// Tracks a continuous single-person waist-up shot. Start over after a cut.
pub struct Tracker {
    camera: Camera,
    pose: Pose,
    anchors: Vec<Vec<Anchor>>,
}
impl Tracker {
    pub fn new(camera: Camera, origin: Pose) -> Result<Self, Error> {
        camera.byte_len()?;
        if !origin.is_valid() || origin.scale != 1. || origin.roll != 0. {
            return Err(Error::Track);
        }
        Ok(Self {
            camera,
            pose: origin,
            anchors: vec![],
        })
    }

    pub fn observe(&mut self, rgba: &[u8]) -> Result<Pose, Error> {
        if rgba.len() != self.camera.byte_len()? {
            return Err(Error::Frame);
        }
        let levels = Gray::pyramid(self.camera, rgba);
        if self.anchors.is_empty() {
            self.anchors = levels
                .iter()
                .map(|l| l.anchors(self.pose, self.camera.span_mm))
                .collect();
        } else {
            let mut estimate = self.pose;
            for (level, features) in levels.iter().zip(&self.anchors).rev() {
                refine(level, features, &mut estimate);
            }
            // Hold on cuts or poor matches. The filter is for small motion
            // in a fixed camera, not subject detection or reacquisition.
            let (loss, covered) = quality(&levels[0], &self.anchors[0], estimate);
            if covered
                && loss <= quality(&levels[0], &self.anchors[0], self.pose).0
                && (estimate.u - self.pose.u).abs() < 0.10
                && (estimate.v - self.pose.v).abs() < 0.10
                && (estimate.roll - self.pose.roll).abs() < 0.17
                && (estimate.scale - self.pose.scale).abs() < 0.15
            {
                self.pose = estimate;
            }
        }
        Ok(self.pose)
    }
}

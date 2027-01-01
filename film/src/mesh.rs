//! Calibrated 3D front panel for a fitted, opaque dress. The source movie
//! provides a new projective texture on each frame. A soft attachment to
//! the torso keeps the boundary fixed across all 36 coefficient sets.
mod photo;
pub use photo::PhotoMesh;

use crate::{Camera, Pose};
use naturust::Frame;
use std::array::from_fn;

type V3 = [f32; 3];
const COLS: usize = 49;
const ROWS: usize = 41;
const DISTANCE: f32 = 1650.;
const FRONT: f32 = 80.;

fn smooth(t: f32) -> f32 {
    let u = t.clamp(0., 1.);
    u * u * (3. - 2. * u)
}
fn minus(a: V3, b: V3) -> V3 {
    from_fn(|i| a[i] - b[i])
}
fn normal(a: V3, b: V3) -> V3 {
    let n = from_fn(|i| a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3]);
    let len = n.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
    n.map(|x| x / len)
}

// Upper left key, weak fill and a broad satin highlight. Only the difference
// between rest and deformed lighting is added to the source photograph.
fn light(n: V3) -> f32 {
    let diffuse = (-0.34 * n[0] + 0.59 * n[1] + 0.73 * n[2]).max(0.);
    let specular = (-0.18 * n[0] + 0.32 * n[1] + 0.93 * n[2])
        .clamp(0., 1.)
        .powi(24);
    0.67 * diffuse + 0.33 * specular
}

fn lights(points: &[V3], i: usize) -> f32 {
    let x = i % COLS;
    let y = i / COLS;
    let a = minus(
        points[i + usize::from(x + 1 < COLS)],
        points[i - usize::from(x > 0)],
    );
    let b = minus(
        points[i + COLS * usize::from(y + 1 < ROWS)],
        points[i - COLS * usize::from(y > 0)],
    );
    light(normal(a, b))
}

#[derive(Clone, Copy, Default)]
struct Vertex {
    x: f32,
    y: f32,
    u: f32,
    v: f32,
    gain: f32,
    grid: [f32; 2],
    fade: f32,
}

// The boundary is fixed. Enforce a positive projected Jacobian throughout
// the panel so even an extreme fitted displacement cannot fold it over.
fn safe_projection(grid: &[Vertex], factor: f32) -> bool {
    let area = |a: Vertex, b: Vertex, c: Vertex| {
        let u = b.u - a.u;
        let v = b.v - a.v;
        let r = c.u - a.u;
        let s = c.v - a.v;
        let x = u + factor * (b.x - a.x - u);
        let y = v + factor * (b.y - a.y - v);
        let z = r + factor * (c.x - a.x - r);
        let w = s + factor * (c.y - a.y - s);
        // Rows are bottom-to-top, so screen-space signed area is negative.
        x * w - y * z < 0.15 * (u * s - v * r)
    };
    for y in 0..ROWS - 1 {
        for x in 0..COLS - 1 {
            let i = y * COLS + x;
            let [a, b, c, d] = [grid[i], grid[i + 1], grid[i + COLS], grid[i + COLS + 1]];
            if !area(a, b, c) || !area(b, d, c) {
                return false;
            }
        }
    }
    true
}

fn guard_projection(grid: &mut [Vertex]) {
    if safe_projection(grid, 1.) {
        return;
    }
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..12 {
        let mid = (lo + hi) * 0.5;
        if safe_projection(grid, mid) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    for p in grid {
        p.x = p.u + lo * (p.x - p.u);
        p.y = p.v + lo * (p.y - p.v);
        p.gain = 1. + lo * (p.gain - 1.);
    }
}

struct Projection {
    centre: [f32; 2],
    c: f32,
    s: f32,
}
impl Projection {
    fn new(cam: Camera, p: Pose) -> Self {
        let scale = cam.width as f64 * p.scale / cam.span_mm;
        let (s, c) = p.roll.sin_cos();
        Self {
            centre: [
                (p.u * cam.width as f64) as f32,
                (p.v * cam.height as f64) as f32,
            ],
            c: (c * scale) as f32,
            s: (s * scale) as f32,
        }
    }
    fn project(&self, [x, y, z]: V3) -> [f32; 2] {
        let perspective = DISTANCE / (DISTANCE + FRONT - z).max(100.);
        [
            self.centre[0] + perspective * (self.c * x - self.s * y),
            self.centre[1] - perspective * (self.s * x + self.c * y),
        ]
    }
}

struct Binding {
    weights: Vec<(usize, f32)>,
    fade: f32,
}

pub(super) struct Garment {
    rest: Vec<V3>,
    posed: Vec<V3>,
    light: Vec<f32>,
    bindings: Vec<Binding>,
    screen: Vec<Vertex>,
}

impl Garment {
    pub(super) fn new(frames: [&Frame; 2]) -> Self {
        let points: Vec<V3> = frames
            .iter()
            .flat_map(|frame| frame.0.iter().map(|p| p.map(|v| (v * 1000.) as f32)))
            .collect();
        let mut rest = Vec::with_capacity(COLS * ROWS);
        let mut bindings = Vec::with_capacity(COLS * ROWS);
        for row in 0..ROWS {
            let y = -110. + 240. * row as f32 / (ROWS - 1) as f32;
            for col in 0..COLS {
                let x = -128. + 256. * col as f32 / (COLS - 1) as f32;
                let arch = (1. - (x / 158.).powi(2)).sqrt();
                let shoulder = -(y - 4.).abs().powi(2) * 0.00083;
                let lift = (points[14][2] - 59.).clamp(17., 95.);
                let fullness = (-0.5
                    * (((x.abs() - 76.) / 45.).powi(2) + ((y - points[14][1]) / 55.).powi(2)))
                .exp();
                let z = -22. + 92. * arch + shoulder + lift * fullness;
                let v = [x, y, z];
                let edges = smooth((128. - x.abs()) / 36.)
                    * smooth((y + 110.) / 58.)
                    * smooth((130. - y) / 50.);
                let mut weights = Vec::new();
                let mut total = 0.;
                for (j, &p) in points.iter().enumerate() {
                    let delta = minus(v, p);
                    let dist = delta.iter().map(|d| d * d).sum::<f32>();
                    if dist < 115. * 115. {
                        let w = (-dist / (2. * 31. * 31.)).exp();
                        weights.push((j, w));
                        total += w;
                    }
                }
                let fade = edges * smooth(total / 0.65);
                for (_, w) in &mut weights {
                    *w *= fade / total;
                }
                rest.push(v);
                bindings.push(Binding { weights, fade });
            }
        }
        let light = (0..rest.len()).map(|i| lights(&rest, i)).collect();
        Self {
            posed: rest.clone(),
            rest,
            light,
            bindings,
            screen: vec![Vertex::default(); ROWS * COLS],
        }
    }

    fn deform(&mut self, moved: &[Frame; 2]) {
        let offsets: [V3; 38] = from_fn(|i| moved[i / 19].0[i % 19].map(|d| (1000. * d) as f32));
        for (i, bind) in self.bindings.iter().enumerate() {
            let mut point = self.rest[i];
            for &(j, w) in &bind.weights {
                for (val, d) in point.iter_mut().zip(offsets[j]) {
                    *val += d * w;
                }
            }
            self.posed[i] = point;
        }
    }

    pub(super) fn draw(
        &mut self,
        cam: Camera,
        pose: Pose,
        moved: &[Frame; 2],
        src: &[u8],
        dest: &mut [u8],
        overlay: bool,
    ) {
        let proj = Projection::new(cam, pose);
        self.deform(moved);
        for (i, vertex) in self.screen.iter_mut().enumerate() {
            let [x, y] = proj.project(self.posed[i]);
            let [u, v] = proj.project(self.rest[i]);
            let fade = self.bindings[i].fade;
            let gain = 1. + (lights(&self.posed, i) - self.light[i]).clamp(-0.24, 0.24) * fade;
            *vertex = Vertex {
                x,
                y,
                u,
                v,
                gain,
                grid: [(i % COLS) as f32 / 3., (i / COLS) as f32 / 3.],
                fade,
            };
        }
        guard_projection(&mut self.screen);
        for y in 0..ROWS - 1 {
            for x in 0..COLS - 1 {
                let i = COLS * y + x;
                let [a, b, c, d] = [i, i + 1, i + COLS, i + COLS + 1].map(|j| self.screen[j]);
                triangle(cam, [a, b, c], src, dest, overlay);
                triangle(cam, [b, d, c], src, dest, overlay);
            }
        }
    }
}

#[inline]
fn sample(src: &[u8], cam: Camera, u: f32, v: f32, channel: usize) -> f32 {
    let x = u.clamp(0., (cam.width - 1) as f32);
    let y = v.clamp(0., (cam.height - 1) as f32);
    let (left, top) = (
        (x as usize).min(cam.width - 2),
        (y as usize).min(cam.height - 2),
    );
    let (fx, fy) = (x - left as f32, y - top as f32);
    let i = 4 * (top * cam.width + left) + channel;
    let row = |k| (1. - fx) * src[k] as f32 + fx * src[k + 4] as f32;
    (1. - fy) * row(i) + fy * row(i + cam.width * 4)
}

fn triangle(cam: Camera, [a, b, c]: [Vertex; 3], src: &[u8], dest: &mut [u8], overlay: bool) {
    if a.fade + b.fade + c.fade < 1e-6 {
        return;
    }
    let (bx, by, cx, cy) = (b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y);
    let det = bx * cy - by * cx;
    if det >= -1e-6 {
        return;
    }
    let inv = 1. / det;
    // Screen-space derivatives of each grid coordinate. Measuring coverage
    // in pixels avoids dotted lines on small clips and thick bars on 4K.
    let spacing: [f32; 2] = if overlay {
        from_fn(|k| {
            let db = b.grid[k] - a.grid[k];
            let dc = c.grid[k] - a.grid[k];
            let dx = (cy * db - by * dc) * inv;
            let dy = (bx * dc - cx * db) * inv;
            1. / dx.hypot(dy).max(1e-6)
        })
    } else {
        [0.; 2]
    };
    let x0 = a.x.min(b.x).min(c.x).ceil() as usize;
    let y0 = a.y.min(b.y).min(c.y).ceil() as usize;
    let x1 = (a.x.max(b.x).max(c.x).ceil() as usize + 1).min(cam.width);
    let y1 = (a.y.max(b.y).max(c.y).ceil() as usize + 1).min(cam.height);
    for y in y0..y1 {
        for x in x0..x1 {
            let dx = x as f32 - a.x;
            let dy = y as f32 - a.y;
            let w1 = (dx * cy - dy * cx) * inv;
            let w2 = (bx * dy - by * dx) * inv;
            let w0 = 1. - w1 - w2;
            if w0.min(w1).min(w2) < -1e-4 {
                continue;
            }
            let mix = |a: f32, b: f32, c: f32| a * w0 + b * w1 + c * w2;
            // Interpolate the offset from the current pixel so that a zero
            // displacement is an identity even along triangle boundaries.
            let u = x as f32 + mix(a.u - a.x, b.u - b.x, c.u - c.x);
            let v = y as f32 + mix(a.v - a.y, b.v - b.y, c.v - c.y);
            let gain = mix(a.gain, b.gain, c.gain);
            let mut opacity = 0.;
            if overlay {
                let grid = |k| mix(a.grid[k], b.grid[k], c.grid[k]);
                let edge = |n: f32| (n - n.round()).abs();
                let distance = (edge(grid(0)) * spacing[0]).min(edge(grid(1)) * spacing[1]);
                let line = smooth(1.05 - distance);
                opacity = mix(a.fade, b.fade, c.fade) * (0.13 + 0.77 * line);
            }
            let tint = if mix(a.grid[0], b.grid[0], c.grid[0]) < 8. {
                [62., 220., 255.]
            } else {
                [255., 129., 66.]
            };
            let start = (y * cam.width + x) * 4;
            for (i, color) in tint.into_iter().enumerate() {
                let pixel = sample(src, cam, u, v, i) * gain;
                dest[start + i] = (pixel * (1. - opacity) + color * opacity).round() as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projection_limits_a_fold_without_moving_the_boundary() {
        let mut grid: Vec<_> = (0..ROWS * COLS)
            .map(|i| {
                let u = (i % COLS) as f32;
                let v = -((i / COLS) as f32);
                Vertex {
                    x: u,
                    y: v,
                    u,
                    v,
                    ..Vertex::default()
                }
            })
            .collect();
        grid[COLS + 2].x += 40.;
        assert!(!safe_projection(&grid, 1.));
        guard_projection(&mut grid);
        assert!(safe_projection(&grid, 1.));
        assert_eq!(grid[0].x, 0.);
        assert!(grid[COLS + 2].x > 2.);
    }
}

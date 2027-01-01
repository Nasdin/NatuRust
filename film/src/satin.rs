//! A colour-keyed inspection view for the silver-blue studio shot.
//! The original three-dimensional panel remains responsible for motion.
//! This display pass follows the visible cowl after rendering. The UV grid
//! is illustrative. Its points are not measured material correspondences.
use crate::{Camera, Pose};
use naturust::Frame;

fn blue(px: &[u8]) -> bool {
    i16::from(px[2]) - i16::from(px[0]) > 3 && px[2] >= px[1] && px[2] > 30
}

fn line(value: f32, spacing: f32) -> f32 {
    (1.16 - (value - value.round()).abs() * spacing).clamp(0., 1.)
}

// Estimate the top edge from the median blue transition in three narrow
// strips. Reject columns where a strap or an occluding hand crosses the scan.
fn edge(image: &[u8], cam: Camera, x: f32, y: f32, span: f32) -> f32 {
    let w = cam.width;
    let mut heights = [0f32; 11];
    let mut n = 0;
    for tap in -5..=5 {
        let col = (x + tap as f32 * span * 0.006).round() as usize;
        if col >= w {
            continue;
        }
        let start = (y - 0.235 * span) as usize;
        let end = ((y + 0.085 * span) as usize).min(cam.height.saturating_sub(5));
        let pixel = |j: usize| &image[4 * (j * w + col)..][..3];
        if let Some(k) =
            (start.max(3)..end).find(|&j| !blue(pixel(j - 2)) && (0..4).all(|k| blue(pixel(j + k))))
        {
            heights[n] = k as f32;
            n += 1;
        }
    }
    heights[..n].sort_unstable_by(f32::total_cmp);
    if n >= 4 {
        heights[n / 2]
    } else {
        y - 0.04 * span
    }
}

pub(super) fn overlay(cam: Camera, pose: Pose, body: &[Frame; 2], image: &mut [u8]) {
    let w = cam.width;
    let cx = pose.u as f32 * w as f32;
    let cy = pose.v as f32 * cam.height as f32;
    let span = w as f32 * pose.scale as f32;
    let pitch = (span / 44.).max(4.);
    let center = edge(image, cam, cx, cy, span);
    let left = edge(image, cam, cx - 0.17 * span, cy, span);
    let right = edge(image, cam, cx + 0.17 * span, cy, span);
    let slope = ((right - left) * 0.5).clamp(-0.05 * span, 0.05 * span);
    let curve = ((left + right) * 0.5 - center).clamp(-0.17 * span, -0.013 * span);
    let start = (center - 0.50 * span) as usize;
    let a = (cx - 0.346 * span) as usize;
    let b = ((cx + 0.346 * span) as usize).min(w);
    let delta = body.map(|f| f.0[14].map(|d| d as f32 * 1000. * span / cam.span_mm as f32));
    for x in a..b {
        let dx = x as f32 - cx;
        let col = dx / span;
        let u = (col / 0.17).clamp(-1.8, 1.8);
        let top = center + u * (slope + curve * u);
        let mut seen_skin = 0;
        for y in start..cam.height {
            let px = &mut image[4 * (y * w + x)..][..3];
            let height = y as f32 - top;
            if !blue(px) {
                if px[0] > px[2].saturating_add(14) {
                    seen_skin += 1;
                }
                continue;
            }
            let lateral = col.abs();
            let depth = ((y as f32 - center) / span).clamp(-0.3, 0.55);
            // Preserve white highlights on the cleaning cloth, and taper the
            // grid into the side seams instead of cutting it at the crop.
            let seam_softness = ((0.34 - lateral) / 0.045).clamp(0., 1.);
            if seen_skin < 6
                || seam_softness == 0.
                || (height < -0.064 * span && lateral < 0.19)
                || (depth > 0.14 && px[0] > 216)
            {
                continue;
            }
            let strap = height < -0.035 * span;
            let side = usize::from(col < 0.);
            let [mx, my, _] = delta[side];
            let seam = (col.abs() * 18.).min(1.);
            let influence = seam * (1. - depth.abs() * 2.6).max(0.);
            let alpha = (1. - (height / span * 2.8).clamp(0., 0.86)).powi(2);
            let along = dx * (1. + 0.24 * depth + 0.55 * col * col) - mx * influence;
            let down = y as f32 - center - alpha * (top - center) + my * influence;
            let grid = line(along / pitch, pitch).max(line(down / pitch, pitch));
            let gradient = px[1] as f32 / 255.;
            let glow = if strap {
                0.62
            } else {
                0.13 + 0.45 * gradient + 0.61 * grid
            };
            let tint = if col.abs() < 0.066 && height.abs() < 0.013 * span {
                [255., 141., 56.]
            } else {
                [35., 242., 230.]
            };
            for (c, light) in px.iter_mut().zip(tint) {
                *c = (*c as f32 * (1. - 0.88 * seam_softness) + light * glow * seam_softness) as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn colour_key_preserves_skin_and_outside_pixels() {
        let mut image = [192u8, 130, 115, 255].repeat(120 * 180);
        let cam = Camera {
            width: 120,
            height: 180,
            span_mm: 460.,
        };
        for y in 126..180 {
            for x in 38..82 {
                let i = 4 * (y * 120 + x);
                image[i..i + 4].copy_from_slice(&[90, 145, 181, 255]);
            }
        }
        let src = image.clone();
        overlay(
            cam,
            Pose::centered(0.5, 0.73),
            &[Frame::default(); 2],
            &mut image,
        );
        assert_ne!(image, src);
        for (a, b) in src.as_chunks::<4>().0.iter().zip(image.as_chunks::<4>().0) {
            if !blue(a) {
                assert_eq!(a, b);
            }
            assert_eq!(b[3], 255);
        }
        for p in [0., 1.] {
            overlay(
                cam,
                Pose {
                    u: p,
                    v: p,
                    roll: 0.,
                    scale: 4.,
                },
                &[Frame::default(); 2],
                &mut image,
            );
        }
    }
}

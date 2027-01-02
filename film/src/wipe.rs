//! A continuous five-second reach with two hands on a table. Positions are
//! world metres. The shoulder rotation also drives the cloth simulation.
use super::clips::rotation;
use naturust::{Vec3, arm_swing};
use std::array::from_fn;

const UPPER: f64 = 0.285;
const LOWER: f64 = 0.250;
pub const TABLE_HEIGHT: f64 = -0.304;

/// Explicit geometry keeps the renderer and the physics drive synchronized.
pub struct WipeFrame {
    /// Chest position in metres, then pitch, yaw and roll in radians.
    pub torso: [f64; 6],
    /// World positions of shoulder, elbow, wrist. Right arm first (screen left).
    pub arms: [[Vec3; 3]; 2],
    pub swing: f64,
}

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn unit(v: Vec3) -> Vec3 {
    let length = dot(v, v).sqrt();
    v.map(|x| x / length)
}

fn elbow(shoulder: Vec3, wrist: Vec3, side: f64) -> Vec3 {
    // The elbow lies on a circle at the intersection of two spheres.
    // Pick its outside/back point so the elbow bends away from the body.
    let offset = from_fn(|i| wrist[i] - shoulder[i]);
    let axis = unit(offset);
    let distance = dot(offset, offset).sqrt();
    let along = (distance * distance + UPPER * UPPER - LOWER * LOWER) / (2. * distance);
    let radius = (UPPER * UPPER - along * along).sqrt();
    let center: Vec3 = from_fn(|i| shoulder[i] + along * axis[i]);
    // Stay on the outside of the circle throughout the stroke. Switching
    // sides when a wrist crosses the chest would snap the elbow across it.
    let floor = TABLE_HEIGHT + 0.055;
    let across = unit([axis[2], 0., -axis[0]]);
    let up = unit(from_fn(|i| f64::from(i == 1) - axis[i] * axis[1]));
    let lift = ((floor - center[1]) / up[1]).clamp(-0.67 * radius, radius);
    let horizontal = side * (radius * radius - lift * lift).sqrt();
    from_fn(|i| center[i] + lift * up[i] + horizontal * across[i])
}

impl WipeFrame {
    /// One period at 120 Hz. Smooth endpoints allow a seamless loop.
    pub fn at(frame: usize) -> Self {
        let t = (frame % 600) as f64 / 120.;
        let ease = |a: f64, b: f64| {
            let u = ((t - a) / (b - a)).clamp(0., 1.);
            u * u * u * (10. + u * (6. * u - 15.))
        };
        let wipe = ease(0.5, 2.18) - ease(2.20, 3.95);
        let lean = ease(0.25, 1.96) - ease(2.40, 4.35);
        // Start at the Satin table. Preserve the wide 267 mm towel stroke
        // and fixed bracing hand, using the same initial torso transform.
        let [x, y, z, p, yaw, roll] = crate::sweep(0).torso;
        let pitch = p + 0.12 * lean;
        let chest = [
            x + 0.044 * wipe,
            y + 0.38 * (pitch.cos() - p.cos()) - 0.012 * lean,
            z + 0.38 * (pitch.sin() - p.sin()),
        ];
        Self::with_hands(
            chest,
            [pitch, yaw + 0.147 * wipe, roll + 0.055 * wipe],
            [
                [-0.212 + 0.267 * wipe, 0.533 + 0.062 * lean],
                [0.212, 0.511],
            ],
        )
    }

    pub(super) fn with_hands(chest: Vec3, [pitch, yaw, roll]: Vec3, hands: [[f64; 2]; 2]) -> Self {
        let rot = rotation(pitch, yaw, roll);
        let arms = from_fn(|arm| {
            let sign = if arm == 0 { -1. } else { 1. };
            let socket = [sign * 0.170, 0.099, -0.037];
            let shoulder = from_fn(|i| chest[i] + dot(rot[i], socket));
            // The moving palm rests on the cloth, 12 mm above the wood.
            let [x, z] = hands[arm];
            let wrist = [x, TABLE_HEIGHT + if arm == 0 { 0.042 } else { 0.030 }, z];
            let elbow = elbow(shoulder, wrist, sign);
            [shoulder, elbow, wrist]
        });
        let mut pose = Self {
            torso: [chest[0], chest[1], chest[2], pitch, yaw, roll],
            arms,
            swing: 0.,
        };
        // Drive NatuRust with the arms of the rendered character. The
        // longer guide skeleton is retained only for the public joint API.
        let [left, right] = [0, 1].map(|side| {
            let arm = crate::Reach::solve(&pose, side);
            let [_, y, z] = crate::elastic::sub(arm.elbow, arm.shoulder);
            z.atan2(-y).to_degrees()
        });
        pose.swing = arm_swing(left, right);
        pose
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arms_keep_their_lengths_and_palms_stay_on_the_table() {
        let first = WipeFrame::at(0);
        let farthest = WipeFrame::at(263);
        assert!(farthest.arms[0][2][0] - first.arms[0][2][0] > 0.26);
        assert!(farthest.torso[1] < first.torso[1] - 0.035);
        for frame in 0..600 {
            let sample = WipeFrame::at(frame);
            assert!(sample.swing.is_finite());
            assert_eq!(sample.arms[1][2], first.arms[1][2]);
            assert_eq!(sample.arms[0][2][1], TABLE_HEIGHT + 0.042);
            for [shoulder, elbow, wrist] in sample.arms {
                let length = |a: Vec3, b: Vec3| {
                    let offset = from_fn(|i| a[i] - b[i]);
                    dot(offset, offset).sqrt()
                };
                assert!((length(shoulder, elbow) - UPPER).abs() < 1e-12);
                assert!((length(elbow, wrist) - LOWER).abs() < 1e-12);
                assert!(elbow[1] > TABLE_HEIGHT + 0.05);
            }
        }
        assert_eq!(first.arms, WipeFrame::at(600).arms);
    }
}

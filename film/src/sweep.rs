//! A continuous table reach, with separate gaze, weight shifts and return
//! strokes. All clothing and body motion is calculated from this rig at run
//! time. These are hand-authored pose controls, not displacement samples.
use crate::WipeFrame;
use std::array::from_fn;
use std::f64::consts::TAU;

pub const SWEEP_FRAMES: usize = 16 * 120;

// Half-second control knots. Thorax x (mm), tilt forward, yaw, shoulder
// roll, head pitch, gaze yaw, head roll (degrees), right and left wrist x
// (mm), and how far the right hand reaches across the table (mm).
#[rustfmt::skip]
const KEYS: [[i16; 10]; 32] = [
    [-10, 41,  0,  0, 18,  -3,  0, -113, 130, 399],
    [-12, 36,  3,  3, 16,  -7, -3, -129, 127, 429],
    [ -5, 35,  9,  7, 11, -15, -4, -220, 126, 512],
    [ 12, 40, 11,  8,  5, -10, -2, -281, 147, 544],
    [ -9, 44,  6,  8,  4,  -9,  0, -276, 186, 549],
    [ -5, 41,  4,  5, 14,  -1,  3, -224, 208, 558],
    [ 13, 41,  8,  6, 13,   3,  6, -173, 216, 568],
    [ 37, 43, 10,  8,  7,   7,  8, -104, 220, 573],
    [ 52, 43, 12, 10,  5,   4,  9,  -22, 222, 571],
    [ 53, 39, 12, 10,  8,   3,  8,   51, 216, 529],
    [ 38, 35, 12,  9, 17,  -8,  5,   62, 212, 438],
    [  5, 30, 10,  8, 22, -12,  2,  -90, 205, 351],
    [-26, 25,  1,  3, 23, -12, -5, -192, 188, 315],
    [-41, 28, -7, -2, 19,  -9, -6, -183, 128, 317],
    [-26, 26, -9, -5, 20,   0, -7, -159, 204, 341],
    [  8, 32,  3,  4, 16,   2,  3, -225, 155, 409],
    [ 18, 34,  7,  8,  9,   0,  3,  -57, 133, 507],
    [ -6, 40,  9, 12,  5, -14, -2, -259, 129, 560],
    [  3, 44,  7,  9,  4,  -6,  0, -275, 130, 565],
    [ -1, 44,  7,  6, 11,  -2,  5, -186, 126, 571],
    [-17, 37,  1,  2, 18,  -6, -2, -151, 127, 454],
    [-37, 27, -7, -2, 20, -12, -5, -211, 145, 348],
    [-34, 30, -5,  0, 18,  -4, -2, -135,  79, 362],
    [ -2, 35,  8,  8, 15,   4,  8,   57, 113, 356],
    [  6, 30,  1,  3, 17,   3,  4,  -83, 106, 351],
    [ -3, 31,  8,  6, 15,   0,  5,   14,  95, 364],
    [ -4, 32,  4,  6,  9,   1,  4, -114, 118, 383],
    [-12, 34,  6,  6,  5,  -3,  1,  -42, 126, 434],
    [-12, 36,  4,  5,  2,  -8,  0, -206, 128, 494],
    [-14, 39,  5,  6,  0, -10, -3, -118, 122, 548],
    [-12, 42,  3,  5,  0,  -8, -2, -248, 123, 565],
    [-11, 44,  4,  5,  6,  -7,  0,  -13, 124, 523],
];

fn sample(frame: usize) -> [f64; 10] {
    // A periodic cubic B-spline gives continuous velocity and acceleration
    // across the loop seam. Numeric derivatives feed the Rust solver.
    let stride = SWEEP_FRAMES / KEYS.len();
    let i = frame % SWEEP_FRAMES / stride;
    let u = (frame % stride) as f64 / stride as f64;
    let v = 1. - u;
    let b = [
        v.powi(3),
        4. - 6. * u * u + 3. * u.powi(3),
        4. - 6. * v * v + 3. * v.powi(3),
        u.powi(3),
    ];
    from_fn(|k| {
        b.into_iter()
            .enumerate()
            .map(|(j, w)| w * f64::from(KEYS[(i + j + KEYS.len() - 1) % KEYS.len()][k]))
            .sum::<f64>()
            / 6.
    })
}

/// Head angles in world space, independent of the camera and of torso roll.
pub fn sweep_head(frame: usize) -> [f64; 3] {
    let k = sample(frame);
    [k[4], k[5], k[6]].map(f64::to_radians)
}

pub fn sweep(frame: usize) -> WipeFrame {
    let [x, lean, turn, tilt, _, _, _, right, left, reach] = sample(frame);
    let phase = TAU * (frame % SWEEP_FRAMES) as f64 / SWEEP_FRAMES as f64;
    let pitch = lean.to_radians();
    let yaw = turn.to_radians();
    let roll = tilt.to_radians();
    let weight = 0.003 * (phase * 9.).sin() + 0.0018 * (phase * 17.).sin();
    let chest = [
        x * 0.001,
        0.375 * (pitch.cos() - 1.) - 0.012 + weight,
        0.37 * pitch.sin() + 0.025,
    ];
    let brace = 0.371 + 0.055 * (phase * 2. - 0.9).cos();
    WipeFrame::with_hands(
        chest,
        [pitch, yaw, roll],
        [[right * 0.001, reach * 0.001], [left * 0.001, brace]],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Clip, Preset};

    #[test]
    fn loop_is_continuous_and_both_wrists_stay_within_reach() {
        let clip = Clip::new(Preset::Satin);
        assert_eq!(clip.samples.len(), SWEEP_FRAMES);
        let first = sweep(0);
        assert_eq!(first.torso, sweep(SWEEP_FRAMES).torso);
        assert_eq!(first.arms, sweep(SWEEP_FRAMES).arms);
        let mut prev = sweep(SWEEP_FRAMES - 1);
        for (i, (d, arm)) in clip.samples.iter().enumerate() {
            let p = sweep(i);
            assert!(d.iter().all(|v| v.is_finite() && v.abs() < 26.));
            assert!(arm.is_finite());
            for (j, chain) in p.arms.iter().enumerate() {
                assert_eq!(chain[2][1], first.arms[j][2][1]);
                assert!(chain[1][1] > crate::TABLE_HEIGHT);
                assert!(chain.iter().flatten().all(|v| v.is_finite()));
                assert!((prev.arms[j][2][0] - chain[2][0]).abs() < 0.005);
            }
            prev = p;
        }
    }
}

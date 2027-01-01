//! A continuous 14-second table reach. World-space controls are fitted to
//! the changing pose and framing of a 24 fps reference, with its final
//! half-speed interval restored to real time. The two arms, surface and
//! cloth are solved live, so a change of fit or gravity changes the result.
use crate::WipeFrame;
use std::array::from_fn;
#[path = "sweep_keys.rs"]
mod keys;
use keys::KEYS;

pub const SWEEP_FRAMES: usize = KEYS.len() * 10;

fn sample(frame: usize) -> [f64; 16] {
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
    [k[6], k[7], k[8]].map(|v| (v * 0.01).to_radians())
}

/// Eyelid closure, jaw opening and smile, each in [0, 1].
pub fn sweep_expression(frame: usize) -> [f64; 3] {
    let k = sample(frame);
    [k[9], k[10], k[11]].map(|v| (v * 0.001).clamp(0., 1.))
}

pub fn sweep(frame: usize) -> WipeFrame {
    let k = sample(frame);
    WipeFrame::with_hands(
        [k[0], k[1], k[2]].map(|v| v * 0.0001),
        [k[3], k[4], k[5]].map(|v| (v * 0.01).to_radians()),
        [[k[12], k[13]], [k[14], k[15]]].map(|hand| hand.map(|v| v * 0.001)),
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

//! A portrait-length table performance. One cycle is an exact H3 reference
//! length at 24 fps. The 120 Hz motion never needs speed changes or padding.
use crate::WipeFrame;
use naturust::Vec3;
use std::f64::consts::TAU;

pub const COUNTER_FRAMES: usize = 226 * 5;

fn phase(index: usize) -> f64 {
    TAU * (index % COUNTER_FRAMES) as f64 / COUNTER_FRAMES as f64
}

// Three passes with unequal reach and timing. The wrist leads the shoulder.
// Reversals transfer weight onto the stationary palm.
fn stroke(a: f64) -> f64 {
    let beat = 3. * a + 0.58 * a.sin() - 0.21 * (2. * a).sin();
    -(0.88 + 0.12 * (a - 1.4).cos()) * beat.cos()
}

fn lean(a: f64) -> f64 {
    0.5 - 0.5 * (2. * a + 0.19 * a.sin()).cos()
}

pub fn counter(index: usize) -> WipeFrame {
    let a = phase(index);
    let wipe = 0.5 + 0.5 * stroke(a);
    let load = 0.5 + 0.5 * stroke(a - 0.045);
    let reach = 0.79 * load + 0.21 * lean(a);
    let [x, y, z, p, yaw, roll] = crate::sweep(0).torso;
    let pitch = p + 0.12 * reach;
    let chest = [
        x + 0.046 * load,
        y + 0.38 * (pitch.cos() - p.cos()) - 0.012 * reach - 0.006 * (6. * a - 0.42).sin(),
        z + 0.38 * (pitch.sin() - p.sin()),
    ];
    WipeFrame::with_hands(
        chest,
        [pitch, yaw + 0.147 * load, roll + 0.055 * load],
        [
            [
                -0.212 + 0.267 * wipe,
                0.535 + 0.062 * reach + 0.008 * (3. * a).sin(),
            ],
            [0.212, 0.511],
        ],
    )
}

/// A glance up between passes. These are world angles, in radians.
pub fn counter_head(index: usize) -> Vec3 {
    let a = phase(index);
    let glance = (0.5 + 0.5 * (a - 3.12).cos()).powi(9);
    [
        0.16 + 0.19 * lean(a) - 0.21 * glance,
        0.23 * stroke(a + 0.1),
        0.06 * (2. * a).sin(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Clip, Preset};

    #[test]
    fn three_strokes_keep_the_brace_fixed_and_the_drive_continuous() {
        let clip = Clip::new(Preset::Counter);
        assert_eq!(clip.samples.len(), 226 * 5);
        let first = counter(0);
        assert_eq!(first.torso, counter(COUNTER_FRAMES).torso);
        let mut last = counter(COUNTER_FRAMES - 1);
        let mut crossings = 0;
        for (i, (input, arm)) in clip.samples.iter().enumerate() {
            let p = counter(i);
            assert_eq!(p.arms[1][2], first.arms[1][2]);
            let x = p.arms[0][2][0];
            let prev = last.arms[0][2][0];
            if prev < -0.095 && x >= -0.095 {
                crossings += 1;
            }
            assert!((x - prev).abs() < 0.005);
            assert!(input.iter().all(|v| v.abs() < 26.) && arm.is_finite());
            last = p;
        }
        assert_eq!(crossings, 3);
    }
}

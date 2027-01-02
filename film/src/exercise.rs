//! Synthetic exercise paths in metres and radians, sampled at 120 Hz.
//! All positions are relative to the upright thorax of the 1.68 m figure.
use crate::{Preset, gesture_pose};
use naturust::{GRAVITY, arm_swing};
use std::f64::consts::TAU;

pub fn period(clip: Preset) -> usize {
    match clip {
        Preset::Pulse => 60,
        Preset::Counter => crate::COUNTER_FRAMES,
        Preset::Dance => crate::DANCE_FRAMES,
        Preset::Walk => 120,
        Preset::Jump => 240,
        Preset::PushUp => 300,
        Preset::Lean | Preset::Turn | Preset::Wipe => 600,
        Preset::Satin => crate::SWEEP_FRAMES,
        _ => 0,
    }
}

/// One torso key, normalised arm swing, ground clearance and squat fraction.
#[derive(Default, Debug, Clone, Copy)]
pub struct RigFrame {
    pub torso: [f64; 6],
    pub swing: f64,
    pub lift: f64,
    pub squat: f64,
}

fn jump(t: f64) -> RigFrame {
    // A smooth crouch and a quadratic launch meet a ballistic flight at
    // matching velocity. Mirror the preparation to absorb the landing.
    const VELOCITY: f64 = 1.68;
    let half_flight = VELOCITY / GRAVITY;
    let time = (t - 1.).abs();
    let since_contact = time - half_flight;
    let duration = 0.18;
    let lift = 0.5 * GRAVITY * (half_flight * half_flight - time * time).max(0.);
    let squat = if since_contact < 0. {
        0.
    } else if since_contact < duration {
        let x = since_contact / duration;
        2. * x - x * x
    } else {
        let x = ((since_contact - duration) / 0.38).min(1.);
        1. - x * x * (3. - 2. * x)
    };
    let pitch = 0.25 * squat * squat;
    let y = lift - 0.5 * VELOCITY * duration * squat;
    let (s, c) = pitch.sin_cos();
    RigFrame {
        torso: [
            0.,
            y + 0.249 * (c - 1.) - 0.036 * s,
            -0.103 * squat * squat + 0.249 * s + 0.036 * (c - 1.),
            pitch,
            0.,
            0.,
        ],
        squat,
        lift,
        swing: 0.,
    }
}

pub fn rig_frame(clip: Preset, frame: usize) -> Option<RigFrame> {
    let length = period(clip);
    if length == 0 || frame >= length {
        return None;
    }
    let phase = TAU * frame as f64 / length as f64;
    Some(match clip {
        Preset::Pulse => RigFrame {
            torso: [0., 0.026 * phase.sin(), 0., 0., 0., 0.],
            ..RigFrame::default()
        },
        Preset::Dance => crate::dance_frame(frame)?.rig,
        Preset::Walk => {
            let arm = 16. * phase.cos();
            RigFrame {
                torso: [
                    0.025 * phase.sin(),
                    0.016 * (2. * phase).sin(),
                    0.,
                    0.025,
                    0.108 * phase.cos(),
                    0.037 * phase.sin(),
                ],
                swing: arm_swing(arm, -arm),
                ..RigFrame::default()
            }
        }
        Preset::Jump => jump(frame as f64 / 120.),
        Preset::PushUp => {
            // Rotate the rigid trunk about a fixed toe contact. Staying a
            // little short of horizontal keeps the front clear of the floor.
            let pitch = (76.9 + 4.25 * (1. - phase.cos())).to_radians();
            let (s, c) = pitch.sin_cos();
            RigFrame {
                torso: [
                    0.,
                    1.164 * c + 0.085 * s - 1.193,
                    1.164 * s - 0.085 * c - 0.642,
                    pitch,
                    0.,
                    0.,
                ],
                ..RigFrame::default()
            }
        }
        Preset::Wipe | Preset::Satin | Preset::Counter => {
            let sample = clip.table_frame(frame)?;
            RigFrame {
                torso: sample.torso,
                swing: sample.swing,
                ..RigFrame::default()
            }
        }
        Preset::Lean | Preset::Turn => RigFrame {
            torso: gesture_pose(clip == Preset::Turn, frame),
            ..RigFrame::default()
        },
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Clip;
    #[test]
    fn pulse_has_the_same_phase_in_the_pose_and_specific_force() {
        let clip = Clip::new(Preset::Pulse);
        assert_eq!(clip.samples.len(), 60);
        assert_eq!(clip.warmup(), 1080);
        for (i, (force, arm)) in clip.samples.iter().enumerate() {
            let y = rig_frame(Preset::Pulse, i).unwrap().torso[1];
            let height = 0.026 * (4. * std::f64::consts::PI * clip.dt * i as f64).sin();
            assert!((y - height).abs() < 1e-12);
            assert!((force[1] + GRAVITY - 4. * TAU * TAU * height).abs() < 1e-12);
            let mut user = *force;
            user[1] += 1.75;
            user[2] -= 0.42;
            let secondary = clip.tissue_drive(*force, user);
            assert!((secondary[1] + GRAVITY - 1.75).abs() < 1e-12);
            assert_eq!(secondary[2], user[2]);
            assert_eq!(*arm, 0.);
            assert_eq!(force[0], 0.);
            assert!(force[2..].iter().all(|x| *x == 0.));
        }
    }
    #[test]
    fn jump_matches_free_fall_and_lands_on_both_feet() {
        let clip = Clip::new(Preset::Jump);
        let mut airborne = 0;
        for (i, (drive, _)) in clip.samples.iter().enumerate() {
            let key = rig_frame(Preset::Jump, i).unwrap();
            assert!(key.lift >= 0. && key.lift < 0.15);
            assert!(key.squat >= 0. && key.squat <= 1.);
            if key.lift > 0.025 {
                assert!(drive[1].abs() < 1e-8);
                airborne += 1;
            }
        }
        assert!(airborne > 30);
        assert!(rig_frame(Preset::Jump, 120).unwrap().lift > 0.14);
        assert_eq!(rig_frame(Preset::Jump, 0).unwrap().lift, 0.);
    }
    #[test]
    fn push_up_rotates_around_the_toes() {
        for i in 0..period(Preset::PushUp) {
            let [_, y, z, pitch, _, _] = rig_frame(Preset::PushUp, i).unwrap().torso;
            let (s, c) = pitch.sin_cos();
            assert!((y - 1.164 * c - 0.085 * s + 1.193).abs() < 1e-12);
            assert!((z - 1.164 * s + 0.085 * c + 0.642).abs() < 1e-12);
        }
    }
}

//! Authored, looping Motion Lab choreography. Positions follow the same
//! right-handed convention as the exercise paths. This is independent of
//! the short measured dance used by the research replay.
use crate::{Reach, RigFrame};
use naturust::{Vec3, arm_swing};
use std::{array::from_fn, f64::consts::TAU, sync::LazyLock};

pub const DANCE_FRAMES: usize = 14 * 120;

pub struct DanceFrame {
    pub rig: RigFrame,
    /// Unwrapped yaw of the pivot. The torso, pelvis and gaze all turn
    /// with it, so the lumbar joints only have to absorb the counter-sway.
    pub spin: f64,
    pub head: Vec3,
    pub hips: [f64; 2],
    pub arms: [Reach; 2],
    /// Pitch, yaw and bank of the palm-down hand relative to the chest.
    pub palms: [Vec3; 2],
    pub peace: f64,
    pub curl: f64,
    /// Weight on the pivot foot and free foot clearance, respectively.
    pub pivot: f64,
    pub trail: f64,
}

pub fn dance_frame(index: usize) -> Option<&'static DanceFrame> {
    static CYCLE: LazyLock<Vec<DanceFrame>> =
        LazyLock::new(|| (0..DANCE_FRAMES).map(|i| sample(i as f64 / 120.)).collect());
    CYCLE.get(index)
}

fn ease(t: f64, a: f64, b: f64) -> f64 {
    let u = ((t - a) / (b - a)).clamp(0., 1.);
    u * u * u * (10. + u * (6. * u - 15.))
}

fn hold(t: f64, a: f64, b: f64, c: f64, d: f64) -> f64 {
    ease(t, a, b) - ease(t, c, d)
}

// Integral of a smoothstep velocity ramp. A near-constant angular speed
// through both profile views, with a soft push-off and a controlled stop.
fn turn(t: f64) -> f64 {
    let ramp = |x: f64| {
        let w = 0.16;
        let u = ((x + w) / (2. * w)).clamp(0., 1.);
        w * u.powi(3) * (2. - u) + (x - w).max(0.)
    };
    -TAU * (ramp(t - 2.91) - ramp(t - 4.09)) / 1.18
}

// Times of the lateral accents at the waist. The two quick phrases are
// played in real time. Interpolate the phase, not the individual poses,
// to keep velocity continuous going into and out of double time.
fn beat(t: f64) -> f64 {
    const ACCENTS: [f64; 17] = [
        3.31, 4.12, 4.94, 5.38, 6.20, 7.10, 7.67, 8.22, 8.72, 9.19, 9.99, 10.89, 11.43, 11.93,
        12.40, 12.94, 13.46,
    ];
    let i = ACCENTS
        .partition_point(|&v| v <= t)
        .clamp(2, ACCENTS.len() - 2);
    let [a, b, c, d] = [i - 2, i - 1, i, i + 1].map(|j| ACCENTS[j]);
    let u = (t - b) / (c - b);
    let m = 2. * (c - b) / (c - a);
    let n = 2. * (c - b) / (d - b);
    let phase = u + u * (1. - u) * ((1. - u) * (m - 1.) + u * (1. - n));
    (TAU * phase).cos()
}

#[derive(Clone, Copy)]
struct Gesture {
    wrist: Vec3,
    pole: Vec3,
    palm: Vec3,
    turn: f64,
    rise: f64,
}

impl Gesture {
    fn blend(self, other: Self, weight: f64) -> Self {
        let mix = |a: f64, b: f64| a + (b - a) * weight;
        let lerp = |a: Vec3, b: Vec3| from_fn(|i| mix(a[i], b[i]));
        Self {
            wrist: lerp(self.wrist, other.wrist),
            pole: lerp(self.pole, other.pole),
            palm: lerp(self.palm, other.palm),
            turn: mix(self.turn, other.turn),
            rise: mix(self.rise, other.rise),
        }
    }
}

// All wrist and elbow targets are in thorax space, in millimetres. Keep
// both hands out in front on the return so they clear the dress on the way up.
fn gesture(t: f64, s: f64, peace: f64, sway: f64, waist: Gesture) -> Gesture {
    let bob = hold(t, 0.03, 0.28, 0.44, 0.72);
    let flick = (TAU * (t - 0.84)).sin();
    let cheek = Gesture {
        wrist: [s * (108. - 5. * bob), 181. + 16. * bob, 123.],
        pole: [s * 0.24, -1., 0.12],
        palm: [-1.57, -s * 1.14, s * 0.085],
        turn: 0.31,
        rise: 0.13,
    };
    let v = Gesture {
        wrist: [
            s * (125. + 9. * flick) - 15.,
            191. + s * 15. - 8. * flick,
            185. + 14. * flick,
        ],
        pole: [0.20 * s, -1., -0.1],
        palm: [-1.37, -s * 0.17, -s * (0.47 + 0.08 * flick) + 0.09],
        turn: 0.28,
        rise: 0.08,
    };
    let open = Gesture {
        wrist: [s * 319., 51., 191.],
        pole: [s * 0.19, -1., -0.3],
        palm: [-1.11, -s * 0.57, -s * 0.56],
        turn: 0.23,
        rise: 0.04,
    };
    let low = Gesture {
        wrist: [s * 388., -167. + s * 20., 70.],
        pole: [s * 0.52, -0.67, -1.],
        palm: [0.38, s * 0.93, -s * 0.22],
        turn: 0.03,
        rise: -0.07,
    };
    let accent = s * sway;
    let outside = Gesture {
        wrist: [
            s * (325. - 109. * accent),
            -111. + 32. * accent,
            124. + 24. * accent,
        ],
        pole: [s * 0.15, -1., -0.57],
        palm: [-0.71 - 0.26 * accent, s * 0.32, -s * (0.72 - 0.42 * accent)],
        turn: 0.09 + 0.065 * accent,
        rise: -0.01 + 0.04 * accent,
    };
    let offset = 0.067 * s;
    cheek
        .blend(v, peace)
        .blend(open, ease(t, 1.56, 1.91))
        .blend(low, ease(t, 1.76, 2.26))
        .blend(waist, ease(t - offset, 2.41, 2.99))
        .blend(outside, hold(t, 5.36, 5.92, 10.95, 11.39))
        .blend(open, ease(t, 13.12, 13.64))
        .blend(cheek, ease(t, 13.48, 14.))
}

// Follow the waist in the moving rib frame. The two sections of the lower
// spine share the twist. Approximate the arc of each contact with its lever
// arm in mm. The final asymmetric pose lifts one fist above the other.
fn waist(s: f64, yaw: f64, bank: f64, finish: f64) -> Gesture {
    Gesture {
        wrist: [
            s * 199. + 92. * bank,
            -122. + s * (96. * bank - 21. * finish),
            -13. - s * 112. * yaw + 22. * bank + 5. * finish,
        ],
        pole: [s, 0.11, -0.3],
        palm: [0.45, -s * 1.01 + 0.54 * yaw, s * 0.20 + 0.45 * bank],
        turn: -0.04,
        rise: 0.01,
    }
}

fn sample(t: f64) -> DanceFrame {
    let spin = turn(t);
    let intro = 1. - hold(t, 1.48, 2.82, 13.05, 14.);
    let peace = hold(t, 0.53, 0.92, 1.39, 1.73);
    let open = hold(t, 1.66, 2.16, 2.49, 2.98);
    let reach = hold(t, 0.02, 0.32, 0.49, 0.81);
    let opening = 1. - hold(t, 0., 0.56, 13.43, 14.);
    let pivot = hold(t, 2.29, 2.77, 4.26, 4.75);
    let trail = hold(t, 2.75, 3.17, 3.87, 4.26);
    let dancing = hold(t, 3.83, 4.35, 13.02, 13.6);
    let quick =
        hold(t, 4.85, 5.19, 5.46, 5.92) + hold(t, 6.95, 7.52, 9.11, 9.63) + ease(t, 10.85, 11.37);
    let finish = hold(t, 11.02, 11.51, 12.05, 12.61);
    let tilt = hold(t, 12.11, 12.83, 13.23, 13.94);
    let sway = |delay| dancing * (1. - 0.43 * quick) * beat(t - delay);
    let accent = sway(0.);
    let shoulder = sway(0.062);
    let pulse = dancing * (1. - 0.6 * quick) * beat(t + 0.1);
    let free = hold(t, 5.15, 5.83, 10.82, 11.42);
    let twist = accent * (0.095 + 0.125 * free) - 0.12 * open + 0.07 * peace - 0.08 * opening;
    let yaw = spin + twist;
    let roll = (0.053 + 0.032 * free) * shoulder + 0.136 * peace + 0.03 * open
        - 0.022 * tilt
        - 0.077 * opening;
    let pitch = 0.022 + 0.151 * intro + 0.054 * reach - 0.038 * shoulder;
    let torso = [
        0.052 * spin.sin() + 0.030 * accent + 0.012 * peace,
        -0.03 - 0.078 * intro - 0.021 * reach + 0.018 * trail + 0.017 * pulse + 0.014 * finish,
        0.052 * (spin.cos() - 1.) + 0.061 * intro + 0.025 * reach + 0.012 * shoulder,
        pitch,
        yaw,
        roll,
    ];
    let hips = [
        -0.038 * shoulder + 0.1 * open,
        -(0.139 + 0.079 * free) * accent - 0.058 * peace,
    ];
    let gestures = [1., -1.].map(|s| {
        let rest = waist(s, hips[0] - twist, hips[1] - roll, finish);
        gesture(t, s, peace, sway(0.026), rest)
    });
    let arms = from_fn(|i| {
        let g = gestures[i];
        Reach::aim(i, g.turn, g.rise, g.wrist, g.pole)
    });
    let [left, right] = arms.map(|arm| {
        (arm.elbow[2] - arm.shoulder[2])
            .atan2(arm.shoulder[1] - arm.elbow[1])
            .to_degrees()
    });
    DanceFrame {
        rig: RigFrame {
            torso,
            swing: arm_swing(left, right),
            ..RigFrame::default()
        },
        spin,
        head: [
            0.016 + 0.056 * reach - 0.062 * peace + 0.03 * pulse,
            turn(t + 0.074) - 0.041 * shoulder + 0.09 * open,
            0.105 * peace + 0.026 * shoulder + 0.11 * finish - 0.168 * tilt - 0.105 * opening,
        ],
        hips,
        arms,
        palms: gestures.map(|g| g.palm),
        peace,
        curl: 0.98 - 0.84 * open - 0.19 * hold(t, 5.38, 5.94, 10.85, 11.34),
        pivot,
        trail,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Clip, Preset,
        elastic::{dot, sub},
    };

    fn distance(a: Vec3, b: Vec3) -> f64 {
        let d = sub(a, b);
        dot(d, d).sqrt()
    }

    #[test]
    fn dance_hits_the_hand_cues_turn_and_counter_sway_in_order() {
        let at = |seconds: f64| dance_frame((seconds * 120.).round() as usize).unwrap();
        let start = at(0.);
        assert!(start.curl > 0.9 && start.peace == 0.);
        assert!(start.arms.iter().all(|a| a.wrist[1] > a.shoulder[1]));
        assert_eq!(at(1.).peace, 1.);
        assert!(at(1.).head[2] > 0.);
        let open = at(2.3);
        assert!(open.curl < 0.2 && open.peace == 0.);
        assert!(
            open.arms
                .iter()
                .all(|a| a.wrist[0].abs() > 350. && a.wrist[1] < 0.)
        );
        let back = at(3.5);
        assert!((back.spin + TAU / 2.).abs() < 1e-9);
        assert_eq!((back.pivot, back.trail), (1., 1.));
        assert!(
            back.arms
                .iter()
                .all(|a| a.elbow[0].abs() > a.wrist[0].abs())
        );
        assert!((at(4.3).spin + TAU).abs() < 1e-9);
        for t in [6.20, 7.10, 7.67, 8.22, 8.72, 9.19, 9.99, 10.89] {
            let high = at(t);
            assert!(high.hips[1] < -0.1 && high.rig.torso[5] > 0.);
            assert!(high.arms[0].wrist[1] > high.arms[1].wrist[1]);
        }
        let low = at(6.64);
        assert!(low.hips[1] > 0.1 && low.arms[1].wrist[1] > low.arms[0].wrist[1]);
        assert!(at(11.95).head[2] > 0.08 && at(12.94).head[2] < -0.12);
    }

    #[test]
    fn dance_keeps_the_solved_arm_lengths_and_a_continuous_loop_at_120_hz() {
        let clip = Clip::new(Preset::Dance);
        assert_eq!(clip.samples.len(), DANCE_FRAMES);
        assert_eq!(clip.dt, 1. / 120.);
        assert!(dance_frame(DANCE_FRAMES).is_none());
        for (i, (drive, swing)) in clip.samples.iter().enumerate() {
            let a = dance_frame(i).unwrap();
            let b = dance_frame((i + 1) % DANCE_FRAMES).unwrap();
            assert_eq!(*swing, a.rig.swing);
            assert!(drive[..3].iter().all(|v| v.abs() < 16.));
            assert!(drive[3..6].iter().all(|v| v.abs() < 6.));
            assert!(drive[6..].iter().all(|v| v.abs() < 40.));
            let delta = b.spin - a.spin;
            let step = delta.sin().atan2(delta.cos());
            assert!((-0.05..=1e-10).contains(&step));
            assert!((a.head[1] - b.head[1]).cos() > 0.998);
            let arms = clip.arms(i, 0.).unwrap();
            for (side, arm) in arms.iter().enumerate() {
                let next = b.arms[side];
                assert_eq!(arm.wrist, a.arms[side].wrist);
                assert!(distance(arm.wrist, next.wrist) < 16.);
                assert!(distance(arm.elbow, next.elbow) < 16.);
                let bind = &dance_frame(0).unwrap().arms[side];
                assert!(
                    (distance(arm.shoulder, arm.elbow) - distance(bind.shoulder, bind.elbow)).abs()
                        < 1e-6
                );
                assert!(
                    (distance(arm.elbow, arm.wrist) - distance(bind.elbow, bind.wrist)).abs()
                        < 1e-6
                );
            }
        }
    }
}

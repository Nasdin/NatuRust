//! Small, allocation-free per-frame interface to the same native Rust solver.
//! The motion lab supplies a synthetic adult mannequin. The host reads
//! motion arrays and writes only to the dedicated film upload buffer.
mod film;
use naturust::{
    AT_REST, CONDITIONS, Config, Drive, Frame, Side, SwayModel, arm_swing, drive_from_poses,
};
use std::{cell::RefCell, f64::consts::TAU, ptr};

struct Pair {
    models: [SwayModel; 2],
    moved: [Frame; 2],
}

impl Pair {
    fn step(&mut self, dt: f64, drive: Drive, arm: f64) -> bool {
        for (model, output) in self.models.iter_mut().zip(&mut self.moved) {
            match model.step(dt, drive, arm) {
                Ok(frame) => *output = frame,
                Err(_) => {
                    // Keep both sides synchronized in case of an invalid input.
                    self.reset();
                    return false;
                }
            }
        }
        true
    }

    fn reset(&mut self) {
        for model in &mut self.models {
            model.reset();
        }
        self.moved = [Frame::default(); 2];
    }
}

struct Clip {
    samples: Vec<(Drive, f64)>,
    dt: f64,
}

// Synthetic gestures for a five-second fashion shot. Pivot around the hips,
// 38 cm below the thorax. Positive pitch brings the shoulders forward.
fn gesture_pose(turn: bool, frame: usize) -> [f64; 6] {
    let t = frame as f64 / 120.0;
    let ease = |start: f64, end: f64| {
        let x = ((t - start) / (end - start)).clamp(0., 1.);
        x * x * x * (10. + x * (6. * x - 15.))
    };
    let weight = ease(0.25, 1.8) - ease(3.2, 4.95);
    let bend = ease(0.6, 1.65) - ease(2.65, 3.9);
    let pitch = if turn { 0.07 * bend } else { 0.37 * bend };
    let yaw = if turn { 0.61 * weight } else { -0.10 * weight };
    let roll = if turn { -0.08 * bend } else { 0.05 * weight };
    let reach = 0.38 * pitch.sin();
    let x = reach * yaw.sin() + if turn { 0.037 } else { 0.013 } * weight;
    let y = 0.38 * (pitch.cos() - 1.0) - 0.011 * weight + 0.003 * (TAU * t * 0.4).sin();
    [x, y, reach * yaw.cos(), pitch, yaw, roll]
}

impl Clip {
    fn from_csv(text: &str, dt: f64) -> Self {
        // These two fixed numeric files are checked by the validation examples.
        let samples = text
            .lines()
            .skip(1)
            .map(|row| {
                let mut fields = row.split(',').skip(1).map(|s| s.parse::<f64>().unwrap());
                let drive = std::array::from_fn(|_| fields.next().unwrap());
                (drive, fields.next().unwrap())
            })
            .collect();
        Self { samples, dt }
    }

    fn bounce() -> Self {
        // The native bounce example, sampled at 120 Hz.
        let phase = |i: usize| TAU * i as f64 / 48.0;
        let positions: Vec<_> = (0..48)
            .map(|i| [0., 1.19 + 0.04 * phase(i).cos(), 0.])
            .collect();
        let rotations: Vec<_> = (0..48)
            .map(|i| {
                let (s, c) = (0.10 * phase(i).sin()).sin_cos();
                [[c, 0., s], [0., 1., 0.], [-s, 0., c]]
            })
            .collect();
        let drives = drive_from_poses(&positions, &rotations, 120.0, true).unwrap();
        let samples = drives
            .into_iter()
            .enumerate()
            .map(|(i, d)| {
                let angle = 20.0 * phase(i).sin();
                (d, arm_swing(angle, -angle))
            })
            .collect();
        Self {
            samples,
            dt: 1.0 / 120.0,
        }
    }

    fn dance() -> Self {
        let mut clip = Self::from_csv(include_str!("../../validation/dance.csv"), 0.74 / 123.0);
        // The source ends mid-motion. Ease back to rest before replaying it.
        let &(d, arm) = clip.samples.last().unwrap();
        for i in 1..=40 {
            let t = i as f64 / 40.0;
            let q = t * t * (3.0 - 2.0 * t);
            let drive = std::array::from_fn(|j| d[j] + q * (AT_REST[j] - d[j]));
            clip.samples.push((drive, arm * (1.0 - q)));
        }
        clip
    }

    fn gesture(turn: bool) -> Self {
        let mut positions = Vec::with_capacity(600);
        let mut rotations = Vec::with_capacity(600);
        for frame in 0..600 {
            let [x, y, z, pitch, yaw, roll] = gesture_pose(turn, frame);
            positions.push([x, y, z]);
            let (a, b) = pitch.sin_cos();
            let (c, d) = yaw.sin_cos();
            let (e, f) = roll.sin_cos();
            // In the same YXZ order as the rendered reference rig.
            rotations.push([
                [d * f + c * a * e, c * a * f - d * e, c * b],
                [b * e, b * f, -a],
                [d * a * e - c * f, d * a * f + c * e, d * b],
            ]);
        }
        let drives = drive_from_poses(&positions, &rotations, 120., true).unwrap();
        Self {
            samples: drives.into_iter().map(|d| (d, 0.)).collect(),
            dt: 1. / 120.,
        }
    }
}

thread_local! {
    static PAIR: RefCell<Option<Pair>> = const { RefCell::new(None) };
    static CLIPS: [Clip;6] = [
        Clip::from_csv(include_str!("../../validation/run_unseen.csv"),(2.0/3.0)/111.0),
        Clip::bounce(),
        Clip::dance(),
        Clip { samples: vec![(AT_REST,0.0)], dt:1.0/120.0 },
        Clip::gesture(false),
        Clip::gesture(true),
    ];
}

/// Exact source pose of a synthetic gesture, in metres and radians.
#[unsafe(no_mangle)]
pub extern "C" fn pose(clip: usize, index: usize, axis: usize) -> f64 {
    if !matches!(clip, 4 | 5) || index >= 600 || axis >= 6 {
        return f64::NAN;
    }
    gesture_pose(clip == 5, index)[axis]
}

// Each exported symbol is unique in this cdylib. No foreign pointers are
// accepted. All pointers returned below refer to stable thread-local arrays.
#[unsafe(no_mangle)]
pub extern "C" fn configure(
    volume: f64,
    condition: usize,
    softness: f64,
    damping: f64,
    adult: u32,
) -> bool {
    let Some(&label) = CONDITIONS.get(condition) else {
        return false;
    };
    let make = |side| {
        SwayModel::new(
            volume,
            label,
            Config {
                adult: adult == 1,
                side,
                softness,
                damping,
            },
        )
    };
    let (Ok(left), Ok(right)) = (make(Side::Left), make(Side::Right)) else {
        return false;
    };
    PAIR.set(Some(Pair {
        models: [left, right],
        moved: [Frame::default(); 2],
    }));
    true
}

#[unsafe(no_mangle)]
pub extern "C" fn tune(softness: f64, damping: f64) -> bool {
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut().is_some_and(|p| {
            p.models
                .iter_mut()
                .all(|m| m.tune(softness, damping).is_ok())
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn reset() {
    PAIR.with_borrow_mut(|pair| {
        if let Some(p) = pair {
            p.reset();
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn frame(side: usize, rest: u32) -> *const f64 {
    PAIR.with_borrow(|pair| {
        let Some(p) = pair else { return ptr::null() };
        let Some(model) = p.models.get(side) else {
            return ptr::null();
        };
        let points = match rest {
            0 => &p.moved[side],
            1 => model.rest(),
            _ => return ptr::null(),
        };
        points.as_slice().as_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn interval(clip: usize) -> f64 {
    CLIPS.with(|clips| clips.get(clip).map_or(0.0, |c| c.dt))
}

#[unsafe(no_mangle)]
pub extern "C" fn play(clip: usize, index: usize) -> bool {
    CLIPS.with(|clips| {
        let Some(c) = clips.get(clip) else {
            return false;
        };
        let (drive, arm) = c.samples[index % c.samples.len()];
        PAIR.with_borrow_mut(|pair| pair.as_mut().is_some_and(|p| p.step(c.dt, drive, arm)))
    })
}

/// Custom nine-component input. Scalar arguments avoid shared mutable buffers.
#[unsafe(no_mangle)]
pub extern "C" fn step(
    dt: f64,
    fx: f64,
    fy: f64,
    fz: f64,
    wx: f64,
    wy: f64,
    wz: f64,
    ax: f64,
    ay: f64,
    az: f64,
    arm: f64,
) -> bool {
    let drive = [fx, fy, fz, wx, wy, wz, ax, ay, az];
    PAIR.with_borrow_mut(|pair| pair.as_mut().is_some_and(|p| p.step(dt, drive, arm)))
}

/// Sample metadata for reconstructing a looping torso path for the film rig.
#[unsafe(no_mangle)]
pub extern "C" fn clip_len(clip: usize) -> usize {
    CLIPS.with(|clips| clips.get(clip).map_or(0, |clip| clip.samples.len()))
}

#[unsafe(no_mangle)]
pub extern "C" fn channel(clip: usize, index: usize, axis: usize) -> f64 {
    CLIPS.with(|clips| {
        let Some((drive, arm)) = clips.get(clip).and_then(|c| c.samples.get(index)) else {
            return f64::NAN;
        };
        if axis == 9 {
            *arm
        } else {
            drive.get(axis).copied().unwrap_or(f64::NAN)
        }
    })
}

//! Small, allocation-free per-frame interface to the same native Rust solver.
//! The motion lab supplies a synthetic adult mannequin. The host reads
//! motion arrays and writes only to the dedicated film upload buffer.
mod film;
use naturust::{CONDITIONS, Config, Drive, Frame, Side, SwayModel};
use naturust_film::{Clip, Preset, gesture_pose};
use std::{cell::RefCell, ptr};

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

thread_local! {
    static PAIR: RefCell<Option<Pair>> = const { RefCell::new(None) };
    static CLIPS: [Clip; 6] = Preset::ALL.map(Clip::new);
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

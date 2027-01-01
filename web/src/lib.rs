//! Rust/WASM entry points for the browser rig. The host may write to
//! film upload, motion and refinement scratch buffers. All remaining
//! views are read-only and valid until reconfiguration or memory growth.
mod body;
mod film;
mod interaction;
mod neckline;
mod panel;
mod refine;
use naturust::{CONDITIONS, Config, Drive, Frame, Side};
use naturust_film::{AvatarModel, Clip, Preset, Reach, Tissue, WipeFrame, rig_frame};
use std::{cell::RefCell, ptr};

struct Pair {
    models: [AvatarModel; 2],
    moved: [Frame; 2],
    interaction: interaction::Interaction,
    body: body::Response,
    tissue: Tissue,
    reach: Option<[Reach; 2]>,
    neckline: Option<Box<neckline::Neckline>>,
}

impl Pair {
    fn set_reach(&mut self, reach: Option<[Reach; 2]>) {
        if self.reach.is_some() && reach.is_none() {
            self.tissue = Tissue::default();
        }
        self.reach = reach;
    }

    fn step(&mut self, dt: f64, mut drive: Drive, arm: f64, hold: [f64; 2]) -> bool {
        if !(0.0..=60.0).contains(&dt) || dt == 0. {
            return false;
        }
        let live_load = self.interaction.drive(dt, &mut drive, hold);
        self.body.live(live_load, dt);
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
        if let Some(reach) = &self.reach {
            self.tissue
                .apply(dt, drive, reach, &self.models, &mut self.moved);
        }
        self.interaction
            .displace(dt, &self.models, &mut self.moved, self.tissue.plane());
        if let Some(rim) = &mut self.neckline {
            rim.advance(dt, drive, &self.moved);
        }
        true
    }

    fn reset(&mut self) {
        for model in &mut self.models {
            model.reset();
        }
        self.moved = [Frame::default(); 2];
        self.interaction.reset();
        self.body = body::Response::default();
        self.tissue = Tissue::default();
        self.reach = None;
        if let Some(rim) = &mut self.neckline {
            rim.reset();
        }
    }
}

thread_local! {
    static PAIR: RefCell<Option<Pair>> = const { RefCell::new(None) };
    static CLIPS: [Clip; Preset::ALL.len()] = Preset::ALL.map(Clip::new);
}

/// Exact source pose of a synthetic gesture, in metres and radians.
#[unsafe(no_mangle)]
pub extern "C" fn pose(clip: usize, index: usize, axis: usize) -> f64 {
    let Some(key) = Preset::ALL.get(clip).and_then(|&p| rig_frame(p, index)) else {
        return f64::NAN;
    };
    match axis {
        0..=5 => key.torso[axis],
        6 => key.lift,
        7 => key.squat,
        _ => f64::NAN,
    }
}

/// Shoulder, elbow and wrist coordinates in world metres.
#[unsafe(no_mangle)]
pub extern "C" fn wipe_joint(index: usize, arm: usize, joint: usize, axis: usize) -> f64 {
    if index >= 600 || arm >= 2 || joint >= 3 || axis >= 3 {
        return f64::NAN;
    }
    WipeFrame::at(index).arms[arm][joint][axis]
}

/// Wrist positions, head angles and facial controls of the satin study.
#[unsafe(no_mangle)]
pub extern "C" fn sweep_pose(index: usize, axis: usize) -> f64 {
    if index >= naturust_film::SWEEP_FRAMES {
        return f64::NAN;
    }
    match axis {
        0..=5 => naturust_film::sweep(index).arms[axis / 3][2][axis % 3],
        6..=8 => naturust_film::sweep_head(index)[axis - 6],
        9..=11 => naturust_film::sweep_expression(index)[axis - 9],
        12..=21 => {
            let arm = CLIPS.with(|clips| {
                clips[Preset::Satin as usize]
                    .reach(index)
                    .expect("valid satin frame")[(axis - 12) / 5]
            });
            match (axis - 12) % 5 {
                0 => arm.turn,
                1 => arm.rise,
                k => arm.elbow[k - 2],
            }
        }
        _ => f64::NAN,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn table_height() -> f64 {
    naturust_film::TABLE_HEIGHT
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
        AvatarModel::new(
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
        interaction: interaction::Interaction::default(),
        body: body::Response::default(),
        tissue: Tissue::default(),
        reach: None,
        neckline: None,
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
        PAIR.with_borrow_mut(|pair| {
            pair.as_mut().is_some_and(|p| {
                p.set_reach(c.reach(index % c.samples.len()));
                p.step(c.dt, drive, arm, [0.; 2])
            })
        })
    })
}

/// Contact offset in metres, also used when playing back a recorded take.
#[unsafe(no_mangle)]
pub extern "C" fn contact_offset() -> f64 {
    PAIR.with_borrow(|pair| pair.as_ref().map_or(0., |p| p.tissue.plane()))
}

/// While a clip is paused, let touch and fabric settle under local gravity
/// at the frozen pose. No translation or angular acceleration is replayed.
#[unsafe(no_mangle)]
pub extern "C" fn hold(dt: f64, pitch: f64, roll: f64, arm: f64) -> bool {
    if ![pitch, roll, arm].into_iter().all(f64::is_finite) {
        return false;
    }
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut()
            .is_some_and(|p| p.step(dt, naturust::AT_REST, arm, [pitch, roll]))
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
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut().is_some_and(|p| {
            p.set_reach(None);
            p.step(dt, drive, arm, [0.; 2])
        })
    })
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

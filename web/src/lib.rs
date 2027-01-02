//! Rust/WASM entry points for the browser rig. The host may write to
//! hand fit, photo visibility, motion, outline and refinement buffers. Remaining
//! views are read-only and valid until reconfiguration, checkpoint restore or memory growth.
mod body;
mod expression;
mod fabric;
mod fingers;
mod glass;
mod interaction;
mod neckline;
mod outline;
mod panel;
mod photo;
mod refine;
mod sleeve;
use naturust::{CONDITIONS, Config, Drive, Frame, Side};
use naturust_film::{AvatarModel, Clip, Preset, Reach, Tissue, WipeFrame, rig_frame};
use std::{cell::RefCell, ptr};

#[derive(Clone)]
struct Pair {
    models: [AvatarModel; 2],
    moved: [Frame; 2],
    interaction: interaction::Interaction,
    glass: glass::Glass,
    body: body::Response,
    tissue: Tissue,
    cue: Option<(usize, usize)>,
    spread: f64,
    follow: bool,
    neckline: Option<Box<neckline::Neckline>>,
}

impl Pair {
    fn arm_track(&self) -> Option<(usize, usize, f64)> {
        self.cue
            .filter(|_| self.follow)
            .map(|(clip, index)| (clip, index, self.spread))
    }

    fn arms(&self, clip: &Clip, index: usize) -> Option<[Reach; 2]> {
        if index >= clip.samples.len() {
            return None;
        }
        if self.follow {
            clip.arms(index, self.spread)
        } else {
            Some(Reach::spread(self.spread, 0.))
        }
    }

    fn step(
        &mut self,
        dt: f64,
        mut drive: Drive,
        arm: f64,
        hold: [f64; 2],
        reach: Option<[Reach; 2]>,
        clip: Option<&Clip>,
    ) -> bool {
        if !(0.0..=60.0).contains(&dt) || dt == 0. {
            return false;
        }
        let source = drive;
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
        self.glass.advance(dt);
        if let Some(mut reach) = reach {
            self.glass
                .make_room(&mut reach, dt, &self.models, &self.moved, self.arm_track());
            let secondary = clip.map_or(drive, |clip| clip.tissue_drive(source, drive));
            self.tissue
                .apply(dt, secondary, &reach, &self.models, &mut self.moved);
        }
        self.interaction
            .displace(dt, &self.models, &mut self.moved, self.tissue.plane());
        self.glass
            .step(dt, &self.models, &mut self.moved, self.tissue.plane());
        if let Some(rim) = &mut self.neckline {
            rim.advance(dt, drive, &self.moved);
            if reach.is_some() && rim.feedback {
                self.tissue
                    .apply_fabric_impulse(dt, rim.panel.load, self.models[0].volume_ml());
            }
        }
        true
    }

    fn reset(&mut self) {
        for model in &mut self.models {
            model.reset();
        }
        self.moved = [Frame::default(); 2];
        self.interaction.reset();
        self.glass = glass::Glass::default();
        self.body = body::Response::default();
        self.tissue = Tissue::default();
        self.cue = None;
        if let Some(rim) = &mut self.neckline {
            rim.reset();
        }
    }
}

thread_local! {
    static PAIR: RefCell<Option<Pair>> = const { RefCell::new(None) };
    static CHECKPOINTS: RefCell<Vec<Pair>> = const { RefCell::new(Vec::new()) };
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

/// Dance has free hands in thorax space (mm), unlike the world-space
/// table contacts. The same sampled arms drive collision and skinning.
#[unsafe(no_mangle)]
pub extern "C" fn dance_pose(index: usize, axis: usize) -> f64 {
    let Some(pose) = naturust_film::dance_frame(index) else {
        return f64::NAN;
    };
    match axis {
        0 => pose.spin,
        1..=3 => pose.head[axis - 1],
        4..=5 => pose.hips[axis - 4],
        6 => pose.pivot,
        7 => pose.trail,
        8..=29 => {
            let side = (axis - 8) / 11;
            let arm = pose.arms[side];
            match (axis - 8) % 11 {
                0 => arm.turn,
                1 => arm.rise,
                k @ 2..=4 => arm.elbow[k - 2],
                k @ 5..=7 => arm.wrist[k - 5],
                k => pose.palms[side][k - 8],
            }
        }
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

/// World targets followed by the local-space shoulder and elbow solve.
/// Always read the base solve here. The live pane correction is applied
/// separately to both arms, including when replaying a recorded pose.
#[unsafe(no_mangle)]
pub extern "C" fn table_pose(clip: usize, index: usize, axis: usize) -> f64 {
    let Some(&preset @ (Preset::Satin | Preset::Wipe | Preset::Counter)) = Preset::ALL.get(clip)
    else {
        return f64::NAN;
    };
    if (12..=21).contains(&axis) {
        return CLIPS.with(|clips| {
            let Some(arms) = clips[clip].reach(index) else {
                return f64::NAN;
            };
            let arm = arms[(axis - 12) / 5];
            match (axis - 12) % 5 {
                0 => arm.turn,
                1 => arm.rise,
                k => arm.elbow[k - 2],
            }
        });
    }
    let Some(pose) = preset.table_frame(index) else {
        return f64::NAN;
    };
    match axis {
        0..=5 => pose.arms[axis / 3][2][axis % 3],
        6..=8 if preset == Preset::Counter => naturust_film::counter_head(index)[axis - 6],
        6..=8 if preset == Preset::Wipe => {
            let [_, _, _, pitch, yaw, roll] = pose.torso;
            let [p, y, r] = naturust_film::sweep_head(0);
            let [_, _, _, start, turn, tilt] = naturust_film::sweep(0).torso;
            [
                p + 0.5 * (pitch - start),
                y + 0.65 * (yaw - turn),
                r + 0.5 * (roll - tilt),
            ][axis - 6]
        }
        6..=8 => naturust_film::sweep_head(index)[axis - 6],
        9..=11 => expression::face_cue(clip, index as f64 / 120., axis - 9),
        _ => f64::NAN,
    }
}

/// Preserve the original Satin sampling API for standalone WASM users.
#[unsafe(no_mangle)]
pub extern "C" fn sweep_pose(index: usize, axis: usize) -> f64 {
    table_pose(Preset::Satin as usize, index, axis)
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
    photo::photo_clear();
    CHECKPOINTS.with_borrow_mut(Vec::clear);
    PAIR.set(Some(Pair {
        models: [left, right],
        moved: [Frame::default(); 2],
        interaction: interaction::Interaction::default(),
        glass: glass::Glass::default(),
        body: body::Response::default(),
        tissue: Tissue::default(),
        cue: None,
        spread: 24.,
        follow: true,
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

/// At most 64 checkpoints for one clip and fit. An append-only index
/// gives the host an inexpensive way to discard a previous clip at slot
/// zero. The browser saves only deterministic playback, never gestures.
#[unsafe(no_mangle)]
pub extern "C" fn save_checkpoint(slot: usize) -> bool {
    CHECKPOINTS.with_borrow_mut(|cache| {
        if slot >= 64 || slot > cache.len() {
            return false;
        }
        PAIR.with_borrow(|active| {
            let Some(pair) = active else {
                return false;
            };
            cache.truncate(slot);
            cache.push(pair.clone());
            true
        })
    })
}

/// Resume all integrators, including velocities, arm loads and cloth.
#[unsafe(no_mangle)]
pub extern "C" fn restore_checkpoint(slot: usize) -> bool {
    CHECKPOINTS.with_borrow(|cache| {
        let Some(pair) = cache.get(slot) else {
            return false;
        };
        PAIR.set(Some(pair.clone()));
        true
    })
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
        let i = index % c.samples.len();
        let (drive, arm) = c.samples[i];
        PAIR.with_borrow_mut(|pair| {
            pair.as_mut().is_some_and(|p| {
                p.cue = Some((clip, i));
                p.step(c.dt, drive, arm, [0.; 2], p.arms(c, i), Some(c))
            })
        })
    })
}

/// Match the displayed skeleton when the host overrides its arm spread
/// or holds it in the bind pose. The drive itself remains sample-accurate.
#[unsafe(no_mangle)]
pub extern "C" fn arm_pose(spread: f64, follow: bool) -> bool {
    if !(6.0..=145.).contains(&spread) {
        return false;
    }
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut().is_some_and(|p| {
            // A paused limb edit has no playback ticks of its own. Allow
            // contact to settle at the new pose without advancing the clip.
            if p.cue.is_some() && (p.spread != spread || p.follow != follow) {
                p.interaction.wake();
            }
            p.spread = spread;
            p.follow = follow;
            true
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn warmup(clip: usize) -> usize {
    CLIPS.with(|clips| clips.get(clip).map_or(0, Clip::warmup))
}

/// Read one joint of the active contact rig, in thorax millimetres. The
/// caller can check its retargeted skeleton without advancing the simulation.
#[unsafe(no_mangle)]
pub extern "C" fn arm_joint(
    clip: usize,
    index: usize,
    side: usize,
    joint: usize,
    axis: usize,
) -> f64 {
    if side >= 2 || joint >= 3 || axis >= 3 {
        return f64::NAN;
    }
    let reach = CLIPS.with(|clips| {
        let c = clips.get(clip)?;
        PAIR.with_borrow(|pair| {
            let pair = pair.as_ref()?;
            let arms = pair.arms(c, index)?;
            Some(pair.glass.arm(side, arms[side]))
        })
    });
    let Some(r) = reach else {
        return f64::NAN;
    };
    [r.shoulder, r.elbow, r.wrist][joint][axis]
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
        pair.as_mut().is_some_and(|p| {
            let reach = match p.cue {
                Some((clip, i)) => CLIPS.with(|clips| p.arms(&clips[clip], i)),
                None => Some(Reach::spread(p.spread, arm)),
            };
            p.step(dt, naturust::AT_REST, arm, [pitch, roll], reach, None)
        })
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
            // A held manual pose can have contact without a clip cue.
            p.cue = None;
            p.tissue = Tissue::default();
            p.step(dt, drive, arm, [0.; 2], None, None)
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

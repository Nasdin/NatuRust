//! Optional Motion Lab controls. Body acceleration enters the original solver.
//! Local contact is a separate, bounded animation layer on the 38 readouts.
//! It never changes the fitted parameters or the core, film or guide APIs.
use super::{PAIR, Pair};
use naturust::{Drive, Frame, GRAVITY, Vec3};
use naturust_film::AvatarModel;
use std::f64::consts::PI;

const IDLE_AFTER: f64 = 2.5;
// Pointer down and up can arrive before the next animation frame. Hold a
// short tap for a few solver steps, measured in simulation time. A longer
// press releases immediately, even when a drag ended on the same frame.
const MIN_PRESS: f64 = 0.07;

#[derive(Default, Clone, Copy)]
pub(super) struct Spring {
    pub(super) position: Vec3,
    pub(super) velocity: Vec3,
}

impl Spring {
    pub(super) fn advance(&mut self, target: Vec3, dt: f64, rate: f64, drag: f64) -> Vec3 {
        let previous = self.velocity;
        // Semi-implicit Euler. Substep the lower-rate clips and long custom
        // time steps, so a dropped display frame cannot destabilize a grip.
        let steps = (dt * 240.).ceil() as usize;
        let h = dt / steps as f64;
        for _ in 0..steps {
            for (axis, goal) in target.into_iter().enumerate() {
                let acceleration = rate * rate * (goal - self.position[axis])
                    - 2. * drag * rate * self.velocity[axis];
                self.velocity[axis] += h * acceleration;
                self.position[axis] += h * self.velocity[axis];
            }
        }
        std::array::from_fn(|i| (self.velocity[i] - previous[i]) / dt)
    }
}

#[derive(Clone, Copy)]
struct Grip {
    point: usize,
    displacement: Vec3,
    age: f64,
    released: bool,
}

#[derive(Default, Clone)]
pub(super) struct Interaction {
    body: Spring,
    target: Option<Vec3>,
    grips: [Option<Grip>; 2],
    offsets: [[Spring; 19]; 2],
    shake: f64,
    squeeze: f64,
    awake: f64,
    pitch: f64,
    roll: f64,
    weightless: bool,
}

// Change in gravity relative to a body standing upright, in the YXZ frame.
fn gravity_change(pitch: f64, roll: f64) -> Vec3 {
    [
        -GRAVITY * pitch.cos() * roll.sin(),
        GRAVITY * (1. - pitch.cos() * roll.cos()),
        GRAVITY * pitch.sin(),
    ]
}
impl Interaction {
    pub(super) fn wake(&mut self) {
        self.awake = IDLE_AFTER;
    }

    pub(super) fn reset(&mut self) {
        *self = Self {
            pitch: self.pitch,
            roll: self.roll,
            weightless: self.weightless,
            ..Self::default()
        };
    }

    pub(super) fn drive(&mut self, dt: f64, drive: &mut Drive, hold: [f64; 2]) -> Vec3 {
        let pose = if self.weightless {
            [0., GRAVITY, 0.]
        } else {
            gravity_change(self.pitch + hold[0], self.roll + hold[1])
        };
        // The cached bone paths already contain the orientation of a
        // held frame. Apply just the user's change to those patches.
        let frozen = gravity_change(hold[0], hold[1]);
        let mut load = [0.; 3];
        for k in 0..3 {
            drive[k] += pose[k];
            load[k] = pose[k] - frozen[k];
        }
        if self.awake <= 0. {
            return load;
        }
        if self.target.is_some()
            || self.grips.iter().any(Option::is_some)
            || self.shake > 0.
            || self.squeeze > 0.
        {
            self.wake();
        }
        self.awake -= dt;
        if self.awake <= 0. {
            self.reset();
            return load;
        }
        let mut target = self.target.unwrap_or_default();
        if self.shake > 0. {
            let t = 1. - self.shake;
            let envelope = (PI * t).sin().powi(2);
            target[1] += 0.051 * (6. * PI * t).sin() * envelope;
            target[0] += 0.020 * (4. * PI * t).sin() * envelope;
            self.shake = (self.shake - dt).max(0.);
        }
        let acceleration = self.body.advance(target, dt, 34., 0.79);
        for i in 0..3 {
            let a = acceleration[i].clamp(-33., 33.);
            drive[i] -= a;
            load[i] -= a;
        }
        self.squeeze = (self.squeeze - dt).max(0.);
        load
    }

    pub(super) fn displace(
        &mut self,
        dt: f64,
        models: &[AvatarModel; 2],
        moved: &mut [Frame; 2],
        plane: f64,
    ) {
        if self.awake <= 0. {
            return;
        }
        let config = models[0].config();
        let support = match models[0].condition() {
            "sports" => 1.35,
            "bra" => 1.12,
            "bikini" => 1.04,
            _ => 1.,
        };
        let rate =
            23. * support / (config.softness.sqrt() * (models[0].volume_ml() / 400.).powf(0.22));
        let damping = 0.19 + 0.19 * config.damping;
        for side in 0..2 {
            let sign = if side == 0 { 1. } else { -1. };
            let mut grip = self.grips[side];
            if grip.is_none() && self.squeeze > 0. {
                grip = Some(Grip {
                    point: 14,
                    displacement: [-sign * 0.030, 0.016, -0.032],
                    age: 0.,
                    released: false,
                });
            }
            if let Some(active) = &mut self.grips[side] {
                active.age += dt;
                if active.released && active.age >= MIN_PRESS {
                    self.grips[side] = None;
                }
            }
            let rest = &models[side].rest().0;
            // Sample all neighbours before updating any of them. In a lean
            // the free surface can already be pressed against the sternum.
            let predicted = moved[side].0;
            for (i, node) in self.offsets[side].iter_mut().enumerate() {
                let mut goal = [0.; 3];
                if let Some(Grip {
                    point,
                    displacement,
                    ..
                }) = grip
                {
                    let delta: Vec3 = std::array::from_fn(|k| {
                        rest[i][k] + predicted[i][k] - (rest[point][k] + predicted[point][k])
                    });
                    let distance2 = delta.iter().map(|d| d * d).sum::<f64>();
                    // The tangential drag carries a broad patch. Normal
                    // pressure leaves a smaller indentation and a ring of
                    // displaced tissue that rebounds after release.
                    let r2 = distance2 / (2. * 0.035f64.powi(2));
                    let centre = (-r2).exp();
                    let ring = r2 * centre;
                    let spread = (-0.52 * r2).exp();
                    let depth = displacement[2] / support;
                    for k in 0..2 {
                        goal[k] = displacement[k] * (0.21 + 0.79 * spread) / support
                            - delta[k] * depth * 10.5 * spread;
                    }
                    goal[2] = depth * (0.09 + 0.91 * centre) - depth.min(0.) * 0.72 * ring;
                }
                let (hz, drag) = if grip.is_some() {
                    (49., 0.82)
                } else {
                    (rate, damping)
                };
                node.advance(goal, dt, hz, drag);
                // Resolve against the *current* medial plane, after the
                // inertial step. Limit inward travel smoothly even during
                // release overshoot. Redirect the blocked part up and out.
                let current = sign * (rest[i][0] + predicted[i][0] - plane);
                let inward = (-sign * node.position[0]).max(0.);
                let room = (current - 0.0005).max(0.);
                let travel = if room > 0. {
                    room * (inward / room).tanh()
                } else {
                    0.
                };
                let blocked = inward - travel;
                let p = &mut moved[side].0[i];
                p[0] += node.position[0] + sign * blocked;
                p[1] += node.position[1] + 0.14 * blocked;
                p[2] += node.position[2] + 0.32 * blocked;
            }
        }
    }
}

fn edit(action: impl FnOnce(&mut Interaction)) -> bool {
    PAIR.with_borrow_mut(|p| {
        let Some(Pair { interaction, .. }) = p else {
            return false;
        };
        action(interaction);
        interaction.wake();
        true
    })
}

/// Set one point constraint. Deltas are millimetres in the local chest frame.
#[unsafe(no_mangle)]
pub extern "C" fn grip(side: usize, point: usize, x: f64, y: f64, z: f64) -> bool {
    if side >= 2 || point >= 19 || ![x, y, z].iter().all(|v| v.is_finite()) {
        return false;
    }
    let displacement =
        [x.clamp(-50., 50.), y.clamp(-54., 54.), z.clamp(-42., 24.)].map(|v| v / 1000.);
    edit(|input| {
        let age = input.grips[side]
            .filter(|g| !g.released)
            .map_or(0., |g| g.age);
        input.grips[side] = Some(Grip {
            point,
            displacement,
            age,
            released: false,
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn move_body(x: f64, y: f64, z: f64) -> bool {
    if ![x, y, z].iter().all(|v| v.is_finite()) {
        return false;
    }
    edit(|input| input.target = Some([x, y, z].map(|v| v.clamp(-100., 100.) / 1000.)))
}

#[unsafe(no_mangle)]
pub extern "C" fn release_control(control: usize) -> bool {
    if control > 2 {
        return false;
    }
    edit(|input| {
        if control == 2 {
            input.target = None;
        } else if let Some(g) = &mut input.grips[control] {
            if g.age < MIN_PRESS {
                g.released = true;
                return;
            }
            input.grips[control] = None;
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn body_pose(pitch: f64, roll: f64) -> bool {
    if !(-PI / 2.0..=PI / 2.0).contains(&pitch) || !(-PI / 2.0..=PI / 2.0).contains(&roll) {
        return false;
    }
    edit(|input| {
        input.pitch = pitch;
        input.roll = roll;
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn impulse(squeeze: u32) -> bool {
    if squeeze > 1 {
        return false;
    }
    edit(|input| {
        if squeeze == 1 {
            input.squeeze = 0.48;
        } else {
            input.shake = 1.;
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn body_offset(axis: usize) -> f64 {
    PAIR.with_borrow(|p| {
        p.as_ref()
            .and_then(|p| p.interaction.body.position.get(axis).copied())
            .map_or(f64::NAN, |v| v * 1000.)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn interacting() -> bool {
    PAIR.with_borrow(|p| {
        p.as_ref()
            .is_some_and(|p| p.interaction.awake > 0. || p.glass.awake())
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn weightless(enabled: u32) -> bool {
    if enabled > 1 {
        return false;
    }
    edit(|input| input.weightless = enabled == 1)
}

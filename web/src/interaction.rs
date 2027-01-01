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
struct Spring {
    position: Vec3,
    velocity: Vec3,
}

impl Spring {
    fn advance(&mut self, target: Vec3, dt: f64, rate: f64, drag: f64) -> Vec3 {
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

#[derive(Default)]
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

impl Interaction {
    fn wake(&mut self) {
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

    pub(super) fn drive(&mut self, dt: f64, drive: &mut Drive, hold: [f64; 2]) {
        let pitch = self.pitch + hold[0];
        let roll = self.roll + hold[1];
        if self.weightless {
            drive[1] += GRAVITY;
        } else if pitch != 0. || roll != 0. {
            // Pose rotation YXZ. Rotate the gravity contribution into the
            // torso frame without rotating a clip's local accelerations.
            drive[0] -= GRAVITY * pitch.cos() * roll.sin();
            drive[1] += GRAVITY * (1. - pitch.cos() * roll.cos());
            drive[2] += GRAVITY * pitch.sin();
        }
        if self.awake <= 0. {
            return;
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
            return;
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
            drive[i] -= acceleration[i].clamp(-33., 33.);
        }
        self.squeeze = (self.squeeze - dt).max(0.);
    }

    pub(super) fn displace(&mut self, dt: f64, models: &[AvatarModel; 2], moved: &mut [Frame; 2]) {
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
            for (i, node) in self.offsets[side].iter_mut().enumerate() {
                let mut goal = [0.; 3];
                if let Some(Grip {
                    point,
                    displacement,
                    ..
                }) = grip
                {
                    let delta: Vec3 = std::array::from_fn(|k| rest[i][k] - rest[point][k]);
                    let distance2 = delta.iter().map(|d| d * d).sum::<f64>();
                    let influence =
                        (0.28 + 0.72 * (-distance2 / (2. * 0.048f64.powi(2))).exp()) / support;
                    goal = displacement.map(|x| x * influence);
                    // Smoothly spread the compressed area sideways. Keep
                    // each fitted point on its own side of the centre seam.
                    for k in 0..2 {
                        goal[k] -= delta[k] * goal[2] * 6.;
                    }
                    goal[0] = sign * (sign * goal[0]).max(-0.65 * rest[i][0].abs());
                }
                let (hz, drag) = if grip.is_some() {
                    (49., 0.82)
                } else {
                    (rate, damping)
                };
                node.advance(goal, dt, hz, drag);
                for k in 0..3 {
                    moved[side].0[i][k] += node.position[k];
                }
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
    PAIR.with_borrow(|p| p.as_ref().is_some_and(|p| p.interaction.awake > 0.))
}

#[unsafe(no_mangle)]
pub extern "C" fn weightless(enabled: u32) -> bool {
    if enabled > 1 {
        return false;
    }
    edit(|input| input.weightless = enabled == 1)
}

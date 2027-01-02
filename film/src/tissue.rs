//! Secondary animation for the fitted character. An arm capsule pushes
//! the free tissue medially. A slower underdamped mode carries the bulk,
//! a faster envelope redistributes strain towards the surface. Distances
//! inside this module are mm. This is not an additional calibrated FEM fit.
use crate::{AvatarModel, Reach, flesh::Cage};
use naturust::{Drive, Frame, GRAVITY, Vec3};
use std::array::from_fn;

// The character's bind matrix translates the marker frame relative to
// the skeleton. Apply that offset exactly once for distance queries.
const ORIGIN: Vec3 = [3.25723, 0., -31.7255];

fn distance(point: Vec3, a: Vec3, b: Vec3) -> f64 {
    let d: Vec3 = from_fn(|i| b[i] - a[i]);
    let v: Vec3 = from_fn(|i| point[i] - a[i]);
    let dot = |p: Vec3, q: Vec3| p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    let t = (dot(v, d) / dot(d, d).max(1e-12)).clamp(0., 1.);
    let offset = from_fn(|i| v[i] - t * d[i]);
    dot(offset, offset).sqrt()
}

// Contact is one-sided. A forearm can take over from the upper arm as
// the elbow folds forward. Use the unconstrained prediction each step
// so that compression in one step cannot switch off the next step's pressure.
fn compression(reach: &Reach, rest: &Frame, raw: &Frame) -> f64 {
    let mut amount: f64 = 0.;
    for i in [5, 6, 9, 10, 14, 15, 18] {
        let x = from_fn(|k| ORIGIN[k] + 1000. * (rest.0[i][k] + raw.0[i][k]));
        let upper = 45. - distance(x, reach.shoulder, reach.elbow);
        let lower = 36. - distance(x, reach.elbow, reach.wrist);
        amount = amount.max(upper).max(lower);
    }
    amount
}

// Extremely soft fits can carry a fast landing beyond the upper anchor
// or back through the rib cage. Limit the *combined* motion, including
// the source trajectory, before the contact solve. Scale the entire cage
// together. A separate clamp on each marker would shear adjacent cells.
fn limit_travel(rest: &Frame, moved: &mut Frame) {
    let height = (rest.0[0][1] - rest.0[14][1]).abs().max(0.035);
    let depth = rest.0[14][2].abs().max(0.04);
    let demand = moved
        .0
        .iter()
        .map(|&[_, y, z]| (y / (0.82 * height)).powi(2) + (z.min(0.) / (0.43 * depth)).powi(2))
        .fold(0., f64::max)
        .sqrt();
    // The slope is one at the start of the transition. Preserve small,
    // unconstrained gestures exactly, then approach the travel limit.
    const START: f64 = 0.72;
    if demand > START {
        let width = 1. - START;
        let gain = (START + width * ((demand - START) / width).tanh()) / demand;
        for value in moved.0.iter_mut().flatten() {
            *value *= gain;
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Mode {
    value: Vec3,
    speed: Vec3,
}

impl Mode {
    fn follow(&mut self, goal: Vec3, dt: f64, omega: f64, damping: f64) {
        let count = (dt * 240.).ceil().max(1.) as usize;
        let h = dt / count as f64;
        for _ in 0..count {
            for (k, aim) in goal.into_iter().enumerate() {
                let force =
                    omega * omega * (aim - self.value[k]) - 2. * omega * damping * self.speed[k];
                self.speed[k] += h * force;
                self.value[k] += h * self.speed[k];
                // Recover the exact standing fit after the final impulse
                // once both residuals are below a nanometre (mm, mm/s).
                if aim == 0. && self.value[k].abs() < 1e-7 && self.speed[k].abs() < 1e-7 {
                    self.value[k] = 0.;
                    self.speed[k] = 0.;
                }
            }
        }
    }
}

#[derive(Default, Clone)]
struct Side {
    mass: Mode,
    skin: Mode,
}

#[derive(Default, Clone)]
pub struct Tissue {
    sides: [Side; 2],
    cells: Option<Box<[Cage; 2]>>,
    plane: f64,
}

impl Tissue {
    /// Lateral offset of the shared contact plane, in metres.
    pub fn plane(&self) -> f64 {
        self.plane
    }

    /// Apply equal and opposite panel loads after the contact solve.
    /// The next dynamic step carries the impulse. Convert N·s to mm/s
    /// using an effective density of 1 kg/L for the fitted bulk mode.
    pub fn apply_fabric_impulse(&mut self, dt: f64, forces: [Vec3; 2], volume_ml: f64) {
        let mass = volume_ml * 0.001;
        for (side, force) in self.sides.iter_mut().zip(forces) {
            crate::elastic::add(&mut side.mass.speed, force, 1000. * dt / mass);
        }
    }

    /// Resolve secondary deformation for any articulated arm pose. The sampled
    /// core response and the standing fit remain independent of this layer.
    pub fn apply(
        &mut self,
        dt: f64,
        drive: Drive,
        arms: &[Reach; 2],
        models: &[AvatarModel; 2],
        body: &mut [Frame; 2],
    ) {
        let cfg = models[0].config();
        let cells = self
            .cells
            .get_or_insert_with(|| Box::new(from_fn(|i| Cage::new(models[i].rest()))));
        let support = match models[0].condition() {
            "sports" => 0.34,
            "bra" => 0.61,
            "bikini" => 0.76,
            _ => 1.,
        };
        let scale = (models[0].volume_ml() / 750.).sqrt();
        let compliance = (cfg.softness / 1.5).sqrt() * scale * support;
        let omega = (15.5 / compliance.max(0.3).sqrt()).clamp(12., 34.);
        let damping = (0.19 + 0.15 * cfg.damping).clamp(0.22, 0.83);
        let loads: [f64; 2] = from_fn(|i| compression(&arms[i], models[i].rest(), &body[i]));
        for side in 0..2 {
            let sign = 1. - 2. * side as f64;
            let state = &mut self.sides[side];
            let rest = models[side].rest();
            let moved = &mut body[side];
            let load = loads[side];
            let pendant = drive[2].clamp(-5., 12.);
            let lateral = (drive[0] + 0.10 * drive[7] - 0.02 * drive[8]).clamp(-7., 7.);
            let vertical = (drive[1] + GRAVITY - 0.12 * drive[6]).clamp(-7., 7.);
            // Independent local translations allow the mass to keep moving
            // during a reversal. The upper attachment carries very little
            // of this translation. Lower points stretch and then settle.
            let target = [
                3.9 * lateral - sign * (0.56 * load + 1.37 * pendant),
                4.5 * vertical - 1.74 * pendant + 0.26 * load,
                2.28 * pendant + 0.28 * load,
            ]
            .map(|v| v * compliance);
            state.mass.follow(target, dt, omega, damping);
            state.skin.follow(state.mass.value, dt, omega * 1.64, 0.58);
            for (i, point) in moved.0.iter_mut().enumerate() {
                let [x, y, z] = rest.0[i].map(|v| 1000. * v);
                let free = ((z - 36.) / 94.).clamp(0., 1.) * (1. - ((y - 29.) / 75.).clamp(0., 1.));
                let low = ((37. - y) / 85.).clamp(0., 1.);
                let edge = ((x.abs() - 92.) / 50.).clamp(0., 1.);
                let inner = (1. - x.abs() / 86.).clamp(0., 1.);
                let shear = 0.27 + 0.63 * low;
                let flow: Vec3 =
                    from_fn(|k| state.mass.value[k] * (1. - shear) + state.skin.value[k] * shear);
                let bulk = free * (0.95 + 0.19 * low);
                let flatten = (load * support * scale).min(32.) * edge;
                let inward = (bulk * flow[0] - sign * flatten * 0.76).clamp(-43., 43.);
                // The bulge displaces the lower inner edge too. Resolve both
                // sides together after predicting their unconstrained motion.
                let pressure = (loads[0] + loads[1]).min(60.) * support;
                point[0] += (inward - sign * 0.27 * pressure * bulk * inner) * 0.001;
                point[1] += (bulk * flow[1] + 0.10 * flatten * (y / 44.).clamp(-1., 1.))
                    .clamp(-34., 34.)
                    * 0.001;
                // Send displaced volume forward and towards the medial
                // wall. Let the outer contour flatten against the arm.
                point[2] += (bulk * flow[2] * (1. + 0.72 * inner) - 0.15 * flatten)
                    .clamp(-18., 42.)
                    * 0.001;
            }
            cells[side].solve(rest, moved, state.mass.value, cfg.softness);
            limit_travel(rest, moved);
        }
        // Both medial surfaces can travel sideways on a reach. Independently
        // clamping to the sternum opens a gap on the unloaded side. Bound the
        // midpoint of N1 by the available room and retain a thin contact gap.
        let half_span = models[0].rest().0[12][0].abs();
        let bound = (half_span * 0.64).min(0.014);
        let midpoint = 0.5 * (body[0].0[12][0] + body[1].0[12][0]);
        self.plane = bound * (midpoint / bound.max(1e-6)).tanh();
        for (side, frame) in body.iter_mut().enumerate() {
            let sign = 1. - 2. * side as f64;
            for (i, point) in frame.0.iter_mut().enumerate() {
                let [x, y, z] = models[side].rest().0[i];
                let wall = self.plane
                    * ((z - 0.05) / 0.045).clamp(0., 1.)
                    * ((0.095 - y) / 0.055).clamp(0., 1.);
                let clearance = (x.abs() * 0.065).max(0.00065);
                let blocked = (clearance - sign * (x + point[0] - wall)).max(0.);
                point[0] += sign * blocked;
                point[2] += blocked.min(0.024) * 0.28;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Clip, Preset};
    use naturust::{AT_REST, Config, Side as ModelSide};

    fn models(volume: f64, support: &str) -> [AvatarModel; 2] {
        [ModelSide::Left, ModelSide::Right].map(|side| {
            AvatarModel::new(
                volume,
                support,
                Config {
                    side,
                    softness: 1.5,
                    ..Config::adult()
                },
            )
            .unwrap()
        })
    }

    #[test]
    fn a_single_arm_displaces_the_inner_surface_then_releases() {
        let models = models(750., "none");
        let far = Reach {
            turn: 0.,
            rise: 0.,
            shoulder: [800., 120., 0.],
            elbow: [800., 0., 0.],
            wrist: [800., -100., 0.],
        };
        let target: Vec3 = from_fn(|k| ORIGIN[k] + 1000. * models[0].rest().0[14][k]);
        let mut close = far;
        close.elbow = target;
        let mut tissue = Tissue::default();
        let mut frame = [Frame::default(); 2];
        let mut tick = |near| {
            frame.fill(Frame::default());
            tissue.apply(
                1. / 120.,
                AT_REST,
                &[if near { close } else { far }, far],
                &models,
                &mut frame,
            );
            (frame, tissue.plane())
        };
        assert_eq!(tick(false).0[0].0[14], [0.; 3]);
        let first = tick(true).0[0].0[14];
        for _ in 0..120 {
            tick(true);
        }
        let (held, plane) = tick(true);
        assert!(plane < 0.);
        assert!(held[0].0[14][0] < first[0] - 0.01);
        assert!(held[0].0[14][2] > 0.005);
        assert!(held[0].0[0][0].abs() < held[0].0[14][0].abs());
        let released = tick(false).0[0].0[14];
        assert!(released[0] < -0.005);
        for _ in 0..420 {
            tick(false);
        }
        let (settled, plane) = tick(false);
        assert!(plane.abs() < 1e-7);
        for side in settled {
            assert!(side.as_slice().iter().all(|v| v.abs() < 1e-7));
        }
    }

    #[test]
    fn all_presets_share_the_cage_and_stay_within_the_fit_at_high_impacts() {
        for preset in Preset::ALL {
            let clip = Clip::new(preset);
            for volume in [100., 750., 984.55] {
                let mut pair = models(volume, "none");
                let mut tissue = Tissue::default();
                let mut different = false;
                let mut neutral = true;
                for (i, &(drive, arm)) in clip.samples.iter().enumerate() {
                    let mut frame = from_fn(|s| pair[s].step(clip.dt, drive, arm).unwrap());
                    let raw = frame;
                    tissue.apply(
                        clip.dt,
                        clip.tissue_drive(drive, drive),
                        &clip.reach(i).unwrap(),
                        &pair,
                        &mut frame,
                    );
                    for (side, values) in frame.iter().enumerate() {
                        let rest = &pair[side].rest().0;
                        let height = (rest[0][1] - rest[14][1]).abs();
                        for (j, &[x, y, z]) in values.0.iter().enumerate() {
                            assert!(x.is_finite() && y.is_finite() && z.is_finite());
                            assert!(y.abs() <= height * 0.82 + 1e-10);
                            assert!(z >= -rest[14][2] * 0.43 - 1e-10);
                            different |= (y - raw[side].0[j][1]).abs() > 1e-6;
                            neutral &= x.abs() + y.abs() + z.abs() < 1e-10;
                        }
                    }
                }
                assert_eq!(different, preset != Preset::Rest, "{preset:?}, {volume}");
                assert_eq!(neutral, preset == Preset::Rest, "{preset:?}, {volume}");
                assert!(clip.reach(clip.samples.len()).is_none());
            }
        }
    }

    #[test]
    fn reach_motion_is_finite_ordered_and_periodic_after_warmup() {
        let clip = Clip::new(Preset::Satin);
        for (volume, condition) in [
            (100., "none"),
            (750., "none"),
            (750., "sports"),
            (984.55, "none"),
        ] {
            let mut models = models(volume, condition);
            let mut tissue = Tissue::default();
            let mut low = f64::INFINITY;
            let mut high = f64::NEG_INFINITY;
            let mut previous = None;
            for i in 0..clip.samples.len() * 2 {
                let j = i % clip.samples.len();
                let (drive, arm) = clip.samples[j];
                let mut frame = from_fn(|s| models[s].step(clip.dt, drive, arm).unwrap());
                tissue.apply(clip.dt, drive, &clip.reach(j).unwrap(), &models, &mut frame);
                assert!(tissue.plane().abs() <= 0.014);
                assert!(
                    frame
                        .iter()
                        .all(|s| s.as_slice().iter().all(|v| v.is_finite()))
                );
                for (point, (left, right)) in frame[0].0.iter().zip(&frame[1].0).enumerate() {
                    let a = models[0].rest().0[point][0] + left[0];
                    let b = models[1].rest().0[point][0] + right[0];
                    assert!(a > b, "crossed at {i} {volume} {condition} {point}");
                }
                let tip = frame[0].0[14][1];
                if i >= clip.samples.len() {
                    high = high.max(tip);
                    low = low.min(tip);
                    if j == 0 {
                        assert!(f64::abs(previous.unwrap() - tip) < 0.005);
                    }
                }
                previous = Some(tip);
            }
            assert!(high - low > 0.001);
        }
    }
}

//! A finite moving contact surface for the 3D rig. The free trajectory
//! stays in NatuPy. Keep the reaction at each landmark across time steps,
//! so moving the pane away (or removing it) releases the stored motion.
use super::{CLIPS, PAIR, interaction::Spring};
use naturust::{Frame, Vec3};
use naturust_film::{AvatarModel, Reach};
use std::{array, ptr};

const SETTLE: f64 = 3.;
const CYCLE: f64 = 5.; // one guide at normal speed
const WIDTH: f64 = 0.195; // half extents in metres
const HEIGHT: f64 = 0.117;
const LINING: f64 = 0.004;

#[derive(Clone, Copy, Default)]
struct Controls {
    angle: f64,
    stroke: f64,
    slide: f64,
    lift: f64,
}

// A cycle withdraws before swinging the glass around to the other side.
// Its clock is the simulation clock, independent of the display rate.
fn demo(time: f64) -> Controls {
    let phase = (time * 3. / CYCLE) % 3.;
    let i = phase.floor() as usize;
    let f = phase.fract();
    let angles = [0., -90., 90., 0.];
    let ease = |t: f64| {
        let t = t.clamp(0., 1.);
        t * t * (3. - 2. * t)
    };
    Controls {
        angle: angles[i] + (angles[i + 1] - angles[i]) * ease((f - 0.61) / 0.39),
        stroke: (if i == 0 { 0.83 } else { 0.94 }) * (ease(f / 0.20) - ease((f - 0.39) / 0.18)),
        ..Controls::default()
    }
}

// The same moving frame is used for the pane, the landmark solve and
// the final projection of skinned vertices. Rotate about the upper torso,
// moving the rear edge forward on side presses so it clears the ribs.
struct Face {
    sin: f64,
    cos: f64,
    distance: f64,
    offset: f64,
    height: f64,
}

impl Face {
    fn new(c: Controls, models: &[AvatarModel; 2], moved: &[Frame; 2]) -> Self {
        let (sin, cos) = c.angle.to_radians().sin_cos();
        let side = sin.abs();
        let (mut support, mut projection) = (0_f64, 0_f64);
        for p in &models[0].rest().0 {
            support = support.max(side * p[0] + cos * p[2]);
            projection = projection.max(p[2]);
        }
        // The free cap above the chest wall varies by fit. Leave a core
        // behind the plate so the tangent solve can redistribute material
        // without stretching beyond its displacement budget.
        let travel = (0.6 * (projection - 0.071)).clamp(0.013, 0.038);
        // Use the current extent to keep travel useful both upright and
        // leaning. Reserve space for the ribs, and let a sudden outward
        // motion push the glass back rather than erasing the silhouette.
        let (mut extent, mut front) = (0_f64, 0_f64);
        for (model, delta) in models.iter().zip(moved) {
            for (p, d) in model.rest().0.iter().zip(&delta.0) {
                let z = p[2] + d[2];
                extent = extent.max(sin * (p[0] + d[0]) + cos * z);
                front = front.max(z);
            }
        }
        // The surface lags a backward swing. Follow the landmarks for
        // the first 10 mm only, then let them separate from the sheet.
        let reach = extent.max(support - 0.010);
        // Ease in the extra travel for a side press. A slight yaw should
        // leave room for the inner rim when the arms already push inward.
        let limit = (reach - travel - 0.018 * side.powi(3))
            .max(0.081 * cos + 0.085 * side)
            .max((front - travel) * cos + 0.061 * side);
        let hover = support.max(extent) + 0.045;
        let distance = hover - (hover - limit) * c.stroke;
        let offset = tangent_offset(sin, cos, distance, c.slide);
        Self {
            sin,
            cos,
            distance,
            offset,
            height: c.lift,
        }
    }

    fn normal(&self, p: Vec3) -> f64 {
        self.sin * p[0] + self.cos * p[2]
    }

    fn tangent(&self, p: Vec3) -> f64 {
        self.cos * p[0] - self.sin * p[2]
    }

    // The flat central face ends at the visible edges. A rounded runout
    // lets unrestrained tissue curve around an edge without a sharp tear.
    fn overlap(&self, p: Vec3) -> f64 {
        let u = ((self.tangent(p) - self.offset).abs() - WIDTH).max(0.);
        let v = ((p[1] - self.height).abs() - HEIGHT).max(0.);
        self.normal(p) - self.distance + LINING - (u * u + v * v) / 0.022
    }
}

fn tangent_offset(sin: f64, cos: f64, distance: f64, slide: f64) -> f64 {
    let mut offset = slide - sin * (WIDTH + 0.056 + (sin * slide).max(0.));
    // At an oblique angle a large sideways drag can back the far
    // corner into a shoulder. Stop its rim at the anterior chest wall.
    let rear = cos * distance - sin * offset - sin.abs() * WIDTH;
    if rear < 0.056 && sin.abs() > 1e-6 {
        offset += (rear - 0.056) / sin;
    }
    offset
}

/// Rebuild the sheet at interpolated recording timestamps (degrees and mm).
#[unsafe(no_mangle)]
pub extern "C" fn glass_offset(angle: f64, distance: f64, slide: f64) -> f64 {
    let (sin, cos) = angle.to_radians().sin_cos();
    tangent_offset(sin, cos, distance / 1000., slide / 1000.) * 1000.
}

// Keep forearms around the usable stroke instead of slicing them with
// the glass. Rotate the entire two-link chain about the shoulder, retaining
// both bone lengths. The same rotations are recorded for the skinned rig.
fn turned(mut arm: Reach, angle: f64) -> Reach {
    if angle == 0. {
        return arm;
    }
    let (s, c) = angle.sin_cos();
    let (u, v) = (0.4 * angle).sin_cos();
    let [a, b, d] = arm.shoulder;
    for p in [&mut arm.elbow, &mut arm.wrist] {
        let [x, y, z] = [p[0] - a, p[1] - b, p[2] - d];
        let across = v * x - u * y;
        *p = [
            a + c * across + s * z,
            b + u * x + v * y,
            d + c * z - s * across,
        ];
    }
    arm
}

fn opening(arm: Reach, sign: f64, slide: f64) -> f64 {
    // Reach is in rig mm, with its origin 32 mm behind the chest.
    // Include the arm radius around both segments in the swept region.
    let edge = WIDTH * 1000. + 51. + (sign * slide * 1000.).clamp(0., 65.);
    let blocked = |a: Reach| {
        [(a.shoulder, a.elbow), (a.elbow, a.wrist)]
            .into_iter()
            .any(|(p, q)| {
                (0..=8).any(|i| {
                    let t = f64::from(i) / 8.;
                    let at = |k: usize| p[k] + t * (q[k] - p[k]);
                    sign * at(0) < edge && at(2) > -10. && at(1).abs() < 170.
                })
            })
    };
    if !blocked(arm) {
        return 0.;
    }
    let (mut lo, mut hi) = (0., 1.15);
    for _ in 0..9 {
        let mid = (lo + hi) * 0.5;
        if blocked(turned(arm, sign * mid)) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    sign * hi
}

// Distance from the closest part of a bone to the pane,
// within a fraction of a millimetre. Squared distance to a box is convex
// along a segment, so the sign of its derivative brackets the minimum.
fn segment_distance(a: Vec3, b: Vec3) -> f64 {
    let half = [WIDTH * 1000., HEIGHT * 1000., 3.5];
    let delta: Vec3 = array::from_fn(|k| b[k] - a[k]);
    let (mut lo, mut hi) = (0., 1.);
    let mut distance = 0.;
    for _ in 0..11 {
        let mid = (lo + hi) * 0.5;
        let mut slope = 0.;
        distance = 0.;
        for k in 0..3 {
            let p = a[k] + mid * delta[k];
            let d = p - p.clamp(-half[k], half[k]);
            distance += d * d;
            slope += d * delta[k];
        }
        if slope > 0. {
            hi = mid;
        } else if slope < 0. {
            lo = mid;
        } else {
            break;
        }
    }
    distance.sqrt()
}

impl Face {
    fn arm_gap(&self, arm: Reach) -> f64 {
        // From the rig origin in mm to the current oriented box.
        let local = |[x, y, z]: Vec3| {
            let p = [x - 3.25723, y, z + 31.7255];
            [
                self.tangent(p) - self.offset * 1000.,
                y - self.height * 1000.,
                self.normal(p) - self.distance * 1000. - 3.5,
            ]
        };
        let [a, b, c] = [arm.shoulder, arm.elbow, arm.wrist].map(local);
        // The hand can pivot independently of the forearm. Reserve its
        // reach around the wrist even when the fingers curl over an edge.
        (segment_distance(a, b) - 52.)
            .min(segment_distance(b, c) - 45.)
            .min(segment_distance(c, c) - 128.)
    }

    // The broad opening keeps the arms still while a centred sheet
    // rotates. At the sides find the first clear shoulder turn against
    // the actual lifted and translated pane. Test the limit as well.
    fn clearance(&self, arm: Reach, sign: f64, slide: f64) -> f64 {
        let start = opening(arm, sign, slide);
        let gap = |angle| self.arm_gap(turned(arm, angle));
        let mut best = (start, gap(start));
        if best.1 >= 5. {
            return start;
        }
        let mut lo = start;
        for i in 1..=16 {
            let mut hi = start + (sign * 1.38 - start) * f64::from(i) / 16.;
            let room = gap(hi);
            if room >= 5. {
                for _ in 0..7 {
                    let mid = (lo + hi) * 0.5;
                    if gap(mid) < 5. {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                return hi;
            }
            if room > best.1 {
                best = (hi, room);
            }
            lo = hi;
        }
        best.0
    }
}

#[derive(Default, Clone)]
pub(super) struct Glass {
    goal: Option<Controls>,
    current: Controls,
    clock: Option<f64>,
    paused: bool,
    awake: f64,
    offset: [[Spring; 19]; 2],
    pose: [f64; 10],
    turns: [f64; 2],
}

impl Glass {
    pub(super) fn make_room(
        &mut self,
        arms: &mut [Reach; 2],
        dt: f64,
        models: &[AvatarModel; 2],
        moved: &[Frame; 2],
        track: Option<(usize, usize, f64)>,
    ) {
        if self.goal.is_none() && !self.awake() {
            return;
        }
        let face = self.goal.map(|_| Face::new(self.current, models, moved));
        let mut targets = [0_f64; 2];
        if let Some(f) = &face {
            // A sprint can bring a wrist from behind the body to the
            // front of the pane in under a tenth of a second. Start
            // opening gradually before it arrives. Only sample the rig,
            // never advance the solver to obtain a future position.
            let mut reserve = |pose: &[Reach; 2], after: f64, pane: &Face| {
                for (i, arm) in pose.iter().enumerate() {
                    let sign = if i == 0 { 1. } else { -1. };
                    let need = pane.clearance(*arm, sign, self.current.slide).abs();
                    let allowance = 5. * (after - 0.045).max(0.);
                    targets[i] = sign * targets[i].abs().max(need - allowance);
                }
            };
            reserve(arms, 0., f);
            if let Some((clip, index, spread)) = track {
                CLIPS.with(|clips| {
                    let clip = &clips[clip];
                    if clip.samples.len() == 1 {
                        return;
                    }
                    let stride = (0.04 / clip.dt).round() as usize;
                    for k in 1..=5 {
                        let steps = k * stride;
                        if let Some(pose) = clip.arms((index + steps) % clip.samples.len(), spread)
                        {
                            let after = steps as f64 * clip.dt;
                            if let Some(t) = self.clock {
                                let future = Face::new(demo(t + after), models, moved);
                                reserve(&pose, after, &future);
                            } else {
                                reserve(&pose, after, f);
                            }
                        }
                    }
                });
            }
        }
        for (i, arm) in arms.iter_mut().enumerate() {
            let target = targets[i];
            let angle = &mut self.turns[i];
            let rate = if target.abs() > angle.abs() { 33. } else { 9. };
            if dt == 0. {
                *angle = target;
            } else {
                *angle += (target - *angle) * (1. - (-rate * dt).exp());
            }
            // Do not let smoothing trail a fast-moving edge into an arm.
            if let Some(f) = &face
                && f.arm_gap(turned(*arm, *angle)) < 0.
            {
                // Clear just the incursion, without snapping to a later
                // pose reserved by the look-ahead above.
                let (mut lo, mut hi) = (*angle, target);
                for _ in 0..7 {
                    let mid = (lo + hi) * 0.5;
                    if f.arm_gap(turned(*arm, mid)) < 1. {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                *angle = hi;
            }
            if angle.abs() < 1e-7 {
                *angle = 0.;
            }
            *arm = turned(*arm, *angle);
        }
    }

    pub(super) fn arm(&self, i: usize, arm: Reach) -> Reach {
        turned(arm, self.turns[i])
    }

    pub(super) fn awake(&self) -> bool {
        (self.clock.is_some() && !self.paused) || self.awake > 0.
    }

    fn set(
        &mut self,
        goal: Controls,
        clock: Option<f64>,
        models: &[AvatarModel; 2],
        moved: &[Frame; 2],
    ) {
        let spawn = self.goal.is_none();
        if spawn {
            self.current = Controls { stroke: 0., ..goal };
        }
        self.goal = Some(goal);
        self.clock = clock;
        self.awake = SETTLE;
        if spawn {
            self.update(models, moved);
        }
    }

    pub(super) fn advance(&mut self, dt: f64) {
        let Some(mut target) = self.goal else { return };
        let mut blend = 1. - (-24. * dt).exp();
        if let Some(t) = &mut self.clock {
            if !self.paused {
                *t = (*t + dt) % CYCLE;
            }
            target = demo(*t);
            // A prescribed path has an exact pose at every time, even
            // after a seek or a change of the input sample rate.
            blend = 1.;
        }
        let c = &mut self.current;
        c.angle += blend * (target.angle - c.angle);
        c.stroke += blend * (target.stroke - c.stroke);
        c.slide += blend * (target.slide - c.slide);
        c.lift += blend * (target.lift - c.lift);
    }

    fn update(&mut self, models: &[AvatarModel; 2], moved: &[Frame; 2]) -> Option<Face> {
        self.goal?;
        let c = &self.current;
        let face = Face::new(*c, models, moved);
        self.pose = [
            c.angle,
            face.distance * 1000.,
            face.offset * 1000.,
            c.lift * 1000.,
            WIDTH * 1000.,
            HEIGHT * 1000.,
            c.stroke * 100.,
            0.,
            self.clock.unwrap_or(0.),
            c.slide * 1000.,
        ];
        Some(face)
    }

    pub(super) fn step(
        &mut self,
        dt: f64,
        models: &[AvatarModel; 2],
        moved: &mut [Frame; 2],
        middle: f64,
    ) {
        if self.goal.is_none() && !self.awake() {
            return;
        }
        let face = self.update(models, moved);
        self.awake = (self.awake - dt).max(0.);
        let cfg = models[0].config();
        let rate = 22. / (cfg.softness.sqrt() * (models[0].volume_ml() / 400.).powf(0.2));
        let damping = 0.21 + cfg.damping * 0.22;
        for side in 0..2 {
            let sign = if side == 0 { 1. } else { -1. };
            let rest = &models[side].rest().0;
            let free: [Vec3; 19] =
                array::from_fn(|i| array::from_fn(|k| rest[i][k] + moved[side].0[i][k]));
            let hits = free.map(|p| face.as_ref().map_or(0., |f| f.overlap(p)));
            let load = hits.into_iter().fold(0., f64::max);
            self.pose[7] = self.pose[7].max(load * 1000.);
            let centre: Vec3 = array::from_fn(|k| 0.5 * (free[13][k] + free[14][k]));
            for (i, node) in self.offset[side].iter_mut().enumerate() {
                let p = free[i];
                let mut goal = [0.; 3];
                if let Some(f) = &face
                    && load > 0.
                {
                    // Distribute compression into both directions tangent
                    // to the pane. The root stays firmer than the free rim.
                    let mobility = ((rest[i][2] - 0.027) / 0.075).clamp(0., 1.);
                    let reach = (1. + hits[i] / 0.078).clamp(0., 1.);
                    let spread = load.min(0.085) * mobility * reach;
                    let out = (f.tangent(p) - f.tangent(centre)) / 0.064;
                    let along = spread * (0.36 * out.tanh() - 0.22 * f.sin);
                    let push = hits[i].max(spread * (0.13 + 0.34 * f.sin.abs()));
                    goal = [
                        -push * f.sin + along * f.cos,
                        0.34 * spread * ((p[1] - centre[1]) / 0.048).tanh(),
                        -push * f.cos - along * f.sin,
                    ];
                }
                if dt == 0. {
                    *node = Spring {
                        position: goal,
                        ..Spring::default()
                    };
                } else if load > 0. {
                    node.advance(goal, dt, 53., 0.84);
                } else {
                    node.advance(goal, dt, rate, damping);
                }
                // Unilateral constraint: remove only outward speed at
                // contact. Never pull a separating surface along with it.
                if let Some(f) = &face {
                    let hit = f.overlap(array::from_fn(|k| p[k] + node.position[k]));
                    if hit > 0. {
                        let speed = f.normal(node.velocity).max(0.);
                        for (k, n) in [(0, f.sin), (2, f.cos)] {
                            node.position[k] -= hit * n;
                            node.velocity[k] -= speed * n;
                        }
                    }
                }
                let shift = &mut node.position;
                let room = (sign * (p[0] - middle) - 0.0005).max(0.);
                if sign * shift[0] < -room {
                    shift[0] = -sign * room;
                    node.velocity[0] = 0.;
                    // At the seam there is no further lateral freedom.
                    // Resolve remaining penetration in depth instead.
                    if let Some(f) = &face
                        && f.cos > 0.01
                    {
                        let hit = f.overlap(array::from_fn(|k| p[k] + shift[k]));
                        if hit > 0. {
                            shift[2] -= hit / f.cos;
                            node.velocity[2] = node.velocity[2].min(0.);
                        }
                    }
                }
                for (v, delta) in moved[side].0[i].iter_mut().zip(*shift) {
                    *v += delta;
                }
            }
        }
        if self.goal.is_none() && !self.awake() {
            *self = Self::default();
        }
    }
}

/// Signed shoulder turns in radians, including the return after removal.
#[unsafe(no_mangle)]
pub extern "C" fn glass_arm(index: usize) -> f64 {
    PAIR.with_borrow(|pair| {
        pair.as_ref()
            .and_then(|p| p.glass.turns.get(index))
            .copied()
            .unwrap_or(0.)
    })
}

/// Set a finite glass pane in the moving chest frame. Angle is in degrees,
/// travel in percent, offsets in mm. Invalid calls leave the last pose intact.
#[unsafe(no_mangle)]
pub extern "C" fn glass_set(
    angle: f64,
    depth: f64,
    x: f64,
    y: f64,
    cycle: u32,
    seconds: f64,
) -> bool {
    if !(-90.0..=90.).contains(&angle)
        || !(0.0..=100.).contains(&depth)
        || !(-150.0..=150.).contains(&x)
        || !(-100.0..=100.).contains(&y)
        || cycle > 1
        || (cycle == 1 && (!seconds.is_finite() || seconds < 0.))
    {
        return false;
    }
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut().is_some_and(|p| {
            p.glass.set(
                Controls {
                    angle,
                    stroke: depth / 100.,
                    slide: x / 1000.,
                    lift: y / 1000.,
                },
                (cycle == 1).then_some(seconds % CYCLE),
                &p.models,
                &p.moved,
            );
            true
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn glass_clear() {
    PAIR.with_borrow_mut(|pair| {
        if let Some(p) = pair
            && p.glass.goal.take().is_some()
        {
            p.glass.clock = None;
            p.glass.awake = SETTLE;
        }
    });
}

/// Freeze the prop track independently of the short settling steps that
/// can still occur on a paused frame.
#[unsafe(no_mangle)]
pub extern "C" fn glass_pause(paused: bool) {
    PAIR.with_borrow_mut(|pair| {
        if let Some(p) = pair {
            p.glass.paused = paused;
        }
    });
}

/// Reapply a held prop directly to a newly loaded, unpressed checkpoint.
/// No advancement of the underlying motion, graph time or spring history.
#[unsafe(no_mangle)]
pub extern "C" fn glass_restore(paused: bool) -> bool {
    PAIR.with_borrow_mut(|pair| {
        pair.as_mut().is_some_and(|p| {
            let Some(goal) = p.glass.goal else {
                return false;
            };
            p.glass.current = p.glass.clock.map_or(goal, demo);
            p.glass.paused = paused;
            if let Some((clip, i)) = p.cue
                && let Some(mut arms) = CLIPS.with(|clips| p.arms(&clips[clip], i))
            {
                p.glass
                    .make_room(&mut arms, 0., &p.models, &p.moved, p.arm_track());
            }
            p.glass.step(0., &p.models, &mut p.moved, p.tissue.plane());
            true
        })
    })
}

/// Layout: yaw°, plane distance, tangential centre, height, half width,
/// half height (mm), travel %, maximum free landmark penetration (mm),
/// cycle time (s), input slide (mm) before the edge clearance correction.
#[unsafe(no_mangle)]
pub extern "C" fn glass_pose() -> *const f64 {
    PAIR.with_borrow(|pair| {
        pair.as_ref()
            .filter(|p| p.glass.goal.is_some())
            .map_or(ptr::null(), |p| p.glass.pose.as_ptr())
    })
}

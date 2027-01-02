//! Two closed, gathered sleeves in upper-arm coordinates. One inertial
//! mode per arm runs on the rig clock. Reconstruct the moving pattern
//! from that prediction and the posed arm at draw time, just as for the
//! torso. The solver never advances time in response to a redraw.
use naturust::Vec3;
use naturust_film::{
    elastic::{Face, add, dot, sub},
    nedo::Optimizer,
};
use std::{array::from_fn, cell::RefCell, f64::consts::TAU};

pub(super) type Drives = [Vec3; 2];

#[derive(Clone, Default)]
pub(super) struct Swing {
    pub offset: Drives,
    velocity: Drives,
}

impl Swing {
    pub fn moving(&self) -> bool {
        self.offset
            .iter()
            .chain(&self.velocity)
            .any(|v| dot(*v, *v) > 1e-18)
    }

    // The mean mode lags the arm. Integrate a damped attachment at
    // no more than 1/240 s per step. Distances and speed are SI.
    pub fn step(&mut self, accel: Drives, dt: f64) {
        let steps = (dt * 240.).ceil() as usize;
        let h = dt / steps as f64;
        for ((x, v), force) in self.offset.iter_mut().zip(&mut self.velocity).zip(accel) {
            let force = force.map(|a| a.clamp(-35., 35.));
            for _ in 0..steps {
                add(v, force, h);
                add(v, *x, -1100. * h);
                *v = v.map(|c| c / (1. + 17. * h));
                add(x, *v, h);
                limit(x, 0.022);
            }
        }
    }
}

const AROUND: usize = 8;
const RINGS: usize = 5;
const ONE: usize = RINGS * AROUND;
const COUNT: usize = 2 * ONE;
type Field = [Vec3; COUNT];
const ZERO: Field = [[0.; 3]; COUNT];
const fn fixed(i: usize) -> bool {
    matches!(i % ONE / AROUND, 0 | 4)
}

fn limit(x: &mut Vec3, radius: f64) {
    let norm = dot(*x, *x);
    if norm > radius * radius {
        *x = x.map(|s| s * radius / norm.sqrt());
    }
}

struct Pattern {
    faces: Vec<Face>,
    fitted: Field,
    gap: [f64; COUNT],
    normal: Field,
}

impl Pattern {
    fn new() -> Self {
        let normal: Field = from_fn(|i| {
            let (s, c) = (TAU * (i % AROUND) as f64 / AROUND as f64).sin_cos();
            [s, 0., c]
        });
        let rest: Field = from_fn(|i| {
            let row = i % ONE / AROUND;
            let mut point = normal[i].map(|n| n * [0.054, 0.071, 0.079, 0.074, 0.047][row]);
            point[1] = (row as f64) * 0.028;
            point
        });
        let mut faces = Vec::new();
        for i in 0..COUNT {
            if i % ONE >= ONE - AROUND {
                continue;
            }
            let j = i - i % AROUND + (i + 1) % AROUND;
            // Close the seam in the graph itself. The duplicate UV column
            // on the fine render mesh has no independent mass.
            for tri in [[i, i + AROUND, j], [j, i + AROUND, j + AROUND]] {
                faces.push(Face::new(tri, &rest));
            }
        }
        Self {
            faces,
            fitted: rest,
            gap: [0.; COUNT],
            normal,
        }
    }

    // The rest lengths belong to the sewn pattern. The posed skin
    // supplies the pin positions and a different contact plane at
    // each azimuth and each section of each upper arm.
    fn fit(&mut self, samples: &Field) {
        for (i, &[radius, height, ease]) in samples.iter().enumerate() {
            self.fitted[i] = self.normal[i].map(|x| x * (radius + ease));
            self.fitted[i][1] = height;
            self.gap[i] = ease;
        }
    }

    // Keep the tangential component. Truncate the radial component
    // before it closes the arm gap, including in the initial prediction.
    fn constrain(&self, i: usize, delta: &mut Vec3) {
        if fixed(i) {
            *delta = [0.; 3];
            return;
        }
        limit(delta, 0.018);
        let n = self.normal[i];
        let correction = (-self.gap[i] - dot(*delta, n)).max(0.);
        add(delta, n, correction);
    }

    fn predict(&self, drives: Drives) -> Field {
        from_fn(|i| {
            let weight = [0., 0.66, 1., 0.8, 0.][i % ONE / AROUND];
            let mut shift = drives[i / ONE].map(|x| weight * x);
            self.constrain(i, &mut shift);
            shift
        })
    }

    fn evaluate(&self, delta: &Field, predicted: &Field) -> (f64, Field) {
        let x: Field = from_fn(|i| {
            let mut p = self.fitted[i];
            add(&mut p, delta[i], 1.);
            p
        });
        let mut energy = 0.;
        let mut grad = ZERO;
        for face in &self.faces {
            energy += face.accumulate(&x, &mut grad, 5.8, 13.);
        }
        for i in 0..COUNT {
            let error = sub(delta[i], predicted[i]);
            // 0.45 g per node at 120 Hz. A curvature change is measured
            // relative to the sewn puff so that it retains its fullness.
            let inertia = 0.00045 * 120. * 120.;
            energy += 0.5 * inertia * dot(error, error);
            add(&mut grad[i], error, inertia);
            if !fixed(i) {
                let mut bend = sub(delta[i - AROUND], delta[i]);
                add(&mut bend, sub(delta[i + AROUND], delta[i]), 1.);
                energy += 0.09 * dot(bend, bend);
                add(&mut grad[i - AROUND], bend, 0.18);
                add(&mut grad[i], bend, -0.36);
                add(&mut grad[i + AROUND], bend, 0.18);
            }
        }
        (energy, grad)
    }
}

struct Sleeves {
    pattern: Pattern,
    optimizer: Optimizer,
    profile: Field,
    offset: Field,
}

impl Sleeves {
    fn new() -> Self {
        let pattern = Pattern::new();
        let edges = pattern.faces.iter().flat_map(|face| {
            let [a, b, c] = face.nodes;
            [[a, b], [b, c], [c, a]]
        });
        let mut optimizer = Optimizer::new(COUNT, edges);
        for i in 0..COUNT {
            optimizer.pin(i, fixed(i));
        }
        Self {
            pattern,
            optimizer,
            profile: ZERO,
            offset: ZERO,
        }
    }

    fn solve(&mut self, drive: Drives, iterations: usize) -> f64 {
        let Self {
            pattern,
            optimizer,
            offset,
            ..
        } = self;
        optimizer.reset();
        let predicted = pattern.predict(drive);
        *offset = predicted;
        let (mut energy, mut gradient) = pattern.evaluate(offset, &predicted);
        let initial = energy;
        let mut step = ZERO;
        for _ in 0..iterations {
            if energy < 1e-17 {
                break;
            }
            let mut accepted = None;
            optimizer.iterate(&gradient, &mut step, |dx| {
                for (i, d) in dx.iter_mut().enumerate() {
                    add(d, offset[i], 1.);
                    pattern.constrain(i, d);
                    *d = sub(*d, offset[i]);
                }
                // The trust ball and contact half-spaces are convex, so
                // shorter trial steps stay feasible too. Only report the
                // step actually taken to NeDO's recurrent history.
                for _ in 0..8 {
                    let mut trial = *offset;
                    for i in 0..COUNT {
                        add(&mut trial[i], dx[i], 1.);
                    }
                    let next = pattern.evaluate(&trial, &predicted);
                    if next.0 < energy {
                        accepted = Some(next);
                        *offset = trial;
                        return;
                    }
                    for d in &mut *dx {
                        *d = d.map(|x| x * 0.5);
                    }
                }
                dx.fill([0.; 3]);
            });
            let Some(next) = accepted else {
                break;
            };
            (energy, gradient) = next;
        }
        initial - energy
    }
}

thread_local! {
    static SLEEVES: RefCell<Box<Sleeves>> = RefCell::new(Box::new(Sleeves::new()));
}

/// Write two three-component arm-local predictions in metres. After
/// sleeve_solve the same buffer holds 2 x 5 x 8 displacement vectors.
#[unsafe(no_mangle)]
pub extern "C" fn sleeve_buffer() -> *mut f64 {
    SLEEVES.with_borrow_mut(|s| s.offset.as_mut_ptr().cast())
}

/// Two sets of five rings with eight samples in increasing azimuth.
/// Write radius to skin, distance from shoulder and fabric ease, in metres.
#[unsafe(no_mangle)]
pub extern "C" fn sleeve_profile() -> *mut f64 {
    SLEEVES.with_borrow_mut(|s| s.profile.as_mut_ptr().cast())
}

#[unsafe(no_mangle)]
pub extern "C" fn sleeve_solve(steps: usize) -> f64 {
    SLEEVES.with_borrow_mut(|s| {
        let drive = [s.offset[0], s.offset[1]];
        if steps > 30
            || drive.iter().flatten().any(|v| !(-0.1..=0.1).contains(v))
            || s.profile.iter().any(|&[r, y, g]| {
                !(0.005..=0.16).contains(&r)
                    || !(0.0..=0.28).contains(&y)
                    || !(0.0..=0.1).contains(&g)
            })
        {
            return f64::NAN;
        }
        let s = &mut **s;
        s.pattern.fit(&s.profile);
        s.solve(drive, steps)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sleeve_pins_contact_and_descent_hold_even_at_reversal() {
        let mut s = Sleeves::new();
        // Two different arm profiles, with a narrow contact region
        // on each inner sleeve and more ease on the outer arm.
        let samples = from_fn(|i| {
            let n = s.pattern.normal[i];
            let side = if i < ONE { -1. } else { 1. };
            let row = i % ONE / AROUND;
            let radius = 0.052 + 0.002 * side - 0.001 * row as f64;
            let ease = 0.001 + 0.011 * (1. + side * n[0]);
            [radius, row as f64 * 0.028, ease]
        });
        s.pattern.fit(&samples);
        let drive = [[0.024, -0.006, 0.018], [-0.02, 0.009, -0.019]];
        let before = s.pattern.predict(drive);
        assert!(s.solve(drive, 5) > 0.);
        let refined = s.offset;
        assert_ne!(refined, before);
        for (i, &x) in refined.iter().enumerate() {
            if fixed(i) {
                assert_eq!(x, [0.; 3]);
            }
            assert!(dot(x, x) <= 0.018_f64.powi(2) + 1e-15);
            if !fixed(i) {
                let n = s.pattern.normal[i];
                assert!(dot(x, n) + s.pattern.gap[i] >= -1e-12);
            }
        }
        s.solve([[0.; 3]; 2], 5);
        assert_ne!(s.offset, refined);
        s.solve(drive, 5);
        assert_eq!(s.offset, refined);
        s.solve(drive, 0);
        assert_eq!(s.offset, before);
    }

    #[test]
    fn closing_the_gap_blocks_normal_motion_but_allows_sliding() {
        let mut pattern = Pattern::new();
        let i = 2 * AROUND;
        let mut samples = [[0.047, 0.055, 0.003]; COUNT];
        for clearance in [0.003, 0.001, 0.] {
            samples[i][2] = clearance;
            pattern.fit(&samples);
            let mut delta = [0., 0.004, -0.008];
            pattern.constrain(i, &mut delta);
            assert!((delta[2] + clearance).abs() < 1e-12);
            assert_eq!(delta[1], 0.004);
            assert!((pattern.fitted[i][2] + delta[2] - samples[i][0]).abs() < 1e-12);
        }
    }

    #[test]
    fn refuse_invalid_arm_samples_before_the_optimizer_runs() {
        SLEEVES.with_borrow_mut(|s| s.profile.fill([0.045, 0.06, 0.012]));
        assert!(sleeve_solve(31).is_nan());
        for sample in [[0., 0., 0.], [0.04, -0.1, 0.], [0.04, 0.06, f64::NAN]] {
            SLEEVES.with_borrow_mut(|s| s.profile[ONE + 1] = sample);
            assert!(sleeve_solve(5).is_nan());
        }
    }
}

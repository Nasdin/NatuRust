//! Iterative NeDO solve around a fixed-time NatuRust prediction. Carry the
//! accepted history inside the solve. Seeks, repeated draws of a paused pose
//! and replay of a recorded frame all start from the same mechanical state.
use crate::{
    PAIR,
    body::{Patch, REGIONS},
    fabric::Binding,
    panel::{self, COUNT, Cut, Sheet},
};
use naturust::{Frame, Vec3};
use naturust_film::{
    Cage, PATCH,
    elastic::{add, dot, sub},
    nedo::Optimizer,
};
use std::{array::from_fn, cell::RefCell};

const SHEET: usize = REGIONS + 38;
const NODES: usize = SHEET + COUNT;
const DEFAULT_STEPS: usize = 5;
const MAX_STEPS: usize = 30;
const DT: f64 = 1. / 120.;
type State = [Vec3; NODES];
const ZERO: State = [[0.; 3]; NODES];

fn chest(side: usize) -> usize {
    REGIONS + 19 * side
}

struct Problem {
    rest: [Frame; 2],
    regions: [Patch; REGIONS],
    cage: [Cage; 2],
    sheet: Sheet,
    links: Vec<Binding>,
    inertia: [f64; NODES],
}

struct Solver {
    problem: Problem,
    optimizer: Optimizer,
}

impl Solver {
    fn new(rest: [&Frame; 2], volume_ml: f64, cut: Cut) -> Self {
        let sheet = Sheet::new(cut);
        let links = sheet.bindings(rest);
        let mut edges = vec![
            [0, 1],
            [0, 2],
            [1, 3],
            [2, 4],
            [3, 5],
            [0, 7],
            [1, 7],
            [6, 7],
            [6, 8],
            [6, 9],
            [8, 9],
            [8, 10],
            [9, 11],
            [10, 12],
            [11, 13],
        ];
        let mut triangle = |start: usize, [a, b, c]: [usize; 3]| {
            edges.extend([
                [start + a, start + b],
                [start + b, start + c],
                [start + c, start + a],
            ]);
        };
        for side in 0..2 {
            for t in PATCH {
                triangle(chest(side), t);
            }
        }
        for t in sheet.faces() {
            triangle(SHEET, t);
        }
        for side in 0..2 {
            let start = chest(side);
            edges.extend([
                [side, start + 1],
                [side + 2, start + 10],
                [6, start + 17],
                [7, start + 2],
                [side, SHEET + if side == 0 { panel::WIDTH - 1 } else { 0 }],
            ]);
        }
        for j in [7, 12, 13] {
            edges.push([chest(0) + j, chest(1) + j]);
        }
        for i in NODES - panel::WIDTH..NODES {
            edges.push([i, 6]);
        }
        for b in &links {
            for j in b.nodes {
                edges.push([chest(b.side) + j, SHEET + b.panel]);
            }
        }
        let mut optimizer = Optimizer::new(NODES, edges);
        for side in 0..2 {
            optimizer.pin(chest(side), true);
            optimizer.pin(chest(side) + 1, true);
        }
        let regions: [Patch; REGIONS] = from_fn(Patch::new);
        let inertia = from_fn(|i| {
            if i < REGIONS {
                regions[i].inertia(DT)
            } else if i < SHEET {
                volume_ml * 0.001 / (17. * DT * DT)
            } else {
                panel::MASS / (DT * DT)
            }
        });
        let problem = Problem {
            rest: rest.map(|s| *s),
            cage: rest.map(Cage::new),
            regions,
            sheet,
            links,
            inertia,
        };
        Self { optimizer, problem }
    }

    fn solve(&mut self, x: &mut State, drape: f64, iterations: usize) -> Report {
        let Self { problem, optimizer } = self;
        let predicted = *x;
        optimizer.reset();
        // The reduced limb patches have separate bone attachments.
        // Neighbor features must not move an unloaded patch off its
        // exact equilibrium, e.g. when only arm spread is changing.
        for (i, &p) in predicted[..REGIONS].iter().enumerate() {
            optimizer.pin(i, dot(p, p) < 1e-24);
        }
        for i in 0..COUNT {
            optimizer.pin(SHEET + i, drape == 0. || panel::pinned(i));
        }
        let mut current = problem.evaluate(x, &predicted, drape);
        let mut report = Report {
            initial: current.energy,
            ..Report::default()
        };
        let mut step = ZERO;
        for _ in 0..iterations {
            if current.energy <= 1e-18 {
                break;
            }
            report.iterations += 1;
            // Keep all iterates inside the clearance budget of the dense
            // collision pass. Test the full nonlinear objective after the
            // projection, never a per-coordinate quadratic proxy.
            let mut accepted = None;
            optimizer.iterate(&current.gradient, &mut step, |dx| {
                for (i, v) in dx.iter_mut().enumerate() {
                    let mut offset = sub(x[i], predicted[i]);
                    let previous = offset;
                    add(&mut offset, *v, 1.);
                    let limit = if i < REGIONS {
                        0.0013
                    } else if i < SHEET {
                        0.002
                    } else {
                        0.003
                    };
                    let norm = dot(offset, offset);
                    if norm > limit * limit {
                        let factor = limit / norm.sqrt();
                        *v = sub(offset.map(|s| s * factor), previous);
                    }
                }
                let mut candidate = *x;
                for _ in 0..8 {
                    for i in 0..NODES {
                        candidate[i] = x[i];
                        add(&mut candidate[i], dx[i], 1.);
                    }
                    let next = problem.evaluate(&candidate, &predicted, drape);
                    if next.energy.is_finite() && next.energy < current.energy {
                        accepted = Some(next);
                        *x = candidate;
                        return;
                    }
                    for v in &mut *dx {
                        *v = v.map(|s| s * 0.5);
                    }
                }
                dx.fill([0.; 3]);
            });
            if let Some(next) = accepted {
                current = next;
                report.accepted += 1;
            }
        }
        report.final_energy = current.energy;
        report.contacts = current.contacts;
        report
    }
}

struct Evaluation {
    energy: f64,
    gradient: State,
    contacts: usize,
}

impl Problem {
    fn evaluate(&self, x: &State, predicted: &State, drape: f64) -> Evaluation {
        let mut gradient = ZERO;
        let mut energy = 0.;
        let mut contacts = 0;
        for i in 0..REGIONS {
            let (e, g) = self.regions[i].energy_gradient(x[i]);
            energy += e;
            gradient[i] = g;
        }
        for side in 0..2 {
            let start = chest(side);
            let (e, g) = self.cage[side].energy_gradient(&self.rest[side], &x[start..start + 19]);
            energy += e;
            gradient[start..start + 19].copy_from_slice(&g);
        }
        if drape > 0. {
            let (e, g) = self.sheet.energy_gradient(&x[SHEET..]);
            energy += e;
            gradient[SHEET..].copy_from_slice(&g);
            for b in &self.links {
                let start = chest(b.side);
                let k = SHEET + b.panel;
                let (e, f) = b.evaluate(b.interpolate(&x[start..start + 19]), x[k], drape, [0.; 3]);
                energy += e;
                contacts += usize::from(e > 0.);
                b.distribute(&mut gradient[start..start + 19], f);
                add(&mut gradient[k], f, -1.);
            }
        }
        for i in 0..NODES {
            let delta = sub(x[i], predicted[i]);
            energy += 0.5 * self.inertia[i] * dot(delta, delta);
            add(&mut gradient[i], delta, self.inertia[i]);
        }
        Evaluation {
            energy,
            gradient,
            contacts,
        }
    }
}

#[derive(Default, Clone, Copy)]
struct Report {
    iterations: usize,
    accepted: usize,
    initial: f64,
    final_energy: f64,
    contacts: usize,
}

struct Refinement {
    input: State,
    solver: Option<Box<Solver>>,
    report: Report,
}

impl Refinement {
    fn new() -> Self {
        Self {
            input: ZERO,
            solver: None,
            report: Report::default(),
        }
    }
    fn prepare(&mut self, rest: [&Frame; 2], volume_ml: f64, cut: Cut) {
        if self.solver.as_ref().is_none_or(|solver| {
            solver.problem.rest.each_ref() != rest || solver.problem.sheet.cut != cut
        }) {
            self.solver = Some(Box::new(Solver::new(rest, volume_ml, cut)));
        }
    }
    fn solve(
        &mut self,
        rest: [&Frame; 2],
        volume_ml: f64,
        cut: Cut,
        drape: f64,
        iterations: usize,
    ) -> f64 {
        self.prepare(rest, volume_ml, cut);
        let solver = self.solver.as_mut().unwrap();
        self.report = solver.solve(&mut self.input, drape, iterations);
        self.report.initial - self.report.final_energy
    }
}

thread_local! {
    static SOLVE:RefCell<Box<Refinement>>=RefCell::new(Box::new(Refinement::new()));
}

/// Contiguous vectors in metres. Inputs and outputs share the same space.
#[unsafe(no_mangle)]
pub extern "C" fn refine_buffer() -> *mut f64 {
    SOLVE.with_borrow_mut(|s| {
        PAIR.with_borrow(|p| {
            if let Some(p) = p {
                s.prepare(
                    [p.models[0].rest(), p.models[1].rest()],
                    p.models[0].volume_ml(),
                    p.neckline
                        .as_ref()
                        .map_or(Cut::Slip, |rim| rim.panel.sheet.cut),
                );
            }
        });
        s.input.as_mut_ptr().cast()
    })
}

/// Decrease in the discrete objective, in joules.
#[unsafe(no_mangle)]
pub extern "C" fn refine(drape: f64) -> f64 {
    refine_iterations(drape, DEFAULT_STEPS)
}

#[unsafe(no_mangle)]
pub extern "C" fn refine_iterations(drape: f64, iterations: usize) -> f64 {
    if !(0.0..=1.).contains(&drape) || !(1..=MAX_STEPS).contains(&iterations) {
        return f64::NAN;
    }
    PAIR.with_borrow(|pair| {
        let Some(p) = pair else { return f64::NAN };
        SOLVE.with_borrow_mut(|s| {
            if !s
                .input
                .iter()
                .flatten()
                .all(|x| x.is_finite() && x.abs() < 2.)
            {
                return f64::NAN;
            }
            s.solve(
                [p.models[0].rest(), p.models[1].rest()],
                p.models[0].volume_ml(),
                p.neckline
                    .as_ref()
                    .map_or(Cut::Slip, |rim| rim.panel.sheet.cut),
                drape,
                iterations,
            )
        })
    })
}

/// Diagnostics for the last solve on this instance.
#[unsafe(no_mangle)]
pub extern "C" fn refine_stat(i: usize) -> f64 {
    SOLVE.with_borrow(|s| {
        let r = s.report;
        match i {
            0 => NODES as f64,
            1 => r.iterations as f64,
            2 => r.accepted as f64,
            3 => r.initial,
            4 => r.final_energy,
            5 => r.contacts as f64,
            _ => f64::NAN,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use naturust::{Config, Side};
    use naturust_film::AvatarModel;

    #[test]
    fn joint_iterations_reduce_the_nonlinear_energy_and_respect_all_pins() {
        let pair = [Side::Left, Side::Right].map(|side| {
            AvatarModel::new(
                750.,
                "none",
                Config {
                    side,
                    ..Config::adult()
                },
            )
            .unwrap()
        });
        let rest = [pair[0].rest(), pair[1].rest()];
        let mut solver = Refinement::new();
        solver.input[2] = [0.003, 0., -0.006];
        solver.input[REGIONS + 14] = [-0.008, 0.001, 0.011];
        solver.input[REGIONS + 19 + 13] = [0.005, 0.003, 0.009];
        solver.input[SHEET + 7] = [0.002, 0.004, 0.014];
        let input = solver.input;
        let reduction = solver.solve(rest, 750., Cut::Slip, 1., 5);
        assert!(reduction.is_finite() && reduction > 0.);
        let updated = solver.input;
        let mut maxima = [0_f64; 3];
        for (i, (new, old)) in updated.iter().zip(input).enumerate() {
            let j = usize::from(i >= REGIONS) + usize::from(i >= SHEET);
            let delta = naturust_film::elastic::sub(*new, old);
            maxima[j] = maxima[j].max(dot(delta, delta).sqrt());
            if j == 1 && (i - REGIONS) % 19 < 2 {
                assert_eq!(*new, old);
            }
            if j == 2 {
                let index = i - SHEET;
                if index % 15 == 0 || index % 15 == 14 || index >= 90 {
                    assert_eq!(*new, old);
                }
            }
        }
        for (travel, limit) in maxima.into_iter().zip([0.0013, 0.002, 0.003]) {
            assert!(
                travel > 0. && travel <= limit + 1e-12,
                "correction {travel}"
            );
        }
        // Repeated calls with the same shape have no display-rate history.
        solver.input = input;
        assert_eq!(solver.solve(rest, 750., Cut::Slip, 1., 5), reduction);
        assert_eq!(solver.input, updated);
        solver.input = input;
        solver.solve(rest, 750., Cut::Slip, 0., 5);
        assert_eq!(&solver.input[SHEET..], &input[SHEET..]);
    }
    #[test]
    fn joint_gradient_matches_finite_differences_including_contact() {
        let models = [Side::Left, Side::Right].map(|side| {
            AvatarModel::new(
                750.,
                "none",
                Config {
                    side,
                    ..Config::adult()
                },
            )
            .unwrap()
        });
        for cut in [Cut::Slip, Cut::Blouse] {
            let p = Solver::new(models.each_ref().map(|a| a.rest()), 750., cut).problem;
            assert!(p.links.len() >= 12);
            let mut x: State = from_fn(|i| from_fn(|j| 0.0015 * ((3 * i + j) as f64).sin()));
            for v in &mut x[REGIONS..SHEET] {
                v[2] += 0.01;
            }
            let objective = p.evaluate(&x, &ZERO, 0.63);
            assert!(objective.contacts > 0);
            let h = 1e-7;
            for i in 0..NODES {
                for k in 0..3 {
                    let original = x[i][k];
                    x[i][k] = original + h;
                    let plus = p.evaluate(&x, &ZERO, 0.63).energy;
                    x[i][k] = original - h;
                    let minus = p.evaluate(&x, &ZERO, 0.63).energy;
                    x[i][k] = original;
                    let error = ((plus - minus) / (2. * h) - objective.gradient[i][k]).abs();
                    assert!(error < 2e-7, "gradient {i}/{k}: {error}");
                }
            }
        }
    }

    #[test]
    fn input_must_be_finite_and_bounded() {
        assert!(super::super::configure(750., 0, 1.5, 1., 1));
        assert!(refine_iterations(1., 0).is_nan());
        assert!(refine_iterations(1., MAX_STEPS + 1).is_nan());
        assert!(refine_stat(6).is_nan());
        assert!(refine(1.001).is_nan());
        assert!(refine(f64::NAN).is_nan());
        SOLVE.with_borrow_mut(|s| s.input[2][0] = f64::INFINITY);
        assert!(refine(1.).is_nan());
        SOLVE.with_borrow_mut(|s| s.input[2][0] = 0.);
        assert!(refine(1.).is_finite());
    }
}

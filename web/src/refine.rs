//! One learned NeDO iteration on the visible sample. The 120 Hz predictor
//! gives the same initial guess regardless of display rate. No hidden
//! neural history leaks across a seek, a camera change or a recorded take.
use crate::{
    PAIR,
    body::{Patch, REGIONS},
    panel::{COUNT, Sheet},
};
use naturust::{Frame, Vec3};
use naturust_film::{
    Cage, PATCH,
    elastic::{add, dot},
    nedo::{Graph, Sample},
};
use std::{array::from_fn, cell::RefCell};

const SHEET: usize = REGIONS + 38;
const NODES: usize = SHEET + 21;
const INPUT: usize = SHEET + COUNT;

// The coarse panel basis has 7 columns, 3 rows and vanishes on all
// three pinned seams. The same weights restrict loads and lift updates.
fn basis(i: usize) -> impl Iterator<Item = (usize, f64)> {
    let x = (i % 15) as f64;
    let y = (i / 15) as f64;
    (0..21).filter_map(move |j| {
        let dx = (x - (1 + 2 * (j % 7)) as f64).abs();
        let dy = (y - (2 * (j / 7)) as f64).abs();
        let w = (1. - 0.5 * dx).max(0.) * (1. - 0.5 * dy).max(0.);
        (x > 0. && x < 14. && w > 0.).then_some((j + SHEET, w))
    })
}

struct Refinement {
    graph: Graph,
    regions: [Patch; REGIONS],
    sheet: Sheet,
    input: [Vec3; INPUT],
}

impl Refinement {
    fn new() -> Self {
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
        for side in 0..2 {
            let start = REGIONS + 19 * side;
            for [i, j, k] in PATCH {
                edges.extend([
                    [start + i, start + j],
                    [start + j, start + k],
                    [start + k, start + i],
                ]);
            }
            edges.extend([
                [side, start + 1],
                [side + 2, start + 10],
                [6, start + 17],
                [7, start + 2],
            ]);
            let col = if side == 0 { 5 } else { 1 };
            edges.extend([
                [start + 14, SHEET + col],
                [side, SHEET + col + 1 - side * 2],
            ]);
        }
        for j in [7, 12, 13] {
            edges.push([REGIONS + j, REGIONS + 19 + j]);
        }
        for i in 0..21 {
            let k = i + SHEET;
            if i % 7 != 6 {
                edges.push([k, k + 1]);
            }
            if i < 14 {
                edges.push([k, k + 7]);
            } else {
                edges.push([k, 6]);
            }
        }
        Self {
            graph: Graph::new(NODES, edges),
            regions: from_fn(Patch::new),
            sheet: Sheet::new(),
            input: [[0.; 3]; INPUT],
        }
    }
    fn refine(&mut self, rest: [&Frame; 2], satin: bool, drape: f64) -> f64 {
        let mut samples = [Sample::default(); NODES];
        for (i, node) in samples[..REGIONS].iter_mut().enumerate() {
            node.gradient = self.regions[i].force(self.input[i]);
        }
        for (side, model) in rest.into_iter().enumerate() {
            let start = REGIONS + 19 * side;
            // A normal fitted animation keeps a stiff attachment to
            // NatuPy. Satin permits additional travel under arm contact.
            let strain = Cage::new(model).residual(model, &self.input[start..start + 19]);
            for (i, &load) in strain.iter().enumerate() {
                let n = &mut samples[start + i];
                n.pinned = i < 2;
                n.gradient = load;
            }
        }
        if drape > 0. {
            let force = self.sheet.residual(&self.input[SHEET..]);
            for (i, f) in force.into_iter().enumerate() {
                for (j, w) in basis(i) {
                    add(&mut samples[j].gradient, f, w * drape);
                }
            }
        } else {
            for p in &mut samples[SHEET..] {
                p.pinned = true;
            }
        }
        let mut update = [[0.; 3]; NODES];
        self.graph.propose(&samples, [0.004; 3], &mut update);
        // Minimize each local quadratic along its proposed direction.
        // Reject ascent and bound corrections to the contact margin.
        let mut reduction = 0.;
        for (i, v) in update.iter_mut().enumerate() {
            let norm = dot(*v, *v);
            let gradient = dot(samples[i].gradient, *v);
            if norm < 1e-20 || gradient >= 0. || !norm.is_finite() {
                *v = [0.; 3];
                continue;
            }
            let (stiffness, limit): (f64, f64) = if i < REGIONS {
                (64., 0.0013)
            } else if i < SHEET {
                if satin {
                    (128., 0.002)
                } else {
                    (240., 0.00075)
                }
            } else {
                (42., 0.003)
            };
            let step = (-gradient / (norm * stiffness))
                .min(1.)
                .min(limit / norm.sqrt());
            reduction -= step * (gradient + 0.5 * step * norm * stiffness);
            *v = v.map(|x| x * step);
            if i < SHEET {
                add(&mut self.input[i], *v, 1.);
            }
        }
        if drape > 0. {
            for i in 0..COUNT {
                for (k, w) in basis(i) {
                    add(&mut self.input[SHEET + i], update[k], w * drape);
                }
            }
        }
        reduction
    }
}

thread_local! {
    static SOLVE:RefCell<Box<Refinement>>=RefCell::new(Box::new(Refinement::new()));
}

/// Contiguous vectors in metres. Inputs and outputs share the same space.
#[unsafe(no_mangle)]
pub extern "C" fn refine_buffer() -> *mut f64 {
    SOLVE.with_borrow_mut(|s| s.input.as_mut_ptr().cast())
}

#[unsafe(no_mangle)]
pub extern "C" fn refine(satin: bool, drape: f64) -> f64 {
    if !(0.0..=1.).contains(&drape) {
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
            s.refine([p.models[0].rest(), p.models[1].rest()], satin, drape)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use naturust::{Config, Side};
    use naturust_film::AvatarModel;

    #[test]
    fn a_joint_step_descends_its_local_model_and_respects_all_pins() {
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
        let reduction = solver.refine(rest, true, 1.);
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
        assert_eq!(solver.refine(rest, true, 1.), reduction);
        assert_eq!(solver.input, updated);
        solver.input = input;
        solver.refine(rest, false, 0.);
        assert_eq!(&solver.input[SHEET..], &input[SHEET..]);
    }
    #[test]
    fn input_must_be_finite_and_bounded() {
        assert!(super::super::configure(750., 0, 1.5, 1., 1));
        assert!(refine(true, 1.001).is_nan());
        assert!(refine(true, f64::NAN).is_nan());
        SOLVE.with_borrow_mut(|s| s.input[2][0] = f64::INFINITY);
        assert!(refine(true, 1.).is_nan());
        SOLVE.with_borrow_mut(|s| s.input[2][0] = 0.);
        assert!(refine(true, 1.).is_finite());
    }
}

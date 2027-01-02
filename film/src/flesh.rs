//! Coarse volume under the 19 reconstructed surface positions.
//! Each cell joins three anatomical markers to a compliant internal node.
//! This is a character rig. The source fit contains no interior elements.
use crate::elastic::{Solid, add, sub};
use naturust::{Frame, Vec3};
use std::array::from_fn;

pub const PATCH: [[usize; 3]; 23] = [
    [0, 2, 3],
    [0, 3, 1],
    [1, 3, 4],
    [2, 7, 8],
    [2, 8, 3],
    [3, 8, 9],
    [3, 9, 4],
    [4, 9, 10],
    [4, 10, 5],
    [5, 10, 11],
    [5, 11, 6],
    [7, 12, 13],
    [7, 13, 8],
    [8, 13, 14],
    [8, 14, 9],
    [9, 14, 15],
    [9, 15, 10],
    [10, 15, 16],
    [10, 16, 11],
    [12, 17, 13],
    [13, 17, 18],
    [13, 18, 14],
    [14, 18, 15],
];
#[derive(Clone)]
pub struct Cage {
    cells: Vec<Solid>,
    center: Vec3,
    diagonal: [f64; 20],
}

impl Cage {
    pub fn new(rest: &Frame) -> Self {
        let mut points = [[0.; 3]; 20];
        points[..19].copy_from_slice(&rest.0);
        let mut center = [0.; 3];
        for &p in &rest.0 {
            add(&mut center, p, 1. / 19.);
        }
        center[2] *= 0.62;
        center[0] *= 0.86;
        points[19] = center;
        let mut diagonal = [0.; 20];
        let cells = PATCH
            .into_iter()
            .filter_map(|[a, b, c]| {
                let tet = Solid::new([a, b, c, 19], &points)?;
                tet.stiffness(&mut diagonal, 1.);
                Some(tet)
            })
            .collect();
        Self {
            cells,
            center,
            diagonal,
        }
    }

    /// Residual elastic load on the surface (newtons) for a display solve.
    pub fn residual(&self, rest: &Frame, moved: &[Vec3]) -> [Vec3; 19] {
        self.energy_gradient(rest, moved).1
    }

    /// Potential in joules and its derivative with respect to the nineteen
    /// surface displacements, including the movement of the interior node.
    pub fn energy_gradient(&self, rest: &Frame, moved: &[Vec3]) -> (f64, [Vec3; 19]) {
        let mut x = [[0.; 3]; 20];
        for i in 0..19 {
            x[i] = rest.0[i];
            add(&mut x[i], moved[i], 1.);
        }
        x[19] = self.center;
        for &i in &[8, 9, 13, 14] {
            add(&mut x[19], moved[i], 0.115);
        }
        let mut gradient = [[0.; 3]; 20];
        let mut energy = 0.;
        for t in &self.cells {
            energy += t.accumulate(&x, &mut gradient, 140., 980.);
        }
        let center = gradient[19];
        for i in [8, 9, 13, 14] {
            add(&mut gradient[i], center, 0.115);
        }
        (energy, from_fn(|i| gradient[i]))
    }

    /// The per-node anchor stiffness represents the fit. Free surface
    /// nodes can redistribute pressure. A posterior node follows the bulk
    /// at reduced amplitude to preserve shear against the rib cage.
    pub fn solve(&self, rest: &Frame, moved: &mut Frame, bulk: Vec3, softness: f64) {
        // Preserve a bit-exact still frame, including before pre-roll.
        if bulk == [0.; 3] && moved.as_slice().iter().all(|&x| x == 0.) {
            return;
        }
        let mut points = [[0.; 3]; 20];
        for (i, p) in points[..19].iter_mut().enumerate() {
            *p = rest.0[i];
            add(p, moved.0[i], 1.);
        }
        points[19] = self.center;
        add(&mut points[19], bulk, 0.00034);
        let target = points;
        let mu = 210. / softness.max(0.55);
        let lambda = mu * 7.;
        for _ in 0..4 {
            let mut gradient = [[0.; 3]; 20];
            for tet in &self.cells {
                tet.accumulate(&points, &mut gradient, mu, lambda);
            }
            for i in 0..20 {
                let k = if i < 2 || i == 19 { 185. } else { 30. };
                let inv = 0.56 / (k + self.diagonal[i] * (lambda + 2. * mu));
                add(&mut gradient[i], sub(points[i], target[i]), k);
                for j in 0..3 {
                    points[i][j] -= (gradient[i][j] * inv).clamp(-0.0025, 0.0025);
                }
            }
        }
        for (i, p) in moved.0.iter_mut().enumerate() {
            *p = from_fn(|k| points[i][k] - rest.0[i][k]);
        }
    }
}

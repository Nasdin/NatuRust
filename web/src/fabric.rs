//! Transfer between the pattern and the fitted surface. A material point
//! samples a triangle, so its reaction splits between the same three nodes.
//! Coordinates and displacements are in the thorax frame, in metres.
use naturust::{Frame, Vec3};
use naturust_film::{
    PATCH,
    elastic::{add, contact, cross, dot, sub},
};

#[derive(Clone, Copy)]
pub(super) struct Binding {
    pub panel: usize,
    pub side: usize,
    pub nodes: [usize; 3],
    weights: Vec3,
    normal: Vec3,
}

impl Binding {
    /// Cast in +Z through the cut pattern and take the outermost triangle.
    /// Bind once per fit. Do not change neighbors as the cloth stretches.
    pub fn fit(panel: usize, point: Vec3, rest: [&Frame; 2]) -> Option<Self> {
        let side = usize::from(point[0] < 0.);
        let mut front = 0.;
        let mut hit = None;
        for nodes in PATCH {
            let [a, b, c] = nodes.map(|j| rest[side].0[j]);
            let (u, v, q) = (sub(b, a), sub(c, a), sub(point, a));
            let n = cross(u, v);
            if n[2].abs() < 1e-10 {
                continue;
            }
            let s = cross(q, v)[2] / n[2];
            let t = cross(u, q)[2] / n[2];
            let weights = [1. - s - t, s, t];
            if weights.iter().any(|&w| w < -1e-9) {
                continue;
            }
            let depth = a[2] + s * u[2] + t * v[2];
            if depth <= front {
                continue;
            }
            front = depth;
            let k = n[2].signum() / dot(n, n).sqrt();
            hit = Some(Self {
                panel,
                side,
                nodes,
                weights,
                normal: n.map(|x| x * k),
            });
        }
        hit
    }

    pub fn interpolate(&self, side: &[Vec3]) -> Vec3 {
        let mut p = [0.; 3];
        for (j, w) in self.nodes.into_iter().zip(self.weights) {
            add(&mut p, side[j], w);
        }
        p
    }

    pub fn distribute(&self, g: &mut [Vec3], force: Vec3) {
        for (j, w) in self.nodes.into_iter().zip(self.weights) {
            add(&mut g[j], force, w);
        }
    }

    /// Elastic potential and force on the cloth. Integrate the same
    /// pressure law above and below the saturation distance. Sliding
    /// friction is dissipative and only used for the dynamic update.
    pub fn evaluate(&self, body: Vec3, cloth: Vec3, slack: f64, mut slip: Vec3) -> (f64, Vec3) {
        const RADIUS: f64 = 0.008;
        let gap = 0.001 + 0.007 * slack;
        let depth = dot(sub(body, cloth), self.normal) - gap;
        if depth <= 0. {
            return (0., [0.; 3]);
        }
        let stiffness = 12. + 50. * (1. - slack).powi(2);
        let span = depth.min(RADIUS);
        let energy = stiffness * (span.powi(3) / (3. * RADIUS) + RADIUS * (depth - span));
        let along = dot(slip, self.normal);
        add(&mut slip, self.normal, -along);
        let (pressure, mut force) = contact(depth, RADIUS, stiffness, 0.3, slip, 0.0005);
        add(&mut force, self.normal, pressure);
        (energy, force)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cloth_force_balances_the_three_tissue_reactions_and_cannot_attract() {
        let b = Binding {
            panel: 1,
            side: 0,
            nodes: [0, 1, 2],
            weights: [0.15, 0.55, 0.30],
            normal: [0.6, 0., 0.8],
        };
        for d in [-0.005, 0.009, 0.024] {
            let x = b.normal.map(|s| s * d);
            let (e, f) = b.evaluate(x, [0.; 3], 0.5, [0.; 3]);
            let mut total = f;
            let mut reaction = [[0.; 3]; 3];
            b.distribute(&mut reaction, f);
            for r in reaction {
                add(&mut total, r, -1.);
            }
            assert!(dot(total, total) < 1e-26);
            for j in 0..3 {
                let mut p = x;
                p[j] += 1e-7;
                let next = b.evaluate(p, [0.; 3], 0.5, [0.; 3]).0;
                p[j] -= 2e-7;
                let prev = b.evaluate(p, [0.; 3], 0.5, [0.; 3]).0;
                assert!(((next - prev) / 2e-7 - f[j]).abs() < 1e-9);
            }
            if d < 0. {
                assert_eq!((e, f), (0., [0.; 3]));
            } else {
                let (_, drag) = b.evaluate(x, [0.; 3], 0.5, [0., 0.002, 0.]);
                assert!(e > 0. && drag[1] < 0. && dot(f, b.normal) > 0.);
            }
        }
    }
}

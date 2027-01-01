//! Small local elements for the character and hanging panel, in SI units.
//! Energy models adapted in Rust from NeDO (Zhou et al., 2026), with a
//! different topology, rest angles and solver. See THIRD_PARTY_NOTICES.md.
use naturust::Vec3;
use std::array::from_fn;

#[inline]
pub fn sub(a: Vec3, b: Vec3) -> Vec3 {
    from_fn(|k| a[k] - b[k])
}
#[inline]
pub fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
#[inline]
pub fn cross([a, b, c]: Vec3, [x, y, z]: Vec3) -> Vec3 {
    [b * z - c * y, c * x - a * z, a * y - b * x]
}
#[inline]
pub fn add(a: &mut Vec3, b: Vec3, scale: f64) {
    for k in 0..3 {
        a[k] += b[k] * scale;
    }
}

#[derive(Clone, Copy)]
pub struct Solid {
    pub nodes: [usize; 4],
    // Gradients of the linear shape functions in material coordinates.
    basis: [Vec3; 4],
    volume: f64,
}

impl Solid {
    pub fn new(nodes: [usize; 4], rest: &[Vec3]) -> Option<Self> {
        let [a, b, c, d] = nodes.map(|i| rest[i]);
        let [e, f, g] = [b, c, d].map(|v| sub(v, a));
        let det = dot(e, cross(f, g));
        // Reject thin slivers. An inverse rest matrix amplifies any error
        // on a nearly coplanar cell, especially on the smallest fit.
        if det.abs() < 0.025 * (dot(e, e) * dot(f, f) * dot(g, g)).sqrt().max(1e-14) {
            return None;
        }
        let [u, v, w] = [cross(f, g), cross(g, e), cross(e, f)].map(|row| row.map(|x| x / det));
        Some(Self {
            nodes,
            basis: [from_fn(|k| -u[k] - v[k] - w[k]), u, v, w],
            volume: det.abs() / 6.,
        })
    }

    /// Stable neo-Hookean energy with a stress-free reference state. The
    /// cofactor form remains finite for singular and inverted elements.
    pub fn accumulate(&self, x: &[Vec3], grad: &mut [Vec3], shear: f64, lambda: f64) -> f64 {
        let [a, b, c, d] = self.nodes.map(|i| x[i]);
        let edge = [b, c, d].map(|v| sub(v, a));
        let f: [Vec3; 3] = from_fn(|k| {
            let mut v = [0.; 3];
            for (j, e) in edge.iter().enumerate() {
                add(&mut v, *e, self.basis[j + 1][k]);
            }
            v
        });
        let cof = [cross(f[1], f[2]), cross(f[2], f[0]), cross(f[0], f[1])];
        let volume_error = dot(f[0], cof[0]) - 1.;
        let pressure = lambda * volume_error - shear;
        for (i, col) in f.into_iter().enumerate() {
            let stress = from_fn(|j| self.volume * (shear * col[j] + pressure * cof[i][j]));
            for (&node, shape) in self.nodes.iter().zip(&self.basis) {
                add(&mut grad[node], stress, shape[i]);
            }
        }
        let stretch = f.into_iter().map(|e| dot(e, e)).sum::<f64>() - 3.;
        0.5 * self.volume * (shear * (stretch - 2. * volume_error) + lambda * volume_error.powi(2))
    }

    pub fn stiffness(&self, diag: &mut [f64], scale: f64) {
        for (&node, b) in self.nodes.iter().zip(&self.basis) {
            diag[node] += self.volume * dot(*b, *b) * scale;
        }
    }
}

#[derive(Clone, Copy)]
pub struct Face {
    pub nodes: [usize; 3],
    basis: [[f64; 2]; 3],
    pub area: f64,
}

impl Face {
    pub fn new(nodes: [usize; 3], rest: &[Vec3]) -> Self {
        let [a, b, c] = nodes.map(|i| rest[i]);
        let u = sub(b, a);
        let v = sub(c, a);
        let l = dot(u, u).sqrt();
        let n = cross(u, v);
        let height = dot(n, n).sqrt() / l;
        assert!(l > 1e-8 && height > 1e-8);
        let skew = dot(u, v) / (l * l * height);
        Self {
            nodes,
            basis: [
                [-1. / l, skew - 1. / height],
                [1. / l, -skew],
                [0., 1. / height],
            ],
            area: 0.5 * l * height,
        }
    }
    /// A rotation costs nothing. Changing aspect and changing area have
    /// separate penalties. An area floor keeps a folded sheet finite.
    pub fn accumulate(&self, x: &[Vec3], grad: &mut [Vec3], shear: f64, bulk: f64) -> f64 {
        let [a, b, c] = self.nodes.map(|i| x[i]);
        let u = sub(b, a).map(|v| v * self.basis[1][0]);
        let mut v = sub(c, a).map(|s| s * self.basis[2][1]);
        add(&mut v, sub(b, a), self.basis[1][1]);
        let n = cross(u, v);
        let area = dot(n, n).sqrt().max(1e-10);
        let pressure = (bulk * (area - 1.) - shear) / area;
        let mut du = u.map(|s| s * shear);
        let mut dv = v.map(|s| s * shear);
        add(&mut du, cross(v, n), pressure);
        add(&mut dv, cross(n, u), pressure);
        for (&node, &[s, t]) in self.nodes.iter().zip(&self.basis) {
            add(&mut grad[node], du, self.area * s);
            add(&mut grad[node], dv, self.area * t);
        }
        0.5 * self.area * (shear * (dot(u, u) + dot(v, v) - 2. * area) + bulk * (area - 1.).powi(2))
    }
}

pub struct Hinge {
    // Shared edge, followed by the two opposite vertices.
    pub nodes: [usize; 4],
    pub rest_angle: f64,
}

impl Hinge {
    /// Signed dihedral bending. Suppress only a collapsed hinge. The
    /// adjacent faces still supply their stretch and area gradients.
    pub fn accumulate(&self, x: &[Vec3], grad: &mut [Vec3], stiffness: f64) -> f64 {
        let [a, b, c, d] = self.nodes.map(|i| x[i]);
        let edge = sub(b, a);
        let u = sub(c, a);
        let v = sub(d, a);
        let m = cross(edge, u);
        let n = cross(v, edge);
        let sq = dot(edge, edge);
        let l = sq.sqrt();
        let area1 = dot(m, m);
        let area2 = dot(n, n);
        if area1.min(area2) < 1e-18 || sq < 1e-16 {
            return 0.;
        }
        let theta = (dot(edge, cross(m, n)) / l).atan2(dot(m, n));
        let t = theta - self.rest_angle;
        let t = if t.abs() > std::f64::consts::PI {
            t - t.signum() * std::f64::consts::TAU
        } else {
            t
        };
        for (i, dir, k, p) in [(2, m, area1, u), (3, n, area2, v)] {
            let ratio = dot(p, edge) / sq;
            let s = -stiffness * t * l / k;
            add(&mut grad[self.nodes[i]], dir, s);
            add(&mut grad[self.nodes[0]], dir, s * (ratio - 1.));
            add(&mut grad[self.nodes[1]], dir, -s * ratio);
        }
        0.5 * stiffness * t * t
    }
}

/// Normal force and regularized Coulomb friction for relative displacement
/// in the contact plane. Static friction tends continuously to zero at rest.
pub fn contact(
    depth: f64,
    radius: f64,
    stiffness: f64,
    friction: f64,
    slip: Vec3,
    epsilon: f64,
) -> (f64, Vec3) {
    let load = stiffness * depth.clamp(0., radius).powi(2) / radius;
    let span = dot(slip, slip).sqrt();
    let blend = (span / epsilon).min(1.);
    let gain = -friction * load * blend * (2. - blend) / span.max(1e-15);
    (load, slip.map(|v| v * gain))
}

#[cfg(test)]
mod tests {
    use super::*;
    const REST: [Vec3; 4] = [
        [0.01, 0., 0.02],
        [0.04, -0.003, 0.01],
        [0.015, 0.022, 0.018],
        [0.01, -0.03, 0.04],
    ];
    type Positions = [Vec3; 4];

    fn check(energy: impl Fn(&Positions, &mut Positions) -> f64) {
        let mut x = REST;
        x[2][2] += 0.009;
        x[0][1] -= 0.005;
        let mut g = [[0.; 3]; 4];
        let result = energy(&x, &mut g);
        assert!(result > 0.);
        for k in 0..3 {
            assert!(g.iter().map(|f| f[k]).sum::<f64>().abs() < 1e-10);
            for i in 0..4 {
                let eval = |dir: f64| {
                    let mut y = x;
                    y[i][k] += dir * 1e-7;
                    energy(&y, &mut [[0.; 3]; 4])
                };
                let numeric = (eval(1.) - eval(-1.)) / 2e-7;
                assert!(
                    (numeric - g[i][k]).abs() < 2e-7,
                    "{i}/{k}: {numeric} vs {}",
                    g[i][k]
                );
            }
        }
    }

    #[test]
    fn derivatives_match_energy_and_internal_forces_balance() {
        let solid = Solid::new([0, 1, 2, 3], &REST).unwrap();
        check(|p, g| solid.accumulate(p, g, 920., 8050.));
        let panel = Face::new([0, 1, 2], &REST);
        check(|p, g| panel.accumulate(p, g, 12., 32.));
        let hinge = Hinge {
            nodes: [0, 1, 2, 3],
            rest_angle: -0.12,
        };
        check(|p, g| hinge.accumulate(p, g, 0.0004));
    }

    #[test]
    fn rigid_transforms_cost_zero_and_collapses_remain_finite() {
        let solid = Solid::new([0, 1, 2, 3], &REST).unwrap();
        let panel = Face::new([0, 1, 2], &REST);
        let moved = REST.map(|[x, y, z]| [y + 0.3, 0.5 - x, z - 0.13]);
        let mut g = [[0.; 3]; 4];
        assert!(solid.accumulate(&moved, &mut g, 500., 5000.).abs() < 1e-12);
        assert!(panel.accumulate(&moved, &mut g, 12., 32.).abs() < 1e-12);
        assert!(g.iter().flatten().all(|x| x.abs() < 1e-10));
        let flat = [[0.; 3]; 4];
        assert!(Solid::new([0, 1, 2, 3], &flat).is_none());
        assert!(solid.accumulate(&flat, &mut g, 500., 5000.).is_finite());
        assert!(panel.accumulate(&flat, &mut g, 12., 32.).is_finite());
        assert!(g.iter().flatten().all(|x| x.is_finite()));
    }

    #[test]
    fn unilateral_friction_opposes_slip_and_never_exceeds_load_limit() {
        let f = |depth, dx| contact(depth, 0.006, 1200., 0.35, [dx, 0., 0.], 0.001);
        assert_eq!(f(-0.001, 0.003), (0., [0.; 3]));
        let (load, drag) = f(0.003, 0.002);
        assert!(load > 0. && drag[0] < 0.);
        assert!((drag[0] + 0.35 * load).abs() < 1e-12);
        assert_eq!(f(0.003, 0.).1, [0.; 3]);
        assert!(f(0.003, 0.0001).1[0] > drag[0]);
    }
}

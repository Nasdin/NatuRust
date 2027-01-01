//! Five coupled modes with unilateral straps. Damping is implicit, so each
//! substep solves a small positive definite system for the new velocity.
use crate::{
    Drive, GRAVITY, Vec3,
    fit::{Fit, Matrix, Modes, Strap},
    math::{cross, dot, sum},
};
use std::array::from_fn;

const MAX_STEP: f64 = 0.002;

#[derive(Clone)]
pub(crate) struct Dynamics {
    fit: &'static Fit,
    stiffness: Matrix,
    damping: Matrix,
    straps: [(Strap, f64); 12],
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Motion {
    pub z: Modes,
    pub v: Modes,
}

impl Dynamics {
    pub fn new(fit: &'static Fit, softness: f64, damping: f64) -> Self {
        let scale = 1.0 / softness.sqrt();
        let straps = fit.straps.map(|mut s| {
            s.direction = s.direction.map(|x| x * scale);
            s.damping *= damping;
            let preload = hinge(-s.slack, fit.corner).0;
            (s, preload)
        });
        Self {
            fit,
            straps,
            stiffness: fit.stiffness.map(|row| row.map(|x| x / softness)),
            damping: fit.damping.map(|row| row.map(|x| x * damping)),
        }
    }

    pub fn advance(&self, motion: &mut Motion, dt: f64, start: (Drive, f64), end: (Drive, f64)) {
        let n = ((dt / MAX_STEP - 1e-9).ceil() as usize).max(1);
        let h = dt / n as f64;
        for i in 0..n {
            let t = (i as f64 + 0.5) / n as f64;
            let drive = from_fn(|k| start.0[k] + (end.0[k] - start.0[k]) * t);
            let arm = start.1 + (end.1 - start.1) * t;
            self.substep(motion, h, drive, arm);
        }
    }

    fn substep(&self, motion: &mut Motion, h: f64, drive: Drive, arm: f64) {
        let Motion { z, v } = *motion;
        let c = self.fit;
        let [_, _, _, wx, wy, wz, ax, ay, az] = drive;
        let alpha = [ax, ay, az];
        let ww = [wx * wx, wy * wy, wz * wz, wx * wy, wy * wz, wx * wz];
        // Transform modal position and velocity to the moving tissue centre.
        let project =
            |mode: Modes| -> Vec3 { from_fn(|i| sum((0..5).map(|k| c.force[k][i] * mode[k]))) };
        let offset = project(z);
        let center = from_fn(|i| c.center[i] + offset[i]);
        let u = specific_force(drive, center, project(v));
        let mut g: Modes = from_fn(|k| {
            let load = sum((0..3).map(|i| c.force[k][i] * u[i] + c.spin[k][i] * alpha[i]));
            c.arm[k] * arm + dot(&c.spin_squared[k], &ww) + load - dot(&self.stiffness[k], &z)
        });
        let mut m: Matrix = from_fn(|k| from_fn(|j| f64::from(k == j) + h * self.damping[k][j]));
        for (strap, preload) in &self.straps {
            let dir = strap.direction;
            let (pull, slope) = hinge(dot(&dir, &z) - strap.slack, c.corner);
            let hd = h * strap.damping * slope;
            for k in 0..5 {
                g[k] -= dir[k] * (pull - preload);
                let factor = hd * dir[k];
                for (cell, direction) in m[k].iter_mut().zip(dir) {
                    *cell += factor * direction;
                }
            }
        }
        let size = dot(&z, &z).sqrt();
        if size > c.stop_radius {
            let stop = c.stop_stiffness * (size - c.stop_radius) / size;
            for k in 0..5 {
                g[k] -= stop * z[k];
            }
        }
        motion.v = solve(m, from_fn(|i| v[i] + h * g[i]));
        motion.z = from_fn(|i| z[i] + h * motion.v[i]);
    }
}

// The smooth positive part of x and its slope, sharing the square root.
fn hinge(x: f64, width: f64) -> (f64, f64) {
    let r = (x * x + width * width).sqrt();
    (0.5 * (x + r), 0.5 * (1.0 + x / r))
}

pub(crate) fn specific_force(d: Drive, r: Vec3, velocity: Vec3) -> Vec3 {
    let [_, _, _, wx, wy, wz, ax, ay, az] = d;
    let w = [wx, wy, wz];
    let euler = cross([ax, ay, az], r);
    let centrifugal = cross(w, cross(w, r));
    let coriolis = cross(w, velocity);
    let mut u = from_fn(|i| d[i] - euler[i] - centrifugal[i] - 2.0 * coriolis[i]);
    u[1] += GRAVITY;
    u
}

/// Gaussian elimination without pivoting. The damped mass matrix is positive definite.
fn solve(mut a: Matrix, mut b: Modes) -> Modes {
    for k in 0..5 {
        let pivot = a[k];
        for j in k + 1..5 {
            let q = a[j][k] / pivot[k];
            for (entry, other) in a[j][k + 1..].iter_mut().zip(&pivot[k + 1..]) {
                *entry -= q * other;
            }
            b[j] -= q * b[k];
        }
    }
    let mut x = [0.0; 5];
    for k in (0..5).rev() {
        let rest = sum((k + 1..5).map(|i| a[k][i] * x[i]));
        x[k] = (b[k] - rest) / a[k][k];
    }
    x
}

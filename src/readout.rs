//! Map the five simulation modes to 19 three-dimensional displacements.
use crate::{
    Drive, Error, Frame, GRAVITY, Vec3,
    dynamics::Motion,
    fit::{Extra, Fit},
    math::{dot, lag, saturate, sum},
};
use std::array::from_fn;

fn limit(x: f64, scale: f64) -> f64 {
    x / (1.0 + (x / scale).powi(2)).sqrt()
}

pub(crate) fn read(fit: &Fit, motion: Motion, arm: f64, force: Vec3) -> Frame {
    let mut f = [0.0; 31];
    f[..5].copy_from_slice(&motion.z);
    f[5] = arm;
    let bent = motion.z.map(|x| limit(x, fit.bend_limit));
    let mut k = 6;
    for (i, x) in bent.iter().enumerate() {
        for y in &bent[i..] {
            f[k] = x * y;
            k += 1;
        }
    }
    if !fit.short {
        f[21] = arm * arm.abs();
        f[22] = arm * arm;
        f[23..28].copy_from_slice(&motion.v.map(|x| limit(x, 0.9)));
        f[28..].copy_from_slice(&force.map(|x| limit(x, 23.0)));
    }
    Frame(from_fn(|i| {
        let point = &fit.points[i];
        let mut d = from_fn(|axis| dot(&point.weights[axis], &f));
        let size = dot(&d, &d).sqrt();
        let cap = point.limit;
        if size > cap {
            let half = 0.5 * cap;
            let bounded = cap + half * (1.0 - (-(size - cap) / half).exp());
            d = d.map(|x| x * bounded / size);
        }
        d
    }))
}

/// The 400 mL bra was fitted separately. Its three corrections precede
/// the common history correction, and have their own persistent memory.
#[derive(Clone, Copy)]
pub(crate) struct Memory {
    last: [f64; 7],
    last_energy: f64,
    energy: f64,
    lags: [[f64; 7]; 3],
}

impl Extra {
    pub fn correct(
        &self,
        memory: &mut Option<Memory>,
        dt: f64,
        input: (Drive, f64),
        motion: Motion,
        frame: &mut Frame,
    ) -> Result<(), Error> {
        let (d, p) = input;
        let x = [
            p,
            d[0],
            d[1] + GRAVITY,
            d[2],
            d[6] * 0.1,
            d[7] * 0.1,
            d[8] * 0.1,
        ];
        let energy = sum(x[1..].iter().map(|v| v * v)) + self.arm_weight * p * p;
        // An infinite input energy could otherwise hide behind a finite gate
        // and poison subsequent samples, even after all motion has stopped.
        if !energy.is_finite() {
            return Err(Error::Overflow);
        }
        let state = if let Some(s) = memory {
            s.energy = lag(&[s.energy], &[s.last_energy], &[energy], dt, 0.13)[0];
            for (stage, tau) in s.lags.iter_mut().zip(self.tau) {
                *stage = lag(stage, &s.last, &x, dt, tau);
            }
            s.last = x;
            s.last_energy = energy;
            s
        } else {
            memory.insert(Memory {
                last: x,
                last_energy: energy,
                energy,
                lags: [x; 3],
            })
        };
        let q = state.energy;
        if !q.is_finite() {
            return Err(Error::Overflow);
        }
        let [a, b, c] = state.lags;
        let gate = 1.0 / (1.0 + q.max(0.0) / self.level.powi(2));
        let arm = [a[0], b[0], c[0], p - a[0]];
        let mut slow = [0.0; 26];
        slow[..4].copy_from_slice(&arm);
        slow[4..7].copy_from_slice(&state.lags.map(|s| s[0] * s[0].abs()));
        slow[7..10].copy_from_slice(&state.lags.map(|s| s[0].powi(2)));
        slow[10..14].copy_from_slice(&arm.map(|t| gate * t));
        let mut fast = [0.0; 28];
        fast[..5].copy_from_slice(&motion.z.map(|t| saturate(t / 0.009)));
        fast[5..10].copy_from_slice(&motion.v.map(|t| saturate(t / 0.28)));
        fast[10..16].copy_from_slice(&[p, a[0], b[0], c[0], p.abs() * p, p * p]);
        for (i, t) in a[1..].iter().chain(&b[1..]).enumerate() {
            slow[14 + i] = gate * t * 0.1;
            fast[16 + i] = 0.1 * t;
        }
        let weight = 1.0 / (1.0 + (q.max(0.0) / self.vertical_level.powi(2)).powi(2));
        let ratio = 1.0 - self.vertical_soften / (1.0 + (q / 16.0).powi(2));
        for (i, value) in frame.0.as_flattened_mut().iter_mut().enumerate() {
            let base = *value;
            *value += 0.001 * dot(&self.memory_weights[i], &slow);
            if i % 3 == 1 {
                *value += weight * ((1.0 + self.vertical[i / 3]) * base - *value);
            }
            *value += 0.001 * dot(&self.state_weights[i], &fast);
            if i % 3 == 1 {
                *value *= ratio;
            }
        }
        Ok(())
    }
}

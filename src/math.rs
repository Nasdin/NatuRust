use crate::Vec3;
use std::array::from_fn;

/// Neumaier compensated summation, matching Python 3.12's finite-float sum.
/// The long, mixed-sign readout rows are particularly sensitive to rounding.
#[inline]
pub(crate) fn sum(terms: impl Iterator<Item = f64>) -> f64 {
    let (mut hi, mut lo) = (0.0_f64, 0.0);
    for term in terms {
        let next = hi + term;
        lo += if hi.abs() >= term.abs() {
            (hi - next) + term
        } else {
            (term - next) + hi
        };
        hi = next;
    }
    if lo != 0. && lo.is_finite() {
        hi + lo
    } else {
        hi
    }
}

#[inline]
pub(crate) fn dot<const N: usize>(a: &[f64; N], b: &[f64; N]) -> f64 {
    sum(a.iter().zip(b).map(|(x, y)| x * y))
}

pub(crate) fn cross([x, y, z]: Vec3, [a, b, c]: Vec3) -> Vec3 {
    [y * c - z * b, z * a - x * c, x * b - y * a]
}

pub(crate) fn saturate(x: f64) -> f64 {
    x / (1.0 + x * x).sqrt()
}

/// Exact first-order response to a linearly varying input over one frame.
pub(crate) fn lag<const N: usize>(
    old: &[f64; N],
    start: &[f64; N],
    end: &[f64; N],
    dt: f64,
    tau: f64,
) -> [f64; N] {
    let q = dt / tau;
    let e = (-q).exp();
    let m = -(-q).exp_m1() / q;
    from_fn(|i| e * old[i] + (m - e) * start[i] + (1.0 - m) * end[i])
}

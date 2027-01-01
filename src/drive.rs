//! Convert world-space thorax poses to body-space kinematics.
use crate::{
    Drive, Error, GRAVITY, Rotation, Vec3,
    math::{dot, sum},
};
use std::array::from_fn;

/// Convert upper-arm angles in degrees (hanging = 0, forward positive)
/// to a signed input. A difference of 62° reaches the limit.
pub fn arm_swing(left_deg: f64, right_deg: f64) -> f64 {
    ((left_deg - right_deg) / 62.0).clamp(-1.0, 1.0)
}

/// Convert at least three poses sampled at a constant frame rate to drives.
///
/// Positions are world-space metres, y up. Rotation columns are the body's
/// left, up and forward axes. For an in-place loop omit the repeated final
/// frame and set `looping` to true. Smooth captured positions before deriving
/// acceleration. Large jumps in rotation are outside the fitted regime.
pub fn drive_from_poses(
    positions: &[Vec3],
    rotations: &[Rotation],
    fps: f64,
    looping: bool,
) -> Result<Vec<Drive>, Error> {
    let n = positions.len();
    if n < 3
        || n != rotations.len()
        || fps <= 0.0
        || !fps.is_finite()
        || !positions
            .iter()
            .flatten()
            .chain(rotations.iter().flatten().flatten())
            .all(|x| x.is_finite())
    {
        return Err(Error::Poses);
    }
    let h = 1.0 / fps;
    if !h.is_finite() || !(h * h).is_normal() {
        return Err(Error::Overflow);
    }
    let pad = if looping { 12 } else { 0 };
    let count = n + 2 * pad;
    let index = |i: usize| (i + n - pad % n) % n;
    let acc = spline_acceleration(count, |i| positions[index(i)], h);
    let turn: Vec<Vec3> = (0..count - 1)
        .map(|i| {
            let a = rotations[index(i)];
            let b = rotations[index(i + 1)];
            // a^T b expresses the relative rotation in the local frame.
            let relative = from_fn(|r| from_fn(|c| sum((0..3).map(|k| a[k][r] * b[k][c]))));
            Ok(rotation_vector(relative)?.map(|x| x / h))
        })
        .collect::<Result<_, Error>>()?;

    (pad..pad + n)
        .map(|i| {
            let [x, y, z] = acc[i];
            let world = [-x, -y - GRAVITY, -z];
            let r = rotations[index(i)];
            let mut d = [0.0; 9];
            let prev = turn[i.saturating_sub(1)];
            let next = turn[i.min(turn.len() - 1)];
            let k = i.clamp(1, turn.len() - 1);
            for j in 0..3 {
                d[j] = sum((0..3).map(|a| r[a][j] * world[a]));
                d[j + 3] = (prev[j] + next[j]) / 2.0;
                d[j + 6] = (turn[k][j] - turn[k - 1][j]) / h;
            }
            if !d.iter().all(|x| x.is_finite()) {
                return Err(Error::Overflow);
            }
            Ok(d)
        })
        .collect()
}

fn rotation_vector(r: Rotation) -> Result<Vec3, Error> {
    let axis = [r[2][1] - r[1][2], r[0][2] - r[2][0], r[1][0] - r[0][1]];
    let sine = dot(&axis, &axis).sqrt() / 2.0;
    let angle = sine.atan2((r[0][0] + r[1][1] + r[2][2] - 1.0) / 2.0);
    if std::f64::consts::PI - angle < 1e-10 {
        return Err(Error::RotationJump);
    }
    let scale = if angle < 1e-6 {
        0.5
    } else {
        angle / (2.0 * sine)
    };
    Ok(axis.map(|x| x * scale))
}

// Solve the tridiagonal cubic-spline system for all three axes together.
// Match NatuPy by extending the nearest interior acceleration to each end.
fn spline_acceleration(n: usize, at: impl Fn(usize) -> Vec3, h: f64) -> Vec<Vec3> {
    let mut c = vec![0.0; n];
    let mut a = vec![[0.0; 3]; n];
    for i in 1..n - 1 {
        let m = 4.0 - c[i - 1];
        c[i] = 1.0 / m;
        let (prev, cur, next) = (at(i - 1), at(i), at(i + 1));
        a[i] = from_fn(|j| (6.0 * (next[j] - 2.0 * cur[j] + prev[j]) / (h * h) - a[i - 1][j]) / m);
    }
    for i in (1..n - 1).rev() {
        a[i] = from_fn(|j| a[i][j] - c[i] * a[i + 1][j]);
    }
    a[0] = a[1];
    a[n - 1] = a[n - 2];
    a
}

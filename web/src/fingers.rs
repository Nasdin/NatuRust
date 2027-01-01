//! The avatar has one joint per hand. Fit a supported and a curled
//! surface once, then blend their displacements in the moving hand frame.
//! Coordinates are millimetres in a palm-down chart, thumb at negative x.
use naturust::Vec3;
use naturust_film::{
    Preset,
    elastic::{add, cross, dot, sub},
};
use std::{cell::RefCell, f64::consts::TAU};

fn smooth(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn flex([y, z]: [f64; 2], [cy, cz]: [f64; 2], angle: f64) -> [f64; 2] {
    let (s, c) = angle.sin_cos();
    [
        cy + (y - cy) * c - (z - cz) * s,
        cz + (z - cz) * c + (y - cy) * s,
    ]
}

fn shape([x, y, z]: Vec3, support: bool) -> Vec3 {
    // The line of knuckles curves back towards the little finger. Rotate
    // the distal segment first, then the middle joint, then the palm.
    let outer = smooth((x - 9.) / 38.);
    // The root of the index finger overlaps the thumb in plan view.
    let thumb = smooth((-x - 12.) / 16.) * (1. - smooth((y - 33.) / 28.));
    let base = smooth((z - 29.) / 73.);
    let middle = 148. - 23. * outer - 0.18 * (-x).max(0.);
    let distal = middle + 25. - 4. * outer;
    let tip = flex(
        [y, z],
        [25. - 3. * outer, distal],
        (if support { -0.435 } else { 0.17 }) * smooth((z - 0.72 * (y - 25.) - distal + 11.) / 22.),
    );
    let finger = flex(
        tip,
        [41. - 9. * outer, middle],
        (if support { -0.444 } else { 0.35 }) * smooth((z - 0.4 * (y - 40.) - middle + 13.) / 26.),
    );
    let spread = smooth((z - 88.) / 80.);
    if !support {
        let [v, w] = flex(
            finger,
            [46., 106. - 12. * outer],
            0.37 * smooth((z - 78.) / 41.),
        );
        return [
            x + 9. * thumb * spread,
            v + (y - v) * thumb,
            w + (z - w) * thumb,
        ];
    }
    let [v, w] = flex(finger, [25., 30.], 0.157 * smooth((z - 12.) / 65.));
    let thenar = y - 7.7 * smooth((z - 65.) / 70.);
    let palm = (v - 5.4 * base) * (1. - thumb) + thenar * thumb;
    // Preserve the thickness of the palm pad. The limit at y=0 rounds
    // the underside into contact without folding it through the table.
    let index = (-((x + 8.) / 10.).powi(2)).exp();
    let height = y
        + (palm - y) * smooth((y - 7.) / 22.).max(smooth((z - 72.) / 44.))
        + smooth((z - 110.) / 42.) * (1.23 * index + 1.96 * smooth((x - 31.) / 13.))
        + 0.9 * outer * smooth((z - 67.) / 62.);
    let pad = 0.5 * (height + height.hypot(0.86));
    [
        x * (1. + 0.168 * spread),
        y + smooth((z - 8.) / 21.) * (pad - y),
        w + (z - w) * thumb,
    ]
}

fn area([a, b, c]: [Vec3; 3]) -> (Vec3, f64) {
    let n = cross(sub(b, a), sub(c, a));
    (n, dot(n, n).sqrt())
}

// A few very thin triangles span a whole bend. Project excessive changes
// of their area back into range. Identical chart vertices are welded by
// the caller, so the correction cannot open a seam between the fingers.
fn limit(p: &mut [Vec3], faces: &[([usize; 3], f64)]) {
    for _ in 0..6 {
        let mut changed = false;
        for &(ids, rest) in faces {
            let tri = ids.map(|i| p[i]);
            let (n, a) = area(tri);
            let target = a.clamp(0.42 * rest, 2.4 * rest);
            if a < 1e-8 || (a - target).abs() < 1e-5 {
                continue;
            }
            let [u, v, w] = tri;
            let grad = [sub(v, w), sub(w, u), sub(u, v)].map(|e| cross(e, n.map(|c| c / a)));
            let scale = (target - a) / grad.iter().map(|g| dot(*g, *g)).sum::<f64>().max(1e-10);
            for (id, g) in ids.into_iter().zip(grad) {
                add(&mut p[id], g, scale);
            }
            changed = true;
        }
        if !changed {
            break;
        }
    }
}

#[derive(Default)]
struct Hand {
    points: Vec<Vec3>,
    triangles: Vec<[u32; 3]>,
}

impl Hand {
    fn fit(&mut self) -> bool {
        let n = self.points.len() / 2;
        let (rest, closed) = self.points.split_at_mut(n);
        if n == 0 || self.triangles.is_empty() || !rest.iter().flatten().all(|v| v.abs() <= 500.) {
            return false;
        }
        let mut facets = Vec::with_capacity(self.triangles.len());
        for tri in &self.triangles {
            let ids = tri.map(|i| i as usize);
            if ids.iter().any(|&i| i >= n) {
                return false;
            }
            let (_, size) = area(ids.map(|i| rest[i]));
            if size > 0.01 {
                facets.push((ids, size));
            }
        }
        for (a, b) in rest.iter_mut().zip(closed.iter_mut()) {
            *b = shape(*a, false);
            *a = shape(*a, true);
        }
        limit(rest, &facets);
        limit(closed, &facets);
        true
    }
}

thread_local! {
    static HAND: RefCell<Hand> = RefCell::default();
}

/// Input xyz triples followed by space for the second target. Assemble one
/// side at a time. Acquire host views only after both allocations.
#[unsafe(no_mangle)]
pub extern "C" fn hand_points(count: usize) -> *mut f64 {
    if !(3..=8192).contains(&count) {
        return std::ptr::null_mut();
    }
    HAND.with_borrow_mut(|h| {
        h.points.resize(2 * count, [0.; 3]);
        h.points.as_mut_ptr().cast()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn hand_faces(count: usize) -> *mut u32 {
    if !(1..=16384).contains(&count) {
        return std::ptr::null_mut();
    }
    HAND.with_borrow_mut(|h| {
        h.triangles.resize(count, [0; 3]);
        h.triangles.as_mut_ptr().cast()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn hand_fit() -> bool {
    HAND.with_borrow_mut(Hand::fit)
}

/// Positive is supported on a surface. Negative closes the relaxed hand.
#[unsafe(no_mangle)]
pub extern "C" fn hand_cue(motion: usize, phase: f64, left: bool) -> f64 {
    if !phase.is_finite() {
        return 0.;
    }
    let swing = (TAU * phase.fract()).sin() * if left { 1. } else { -1. };
    match Preset::ALL.get(motion) {
        Some(Preset::Satin | Preset::Wipe | Preset::PushUp) => 1.,
        Some(Preset::Run) => -0.76 - 0.14 * swing,
        Some(Preset::Walk) => -0.18 - 0.08 * swing,
        Some(Preset::Jump) => -0.39 + 0.28 * (TAU * phase.fract()).cos(),
        Some(Preset::Bounce | Preset::Dance) => -0.26 - 0.18 * swing,
        Some(Preset::Lean | Preset::Turn) => -0.12 - 0.08 * swing,
        Some(Preset::Rest) | None => 0.,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fit_rejects_invalid_topology_before_touching_a_vertex() {
        let mut hand = Hand {
            points: vec![
                [10., 22., 159.],
                [8., 12., 166.],
                [16., 11., 167.],
                [0.; 3],
                [0.; 3],
                [0.; 3],
            ],
            triangles: vec![[0, 1, 3]],
        };
        let before = hand.points.clone();
        assert!(!hand.fit());
        assert_eq!(before, hand.points);
        hand.triangles[0][2] = 2;
        assert!(hand.fit());
        assert!(hand.points.iter().flatten().all(|x| x.is_finite()));
        assert_ne!(&hand.points[..3], &hand.points[3..]);
        hand.points[0][1] = f64::NAN;
        assert!(!hand.fit());
        assert!(hand_points(8193).is_null());
        assert!(hand_faces(0).is_null());
    }

    #[test]
    fn curl_follows_the_stride_and_support_is_stable_for_a_whole_contact() {
        for (motion, preset) in Preset::ALL.into_iter().enumerate() {
            for left in [true, false] {
                assert!((hand_cue(motion, 1., left) - hand_cue(motion, 0., left)).abs() < 1e-12);
                for i in 0..120 {
                    let w = hand_cue(motion, f64::from(i) / 120., left);
                    match preset {
                        Preset::Satin | Preset::Wipe | Preset::PushUp => assert_eq!(w, 1.),
                        Preset::Rest => assert_eq!(w, 0.),
                        _ => assert!((-1.0..0.0).contains(&w)),
                    }
                }
            }
        }
        assert_eq!(hand_cue(0, f64::NAN, false), 0.);
        assert_ne!(hand_cue(0, 0.25, false), hand_cue(0, 0.25, true));
    }
}

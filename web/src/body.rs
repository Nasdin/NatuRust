//! Secondary motion of the articulated character. The host samples the
//! actual skeleton in its local frames once per cycle. Integrating those
//! samples here makes the field independent of rendering and scrubbing.
use super::sleeve::{Drives, Swing};
use naturust::Vec3;
use naturust_film::elastic::{Solid, add, dot};
use std::array::from_fn;
use std::cell::RefCell;

pub const REGIONS: usize = 14;
type Row = [Vec3; REGIONS];
thread_local! {
    static MOTION:RefCell<Vec<Row>>=const{RefCell::new(Vec::new())};
    static SLEEVES: RefCell<Vec<Drives>> = const { RefCell::new(Vec::new()) };
}

// One free patch vertex over three deep points fixed to a bone.
// Compression is stiffer than shear. Diameters and material values are
// character parameters, independent of NatuPy's breast-volume presets.
pub(super) struct Patch {
    element: Solid,
    rest: [Vec3; 4],
    mass: f64,
    drag: f64,
    limit: f64,
}

impl Patch {
    pub(super) fn new(index: usize) -> Self {
        let (depth, normal, drag, limit): (f64, Vec3, f64, f64) = match index {
            0 | 1 => (0.030, [0., 1., 0.], 26., 0.006), // deltoids
            2 | 3 => (0.038, [0., 0., -1.], 21., 0.011),
            4 | 5 => (0.026, [0., 0., 1.], 28., 0.006),
            6 => (0.046, [0., 0., 1.], 17., 0.015), // abdomen
            7 => (0.032, [0., 0., -1.], 25., 0.007), // back
            8 | 9 => (0.058, [0., 0., -1.], 17., 0.022), // hips
            10 | 11 => (0.050, [0., 0., 1.], 18., 0.019),
            _ => (0.035, [0., 0., -1.], 22., 0.011),
        };
        let rest = from_fn(|i| {
            if i == 3 {
                return [0.; 3];
            }
            let (s, c) = (i as f64 * std::f64::consts::TAU / 3.).sin_cos();
            [
                depth * c,
                depth * (s * normal[2] - normal[1]),
                depth * (-s * normal[1] - normal[2]),
            ]
        });
        let element = Solid::new([0, 1, 2, 3], &rest).unwrap();
        let mass = 0.25 * 3_f64.sqrt() * depth.powi(3) * 960.;
        Self {
            element,
            rest,
            mass,
            drag,
            limit,
        }
    }
    fn force(&self, d: Vec3) -> Vec3 {
        self.energy_gradient(d).1
    }
    pub(super) fn inertia(&self, dt: f64) -> f64 {
        self.mass / (dt * dt)
    }
    pub(super) fn energy_gradient(&self, d: Vec3) -> (f64, Vec3) {
        let mut x = self.rest;
        x[3] = d;
        let mut grad = [[0.; 3]; 4];
        let energy = self.element.accumulate(&x, &mut grad, 1150., 2200.);
        (energy, grad[3])
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn motion_buffer(count: usize) -> *mut f64 {
    if !(1..=1024).contains(&count) {
        return std::ptr::null_mut();
    }
    // Reserve both output fields before the caller borrows any WASM views.
    SLEEVES.with_borrow_mut(|s| s.resize(count, [[0.; 3]; 2]));
    MOTION.with_borrow_mut(|data| {
        data.resize(count, [[0.; 3]; REGIONS]);
        data.as_mut_ptr().cast()
    })
}

// The periodic bone drive and the live pointer/pose drive use the same
// local material model. Keeping these fields separate makes a rendered
// take independent of the frame rate at which it is replayed.
#[derive(Default, Clone)]
pub(super) struct Response {
    offsets: Row,
    speed: Row,
    swing: Swing,
    active: bool,
}

impl Response {
    fn step(&mut self, row: &Row, dt: f64) {
        self.swing.step([row[2], row[3]], dt);
        static PATCHES: std::sync::OnceLock<[Patch; REGIONS]> = std::sync::OnceLock::new();
        let patches = PATCHES.get_or_init(|| from_fn(Patch::new));
        let steps = (dt * 240.).ceil() as usize;
        let h = dt / steps as f64;
        for (i, p) in patches.iter().enumerate() {
            let drive = row[i].map(|x| x.clamp(-35., 35.));
            for _ in 0..steps {
                let stress = p.force(self.offsets[i]);
                let resistance = p.drag + 900. * dot(self.offsets[i], self.offsets[i]);
                let v = &mut self.speed[i];
                let q = &mut self.offsets[i];
                add(v, drive, h);
                add(v, stress, -h / p.mass);
                for x in v.iter_mut() {
                    *x /= 1. + h * resistance;
                }
                add(q, *v, h);
                let r = dot(*q, *q).sqrt();
                if r > p.limit {
                    let normal = q.map(|x| x / r);
                    let outward = dot(*v, normal).max(0.);
                    add(v, normal, -outward);
                    *q = normal.map(|x| x * p.limit);
                }
            }
        }
    }

    pub(super) fn live(&mut self, load: Vec3, dt: f64) {
        if !self.active && load == [0.; 3] {
            return;
        }
        self.step(&[load; REGIONS], dt);
        self.active = load != [0.; 3]
            || self.swing.moving()
            || self
                .offsets
                .iter()
                .chain(&self.speed)
                .any(|&v| dot(v, v) > 1e-18);
        if !self.active {
            *self = Self::default();
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn live_offsets() -> *const f64 {
    super::PAIR.with_borrow(|p| {
        p.as_ref()
            .map_or(std::ptr::null(), |pair| pair.body.offsets.as_ptr().cast())
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn live_swing() -> *const f64 {
    super::PAIR.with_borrow(|p| {
        p.as_ref().map_or(std::ptr::null(), |pair| {
            pair.body.swing.offset.as_ptr().cast()
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn sleeve_motion() -> *const f64 {
    SLEEVES.with_borrow(|s| {
        if s.is_empty() {
            std::ptr::null()
        } else {
            s.as_ptr().cast()
        }
    })
}

fn solve(data: &mut [Row], dt: f64) {
    let mut response = Response::default();
    let loops = 1 + (1.8 / (data.len() as f64 * dt)).ceil() as usize;
    SLEEVES.with_borrow_mut(|sleeves| {
        sleeves.resize(data.len(), [[0.; 3]; 2]);
        for lap in 0..loops {
            for (i, row) in data.iter_mut().enumerate() {
                response.step(row, dt);
                if lap + 1 == loops {
                    *row = response.offsets;
                    sleeves[i] = response.swing.offset;
                }
            }
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn motion_solve(dt: f64) -> bool {
    MOTION.with_borrow_mut(|data| {
        if data.is_empty()
            || !(0.001..=0.1).contains(&dt)
            || !data.iter().flatten().flatten().all(|x| x.is_finite())
        {
            return false;
        }
        solve(data, dt);
        true
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn periodic_load_is_deterministic_and_compression_is_stiffer_than_shear() {
        let mut clip = vec![[[3., 0., 3.]; REGIONS]; 30];
        let mut second = clip.clone();
        solve(&mut clip, 1. / 30.);
        solve(&mut second, 1. / 30.);
        assert_eq!(clip, second);
        for (i, point) in clip[29].iter().enumerate() {
            if i > 1 {
                assert!(point[0] > point[2] && point[2] > 0.);
            }
            assert!(dot(*point, *point).sqrt() <= Patch::new(i).limit + 1e-9);
        }
        assert!(clip[29][8][0] > clip[29][4][0]);
        assert!(motion_buffer(4096).is_null());
        assert!(!motion_solve(f64::NAN));
    }
}

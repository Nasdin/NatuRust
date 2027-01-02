//! A narrow elastic trim riding on the animated body. Each sample has a
//! single degree of freedom along local +Z, measured in millimetres.
//! This visual extension is separate from the fitted NatuPy model.
use super::{
    PAIR,
    panel::{Cut, Panel},
};
use naturust::{Drive, Frame};

pub const SAMPLES: usize = 75;

#[derive(Clone)]
pub(super) struct Neckline {
    pub(super) panel: Panel,
    slack: f64,
    pub(super) feedback: bool,
    gap: [f64; SAMPLES],
    speed: [f64; SAMPLES],
    last: Option<[f64; 2]>,
    rate: [f64; 2],
}

impl Neckline {
    fn new(slack: f64) -> Self {
        Self {
            panel: Panel::new(Cut::Slip),
            feedback: false,
            slack,
            gap: [2.; SAMPLES],
            speed: [0.; SAMPLES],
            last: None,
            rate: [0.; 2],
        }
    }

    pub fn reset(&mut self) {
        self.panel.reset();
        self.gap.fill(2.);
        self.speed.fill(0.);
        self.last = None;
        self.rate = [0.; 2];
    }

    pub fn advance(&mut self, dt: f64, drive: Drive, body: &[Frame; 2]) {
        self.panel.advance(dt, drive, body, self.slack);
        // Screen left is the avatar's right. The attachment accelerates
        // with the local readouts as well as with the thorax.
        let depth = [body[1].0[14][2], body[0].0[14][2]];
        let previous = self.last.replace(depth).unwrap_or(depth);
        let mut force = [0.; 2];
        for side in 0..2 {
            let speed = (depth[side] - previous[side]) / dt;
            let accel = (speed - self.rate[side]) / dt;
            self.rate[side] = speed;
            force[side] = (drive[2] - accel).clamp(-24., 24.) * 1000.;
        }
        // Semi-implicit Euler with fixed maximum substep. The two straps
        // constrain the endpoints. Curvature couples neighbours, spreading
        // a local contact along the rim. Contact is unilateral.
        let steps = (dt * 300.).ceil().max(1.) as usize;
        let h = dt / steps as f64;
        for _ in 0..steps {
            let old = self.gap;
            for i in 1..SAMPLES - 1 {
                let t = i as f64 / (SAMPLES - 1) as f64;
                let centre = (1. - (2. * t - 1.).powi(2)).powi(12);
                let loose = centre * self.slack;
                let stiffness = 7200. - 6890. * loose;
                let equilibrium = 1.8 + loose * 7.5;
                let tension = 4200. * (old[i - 1] - 2. * old[i] + old[i + 1]);
                let gravity = (1. - t) * force[0] + t * force[1];
                let friction = 1.06 * stiffness.sqrt() * self.speed[i];
                let accel = gravity + tension + stiffness * (equilibrium - old[i]) - friction;
                self.speed[i] += h * accel;
                let next = old[i] + self.speed[i] * h;
                self.gap[i] = next.clamp(1.2, 56.);
                if self.gap[i] != next {
                    self.speed[i] = 0.;
                }
            }
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn drape(slack: f64) -> bool {
    if !(0.0..=1.0).contains(&slack) {
        return false;
    }
    PAIR.with_borrow_mut(|pair| {
        let Some(p) = pair else { return false };
        p.neckline
            .get_or_insert_with(|| {
                let mut rim = Box::new(Neckline::new(slack));
                rim.panel.bind([p.models[0].rest(), p.models[1].rest()]);
                rim
            })
            .slack = slack;
        true
    })
}

/// Rebind a changed pattern without changing the fit or support preset.
#[unsafe(no_mangle)]
pub extern "C" fn garment_pattern(blouse: u32) -> bool {
    let cut = match blouse {
        0 => Cut::Slip,
        1 => Cut::Blouse,
        _ => return false,
    };
    PAIR.with_borrow_mut(|pair| {
        let Some(p) = pair else { return false };
        let Some(rim) = p.neckline.as_mut() else {
            return false;
        };
        if rim.panel.sheet.cut != cut {
            rim.panel = Panel::new(cut);
            rim.panel.bind([p.models[0].rest(), p.models[1].rest()]);
            rim.reset();
        }
        true
    })
}

/// Enable transfer of fabric loads to the moving tissue. The panel still
/// responds to the body when the reaction is disabled for comparison.
#[unsafe(no_mangle)]
pub extern "C" fn fabric_feedback(enabled: u32) -> bool {
    if enabled > 1 {
        return false;
    }
    PAIR.with_borrow_mut(|pair| {
        let Some(rim) = pair.as_mut().and_then(|p| p.neckline.as_mut()) else {
            return false;
        };
        rim.feedback = enabled == 1;
        true
    })
}

/// Resultant fabric-on-body force at the current sample, in newtons.
#[unsafe(no_mangle)]
pub extern "C" fn fabric_force(side: usize, axis: usize) -> f64 {
    if side > 1 || axis > 2 {
        return f64::NAN;
    }
    PAIR.with_borrow(|pair| {
        pair.as_ref()
            .and_then(|p| p.neckline.as_ref())
            .filter(|rim| rim.feedback)
            .map_or(0., |rim| rim.panel.load[side][axis])
    })
}

/// Read-only samples from left to right. Reacquire after memory growth.
#[unsafe(no_mangle)]
pub extern "C" fn neckline() -> *const f64 {
    PAIR.with_borrow(|pair| {
        pair.as_ref()
            .and_then(|p| p.neckline.as_ref())
            .map_or(std::ptr::null(), |rim| rim.gap.as_ptr())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use naturust::AT_REST;

    #[test]
    fn centre_drapes_more_than_sides_and_cannot_penetrate() {
        let mut rim = Neckline::new(1.);
        let mut drive = AT_REST;
        let frames = [Frame::default(); 2];
        for _ in 0..180 {
            rim.advance(1. / 120., drive, &frames);
        }
        let upright = rim.gap[37];
        drive[2] = 5.;
        for _ in 0..180 {
            rim.advance(1. / 120., drive, &frames);
        }
        assert!(rim.gap[37] > upright + 6.);
        assert!(rim.gap[8] < 3.);
        assert!((rim.gap[9] - rim.gap[65]).abs() < 1e-10);
        drive[2] = -32.;
        for _ in 0..160 {
            rim.advance(1. / 30., drive, &frames);
        }
        assert!(rim.gap.iter().all(|x| (1.2..=2.01).contains(x)));
        rim.reset();
        assert_eq!(rim.gap, [2.; SAMPLES]);
    }

    #[test]
    fn asymmetric_lift_follows_the_correct_side() {
        let mut rim = Neckline::new(0.9);
        let mut frames = [Frame::default(); 2];
        for _ in 0..80 {
            rim.advance(1. / 120., AT_REST, &frames);
        }
        frames[0].0[14][2] = -0.015;
        rim.advance(1. / 120., AT_REST, &frames);
        assert!(rim.gap[57] > rim.gap[17]);
    }
}

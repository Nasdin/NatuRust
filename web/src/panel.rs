//! Small elastic grid for a hanging front panel. The columns span the two
//! straps, the rows descend from the free edge to the waist. The browser
//! projects this displacement field onto the moving avatar and resolves
//! body contact at render resolution. Coordinates are thorax-local mm.
use super::PAIR;
use naturust::{Drive, Frame, Vec3};

const WIDTH: usize = 15;
const HEIGHT: usize = 7;
type Field = [[Vec3; WIDTH]; HEIGHT];
const ZERO: Field = [[[0.; 3]; WIDTH]; HEIGHT];

pub(super) struct Panel {
    position: Field,
    velocity: Field,
    rate: [Vec3; 2],
    last: Option<[Vec3; 2]>,
}

impl Panel {
    pub(super) fn new() -> Self {
        Self {
            position: ZERO,
            velocity: ZERO,
            rate: [[0.; 3]; 2],
            last: None,
        }
    }

    pub(super) fn advance(&mut self, dt: f64, drive: Drive, body: &[Frame; 2], slack: f64) {
        let anchors = [body[1].0[14], body[0].0[14]];
        let previous = self.last.replace(anchors).unwrap_or(anchors);
        let mut forces = [[0.; 3]; 2];
        for side in 0..2 {
            for (k, f) in forces[side].iter_mut().enumerate() {
                let velocity = (anchors[side][k] - previous[side][k]) / dt;
                let accel = (velocity - self.rate[side][k]) / dt;
                self.rate[side][k] = velocity;
                *f = (drive[k] - 0.7 * accel).clamp(-32., 32.) * 1000.;
            }
        }
        let steps = (dt * 240.).ceil() as usize;
        let h = dt / steps as f64;
        for _ in 0..steps {
            let old = self.position;
            for y in 0..HEIGHT - 1 {
                let v = y as f64 / (HEIGHT - 1) as f64;
                for x in 1..WIDTH - 1 {
                    let u = x as f64 / (WIDTH - 1) as f64;
                    // Pin the outer seams, damp the terminal row, and
                    // leave the upper edge unsupported between the straps.
                    let loose = slack * 4. * u * (1. - u) * (1. - v * v);
                    let stiffness = 135. + 1550. * (1. - loose).powi(2);
                    let drag = 0.93 * stiffness.sqrt();
                    for (k, gain) in [0.85, 0.39, 0.97].into_iter().enumerate() {
                        let p = old[y][x][k];
                        let velocity = &mut self.velocity[y][x][k];
                        let across = old[y][x - 1][k] + old[y][x + 1][k] - 2. * p;
                        let along = old[y.saturating_sub(1)][x][k] + old[y + 1][x][k] - 2. * p;
                        let weight = forces[0][k] * (1. - u) + forces[1][k] * u;
                        let external = weight * gain * loose;
                        *velocity += h
                            * (external + 475. * across + 310. * along
                                - stiffness * p
                                - drag * *velocity);
                        let next = p + h * *velocity;
                        let limit = [42., 38., 76.][k];
                        let value = next.clamp(-limit, limit);
                        if next != value {
                            *velocity = 0.;
                        }
                        self.position[y][x][k] = value;
                    }
                }
            }
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn panel() -> *const f64 {
    PAIR.with_borrow(|pair| {
        pair.as_ref()
            .and_then(|p| p.neckline.as_ref())
            .map_or(std::ptr::null(), |rim| rim.panel.position[0][0].as_ptr())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use naturust::AT_REST;
    #[test]
    fn anchored_panel_hangs_and_swings_after_the_drive_stops() {
        let mut cloth = Panel::new();
        let frames = [Frame::default(); 2];
        let mut leaning = AT_REST;
        leaning[1] = -7.;
        leaning[2] = 7.;
        for _ in 0..240 {
            cloth.advance(1. / 120., leaning, &frames, 1.);
        }
        let open = cloth.position[0][7];
        assert!(open[2] > 18. && open[1] < -5.);
        assert!(cloth.position[3][7][2] > 2.);
        assert!(
            cloth
                .position
                .iter()
                .all(|row| row[0] == [0.; 3] && row[WIDTH - 1] == [0.; 3])
        );
        assert_eq!(cloth.position[HEIGHT - 1], ZERO[HEIGHT - 1]);
        leaning[0] = 8.;
        for _ in 0..16 {
            cloth.advance(1. / 120., leaning, &frames, 1.);
        }
        let x = cloth.position[0][7][0];
        assert!(x > 5.);
        cloth.advance(1. / 120., AT_REST, &frames, 1.);
        assert!(cloth.position[0][7][0] > x);
        for _ in 0..240 {
            cloth.advance(1. / 120., AT_REST, &frames, 1.);
        }
        assert!(cloth.position[0][7][0].abs() < 0.01);
        assert!(cloth.position[0][7][2].abs() < 0.01);
        let mut fitted = Panel::new();
        for _ in 0..32 {
            fitted.advance(1. / 24., leaning, &frames, 0.);
        }
        assert_eq!(fitted.position, ZERO);
    }
}

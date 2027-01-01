//! Small elastic grid for a hanging front panel. The columns span the two
//! straps, the rows descend from the free edge to the waist. The browser
//! projects this displacement field onto the moving avatar and resolves
//! body contact at render resolution. Coordinates are thorax-local mm.
use super::PAIR;
use naturust::{Drive, Frame, Vec3};
use naturust_film::elastic::{Face, Hinge, add, contact, sub};
use std::{array::from_fn, collections::BTreeMap, rc::Rc};

const WIDTH: usize = 15;
const HEIGHT: usize = 7;
type Field = [[Vec3; WIDTH]; HEIGHT];
const ZERO: Field = [[[0.; 3]; WIDTH]; HEIGHT];

pub(super) const COUNT: usize = WIDTH * HEIGHT;
type Nodes = [Vec3; COUNT];

pub(super) struct Sheet {
    rest: Nodes,
    triangles: Vec<Face>,
    bends: Vec<Hinge>,
}
impl Sheet {
    pub(super) fn new() -> Self {
        // Cut in material space. Each pair of triangles shares the
        // actual edge used for the bending energy, including diagonals.
        let rest: Nodes = from_fn(|i| {
            let s = (i % WIDTH) as f64 / 7. - 1.;
            let t = (i / WIDTH) as f64 / 6.;
            [0.145 * s, 0.044 * s * s * (1. - t) - 0.247 * t, 0.]
        });
        let mut triangles = Vec::new();
        let mut bends = Vec::new();
        let mut edges = BTreeMap::new();
        for r in 0..HEIGHT - 1 {
            for c in 0..WIDTH - 1 {
                let a = r * WIDTH + c;
                let [b, d, e] = [a + 1, a + WIDTH, a + WIDTH + 1];
                let faces = if (r + c) % 2 == 0 {
                    [[a, d, b], [b, d, e]]
                } else {
                    [[a, e, b], [a, d, e]]
                };
                for face in faces {
                    triangles.push(Face::new(face, &rest));
                    for i in 0..3 {
                        let (p, q, k) = (face[i], face[(i + 1) % 3], face[(i + 2) % 3]);
                        if let Some(j) = edges.remove(&(q, p)) {
                            bends.push(Hinge {
                                nodes: [p, q, k, j],
                                rest_angle: 0.,
                            });
                        } else {
                            edges.insert((p, q), k);
                        }
                    }
                }
            }
        }
        Self {
            rest,
            triangles,
            bends,
        }
    }

    pub(super) fn residual(&self, offset: &[Vec3]) -> Nodes {
        let x = from_fn(|i| from_fn(|k| self.rest[i][k] + offset[i][k]));
        let mut g = [[0.; 3]; COUNT];
        self.strain(&x, &mut g);
        g
    }

    fn strain(&self, x: &Nodes, g: &mut Nodes) -> f64 {
        let mut energy = 0.;
        for t in &self.triangles {
            energy += t.accumulate(x, g, 12., 32.);
        }
        for h in &self.bends {
            energy += h.accumulate(x, g, 0.0003);
        }
        energy
    }

    // A short inertial minimization between the predictor and the dense
    // render surface. The rest metric resists stretch and the unsigned
    // material normal can turn through the free edge.
    fn relax(
        &self,
        field: &mut Field,
        velocity: &mut Field,
        dt: f64,
        anchors: [Vec3; 2],
        rate: [Vec3; 2],
        slack: f64,
    ) {
        if slack == 0. {
            return;
        }
        let predicted: Nodes = from_fn(|i| {
            let mut p = self.rest[i];
            add(&mut p, field[i / WIDTH][i % WIDTH], 0.001);
            p
        });
        let mut position = predicted;
        // 200 g/m² panel, with enlarged implicit inertia on the coarse
        // grid. The actual collision pass still uses the deformed triangles.
        let mass = 0.0002;
        let inertia = mass / (dt * dt);
        let step = 0.58 / (inertia + 218.);
        for _ in 0..3 {
            let mut g = [[0.; 3]; COUNT];
            self.strain(&position, &mut g);
            for i in 1..COUNT - WIDTH {
                let col = i % WIDTH;
                if col == 0 || col == WIDTH - 1 {
                    continue;
                }
                let u = col as f64 / 7. - 1.;
                let v = (i / WIDTH) as f64 / 6.;
                let anchor = usize::from(u > 0.);
                let coverage =
                    (1. - ((u.abs() - 0.49) / 0.46).powi(2)).max(0.) * (1. - 2.1 * v).max(0.);
                if coverage > 0. {
                    let depth = 0.76 * anchors[anchor][2] * coverage - 0.006 - position[i][2]
                        + self.rest[i][2];
                    let slip = from_fn(|k| {
                        if k == 2 {
                            0.
                        } else {
                            dt * (0.001 * velocity[i / WIDTH][col][k] - rate[anchor][k])
                        }
                    });
                    let (pressure, drag) = contact(depth, 0.008, 9., 0.3, slip, 0.0005);
                    g[i][2] -= pressure;
                    add(&mut g[i], drag, -1.);
                }
                add(&mut g[i], sub(position[i], predicted[i]), inertia);
                for k in 0..3 {
                    position[i][k] -= (step * g[i][k]).clamp(-0.001, 0.001);
                }
            }
        }
        for i in 0..COUNT {
            let delta = sub(position[i], predicted[i]);
            for (k, limit) in [42., 38., 76.].into_iter().enumerate() {
                let p = &mut field[i / WIDTH][i % WIDTH][k];
                let d = delta[k] * 1000.;
                *p = (*p + d).clamp(-limit, limit);
                velocity[i / WIDTH][i % WIDTH][k] += 0.36 * d / dt;
            }
        }
    }
}

#[derive(Clone)]
pub(super) struct Panel {
    // Checkpoints share the unchanging pattern and its bending constraints.
    sheet: Rc<Sheet>,
    position: Field,
    velocity: Field,
    rate: [Vec3; 2],
    last: Option<[Vec3; 2]>,
}

impl Panel {
    pub(super) fn new() -> Self {
        Self {
            sheet: Rc::new(Sheet::new()),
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
        self.sheet.relax(
            &mut self.position,
            &mut self.velocity,
            dt,
            anchors,
            self.rate,
            slack,
        );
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

//! Small elastic grid for a hanging front panel. The columns span the two
//! straps, the rows descend from the free edge to the waist. The browser
//! projects this displacement field onto the moving avatar and resolves
//! body contact at render resolution. Coordinates are thorax-local mm.
use super::{PAIR, fabric::Binding};
use naturust::{Drive, Frame, Vec3};
use naturust_film::elastic::{Face, Hinge, add, sub};
use std::{array::from_fn, collections::BTreeMap, rc::Rc};

pub(super) const WIDTH: usize = 15;
const HEIGHT: usize = 7;
type Field = [[Vec3; WIDTH]; HEIGHT];
const ZERO: Field = [[[0.; 3]; WIDTH]; HEIGHT];

pub(super) const COUNT: usize = WIDTH * HEIGHT;
pub(super) type Nodes = [Vec3; COUNT];
pub(super) const MASS: f64 = 0.0002;
pub(super) fn pinned(i: usize) -> bool {
    i.is_multiple_of(WIDTH) || i % WIDTH == WIDTH - 1 || i >= COUNT - WIDTH
}

#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub(super) enum Cut {
    #[default]
    Slip,
    Blouse,
}

pub(super) struct Sheet {
    pub(super) cut: Cut,
    rest: Nodes,
    triangles: Vec<Face>,
    bends: Vec<Hinge>,
}
impl Sheet {
    pub(super) fn new(cut: Cut) -> Self {
        // Cut in material space. Each pair of triangles shares the
        // actual edge used for the bending energy, including diagonals.
        let rest: Nodes = from_fn(|i| {
            let s = (i % WIDTH) as f64 / 7. - 1.;
            let t = (i / WIDTH) as f64 / 6.;
            // The blouse starts under the smocking and ends at the
            // corset, well above the waist. Use those heights for both
            // the rest lengths and the barycentric contact samples.
            let y = match cut {
                Cut::Slip => 0.044 * s * s * (1. - t) - 0.247 * t,
                Cut::Blouse => (0.083 + 0.014 * s * s) * (1. - t) - (0.082 + 0.009 * s * s) * t,
            };
            [0.145 * s, y, 0.]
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
            cut,
            rest,
            triangles,
            bends,
        }
    }

    pub(super) fn faces(&self) -> impl Iterator<Item = [usize; 3]> + '_ {
        self.triangles.iter().map(|t| t.nodes)
    }
    pub(super) fn bindings(&self, rest: [&Frame; 2]) -> Vec<Binding> {
        (0..COUNT)
            .filter(|&i| !pinned(i))
            .filter_map(|i| Binding::fit(i, self.rest[i], rest))
            .collect()
    }

    pub(super) fn energy_gradient(&self, offset: &[Vec3]) -> (f64, Nodes) {
        let x = from_fn(|i| from_fn(|k| self.rest[i][k] + offset[i][k]));
        let mut g = [[0.; 3]; COUNT];
        (self.strain(&x, &mut g), g)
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
}

#[derive(Clone)]
pub(super) struct Panel {
    // Checkpoints share the unchanging pattern and its bending constraints.
    pub(super) sheet: Rc<Sheet>,
    position: Field,
    velocity: Field,
    rate: [Vec3; 2],
    last: Option<[Frame; 2]>,
    links: Rc<[Binding]>,
    pub(super) load: [Vec3; 2],
}

impl Panel {
    pub(super) fn new(cut: Cut) -> Self {
        Self {
            sheet: Rc::new(Sheet::new(cut)),
            position: ZERO,
            velocity: ZERO,
            rate: [[0.; 3]; 2],
            last: None,
            links: Rc::default(),
            load: [[0.; 3]; 2],
        }
    }

    pub(super) fn bind(&mut self, rest: [&Frame; 2]) {
        self.links = self.sheet.bindings(rest).into();
    }

    pub(super) fn reset(&mut self) {
        self.position = ZERO;
        self.velocity = ZERO;
        self.last = None;
        self.rate = [[0.; 3]; 2];
        self.load = [[0.; 3]; 2];
    }

    // The solver uses metres, the renderer consumes millimetres. Compute
    // the paired loads at the same candidate and integrate the reaction
    // only once per tick, regardless of the number of inner iterations.
    fn relax(&mut self, dt: f64, body: &[Frame; 2], previous: &[Frame; 2], slack: f64) {
        self.load = [[0.; 3]; 2];
        let predicted: Nodes = from_fn(|i| self.position[i / WIDTH][i % WIDTH].map(|x| x * 0.001));
        let mut offset = predicted;
        let inertia = MASS / (dt * dt);
        let step = 0.58 / (inertia + 218.);
        let passes = if slack == 0. { 0 } else { 3 };
        for pass in 0..=passes {
            let mut gradient = if pass < passes {
                self.sheet.energy_gradient(&offset).1
            } else {
                [[0.; 3]; COUNT]
            };
            for b in self.links.iter() {
                let i = b.panel;
                let surface = b.interpolate(&body[b.side].0);
                let mut slip = sub(b.interpolate(&previous[b.side].0), surface);
                add(&mut slip, self.velocity[i / WIDTH][i % WIDTH], dt * 0.001);
                let (_, force) = b.evaluate(surface, offset[i], slack, slip);
                if pass == passes {
                    add(&mut self.load[b.side], force, -1.);
                } else {
                    add(&mut gradient[i], force, -1.);
                }
            }
            if pass == passes {
                break;
            }
            for i in 0..COUNT {
                if pinned(i) {
                    continue;
                }
                add(&mut gradient[i], sub(offset[i], predicted[i]), inertia);
                for k in 0..3 {
                    offset[i][k] -= (step * gradient[i][k]).clamp(-0.001, 0.001);
                }
            }
        }
        for i in 0..COUNT {
            for (k, limit) in [42., 38., 76.].into_iter().enumerate() {
                let p = &mut self.position[i / WIDTH][i % WIDTH][k];
                let next = (offset[i][k] * 1000.).clamp(-limit, limit);
                self.velocity[i / WIDTH][i % WIDTH][k] += 0.36 * (next - *p) / dt;
                *p = next;
            }
        }
    }
    pub(super) fn advance(&mut self, dt: f64, drive: Drive, body: &[Frame; 2], slack: f64) {
        let anchors = [body[1].0[14], body[0].0[14]];
        let previous = self.last.replace(*body).unwrap_or(*body);
        let mut forces = [[0.; 3]; 2];
        for side in 0..2 {
            for (k, f) in forces[side].iter_mut().enumerate() {
                let velocity = (anchors[side][k] - previous[1 - side].0[14][k]) / dt;
                let accel = (velocity - self.rate[side][k]) / dt;
                self.rate[side][k] = velocity;
                *f = (drive[k] - 0.7 * accel).clamp(-32., 32.) * 1000.;
            }
        }
        if slack == 0. {
            self.position = ZERO;
            self.velocity = ZERO;
            self.relax(dt, body, &previous, slack);
            return;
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
        self.relax(dt, body, &previous, slack);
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
        let mut cloth = Panel::new(Cut::Slip);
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
        let mut fitted = Panel::new(Cut::Slip);
        for _ in 0..32 {
            fitted.advance(1. / 24., leaning, &frames, 0.);
        }
        assert_eq!(fitted.position, ZERO);
    }
}

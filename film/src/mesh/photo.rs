//! Single-view projection of the same curved garment as the video filter.
//! The snapshot defines the neutral texture. Only the *change* in the
//! 3D surface is rotated into that view, so alignment never reposes a photo.
use super::{COLS, Garment, ROWS, V3, Vertex, guard_projection, lights, minus, smooth};
use naturust::Frame;
use std::array::from_fn;

/// A fitted front panel, separate from the solver and its replay checkpoints.
pub struct PhotoMesh {
    garment: Garment,
    coverage: Vec<f32>,
    visibility: Vec<f32>,
    taper: Vec<f32>,
    vertices: Vec<[f32; 8]>,
}

// Shorter than the film camera, calibrated for a portrait. All lengths in mm.
// The curved fabric returns toward the rib cage at the sides. Fit its
// projected width to the box and leave the stationary seam just beyond it.
fn project([x, y, z]: V3) -> [f32; 2] {
    let scale = 730. / (730. + 128. - z).max(240.);
    [0.5 + scale * x / 222., 0.5 - scale * (y - 10.) / 226.]
}

impl PhotoMesh {
    /// Bind each surface vertex to both sides' reference control points.
    pub fn new(rest: [&Frame; 2]) -> Self {
        let garment = Garment::new(rest);
        let vertices = garment
            .bindings
            .iter()
            .map(|b| {
                let mut record = [0.; 8];
                // Retain the most influential control for contact picking.
                record[7] = b
                    .weights
                    .iter()
                    .max_by(|a, b| a.1.total_cmp(&b.1))
                    .map_or(-1., |&(point, _)| point as f32);
                record
            })
            .collect();
        // Round the falloff over the ribs and into the side seams. The
        // free surface can move farther than the fabric in a single view.
        let taper = garment
            .rest
            .iter()
            .map(|[x, y, _]| {
                let side = (x.abs() - 32.).max(0.) / 96.;
                let vertical = (y - 5.) / 115.;
                smooth((1. - side.hypot(vertical)) / 0.66)
            })
            .collect();
        Self {
            garment,
            taper,
            coverage: vec![1.; COLS * ROWS],
            visibility: vec![1.; COLS * ROWS],
            vertices,
        }
    }

    /// Per-vertex visibility in the original image. Zero locks the texture.
    pub fn coverage(&mut self) -> &mut [f32] {
        &mut self.coverage
    }

    // Limit the slope of the visibility field near occluding arms and
    // background pixels. A discontinuous mask otherwise makes one triangle
    // collapse, attenuating the entire opposite side during fold prevention.
    fn feather(&mut self) {
        const STEP: f32 = 0.095;
        let m = &mut self.visibility;
        for (dst, &a) in m.iter_mut().zip(&self.coverage) {
            *dst = if a.is_finite() { a.clamp(0., 1.) } else { 0. };
        }
        for row in m.as_chunks_mut::<COLS>().0 {
            for i in 1..COLS {
                row[i] = row[i].min(row[i - 1] + STEP);
            }
            for i in (0..COLS - 1).rev() {
                row[i] = row[i].min(row[i + 1] + STEP);
            }
        }
        for i in COLS..m.len() {
            m[i] = m[i].min(m[i - COLS] + STEP);
        }
        for i in (0..m.len() - COLS).rev() {
            m[i] = m[i].min(m[i + COLS] + STEP);
        }
    }

    /// Output order is reference UV, live UV, light gain, influence,
    /// depth in mm, and dominant control index. Rows run bottom to top.
    pub fn project(
        &mut self,
        moved: &[Frame; 2],
        pitch: f32,
        yaw: f32,
        strength: f32,
    ) -> &[[f32; 8]] {
        self.feather();
        let g = &mut self.garment;
        g.deform(moved);
        let (sp, cp) = pitch.sin_cos();
        let (sy, cy) = yaw.sin_cos();
        for (i, v) in g.screen.iter_mut().enumerate() {
            let mask = self.visibility[i];
            let [dx, dy, dz] = minus(g.posed[i], g.rest[i]);
            // Smoothly limit large offsets before projection. Otherwise
            // a high-g drive can pull the texture under its fixed border.
            let length2 = dx * dx + dy * dy + dz * dz;
            let load = (1. + length2 / 38_f32.powi(2)).sqrt();
            let amount = mask * strength * self.taper[i] / load;
            let front = cy * dz - sy * dx;
            let rotated = [
                cy * dx + sy * dz,
                cp * dy - sp * front,
                sp * dy + cp * front,
            ];
            let live = from_fn(|axis| g.rest[i][axis] + amount * rotated[axis]);
            let [u, v0] = project(g.rest[i]);
            let [x, y] = project(live);
            let fade = mask * g.bindings[i].fade * self.taper[i];
            let delta = (lights(&g.posed, i) - g.light[i]).clamp(-0.23, 0.23);
            *v = Vertex {
                u,
                v: v0,
                x,
                y,
                fade,
                gain: 1. + delta * fade * strength / load,
                ..Vertex::default()
            };
            self.vertices[i][6] = live[2];
        }
        guard_projection(&mut g.screen);
        for (record, v) in self.vertices.iter_mut().zip(&g.screen) {
            record[..6].copy_from_slice(&[v.u, v.v, v.x, v.y, v.gain, v.fade]);
        }
        &self.vertices
    }
}

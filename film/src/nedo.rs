//! CPU inference port of NeDO's one-block graph optimizer, December 28
//! checkpoint. Copyright 2026 Jingyu Zhou, Chenyang Zhou, Anka He Chen.
//! Apache-2.0 (film/data/NeDO-LICENSE.txt). Changes for NatuRust include
//! transposed weights, scalar/SIMD-friendly layers and a compact graph API.
//! No Python runtime, unsafe casts, training code or CUDA dependency.
use naturust::Vec3;
use std::{array::from_fn, sync::OnceLock};

const WIDTH: usize = 96;
// Four 24-channel accumulators fit six f32x4 vectors per node on the WASM path.
const TILE: usize = 24;
const BATCH: usize = 4;
type Hidden = [f32; WIDTH];

struct Layer {
    weights: Box<[f32]>,
    bias: Box<[f32]>,
}

impl Layer {
    fn read(data: &mut impl Iterator<Item = f32>, inputs: usize, outputs: usize) -> Self {
        let weights = data.by_ref().take(inputs * outputs).collect();
        let bias = data.take(outputs).collect();
        Self { weights, bias }
    }

    #[inline]
    fn linear<const N: usize>(&self, x: &[f32]) -> [f32; N] {
        debug_assert_eq!(self.weights.len(), N * x.len());
        let mut out = [0.; N];
        out.copy_from_slice(&self.bias);
        for (&gain, row) in x.iter().zip(self.weights.as_chunks::<N>().0) {
            for (v, w) in out.iter_mut().zip(row) {
                *v += gain * w;
            }
        }
        out
    }

    // Keep a small block of nodes in flight together. Each weight tile
    // is shared across lanes, while each dot product retains its order.
    #[inline]
    fn block<const IN: usize, const OUT: usize>(
        &self,
        x: &[[f32; IN]; BATCH],
    ) -> [[f32; OUT]; BATCH] {
        const {
            assert!(OUT.is_multiple_of(TILE));
        }
        debug_assert_eq!(self.bias.len(), OUT);
        debug_assert_eq!(self.weights.len(), IN * OUT);
        let mut y = [[0.; OUT]; BATCH];
        for (start, bias) in self.bias.as_chunks::<TILE>().0.iter().enumerate() {
            let mut acc = [*bias; BATCH];
            let start = start * TILE;
            for (k, row) in self.weights.as_chunks::<OUT>().0.iter().enumerate() {
                let weights = &row[start..start + TILE];
                for b in 0..BATCH {
                    let a = x[b][k];
                    for j in 0..TILE {
                        acc[b][j] += a * weights[j];
                    }
                }
            }
            for b in 0..BATCH {
                y[b][start..start + TILE].copy_from_slice(&acc[b]);
            }
        }
        y
    }

    fn norm(&self, x: &Hidden) -> Hidden {
        let mean = x.iter().sum::<f32>() / WIDTH as f32;
        let var = x.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / WIDTH as f32;
        let inv = (var + 1e-5).sqrt().recip();
        from_fn(|i| (x[i] - mean) * inv * self.weights[i] + self.bias[i])
    }
}

fn network() -> &'static [Layer; 12] {
    static NET: OnceLock<[Layer; 12]> = OnceLock::new();
    NET.get_or_init(|| {
        let mut iter = include_bytes!("../data/nedo-f32.bin")
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| f32::from_le_bytes(*p));
        let shape = [
            (9, 96),
            (96, 96),
            (1, 96),
            (96, 96),
            (1, 96),
            (96, 384),
            (384, 96),
            (1, 96),
            (96, 96),
            (96, 3),
            (96, 96),
            (96, 3),
        ];
        let layers = shape.map(|(m, n)| Layer::read(&mut iter, m, n));
        assert!(iter.next().is_none() && layers[11].bias.len() == 3);
        layers
    })
}

#[inline]
fn silu(x: f32) -> f32 {
    x / (1. + (-x).exp())
}

#[inline]
fn gelu(x: f32) -> f32 {
    // Normal CDF via the Abramowitz-Stegun erf approximation (7.1.26).
    let z = x.abs() * std::f32::consts::FRAC_1_SQRT_2;
    let t = 1. / (1. + 0.3275911 * z);
    let tail = ((((1.061_405_4 * t - 1.453_152_1) * t + 1.421_413_8) * t - 0.284_496_72) * t
        + 0.254_829_6)
        * t
        * (-z * z).exp()
        * 0.5;
    x * if x < 0. { tail } else { 1. - tail }
}

#[derive(Clone, Copy, Default)]
pub struct Sample {
    pub gradient: Vec3,
    pub previous: Vec3,
    pub step: Vec3,
    pub pinned: bool,
}

pub struct Graph {
    neighbors: Vec<Vec<usize>>,
    encoded: Vec<Hidden>,
    normalized: Vec<Hidden>,
}

impl Graph {
    pub fn new(count: usize, edges: impl IntoIterator<Item = [usize; 2]>) -> Self {
        network();
        let mut neighbors = vec![Vec::new(); count];
        for [a, b] in edges {
            neighbors[a].push(b);
            if a != b {
                neighbors[b].push(a);
            }
        }
        for list in &mut neighbors {
            list.sort_unstable();
            list.dedup();
        }
        Self {
            neighbors,
            encoded: vec![[0.; WIDTH]; count],
            normalized: vec![[0.; WIDTH]; count],
        }
    }

    /// One learned proposal, in metres. The caller supplies accepted
    /// history and enforces pins, contact and the step's trust region.
    pub fn propose(&mut self, nodes: &[Sample], scale: Vec3, out: &mut [Vec3]) -> Vec3 {
        assert_eq!(nodes.len(), self.neighbors.len());
        assert_eq!(nodes.len(), out.len());
        let mut sum = 0.;
        let mut dof = 0;
        for p in nodes.iter().filter(|p| !p.pinned) {
            sum += p.gradient.iter().map(|s| s * s).sum::<f64>();
            dof += 3;
        }
        if sum <= 1e-40 || !sum.is_finite() {
            out.fill([0.; 3]);
            return scale;
        }
        let rms = (sum / dof as f64).sqrt();
        let net = network();
        // Pinned nodes start with the same zero features. Share the initial
        // encoding, then let each one receive its own neighbourhood below.
        let mut fixed = None;
        for (i, n) in nodes.iter().enumerate() {
            if n.pinned {
                if let Some(j) = fixed {
                    self.encoded[i] = self.encoded[j];
                    self.normalized[i] = self.normalized[j];
                    continue;
                }
                fixed = Some(i);
            }
            let features: [f32; 9] = from_fn(|k| {
                if n.pinned {
                    return 0.;
                }
                let j = k % 3;
                let value = match k / 3 {
                    0 => n.gradient[j] / rms,
                    1 => n.previous[j] / rms,
                    _ => n.step[j] / scale[j].max(1e-20),
                };
                10. * (0.1 * value as f32).tanh()
            });
            let x = net[0].linear::<96>(&features).map(silu);
            self.encoded[i] = net[1].linear(&x);
            self.normalized[i] = net[2].norm(&self.encoded[i]);
        }
        let mut pool = [0.; WIDTH];
        for base in (0..nodes.len()).step_by(BATCH) {
            let count = (nodes.len() - base).min(BATCH);
            // The tail is zero-padded. Only real nodes contribute to the pool.
            let mut skip = [[0.; WIDTH]; BATCH];
            let mut normalized = [[0.; WIDTH]; BATCH];
            for b in 0..count {
                let i = base + b;
                let links = &self.neighbors[i];
                let mut mean = [0.; WIDTH];
                for &neighbor in links {
                    for (a, b) in mean.iter_mut().zip(&self.normalized[neighbor]) {
                        *a += b;
                    }
                }
                let weight = 1. / links.len().max(1) as f32;
                let projected = net[3].linear::<96>(&mean.map(|s| s * weight));
                skip[b] = from_fn(|k| self.encoded[i][k] + projected[k]);
                normalized[b] = net[4].norm(&skip[b]);
            }
            let mut z = net[5].block::<96, 384>(&normalized);
            for row in &mut z[..count] {
                for v in row {
                    *v = gelu(*v);
                }
            }
            let residual = net[6].block::<384, 96>(&z);
            for b in 0..count {
                let hidden = net[7].norm(&from_fn(|k| skip[b][k] + residual[b][k]));
                for (s, v) in pool.iter_mut().zip(hidden) {
                    *s += v;
                }
                // Pinned nodes contribute to the scale but have no update.
                if nodes[base + b].pinned {
                    continue;
                }
                let h = net[8].linear::<96>(&hidden).map(silu);
                out[base + b] = net[9].linear::<3>(&h).map(|s| s.tanh() as f64);
            }
        }
        let pooled = pool.map(|v| v / nodes.len() as f32);
        let ctrl = net[10].linear::<96>(&pooled).map(silu);
        let gain = net[11].linear::<3>(&ctrl);
        let next = from_fn(|i| {
            let change = 2. * (0.5 * gain[i]).tanh() - 1.;
            (scale[i] * f64::from(change).exp()).max((-20_f64).exp())
        });
        for (p, d) in nodes.iter().zip(out.iter_mut()) {
            *d = if p.pinned {
                [0.; 3]
            } else {
                from_fn(|i| d[i] * next[i])
            };
        }
        next
    }
}

/// Single-component NeDO optimizer. Supply undirected mesh edges once.
/// Keep this object when advancing a continuous trajectory, or reset it
/// when starting an independent solve. Lengths are in metres.
pub struct Optimizer {
    graph: Graph,
    nodes: Vec<Sample>,
    scale: Vec3,
}

impl Optimizer {
    const INITIAL: Vec3 = [1e-4; 3];
    // The upstream solver limits history to half the collision search
    // radius times its safety factor, after projecting the proposal.
    const MAX_SCALE: f64 = 0.5 * 0.85 * 0.02;

    pub fn new(count: usize, edges: impl IntoIterator<Item = [usize; 2]>) -> Self {
        let edges = edges.into_iter().chain((0..count).map(|i| [i, i]));
        Self {
            graph: Graph::new(count, edges),
            nodes: vec![Sample::default(); count],
            scale: Self::INITIAL,
        }
    }

    /// Clear the history while preserving the topology and pins.
    pub fn reset(&mut self) {
        for n in &mut self.nodes {
            *n = Sample {
                pinned: n.pinned,
                ..Sample::default()
            };
        }
        self.scale = Self::INITIAL;
    }

    pub fn pin(&mut self, index: usize, fixed: bool) {
        let node = &mut self.nodes[index];
        if node.pinned != fixed {
            *node = Sample {
                pinned: fixed,
                ..Sample::default()
            };
        }
    }

    pub fn scale(&self) -> Vec3 {
        self.scale
    }

    /// Recompute the energy gradient at the current candidate before
    /// every call. Project displacements in place to enforce contacts or
    /// shorten the step. The next iteration sees exactly the accepted
    /// motion, including rejected (zero) updates and hard constraints.
    pub fn iterate(
        &mut self,
        gradient: &[Vec3],
        displacements: &mut [Vec3],
        project: impl FnOnce(&mut [Vec3]),
    ) {
        assert_eq!(self.nodes.len(), gradient.len());
        for (n, &g) in self.nodes.iter_mut().zip(gradient) {
            n.gradient = if n.pinned { [0.; 3] } else { g };
        }
        let scale = self.graph.propose(&self.nodes, self.scale, displacements);
        project(displacements);
        for (node, step) in self.nodes.iter_mut().zip(displacements) {
            if node.pinned {
                *step = [0.; 3];
            }
            node.previous = node.gradient;
            node.step = *step;
        }
        self.scale = scale.map(|s| s.min(Self::MAX_SCALE));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn batched_layers_preserve_each_dot_product() {
        fn check<const IN: usize, const OUT: usize>(layer: &Layer) {
            let x = from_fn(|b| from_fn(|i| ((b * IN + i) as f32 * 0.003 - 1.5).sin()));
            let scores = layer.block::<IN, OUT>(&x);
            for (input, batch) in x.iter().zip(scores) {
                assert_eq!(layer.linear::<OUT>(input), batch);
            }
        }
        let net = network();
        check::<96, 384>(&net[5]);
        check::<384, 96>(&net[6]);
    }

    #[test]
    fn torch_trajectory_with_projected_history_matches_the_pinned_checkpoint() {
        // Regenerate with tools/nedo_reference.py. The data contains all
        // axis scales and all proposed updates, before the contact cut.
        let reference = include_str!("../tests/data/nedo-iterations.txt");
        let mut opt = Optimizer::new(4, [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3]]);
        let targets = [
            [0.2, 0., 0.],
            [0.006, -0.004, 0.001],
            [0.002, 0.005, -0.003],
            [-0.008, -0.002, 0.006],
        ];
        opt.pin(0, true);
        assert_eq!(reference.lines().count(), 6);
        for _ in 0..2 {
            opt.reset();
            let mut x = [[0.; 3]; 4];
            let mut worst = 0_f64;
            for (i, line) in reference.lines().enumerate() {
                let g: [Vec3; 4] =
                    from_fn(|j| from_fn(|k| (x[j][k] - targets[j][k]) * [12., 27., 36.][k]));
                let mut step = [[0.; 3]; 4];
                let mut raw = step;
                opt.iterate(&g, &mut step, |dx| {
                    raw.copy_from_slice(dx);
                    if i == 1 {
                        dx[2] = dx[2].map(|v| v * 0.125);
                    }
                });
                assert_eq!(step[0], [0.; 3]);
                for (p, d) in x.iter_mut().zip(step) {
                    crate::elastic::add(p, d, 1.);
                }
                let expected = line.split_whitespace().map(|v| v.parse::<f64>().unwrap());
                assert_eq!(expected.clone().count(), 15);
                for (a, b) in opt
                    .scale()
                    .into_iter()
                    .chain(raw.into_iter().flatten())
                    .zip(expected)
                {
                    worst = worst.max((a - b).abs());
                    assert!((a - b).abs() < 5e-8, "iteration {i}: {a} != {b}");
                }
            }
            eprintln!("largest absolute error across 90 values {worst:e} m");
        }
    }

    #[test]
    fn original_network_output_with_history_neighbors_and_a_pin() {
        // Independent double-precision evaluation of the 2026-12-28
        // checkpoint before packing/transposing. SI units.
        let mut graph = Graph::new(4, [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3]]);
        let mut samples = [
            [0.; 3],
            [0.31, -0.12, 0.19],
            [-0.05, 0.11, 0.64],
            [0.45, 0.22, -0.18],
        ]
        .map(|gradient| Sample {
            gradient,
            previous: gradient.map(|v| -0.55 * v),
            step: gradient.map(|v| 4e-5 * v),
            pinned: false,
        });
        samples[0].pinned = true;
        samples[0].gradient.fill(100.);
        let mut out = [[0.; 3]; 4];
        let next = graph.propose(&samples, [1e-4; 3], &mut out);
        let expected = [
            [0.; 3],
            [-1.000547226e-5, 3.738381827e-6, -4.667443016e-6],
            [1.587470517e-6, -2.560000404e-6, -1.266659194e-5],
            [-1.344430349e-5, -4.985355699e-6, 2.143587557e-6],
        ];
        let scale = [0.000126269519, 0.000126040148, 0.000094441608];
        for (actual, want) in out.into_iter().zip(expected).chain([(next, scale)]) {
            for (a, b) in actual.into_iter().zip(want) {
                assert!((a - b).abs() < 2e-9, "{a} != {b}");
            }
        }
        graph.propose(&[Sample::default(); 4], next, &mut out);
        assert_eq!(out, [[0.; 3]; 4]);
    }
}

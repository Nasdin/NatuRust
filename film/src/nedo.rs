//! CPU inference port of NeDO's one-block graph optimizer, December 28
//! checkpoint. Copyright 2026 Jingyu Zhou, Chenyang Zhou, Anka He Chen.
//! Apache-2.0 (film/data/NeDO-LICENSE.txt). Changes for NatuRust include
//! transposed weights, scalar/SIMD-friendly layers and a compact graph API.
//! No Python runtime, unsafe casts, training code or CUDA dependency.
use naturust::Vec3;
use std::{array::from_fn, sync::OnceLock};

const WIDTH: usize = 96;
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
            if a != b {
                neighbors[a].push(b);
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
        for (i, n) in nodes.iter().enumerate() {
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
        for (i, links) in self.neighbors.iter().enumerate() {
            let mut mean = [0.; WIDTH];
            for &neighbor in links {
                for (a, b) in mean.iter_mut().zip(&self.normalized[neighbor]) {
                    *a += b;
                }
            }
            let weight = 1. / links.len().max(1) as f32;
            let projected = net[3].linear::<96>(&mean.map(|s| s * weight));
            let skip: Hidden = from_fn(|k| self.encoded[i][k] + projected[k]);
            let z = net[5].linear::<384>(&net[4].norm(&skip)).map(gelu);
            let residual = net[6].linear::<96>(&z);
            let hidden = net[7].norm(&from_fn(|k| skip[k] + residual[k]));
            for (s, v) in pool.iter_mut().zip(hidden) {
                *s += v;
            }
            let h = net[8].linear::<96>(&hidden).map(silu);
            out[i] = net[9].linear::<3>(&h).map(|s| s.tanh() as f64);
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

#[cfg(test)]
mod tests {
    use super::*;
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

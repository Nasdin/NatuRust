// The front of the dress hangs between the two straps. Rust integrates an
// elastic grid. At display resolution the body acts as a one-sided obstacle.
// All distances in this file are millimetres in the bind frame.
import { arc } from "./pattern.js";
const center = 37;
const clamp = (x) => Math.max(0, Math.min(1, x));
function smooth(t) {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
}
const mix = (a, b, t) => a + (b - a) * t;

export function sample(panel, i, j, fu, fv, axis) {
  if (!panel) return 0;
  const k = (j * 15 + i) * 3 + axis;
  return mix(mix(panel[k], panel[k + 3], fu), mix(panel[k + 45], panel[k + 48], fu), fv);
}

// A conservative radial depth buffer sampled directly from the deforming
// torso, independent of lighting, camera angle and the cloth's tessellation.
const cols = 91,
  rows = 80;
const column = (theta) => Math.min(cols - 1, Math.max(0, Math.round(45 + theta * 32)));
const level = (y) => Math.min(rows - 1, Math.max(0, Math.round((y - 950) / 5)));
class BodyField {
  constructor(rest, trunk) {
    const selected = [];
    for (let k = 0; k < rest.length; k += 3) {
      if (rest[k + 1] < 0.942 || rest[k + 1] > 1.34 || rest[k + 2] < -0.03 || trunk[k / 3] < 0.95)
        continue;
      selected.push(k);
    }
    this.vertices = Uint32Array.from(selected);
    this.r = new Float32Array(cols * rows);
  }
  update(p) {
    const r = this.r;
    r.fill(0);
    let left = 0,
      right = 0;
    for (let j = 0; j < this.vertices.length; j++) {
      const k = this.vertices[j],
        x = 1000 * p[k],
        y = 1000 * p[k + 1],
        z = 1000 * p[k + 2] + 8;
      if (z <= 0) continue;
      const a = Math.atan2(x, z);
      if (Math.abs(a) > 1.48) continue;
      const i = level(y) * cols + column(a);
      r[i] = Math.max(r[i], Math.sqrt(x * x + z * z));
      if (y > 1105 && y < 1280) {
        if (x < 0) left = Math.max(left, z);
        else right = Math.max(right, z);
      }
    }
    this.left = left;
    this.right = right;
  }
  boundary(theta, y) {
    const j = column(theta),
      i = level(y);
    let radius = 0;
    for (let row = Math.max(0, i - 1); row <= Math.min(i + 1, rows - 1); row++)
      for (let col = Math.max(0, j - 1); col <= Math.min(j + 1, cols - 1); col++)
        radius = Math.max(radius, this.r[row * cols + col]);
    return radius;
  }
}

export class Cowl {
  constructor(bindings, rest, trunk, height) {
    this.stride = height + 1;
    this.body = new BodyField(rest, trunk);
    this.samples = [];
    for (let k = 0; k < 75 * this.stride; k++) {
      const {
        hit: [a, b, c, l, m, n],
        col,
        v,
      } = bindings[k];
      const height = (rest[a + 1] * l + rest[b + 1] * m + rest[c + 1] * n) * 1000;
      const angle = ((col - center) * arc) / center;
      const s = Math.abs(angle);
      const free = 1 - smooth((s - 0.22) / 0.66);
      const u = 14 * clamp(0.5 + angle / 1.72),
        w = v * 6;
      const i = Math.min(13, Math.floor(u)),
        j = Math.min(5, Math.floor(w));
      this.samples.push({
        angle,
        height,
        free,
        v,
        i,
        j,
        fu: u - i,
        fv: w - j,
        fade: smooth((arc - s) / 0.23),
      });
    }
    const array = () => new Float32Array(this.samples.length);
    this.r = array();
    this.contact = array();
    this.sin = array();
    this.cos = array();
    this.work = array();
  }

  project(positions, skin, panel, gaps, slack) {
    const { samples, body, stride, sin, cos, contact } = this;
    body.update(skin);
    let r = this.r,
      work = this.work;
    for (let k = 0; k < samples.length; k++) {
      const { angle, height, v, free, i, j, fu, fv, fade } = samples[k];
      const dx = sample(panel, i, j, fu, fv, 0);
      const dy = sample(panel, i, j, fu, fv, 1);
      const dz = sample(panel, i, j, fu, fv, 2);
      const index = k * 3;
      const u = Math.abs(angle);
      const oldY = positions[index + 1] * 1000;
      const inside = smooth((0.85 - u) / 0.37);
      // Transfer the trim's free length into a hanging cowl. Between the
      // sewn corners the outer lobes can slide towards the arm. The
      // deepest fold follows the panel's lateral momentum, and is free to
      // hang farther from the sternum when the chest points down.
      const collar = smooth((0.46 - v) / 0.46);
      const sag = clamp((dz + 4) / 37) * slack;
      const rib = Math.abs(angle - 0.0018 * dx);
      const drop = Math.exp(-((rib / 0.132) ** 2));
      const rim = collar * inside * slack;
      const y =
        height +
        (oldY - height) * (1 - 0.6 * free) +
        (8 * (1 - v) + dy * 0.92) * free -
        rim * (4 + 4 * sag) * drop;
      const theta = angle + (dx * free) / 179 + 0.046 * rim * Math.sin(3.94 * angle);
      sin[k] = Math.sin(theta);
      cos[k] = Math.cos(theta);
      const x = positions[index] * 1000,
        z = positions[index + 2] * 1000 + 8;
      const start = Math.sqrt(x * x + z * z);
      const support = body.boundary(theta, y);
      const obstacle = Math.max(support + 3, Math.min(start, support + 12), support ? 0 : start);
      contact[k] = mix(start, obstacle, fade);
      // The loose cloth bridges the two high points. Gravity pulls the
      // front away when leaning. The waist and outer seams remain attached.
      const crest = mix(body.left, body.right, smooth(0.5 + theta * 1.5));
      const waist = smooth((v - 0.14) / 0.86);
      const bridge = mix(crest + 1 - 0.5 * Math.max(0, y - 1210), 136, waist) / Math.max(0.74, cos[k]);
      const hold = smooth((0.51 - u) / 0.38) * slack;
      const envelope = Math.max(contact[k], mix(contact[k], bridge, hold));
      const lift = (gaps?.[Math.floor(k / stride)] ?? 2) - 2;
      const wave = v * 37 + 2.18 * Math.sin(3.7 * angle + 0.055 * dx) - 3.9 * u * u - 0.054 * dz;
      const ripples = 11.5 * Math.sin(wave) + 4.5 * Math.sin(1.68 * wave - 2 * angle);
      const pleats =
        3.7 * Math.sin(20 * angle + v * 8 + 0.028 * dx) + 2.1 * Math.cos(39 * angle - v * 4);
      const hem = 6.5 * Math.exp(-((v / 0.032) ** 2)) - 4 * Math.exp(-(((v - 0.065) / 0.026) ** 2));
      const ease = smooth((1 - v) * 5);
      const loose = Math.max(smooth((0.61 - u) / 0.33), smooth(v / 0.48));
      const folds =
        (ripples * (1 - 0.55 * u) + pleats * (0.44 + u) + 7 + hem) *
        slack *
        ease *
        (0.28 + 0.72 * loose);
      r[k] = Math.max(
        contact[k],
        envelope +
          fade * (folds + dz * 0.33 * loose + lift * 0.16 * (1 - v) ** 3 + rim * drop * (13 + 7 * sag)),
      );
      positions[index + 1] = mix(oldY, y, fade) / 1000;
    }
    // Relax the display mesh with unilateral contact. This smooths high
    // frequency collision noise while retaining the rolled lip and folds.
    for (let pass = 0; pass < 5; pass++) {
      for (let k = 0; k < r.length; k++) {
        const row = k % stride;
        const left = k >= stride ? r[k - stride] : r[k];
        const right = k + stride < r.length ? r[k + stride] : r[k];
        const above = row === 0 ? r[k] : r[k - 1];
        const below = row === stride - 1 ? r[k] : r[k + 1];
        work[k] = Math.max(contact[k], 0.32 * r[k] + 0.23 * (left + right) + 0.11 * (above + below));
      }
      [work, r] = [r, work];
    }
    for (let k = 0; k < r.length; k++) {
      const fade = samples[k].fade;
      positions[k * 3] = mix(positions[k * 3], (r[k] * sin[k]) / 1000, fade);
      positions[k * 3 + 2] = mix(positions[k * 3 + 2], (r[k] * cos[k] - 8) / 1000, fade);
    }
  }
}

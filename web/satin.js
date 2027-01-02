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

// Recover compression from the deformed 15 by 7 panel. The top edge of
// the pattern rises 44 mm between the centre and each shoulder. Account
// for that slope when differentiating along a row in material space.
// Output is fractional shortening on the weft and vertical warp, plus
// shear. A translation or rigid rotation must produce no wrinkles.
export function panelStrain(panel, out, blouse = false) {
  if (!panel) return out.fill(0);
  for (let row = 0; row <= 6; row++) {
    const above = Math.max(0, row - 1),
      below = Math.min(6, row + 1);
    for (let col = 0; col <= 14; col++) {
      const left = Math.max(0, col - 1),
        right = Math.min(14, col + 1);
      const a = 3 * (15 * row + left),
        b = 3 * (15 * row + right);
      const c = 3 * (15 * above + col),
        d = 3 * (15 * below + col);
      const u = col / 7 - 1;
      const width = (290 * (right - left)) / 14;
      // Match the two rest cuts in Rust's Sheet::new, including the
      // gathered neckline and the lower curve of the corset.
      const slope = blouse ? 14 - 23 * (row / 6) : 44 * (1 - row / 6);
      const rise = slope * ((right / 7 - 1) ** 2 - (left / 7 - 1) ** 2);
      const height = ((blouse ? 165 + 23 * u * u : 247 + 44 * u * u) * (above - below)) / 6;
      const vx = (panel[d] - panel[c]) / height,
        vy = (panel[d + 1] - panel[c + 1]) / height,
        vz = (panel[d + 2] - panel[c + 2]) / height;
      const ax = 1 + (panel[b] - panel[a] - rise * vx) / width,
        ay = (panel[b + 1] - panel[a + 1] - rise * vy) / width,
        az = (panel[b + 2] - panel[a + 2] - rise * vz) / width;
      const k = 3 * (15 * row + col);
      out[k] = 1 - Math.sqrt(ax * ax + ay * ay + az * az);
      out[k + 1] = 1 - Math.sqrt(vx * vx + (1 + vy) ** 2 + vz * vz);
      out[k + 2] = 0.5 * (ax * vx + ay * (1 + vy) + az * vz);
    }
  }
  return out;
}

const bell = (x) => Math.exp(-x * x);
// A fold of wavelength L absorbs a small shortening e at an amplitude
// close to L sqrt(e) / pi. The bias cut leaves a little extra length.
// Keep the transition continuous as the sheet pulls taut.
function amplitude(e, length) {
  return (length / Math.PI) * Math.sqrt(0.5 * (e + Math.sqrt(e * e + 0.000018)));
}

// A conservative radial depth buffer sampled directly from the deforming
// torso, independent of lighting, camera angle and the cloth's tessellation.
const cols = 205,
  rows = 80;
const column = (theta) => Math.min(cols - 1, Math.max(0, Math.round(102 + theta * 32)));
const level = (y) => Math.min(rows - 1, Math.max(0, Math.round((y - 950) / 5)));
class BodyField {
  constructor(rest, trunk, wrap) {
    this.wrap = wrap;
    const selected = [];
    for (let k = 0; k < rest.length; k += 3) {
      if (
        rest[k + 1] < 0.942 ||
        rest[k + 1] > 1.34 ||
        (wrap ? trunk[k / 3] < 0.62 : rest[k + 2] < -0.03 || trunk[k / 3] < 0.95)
      )
        continue;
      selected.push(k);
    }
    this.vertices = Uint32Array.from(selected);
    this.r = new Float32Array(cols * rows);
  }
  update(p, skin) {
    const r = this.r;
    r.fill(0);
    let left = 0,
      right = 0;
    for (let j = 0; j < this.vertices.length; j++) {
      const k = this.vertices[j];
      let x = 1000 * p[k],
        y = 1000 * p[k + 1],
        z = 1000 * p[k + 2] + 8;
      if (skin) {
        skin.skin(skin.mesh.geometry.attributes, k / 3);
        const point = skin.p.fromArray(p, k).applyMatrix4(skin.matrix);
        x = point.x;
        y = point.y + 1193;
        z = point.z + 43;
      }
      if (!this.wrap && z <= 0) continue;
      const a = Math.atan2(x, z);
      if (!this.wrap && Math.abs(a) > 1.48) continue;
      const i = level(y) * cols + column(a);
      r[i] = Math.max(r[i], Math.sqrt(x * x + z * z));
      if (y > 1105 && y < 1280) {
        if (x < 0) left = Math.max(left, z);
        else right = Math.max(right, z);
      }
    }
    // A steep underside can fall between samples. Carry the silhouette
    // down the warp so that the next row cannot turn back through that
    // fold. The nearest section can still hang freely below it.
    if (skin) for (let k = r.length - cols - 1; k >= 0; --k) r[k] = Math.max(r[k], r[k + cols] - 4);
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

export class TorsoContact {
  constructor(bindings, rest, trunk, height, wrap = false) {
    this.stride = height + 1;
    this.body = new BodyField(rest, trunk, wrap);
    this.samples = [];
    for (let k = 0; k < (wrap ? bindings.length - this.stride : 75 * this.stride); k++) {
      const {
        hit: [a, b, c, l, m, n],
        col,
        v,
      } = bindings[k];
      const height = (rest[a + 1] * l + rest[b + 1] * m + rest[c + 1] * n) * 1000;
      const angle = ((col - center) * arc) / center;
      const s = Math.abs(angle);
      const arcLength = Math.acos(Math.cos(bindings[k].angle));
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
        fade: wrap
          ? smooth((1 - v) * 10) *
            (smooth((2.26 - arcLength) / 0.46) +
              0.72 *
                clamp(1 - 4 * v) *
                smooth((2.54 - arcLength) / 0.25) *
                smooth((arcLength - 1.95) / 0.32))
          : smooth((arc - s) / 0.23),
      });
    }
    const array = () => new Float32Array(this.samples.length);
    this.r = array();
    this.contact = array();
    this.sin = array();
    this.cos = array();
    this.work = array();
    this.strain = new Float32Array(315);
  }

  // A deep bend can move the waist seam several rows relative to the
  // upper body. Check again after applying each vertex's skeleton weights.
  // Smooth only the lift, keeping folds that are already clear of the body.
  clearBody(attrs, skin, pane) {
    const { position } = attrs;
    const { body, samples, sin, cos, stride, contact } = this;
    if (!pane && !body.wrap) {
      // The first radial pass already covers an upright torso. Only
      // rebuild the field when the waist shifts by at least one row.
      const waist = (center + 1) * stride - 1;
      skin.skin(attrs, waist);
      const p = skin.p.fromBufferAttribute(position, waist);
      const x = 1000 * p.x,
        y = 1000 * p.y - 1193,
        z = 1000 * p.z - 35;
      p.applyMatrix4(skin.matrix);
      if (Math.hypot(p.x - x, p.y - y, p.z - z) < 5) return;
    }
    body.update(skin.mesh.geometry.attributes.position.array, skin);
    let lift = this.r,
      next = this.work;
    let hit = false;
    for (let i = 0; i < samples.length; i++) {
      skin.skin(attrs, i);
      const { x, y, z } = skin.p.fromBufferAttribute(position, i).applyMatrix4(skin.matrix);
      const r = Math.hypot(x, z + 43);
      sin[i] = x / Math.max(1, r);
      cos[i] = (z + 43) / Math.max(1, r);
      const support = body.boundary(Math.atan2(x, z + 43), y + 1193);
      const gap = Math.min(100, Math.max(0, support + (body.wrap ? 1.5 : 3) - r));
      lift[i] = contact[i] = gap * samples[i].fade;
      if (lift[i] > 0) hit = true;
    }
    if (!hit) return;
    for (let pass = 0; pass < 4; pass++) {
      for (let k = 0; k < lift.length; k++) {
        const row = k % stride;
        const l = lift[k - stride] ?? lift[k],
          right = lift[k + stride] ?? lift[k];
        // Contact may lift an anchored row, but a fold on its free
        // side cannot pull a fitted support away from the skin.
        const up = row === 0 || row === this.anchorRow ? lift[k] : lift[k - 1],
          down = row === stride - 1 ? lift[k] : lift[k + 1];
        next[k] = Math.max(contact[k], 0.2 * (l + right + up + down + lift[k]));
      }
      [lift, next] = [next, lift];
    }
    for (let i = 0; i < lift.length; i++) {
      // Relaxation must not move the duplicated side seam or the waist
      // ring shared with the skirt. Ease the lift out at both boundaries.
      const liftHere = lift[i] * samples[i].fade * (body.wrap ? 1 : smooth((1 - samples[i].v) * 10));
      if (!liftHere) continue;
      skin.skin(attrs, i);
      const q = skin.matrix.invert().elements;
      const dx = liftHere * sin[i],
        dz = liftHere * cos[i];
      position.setXYZ(
        i,
        position.getX(i) + dx * q[0] + dz * q[8],
        position.getY(i) + dx * q[1] + dz * q[9],
        position.getZ(i) + dx * q[2] + dz * q[10],
      );
    }
  }
}

export class Cowl extends TorsoContact {
  project(positions, skin, panel, gaps, slack) {
    const { samples, body, stride, sin, cos, contact } = this;
    body.update(skin);
    panelStrain(panel, this.strain);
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
      // The rolled edge is on the bias. Tension pulls its sides up to
      // the straps, while only the middle can fall far from the body.
      const biasCut = smooth((rib - 0.046) / 0.32) * (1 - smooth((u - 0.44) / 0.35));
      const seat = collar * biasCut;
      const y =
        height +
        20 * seat +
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
      const hold = smooth((0.51 - u) / 0.38) * slack * (1 - 0.84 * seat);
      const envelope = Math.max(contact[k], mix(contact[k], bridge, hold));
      const lift = (gaps?.[Math.floor(k / stride)] ?? 2) - 2;
      // Broad folds run across the neckline. Below the contact patch the
      // excess width falls in longer, near-vertical folds. Interpolate the
      // elastic signal, so sub-grid detail follows a pull on either strap.
      const warp = sample(this.strain, i, j, fu, fv, 1);
      const weft = sample(this.strain, i, j, fu, fv, 0);
      const shear = sample(this.strain, i, j, fu, fv, 2);
      const bias = Math.tanh(8 * shear);
      const cross = amplitude(0.022 + warp + 0.22 * Math.abs(shear), 118);
      const along = amplitude(0.025 + weft + 0.16 * Math.abs(shear), 74);
      const t = angle + 0.003 * dx;
      const fall = v + 0.16 * t * t + 0.0014 * dz - 0.077 * bias;
      const lip = 6.5 * bell(v / 0.032) - 3.6 * bell((v - 0.067) / 0.029);
      const loose = Math.max(smooth((0.61 - u) / 0.33), smooth(v / 0.48));
      const edge = smooth((1 - v) * 5);
      const upper =
        bell((fall - 0.16 - 0.037 * t) / 0.084) - 0.52 * bell((fall - 0.25 - 0.049 * t) / 0.061);
      const diagonal = (1 - smooth((t + 0.25) / 1.1)) * bell((fall - 0.42 - 0.28 * t) / 0.104);
      const side = smooth((t + 0.82) / 0.92) * bell((fall - 0.76 + 0.35 * t) / 0.093);
      const long =
        (Math.sin(14 * t + v * 2.7 + 0.6 * bias) + 0.47 * Math.sin(23 * t - v * 3.6 - 0.8 * bias)) *
        smooth(v / 0.48);
      const folds =
        (cross * (1.25 * upper + 1.28 * diagonal + 0.89 * side) + along * long + 5 + lip) *
        slack *
        edge *
        (0.26 + 0.74 * loose);
      r[k] = Math.max(
        contact[k],
        envelope +
          fade *
            (folds + dz * 0.33 * loose + lift * 0.16 * (1 - v) ** 3 + rim * drop * (9 + 5 * sag)) *
            (1 - 0.65 * seat),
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

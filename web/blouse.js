// The blouse occupies the whole free panel between the gathered neck
// and the corset. The remaining rows follow the rigid stays to the waist.
// Pattern coordinates are in the neutral cut, all fit distances in mm.
import { Color } from "three";
import { TorsoContact, sample, panelStrain } from "./satin.js";

export const join = 21;
export const stays = new Color(0x272531);
const clamp = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const bell = (t) => Math.exp(-t * t);

export function blouseHeight(angle, row, rows, top, bottom) {
  const a = Math.acos(Math.cos(angle));
  const seam = 1111 + 12 * bell(a / 0.25) - 9 * bell((a - 0.64) / 0.37) + 17 * smooth((a - 0.86) / 1.1);
  if (row >= join) return mix(seam, bottom, (row - join) / (rows - join));
  if (row <= 3) return top - row * 4.7;
  return mix(top - 14.1, seam, (row - 3) / (join - 3));
}

// Fold crests start at the two drawstrings and spread into the looser
// centre. Vary their spacing around the pattern, with integer harmonics
// so the back and front join continuously. Compression changes their
// amplitude and shear carries the bias across the moving panel.
function pleat(a, t, compression, bias) {
  const throat = Math.exp(-5.8 * t),
    tuck = Math.exp(-6.9 * (1 - t));
  const u =
    a +
    0.035 * Math.sin(6 * a + 3.8 * t) +
    0.018 * Math.sin(9 * a - 2.7 * t) +
    t * (0.044 * Math.cos(3 * a) + 0.045 * bias);
  const folds = 18 * u + 1.16 * Math.sin(4 * a - 0.88 + 2.3 * t) - 1.1 * t;
  const gathered = 29 * u + 1.7 * Math.sin(7 * a + 1.4 * t) + 2.1 * t;
  const fold = Math.sin(folds) - 0.23 * Math.cos(2 * folds);
  const crease = Math.cos(gathered) - 0.18 * Math.cos(2 * gathered);
  // Roughly sinusoidal excess length gives amplitude proportional to
  // sqrt(shortening). Keep ease in the pattern even at rest.
  const length = 3.1 + 10 * Math.sqrt(Math.max(0, Math.min(0.22, compression + 0.026)));
  return (
    (length + 1.6 * tuck) * fold +
    (1.5 + 3 * throat + 3.1 * tuck) * crease +
    2.3 * Math.sin(10 * u + t * 4 + Math.sin(6 * a))
  );
}

export class Blouse extends TorsoContact {
  constructor(bindings, rest, trunk, rows) {
    super(bindings, rest, trunk, rows, true);
    this.anchorRow = join;
    this.bindings = bindings;
    this.radius = new Float32Array(bindings.length);
    this.temp = new Float32Array(bindings.length);
    this.crest = new Float32Array(2 * (join + 1));
    this.carry = new Float32Array(this.crest.length);
    this.y = new Float32Array(bindings.length);
  }

  project(out, skin, panel, gaps, slack) {
    const { bindings, body, stride, radius, temp, crest, carry, y, strain } = this;
    const size = bindings.length - stride;
    body.update(skin);
    panelStrain(panel, strain, true);
    // The loose centre spans two moving supports. Follow the material
    // on either side of the span instead of attaching it to the sternum.
    // Use a strip of barycentric samples, not a single leading triangle
    // whose identity changes as the shoulders roll.
    carry.fill(0);
    for (let side = 0; side < 2; side++) {
      for (let column = 12; column <= 18; column++) {
        const start = (37 + (side ? column : -column)) * stride;
        for (let row = 0; row <= join; row++) {
          const k = start + row;
          carry[2 * row + side] += (out[3 * k + 1] * 1000 - bindings[k].height) / 7;
        }
      }
    }
    for (let k = 0; k < size; k++) {
      const { angle, height, col } = bindings[k];
      const row = k % stride,
        a = Math.acos(Math.cos(angle));
      const free = 1 - smooth((a - 0.45) / 0.46);
      const t = clamp((row - 3) / (join - 3));
      const x = clamp((col - 10) / 54) * 14,
        z = 6 * t;
      const i = Math.min(13, Math.floor(x)),
        j = Math.min(5, Math.floor(z));
      const dy = sample(panel, i, j, x - i, z - j, 1);
      const h = out[3 * k + 1] * 1000;
      if (row >= join || !free) {
        y[k] = h;
        continue;
      }
      const across = smooth(0.5 + angle);
      const span = mix(carry[2 * row], carry[2 * row + 1], across);
      const seat = mix(carry[24], carry[25], across);
      const transport = mix(span, seat, 0.68 * Math.sin(Math.PI * t));
      // The inertial grid measures slip relative to the moving supports.
      // Fade that slip into both side seams and the tucked edge.
      const slide = slack * free * (1 - smooth((t - 0.68) / 0.32));
      const bridge = 1 - smooth((a - 0.25) / 0.38);
      y[k] =
        mix(h, height + transport, slide * bridge) +
        slide * (17 * Math.tanh(dy / 17) + 1.9 * Math.sin(12 * angle + 1.3 * t));
    }
    // Bound warp compression from the fixed waist upward. The folds may
    // store spare length, but consecutive rows must stay in order.
    for (let col = 10; col <= 64; col++) {
      const base = col * stride;
      for (let k = base + join - 1; k >= base; k--) {
        const spacing = bindings[k].height - bindings[k + 1].height;
        y[k] = Math.max(y[k + 1] + 0.38 * spacing, Math.min(y[k], y[k + 1] + 1.68 * spacing));
      }
    }
    crest.fill(0);
    for (let k = 0; k < size; k++) {
      const { angle, col } = bindings[k];
      const row = k % stride,
        a = Math.acos(Math.cos(angle));
      const front = 1 - smooth((a - 0.96) / 0.34);
      const r = Math.hypot(out[3 * k] * 1000, out[3 * k + 2] * 1000 + 8);
      const support = front ? body.boundary(angle, y[k]) : 0;
      radius[k] = Math.max(r, mix(r, support, front));
      if (row <= join && a < 0.74) {
        const side = row * 2 + Number(col >= 37);
        crest[side] = Math.max(crest[side], radius[k] * Math.cos(angle));
      }
    }
    // A taut weft spans the hollow between the two contact patches. A
    // second vertical relaxation lets it leave the body before the waist
    // instead of running back up underneath it.
    for (let k = 0; k < size; k++) {
      const { angle } = bindings[k];
      const row = k % stride;
      if (row <= join && Math.abs(angle) < 0.72) {
        const lip = mix(crest[2 * row], crest[2 * row + 1], smooth(0.5 + angle));
        const bridge = (lip - 2.8) / Math.cos(angle);
        const hold = 1 - smooth((Math.abs(angle) - 0.25) / 0.42);
        radius[k] += Math.max(0, bridge - radius[k]) * hold;
      }
    }
    for (let pass = 0; pass < 6; pass++) {
      for (let k = 0; k < size; k++) {
        const row = k % stride;
        const around = (radius[(k + size - stride) % size] + radius[(k + stride) % size]) * 0.5;
        const along =
          row === 0 || row === join || row === stride - 1
            ? radius[k]
            : (radius[k - 1] + radius[k + 1]) * 0.5;
        temp[k] = Math.max(radius[k], around * 0.53 + along * 0.47);
      }
      radius.set(temp);
    }
    for (let k = 0; k < size; k++) {
      const { angle: a, col, s, c } = bindings[k];
      const row = k % stride,
        t = clamp((row - 3) / (join - 3));
      let r = radius[k] + 4.5,
        theta = a;
      if (row < join) {
        const ease = 1 - smooth((t - 0.81) / 0.19);
        const loose = (1 - smooth((Math.abs(a) - 0.36) / 0.54)) * slack * ease;
        const x = clamp((col - 10) / 54) * 14,
          z = 6 * t;
        const i = Math.min(13, Math.floor(x)),
          j = Math.min(5, Math.floor(z));
        const read = (f, n) => sample(f, i, j, x - i, z - j, n);
        const dx = read(panel, 0),
          dz = read(panel, 2);
        const bias = loose * Math.tanh(9 * read(strain, 2));
        const shortening = loose * read(strain, 0);
        const p = pleat(a, t, shortening, bias);
        const billow = Math.sin(Math.PI * t);
        const band = row <= 3;
        const lip = [6.4, 3.5, 0, 1][row] ?? 0;
        const fullness = band ? lip + 1 : 9 + 7 * billow + 5 * bell((t - 0.82) / 0.13);
        const lift =
          loose *
          (0.25 * ((gaps?.[col] ?? 2) - 2) * (1 - t) + 0.61 * dz) *
          (0.09 + 0.91 * smooth(t / 0.38));
        const puff = (band ? [0.72, 0.5, 0.18, 0.24][row] : ease) * (0.47 + 0.53 * slack);
        const cross = 2.5 * Math.sin(18 * t + 4.8 * Math.cos(a * 2.1) + 1.2 * bias) * billow;
        // Spare material hangs from the band. Keep each fold's trough
        // outside the collision envelope, including on a compressed side.
        const side = 1 - 0.94 * bell((Math.acos(Math.cos(a)) - 1.62) / 0.49);
        r += side * Math.max(0, fullness * (0.5 + 0.5 * slack) * ease + lift + puff * (p + cross));
        theta += loose * ((0.45 * dx) / Math.max(100, r)) * (0.33 + 0.67 * billow);
        if (row < 2) y[k] += (1 - row * 0.5) * (1.45 * Math.cos(26 * a) + 0.7 * Math.sin(37 * a));
        if (row > 3) y[k] -= 3.2 * billow * (1 + 0.34 * Math.cos(9 * a)) * slack;
      }
      out[3 * k] = (theta === a ? s : Math.sin(theta)) * r * 0.001;
      out[3 * k + 1] = y[k] * 0.001;
      out[3 * k + 2] = ((theta === a ? c : Math.cos(theta)) * r - 8) * 0.001;
    }
    out.set(out.subarray(0, stride * 3), size * 3);
  }
}

// A stretched knit can bridge a hollow but cannot pull a thread through
// the body. Find the upper hull of each sampled thread in O(n). Blending
// the chord with the fitted surface leaves ease around the bust and ribs.
import { TorsoContact, sample, panelStrain } from "./satin.js";

const smooth = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function bridge(radius, from, count, stride, knots, tension) {
  let n = 0;
  for (let i = 0; i < count; i++) {
    const k = from + i * stride;
    while (n >= 2) {
      const a = knots[n - 2],
        b = knots[n - 1];
      if ((radius[b] - radius[a]) * (k - b) > (radius[k] - radius[b]) * (b - a)) break;
      n--;
    }
    knots[n++] = k;
  }
  for (let i = 1; i < n; i++) {
    const a = knots[i - 1],
      b = knots[i];
    const slope = (radius[b] - radius[a]) / (b - a);
    for (let k = a + stride; k < b; k += stride) {
      const chord = radius[a] + slope * (k - a);
      radius[k] += tension * (chord - radius[k]);
    }
  }
}

export class Jersey extends TorsoContact {
  constructor(bindings, rest, trunk, rows, style) {
    super(bindings, rest, trunk, rows);
    this.long = style === "top";
    this.columns = this.samples.length / this.stride;
    this.knots = new Int32Array(Math.max(this.columns, this.stride));
  }

  project(p, skin, panel, gaps, slack) {
    const { stride, samples, body, contact, sin, cos, knots, long } = this;
    let r = this.r,
      tmp = this.work;
    body.update(skin);
    panelStrain(panel, this.strain);
    for (let k = 0; k < samples.length; k++) {
      const { height, v, angle, fade, i, j, fu, fv } = samples[k];
      const a = 3 * k;
      const free = fade * smooth(v * 9) * smooth((1 - v) * 9);
      const dx = sample(panel, i, j, fu, fv, 0),
        dy = sample(panel, i, j, fu, fv, 1);
      const theta = angle + 0.0014 * slack * dx * free;
      const old = 1000 * p[a + 1];
      const y = old + free * (0.6 * (height - old) + 0.3 * slack * dy);
      p[a + 1] = y * 0.001;
      sin[k] = Math.sin(theta);
      cos[k] = Math.cos(theta);
      const start = Math.hypot(1000 * p[a], 1000 * p[a + 2] + 8);
      const support = body.boundary(theta, y);
      const floor = support ? Math.max(support + 3, Math.min(support + 9, start)) : start;
      contact[k] = start + free * (floor - start);
      r[k] = Math.max(start, contact[k]);
    }
    // The long hem is held at the waist. A sports band sits directly
    // below the bust and allows less lift along the vertical yarn.
    for (let k = 0; k < r.length; k += stride) bridge(r, k, stride, 1, knots, long ? 0.75 : 0.46);
    // Bridge in anterior depth. Interpolating radius across the sternum
    // would inflate the centre beyond the two actual contact points.
    for (let k = 0; k < r.length; k++) r[k] *= cos[k];
    for (let j = 1; j < stride - 1; j++)
      bridge(
        r,
        j,
        this.columns,
        stride,
        knots,
        (long ? 0.82 : 0.63) * smooth(j / 5) * smooth((stride - 1 - j) / 4),
      );
    for (let k = 0; k < r.length; k++) r[k] /= cos[k];

    for (let k = 0; k < samples.length; k++) {
      const { angle, v, fade, i, j, fu, fv } = samples[k];
      const cross = sample(this.strain, i, j, fu, fv, 1);
      const bias = sample(this.strain, i, j, fu, fv, 2);
      const ripple = sample(panel, i, j, fu, fv, 2);
      // Compression buckles the vertical yarn near the lower seam.
      const hem = smooth((v - 0.37) / 0.32) * smooth((1 - v) / 0.16);
      const fold = 44 * v + 5.3 * angle + 3.7 * Math.cos(4 * angle) + 2.4 * Math.tanh(8 * bias);
      const size = (long ? 3.4 : 1.3) + 6 * Math.sqrt(Math.max(0, Math.min(0.22, cross)));
      const relief = hem * (1 + Math.sin(fold) + 0.39 * Math.sin(1.65 * fold - 2 * angle)) * size;
      const slip = 0.23 * slack * ripple * Math.sin(Math.PI * v);
      r[k] = Math.max(contact[k], r[k] + fade * (relief + slip));
    }
    // A few projected smoothing steps spread a point load. Keep the
    // course and wale endpoints fixed, including both edges of the hem.
    for (let n = 0; n < 6; n++) {
      for (let k = 0; k < r.length; k++) {
        const row = k % stride;
        if (k < stride || k >= r.length - stride || !row || row === stride - 1) tmp[k] = r[k];
        else
          tmp[k] = Math.max(
            contact[k],
            0.26 * r[k] + 0.23 * (r[k - stride] + r[k + stride]) + 0.14 * (r[k - 1] + r[k + 1]),
          );
      }
      [r, tmp] = [tmp, r];
    }
    for (let k = 0; k < samples.length; k++) {
      const { v, fade } = samples[k];
      const mix = fade * smooth(v * 8) * smooth((1 - v) * 9);
      const a = k * 3;
      p[a] += mix * (r[k] * sin[k] * 0.001 - p[a]);
      p[a + 2] += mix * ((r[k] * cos[k] - 8) * 0.001 - p[a + 2]);
    }
  }
}

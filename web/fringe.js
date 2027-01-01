// The base rig has no strands on the eyelids. Fit short, tapered fibres to
// its actual triangles. Keep the roots attached when the lids blink and
// the head turns. Everything in the facial chart is in bind millimetres.
import { triangleChart } from "./triangle-chart.js";
import { hairline } from "./hair.js";
import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

const steps = 4;
export class Fringe extends Mesh {
  constructor(body) {
    const {
      index,
      attributes: { nrBind },
    } = body.geometry;
    const chart = triangleChart(
      index,
      nrBind,
      (a) => nrBind.getY(a) >= 1490 && nrBind.getY(a) <= 1600 && nrBind.getZ(a) >= 47,
    );
    const fibres = [],
      indices = [],
      colors = [];
    let seed = 396013;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 122; j++) {
        const lower = j >= 82;
        const q = lower
          ? -0.63 + 1.53 * ((j - 82 + random()) / 40)
          : -0.81 + 1.78 * ((j + random()) / 82);
        const arch = (1 - q * q) ** 0.862,
          x = 3 + sign * (32 + q * 16.75),
          y = 1536.4 + q * 1.47 + 0.21 * sign;
        const half = 0.21 * (random() - 0.5);
        // Sample the vertical tracks only on load. The runtime interpolates
        // between neighbouring anchors as the upper eyelid closes.
        const track = Array.from({ length: 13 }, (_, i) => chart(x, y - 6 + i));
        if (!track.every(Boolean)) continue;
        const l =
          (4.4 + 2.55 * q + 2.42 * random()) * (1 - 0.42 * q * q) * (lower ? 0.16 + 0.36 * random() : 1);
        fibres.push({
          track,
          lower,
          q,
          arch,
          half,
          sign,
          l,
          splay: sign * (q * 0.47 + 0.23 + 0.3 * (random() - 0.5)),
          width: (lower ? 0.039 : 0.125) + random() * 0.09,
          tone: (lower ? 0.114 : 0.013) + random() * 0.019,
        });
      }
      for (let j = 0; j < 138; j++) {
        const u = (j + random()) / 138,
          a = 14.7 + 36.25 * u;
        const y = 1556.3 + 3.11 * Math.sin((a - 22) * 0.081) - Math.max(0, a - 46) * 0.303 + 0.46 * sign;
        const x = 3 + sign * a,
          h = y + (random() + random() - 1) * (4.38 - 1.7 * u) - 1.08;
        const root = chart(x, h);
        if (!root) continue;
        const l = 2.09 + random() * 2.16;
        const dx = sign * (0.21 + u * 0.94) * l;
        const tip = chart(x + dx, h + l * (0.94 - 1.29 * u));
        if (!tip) continue;
        fibres.push({
          root,
          tip,
          sign,
          width: 0.069 + 0.051 * random(),
          tone: 0.045 + random() * 0.045,
        });
      }
    }
    for (const { tone } of fibres) {
      let k = colors.length / 3;
      for (let j = 0; j <= steps; j++) {
        for (let side = 0; side < 2; side++) colors.push(tone, 0.54 * tone, 0.49 * tone);
        if (j > 0) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        k += 2;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute(
      "position",
      new Float32BufferAttribute(colors.length, 3).setUsage(DynamicDrawUsage),
    );
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    super(
      geo,
      new MeshBasicMaterial({
        vertexColors: true,
        side: DoubleSide,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      }),
    );
    this.material.forceSinglePass = true;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.fibres = fibres;
    this.add(hairline(body.geometry));
    body.add(this);
  }

  update(body, headTransform, lid, down) {
    this.matrix.multiplyMatrices(body.bindMatrixInverse, headTransform);
    this.matrixWorldNeedsUpdate = true;
    const src = body.geometry.attributes.position.array;
    const out = this.geometry.attributes.position;
    const root = new Vector3(),
      tip = new Vector3();
    const read = (v, { a, b, c, i, j }) => {
      for (let d = 0; d < 3; d++)
        v.setComponent(
          d,
          1000 * ((1 - i - j) * src[3 * a + d] + i * src[3 * b + d] + j * src[3 * c + d]),
        );
      return v;
    };
    const blink = smooth((lid - 0.16) / 0.781);
    let k = 0;
    for (const f of this.fibres) {
      const { sign, track, q, arch, l, width } = f;
      if (track) {
        const bottom = -(4.05 + 0.47 * down) * arch * (1 + 0.12 * q);
        const top = (5.21 - 4.28 * down) * arch * (1 - 0.19 * q);
        const level = f.lower ? bottom - 0.8 : mix(top, bottom + 0.32 * Math.sin(q * Math.PI), blink);
        const h = level + f.half + 6;
        const row = Math.max(0, Math.min(Math.floor(h), 11));
        read(root, track[row]).lerp(read(tip, track[row + 1]), clamp(h - row));
      } else {
        read(root, f.root);
        read(tip, f.tip);
      }
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const x = track ? root.x + l * f.splay * t : mix(root.x, tip.x, t);
        const y = track
          ? root.y +
            l * t * (f.lower ? -0.42 - 0.23 * t : 0.62 * t - 0.094 - 0.783 * blink - 0.21 * down)
          : mix(root.y, tip.y, t) + 0.26 * Math.sin(t * Math.PI);
        const z = track
          ? root.z + 0.21 + l * t * (1 - 0.24 * t - 0.22 * blink)
          : mix(root.z, tip.z, t) + 0.18 + 0.32 * Math.sin(t * Math.PI);
        const w = width * (1 - 0.96 * t);
        const wx = track ? w : w * 0.62,
          wy = track ? w * sign * q * 0.47 : -sign * w;
        out.setXYZ(k++, (x - wx) * 0.001, (y - wy) * 0.001, z * 0.001);
        out.setXYZ(k++, (x + wx) * 0.001, (y + wy) * 0.001, z * 0.001);
      }
    }
    out.needsUpdate = true;
  }
}

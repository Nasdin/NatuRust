// Pick support points on the hips and thighs in the neutral rig. Project
// their skinned positions onto a succession of planes normal to the skirt.
// The upper ring follows the actual waist edge, including its joint blend.
import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { garmentNormals } from "./normals.js";
import { MovingHem } from "./hem.js";
import { weave, angleAt, columns, rows } from "./garment.js";

function section(mesh, trunk, h) {
  const points = mesh.geometry.attributes.position;
  const ring = [];
  for (let i = 0; i < points.count; i++) {
    if (trunk[i] > 0.94 && Math.abs(points.getY(i) * 1000 - h) < 22 && Math.abs(points.getX(i)) < 0.27)
      ring.push(i);
  }
  if (!ring.length) throw new Error("Missing hip section");
  const selected = new Set();
  for (let d = 0; d < 20; d++) {
    const theta = (d * Math.PI) / 10;
    const x = Math.sin(theta),
      z = Math.cos(theta);
    let far = -Infinity;
    let tip;
    for (const k of ring) {
      const r = points.getX(k) * x + points.getZ(k) * z;
      if (r > far) {
        far = r;
        tip = k;
      }
    }
    selected.add(tip);
  }
  return [...selected];
}
const heights = [
  987, 963, 937, 911, 885, 859, 833, 807, 781, 755, 729, 703, 677, 651, 625, 599, 573, 547, 521, 516,
];
const stride = columns + 1;
const clamp = (x) => Math.max(0, Math.min(1, x));

export class Skirt extends Mesh {
  constructor(body, trunk, tint) {
    const geo = new BufferGeometry();
    const grid = { value: 0 };
    super(geo, weave(tint, grid, "dress"));
    this.material.name = "satin";
    this.grid = grid;
    this.frustumCulled = false;
    this.body = body;
    this.support = heights.map((h) => section(body, trunk, h));
    this.angles = Array.from({ length: stride }, (_, i) => angleAt(i));
    this.hem = new MovingHem(body, trunk, heights, this.angles);
    const uv = [],
      index = [];
    for (let i = 0; i < heights.length; i++)
      for (let j = 0; j < stride; j++) {
        uv.push(j / columns, 1 + (987 - heights[i]) / 243);
        if (i && j) {
          const k = i * stride + j;
          index.push(k - stride - 1, k - 1, k - stride, k - 1, k, k - stride);
        }
      }
    geo.setAttribute("position", new Float32BufferAttribute(heights.length * stride * 3, 3));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
  }

  update(garment, bend, panel, exercise = false, pane, twill) {
    const fabric = twill ? "twill" : "satin";
    if (this.material.name !== fabric) {
      this.material.dispose();
      this.material = weave(garment.material.color, this.grid, twill ? "corset" : "dress");
      this.material.name = fabric;
    }
    this.material.color.copy(twill ?? garment.material.color);
    const inverse = new Matrix4().copy(this.parent.matrixWorld).invert();
    const p = new Vector3();
    const local = (mesh, i) => {
      p.fromBufferAttribute(mesh.geometry.attributes.position, i);
      mesh.applyBoneTransform(i, p);
      return p.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
    };
    const geo = this.geometry,
      out = geo.attributes.position;
    for (let col = 0; col < stride; col++) {
      local(garment, (rows + 1) * col + rows);
      out.setXYZ(col, p.x, p.y, p.z);
    }
    if (exercise) this.hem.update(this, panel);
    else {
      const waist = bend?.section(heights[0]) ?? new Quaternion();
      const upright = bend?.upright ?? waist;
      const rot = new Quaternion(),
        unrotate = new Quaternion(),
        center = new Vector3();
      const swing = panel?.[201] ?? 0;
      const pull = panel?.[21] ?? 0;
      const drape = panel?.[23] ?? 0;
      for (let i = 1; i < heights.length; i++) {
        const t = clamp((977 - heights[i]) / 345);
        rot.slerpQuaternions(waist, upright, t * t * (3 - 2 * t));
        unrotate.copy(rot).invert();
        let x0 = Infinity,
          x1 = -Infinity,
          z0 = Infinity,
          z1 = -Infinity,
          mean = 0;
        for (const k of this.support[i]) {
          local(this.body, k).applyQuaternion(rot);
          x0 = Math.min(x0, p.x);
          x1 = Math.max(x1, p.x);
          z0 = Math.min(z0, p.z);
          z1 = Math.max(z1, p.z);
          mean += p.y + heights[i] - 1000 * this.body.geometry.attributes.position.getY(k);
        }
        center.set((x0 + x1) / 2, mean / this.support[i].length, (z0 + z1) / 2);
        const width = (x1 - x0) / 2 + 6 + t * 37;
        // At a hip bend the forward-most thigh points lie between planes.
        // Leave fabric across that transition instead of tucking into the crease.
        const bridge = Math.exp(-(((heights[i] - 883) / 60) ** 2));
        const depth = (z1 - z0) / 2 + 8 + t * 49 + 32 * bridge;
        // The two thigh roots form a wider section than the ellipse through
        // the four extremes. Leave ease in its quadrants as the hips flex.
        const ease = 0.4 * t + 0.48 * Math.exp(-(((heights[i] - 857) / 84) ** 2));
        for (let j = 0; j < stride; j++) {
          const a = this.angles[j];
          // Diagonal folds stack above the hips as the suspended front
          // panel takes up slack. Leave the waist seam undisturbed.
          const bias = 3.8 * Math.sin(a + 0.027 * pull) + 0.017 * drape;
          const wrinkle = Math.sin(33 * t + bias) + 0.57 * Math.cos(55 * t - 3 * a + 0.18 * pull);
          const fold =
            t * (6 * Math.sin(11 * a + t * 0.7) + 3 * Math.cos(17 * a - 0.05 * swing)) +
            Math.min(1, t * 5) * (1 - t) * (0.5 + Math.max(0, Math.cos(a))) * 8.5 * (1.57 + wrinkle);
          // Fullness at the side seams grows below the hips.
          const nx = Math.sin(a),
            nz = Math.cos(a);
          const gain = 1 + ease * nx * nx * nz * nz;
          p.set(gain * nx * (width + fold) + swing * t, 0, gain * nz * (depth + fold))
            .add(center)
            .applyQuaternion(unrotate);
          out.setXYZ(i * stride + j, p.x, p.y, p.z);
        }
      }
    }
    // Relax neighbouring rings without moving a stitch at the waist.
    for (let pass = 0; pass < 3; pass++)
      for (let i = stride; i < out.count - stride; i++) {
        const k = 3 * i;
        for (let j = k; j < k + 3; j++)
          out.array[j] =
            0.5 * out.array[j] + 0.25 * (out.array[j - 3 * stride] + out.array[j + 3 * stride]);
      }
    pane?.constrainSkirt(out, stride);
    out.needsUpdate = true;
    garmentNormals(geo);
    // The U seam has duplicate vertices for the texture. Fold harmonics
    // must be periodic, and its normals must agree in a grazing light.
    const normals = geo.attributes.normal;
    // The bodice is skinned and the lower panels are in group space.
    // Transport the last row's normals with its actual joint weights.
    // Subtracting the shared seam point removes the translation, so a
    // continuous highlight can cross the waist when the spine turns.
    const upper = garment.geometry.attributes;
    const seam = new Vector3();
    for (let col = 0; col < stride; col++) {
      const j = col * (rows + 1) + rows;
      p.fromBufferAttribute(upper.position, j).add(seam.fromBufferAttribute(upper.normal, j));
      garment.applyBoneTransform(j, p);
      p.applyMatrix4(garment.matrixWorld)
        .applyMatrix4(inverse)
        .sub(seam.fromBufferAttribute(out, col))
        .normalize();
      normals.setXYZ(col, p.x, p.y, p.z);
    }
    for (let i = 0; i < out.count; i += stride) {
      const j = i + columns;
      p.fromBufferAttribute(normals, i).add(new Vector3().fromBufferAttribute(normals, j)).normalize();
      normals.setXYZ(i, p.x, p.y, p.z);
      normals.setXYZ(j, p.x, p.y, p.z);
    }
  }
}

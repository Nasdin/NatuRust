// Arm contact in the moving thorax frame (mm). Rust moves the landmarks.
// The display surface and garment have many more vertices, skinned to
// different joints. Project the actual bent arm onto a pair of YZ grids.
import { Euler, Matrix4, Vector3 } from "three";
import { tableY, worktop } from "./table.js";

const step = 2.5,
  wide = 148,
  high = 136,
  size = wide * high;
const level = (y) => (y + 164) / step;
const column = (z) => (z + 64) / step;
const safe = 310;

class Envelope {
  data = new Float32Array(size);
  reset() {
    this.data.fill(safe);
  }
  triangle(a, b, c) {
    const y = level(a.y),
      z = column(a.z);
    const u = level(b.y),
      v = column(b.z);
    const r = level(c.y),
      s = column(c.z);
    const det = (u - y) * (s - z) - (r - y) * (v - z);
    if (Math.abs(det) < 1e-7) return;
    const row0 = Math.max(0, Math.ceil(Math.min(y, u, r)));
    const row1 = Math.min(high - 1, Math.max(y, u, r));
    const col0 = Math.max(0, Math.ceil(Math.min(z, v, s)));
    const col1 = Math.min(wide - 1, Math.max(z, v, s));
    for (let j = row0; j <= row1; j++)
      for (let i = col0; i <= col1; i++) {
        const m = ((j - y) * (s - z) - (i - z) * (r - y)) / det;
        const n = ((i - z) * (u - y) - (j - y) * (v - z)) / det;
        if (m < 0 || n < 0 || m + n > 1) continue;
        const x = Math.abs(a.x * (1 - m - n) + b.x * m + c.x * n);
        const k = j * wide + i;
        this.data[k] = Math.min(this.data[k], x);
      }
  }
  close() {
    // Extend each tangent beyond the silhouette at a bounded slope. This
    // fills subcell gaps and lets the sheet turn around the side of the arm.
    const d = this.data,
      slope = 1.04 * step;
    for (let j = 1; j < high; j++) {
      for (let i = 1; i < wide; i++) {
        const k = j * wide + i;
        d[k] = Math.min(d[k], d[k - 1] + slope, d[k - wide] + slope);
      }
    }
    for (let j = high - 2; j >= 0; j--) {
      for (let i = wide - 2; i >= 0; i--) {
        const k = j * wide + i;
        d[k] = Math.min(d[k], d[k + 1] + slope, d[k + wide] + slope);
      }
    }
  }
  bound(y, z) {
    const r = level(y),
      s = column(z);
    const i = Math.floor(s),
      j = Math.floor(r);
    if (i < 0 || j < 0 || i >= wide - 1 || j >= high - 1) return safe;
    const k = j * wide + i,
      a = s - i,
      b = r - j,
      d = this.data;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + wide] * (1 - a) + d[k + wide + 1] * a) * b;
  }
}

export class ArmContact {
  fields = [new Envelope(), new Envelope()];
  triangle = [];
  posed = [];
  palette = [];
  p = new Vector3();
  matrix = new Matrix4();
  constructor(mesh, trunk) {
    const { geometry, skeleton } = mesh;
    const arm = new Set(),
      indices = geometry.index.array;
    const bind = geometry.attributes.nrBind;
    const sleeve = (i) => trunk[i] < 0.54 && bind.getY(i) > 896;
    for (let k = 0; k < indices.length; k += 3) {
      const a = indices[k],
        b = indices[k + 1],
        c = indices[k + 2];
      if (!sleeve(a) || !sleeve(b) || !sleeve(c)) continue;
      this.triangle.push(a, b, c);
      arm.add(a).add(b).add(c);
    }
    this.arm = Uint32Array.from(arm);
    // The blended wrist lies outside the rigid finger fit. Keep both
    // copies of UV seams, including points below the sleeve cutoff.
    const wrist = [];
    for (let i = 0; i < bind.count; i++) {
      const y = bind.getY(i);
      if (trunk[i] < 0.54 && y > 850 && y < 960) wrist.push(i);
    }
    this.wrist = Uint32Array.from(wrist);
    for (const i of arm) this.posed[i] = new Vector3();
    this.palette = skeleton.bones.map(() => new Matrix4());
    this.mesh = mesh;
  }
  update(chest, tablePose, group) {
    const { mesh, palette, arm, fields, posed, triangle } = this;
    const { skeleton, geometry } = mesh;
    const inv = chest.clone().invert();
    for (let i = 0; i < palette.length; i++) {
      palette[i]
        .multiplyMatrices(inv, skeleton.bones[i].matrixWorld)
        .multiply(skeleton.boneInverses[i])
        .multiply(mesh.bindMatrix);
    }
    if (tablePose) this.seatWrists(tablePose, group, chest);
    for (const i of arm) {
      this.skin(geometry.attributes, i);
      posed[i].fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(this.matrix);
    }
    for (const field of fields) field.reset();
    for (let i = 0; i < triangle.length; i += 3) {
      const a = posed[triangle[i]];
      fields[a.x > 0 ? 0 : 1].triangle(a, posed[triangle[i + 1]], posed[triangle[i + 2]]);
    }
    for (const f of fields) f.close();
    return this;
  }
  seatWrists(pose, group, chest) {
    const { matrix, p } = this;
    const attrs = this.mesh.geometry.attributes;
    const { position } = attrs;
    // Undo the camera and recover the same world space as the worktop.
    const world = new Matrix4()
      .makeRotationFromEuler(new Euler(pose.pitch, pose.yaw, pose.roll, "YXZ"))
      .setPosition(pose.x, pose.y, pose.z)
      .multiply(group.matrixWorld.clone().invert())
      .multiply(chest);
    for (const i of this.wrist) {
      this.skin(attrs, i);
      matrix.premultiply(world);
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      if (
        Math.abs(p.x) > worktop.width / 2 ||
        Math.abs(p.z - worktop.center) > worktop.depth / 2 ||
        p.y >= tableY
      )
        continue;
      const height = tableY - p.y;
      const q = matrix.invert().elements;
      position.setXYZ(
        i,
        position.getX(i) + height * q[4],
        position.getY(i) + height * q[5],
        position.getZ(i) + height * q[6],
      );
    }
  }
  // The garment inherits the body skeleton and bind matrix, but may use
  // other weights at a seam. Resolve each point after its own skinning.
  skin({ skinIndex, skinWeight }, i) {
    // Accumulate all four influences in one pass. Keep the fourth row,
    // since the four stored weights can sum to slightly less than one.
    const m = this.matrix.elements,
      id = skinIndex.array,
      w = skinWeight.array;
    const j = i * 4;
    const a = this.palette[id[j]].elements,
      b = this.palette[id[j + 1]].elements,
      c = this.palette[id[j + 2]].elements,
      d = this.palette[id[j + 3]].elements;
    const u = w[j],
      v = w[j + 1],
      s = w[j + 2],
      t = w[j + 3];
    for (let k = 0; k < 16; k++) m[k] = u * a[k] + v * b[k] + s * c[k] + t * d[k];
  }
  constrain(attrs, i, ease, front = false) {
    const { position } = attrs;
    if (Math.abs(position.getX(i)) < 0.044 || position.getY(i) < 1.01 || position.getY(i) > 1.329)
      return;
    this.skin(attrs, i);
    const { x, y, z } = this.p.fromBufferAttribute(position, i).applyMatrix4(this.matrix);
    const start = front ? 61 : -33;
    if (z < start || y > 134) return;
    const surface = this.fields[x > 0 ? 0 : 1].bound(y, z);
    const depth = Math.abs(x) - Math.max(60, surface - ease);
    const width = front ? 1.5 : 12;
    if (depth <= -width) return;
    const move = depth >= width ? depth : (depth + width) ** 2 / (4 * width);
    const fade = Math.min(1, (134 - y) / 31, (z - start) / 32);
    const shift = -Math.sign(x) * move * fade * fade * (3 - 2 * fade);
    // Invert only for contacts. The first inverse column converts a
    // purely lateral displacement from chest mm to bind-space metres.
    const q = this.matrix.invert().elements;
    position.setXYZ(
      i,
      position.getX(i) + shift * q[0],
      position.getY(i) + shift * q[1],
      position.getZ(i) + shift * q[2],
    );
  }
}

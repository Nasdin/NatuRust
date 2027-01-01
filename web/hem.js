// A dress worn during an exercise follows the pelvis, including in a
// plank. Sample the actual skinned legs in pelvic coordinates. For each
// ring, an intersection of support half-planes encloses both thighs.
// This lets the hem rise during a stride without pinning it to either leg.
import { Matrix4, Vector3 } from "three";

const directions = 24;
const plane = Array.from({ length: directions }, (_, i) => {
  const t = (i * 2 * Math.PI) / directions;
  return [Math.sin(t), Math.cos(t)];
});

export class MovingHem {
  constructor(body, trunk, heights, angles) {
    const bind = body.geometry.attributes.nrBind;
    const points = [];
    for (let i = 0; i < bind.count; i++) {
      const y = bind.getY(i);
      if (y > 315 && y < 1040 && trunk[i] > 0.88 && Math.abs(bind.getX(i)) < 255) points.push(i);
    }
    this.points = Uint32Array.from(points);
    this.bone = body.skeleton.getBoneByName("Hips");
    this.bind = body.skeleton.boneInverses[body.skeleton.bones.indexOf(this.bone)]
      .clone()
      .multiply(body.bindMatrix)
      .multiply(new Matrix4().makeScale(0.001, 0.001, 0.001));
    this.angles = angles;
    this.rows = heights.length;
    this.support = new Float64Array(heights.length * directions);
    this.xyz = new Float64Array(points.length * 3);
    this.proj = angles.map((a) =>
      plane.map(([x, z]) => {
        const q = Math.sin(a) * x + Math.cos(a) * z;
        return q < 0.001 ? Infinity : 1 / q;
      }),
    );
  }
  update(skirt, panel) {
    const { body } = skirt;
    const { support, angles, rows, xyz } = this;
    const stride = angles.length;
    const out = skirt.geometry.attributes.position;
    const position = body.geometry.attributes.position;
    const bind = body.geometry.attributes.nrBind;
    const hip = this.bone.matrixWorld.clone().multiply(this.bind);
    const toLocal = skirt.parent.matrixWorld.clone().invert().multiply(hip);
    const bodyToHip = hip.clone().invert().multiply(body.matrixWorld);
    const vertex = new Vector3();
    let front = -Infinity,
      back = Infinity;
    for (let j = 0; j < this.points.length; j++) {
      const i = this.points[j];
      vertex.fromBufferAttribute(position, i);
      body
        .applyBoneTransform(i, vertex)
        .applyMatrix4(bodyToHip)
        .toArray(xyz, j * 3);
      if (bind.getY(i) > 587 && bind.getY(i) < 625) {
        front = Math.max(front, vertex.z);
        back = Math.min(back, vertex.z);
      }
    }
    // Extra ease in a wide stride is borrowed from the length of the
    // skirt. A continuous height function avoids the hem stepping by a row.
    const lift = Math.max(0, Math.min(79, (front - back - 164) * 0.185));
    const step = (987 - 507 - lift) / (rows - 1);
    support.fill(-Infinity);
    for (let i = 0; i < xyz.length; i += 3) {
      const y = (987 - xyz[i + 1]) / step;
      const first = Math.max(1, Math.ceil(y - 1.28));
      const last = Math.min(rows - 1, Math.floor(y + 1.28));
      if (first > last) continue;
      for (let j = 0; j < directions; j++) {
        const depth = plane[j][0] * xyz[i] + plane[j][1] * xyz[i + 2];
        for (let row = first; row <= last; row++) {
          const k = row * directions + j;
          const bleed = Math.max(0, Math.abs(y - row) - 0.7) * step * 0.3;
          support[k] = Math.max(support[k], depth - bleed);
        }
      }
    }
    const swing = panel?.[21] || 0,
      pull = panel?.[201] || 0;
    const left = directions / 4,
      right = left * 3;
    const lastRing = new Float64Array(stride);
    let lastX = 0,
      lastZ = 0;
    for (let row = 1; row < rows; row++) {
      const b = row * directions;
      const t = row / (rows - 1);
      const x = (support[b + left] - support[b + right]) / 2;
      const z = (support[b] - support[b + directions / 2]) / 2;
      // When a knee lifts clear of the ring, let fabric fall from the
      // preceding section. Contact takes priority over the free folds.
      const cx = Number.isFinite(x) ? x : lastX;
      const cz = Number.isFinite(z) ? z : lastZ;
      const open = Math.min(1, t * 3);
      const ease = 11 + open * (5 + 15 * t) + 7 * Math.exp(-8 * t);
      for (let col = 0; col < stride; col++) {
        const a = angles[col],
          dx = Math.sin(a),
          dz = Math.cos(a);
        let bound = Infinity;
        for (let j = 0; j < directions; j++) {
          const h = support[b + j] - cx * plane[j][0] - cz * plane[j][1];
          if (h > 0) bound = Math.min(bound, (h + ease) * this.proj[col][j]);
        }
        const prev = lastRing[col] + dx * (lastX - cx) + dz * (lastZ - cz);
        const radius = Number.isFinite(bound) ? Math.max(bound, prev - step * 0.3) : Math.max(140, prev);
        lastRing[col] = radius;
        const ripple =
          Math.sin(9 * a + 1.7 * t + 0.021 * swing) + 0.49 * Math.sin(17 * a - 2.1 * t - 0.037 * pull);
        const bias = t * (swing * 0.53 * dx + pull * 0.48 * dz);
        const r = radius + open * (8 + 6 * ripple) + Math.max(-ease * 0.45, bias);
        vertex
          .set(cx + dx * r, 987 - row * step + t * t * 4 * ripple, cz + dz * r)
          .applyMatrix4(toLocal);
        out.setXYZ(row * stride + col, vertex.x, vertex.y, vertex.z);
      }
      lastX = cx;
      lastZ = cz;
    }
  }
}

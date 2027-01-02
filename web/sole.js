// Sample the actual sole once, with the skeleton in its neutral pose. The
// two sides have slightly different toe lengths and heel heights.
import { Matrix4, Quaternion, Vector3 } from "three";

const steps = 64;
const angleStep = 0.01;
const lateral = new Vector3(1, 0, 0);

export class Sole {
  constructor(mesh, leg, sign) {
    const bind = mesh.geometry.attributes.position;
    const points = [];
    for (let i = 0; i < bind.count; i++) {
      if (sign * bind.getX(i) < 0 || bind.getY(i) > 0.085) continue;
      const p = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
      points.push(p.sub(leg.end));
    }
    this.height = [];
    this.roll = [0];
    for (let i = 0; i <= steps; i++) {
      const angle = i * angleStep;
      let height = 0;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      for (const p of points) height = Math.max(height, p.z * s - p.y * c);
      this.height.push(height);
      // With a stationary contact point, the ankle's horizontal speed
      // per radian is exactly its height above the ground.
      if (i) this.roll.push(this.roll[i - 1] + ((height + this.height[i - 1]) * angleStep) / 2);
    }
  }

  // Rotate about the ball of the supporting foot, rather than swivelling
  // the feet about the chest. The derivative of height with respect to
  // pitch is the forward offset of the lowest point from the ankle.
  pivotDepth() {
    return (this.height[31] - this.height[29]) / (2 * angleStep);
  }

  ankleHeight(pitch) {
    const i = pitch / angleStep;
    const lo = Math.floor(i);
    return this.height[lo] + (this.height[lo + 1] - this.height[lo]) * (i - lo);
  }

  // Sole pitch cannot be obtained from the thorax acceleration alone.
  // Use the least heel rise that leaves a small bend in the knee. The
  // changes are confined to the leg, preserving the original chest drive.
  support(leg, pelvis, target, pole, inverse) {
    const hip = leg.base.clone().sub(leg.pivot).applyQuaternion(pelvis.rotation).add(pelvis.position);
    const { x, y, z } = target.clone().sub(hip).applyQuaternion(inverse.clone().invert());
    const distance = Math.hypot(x, y, z);
    const over = distance - leg.upper - leg.lower + 2;
    // Ease into heel lift without a velocity jump as the knee extends.
    const pull = over < -9 ? 0 : over < 9 ? (over + 9) ** 2 / 36 : over;
    if (pull <= 0) {
      leg.plant(target, pole, inverse, pelvis);
      return;
    }
    const limit = (distance - pull) ** 2;
    const residual = (i) =>
      x * x + (y + this.height[i] - this.height[0]) ** 2 + (z + this.roll[i]) ** 2 - limit;
    let lo = 0,
      hi = steps;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (residual(mid) > 0) lo = mid;
      else hi = mid;
    }
    const a = residual(lo),
      b = residual(hi);
    const t = b > 0 ? 1 : a / (a - b);
    const mix = (series) => series[lo] + t * (series[hi] - series[lo]);
    const shift = new Vector3(0, mix(this.height) - this.height[0], mix(this.roll)).applyQuaternion(
      inverse,
    );
    const foot = inverse
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(lateral, (lo + t) * angleStep));
    leg.plant(target.add(shift), pole, foot, pelvis);
  }
}

// Run and Walk have animated toe bones. Measure clearance after the mixer
// poses the legs. Only the vertical row of each skinning matrix is needed.
export function gaitClearance(figure, mesh) {
  const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
  const { skeleton } = mesh;
  const ids = [[], []],
    joints = new Map();
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) > 0.085) continue;
    ids[position.getX(i) > 0 ? 0 : 1].push(i);
    for (let j = 0; j < 4; j++) {
      if (!skinWeight.getComponent(i, j)) continue;
      const bone = skinIndex.getComponent(i, j);
      if (!joints.has(bone))
        joints.set(bone, skeleton.boneInverses[bone].clone().multiply(mesh.bindMatrix));
    }
  }
  const rig = new Matrix4(),
    matrix = new Matrix4();
  const rows = new Float64Array(skeleton.bones.length * 4);
  return () => {
    figure.updateWorldMatrix(true, true);
    rig.copy(figure.parent.matrixWorld).invert();
    for (const [id, bind] of joints) {
      const m = matrix.multiplyMatrices(rig, skeleton.bones[id].matrixWorld).multiply(bind).elements;
      for (let col = 0; col < 4; col++) rows[id * 4 + col] = m[4 * col + 1];
    }
    return ids.map((foot) => {
      let bottom = Infinity;
      for (const i of foot) {
        const x = position.getX(i),
          y = position.getY(i),
          z = position.getZ(i);
        let value = 0;
        for (let j = 0; j < 4; j++) {
          const weight = skinWeight.getComponent(i, j);
          if (!weight) continue;
          const k = 4 * skinIndex.getComponent(i, j);
          value += weight * (x * rows[k] + y * rows[k + 1] + z * rows[k + 2] + rows[k + 3]);
        }
        bottom = Math.min(bottom, value);
      }
      return bottom;
    });
  };
}

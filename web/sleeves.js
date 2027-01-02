import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { garmentNormals } from "./normals.js";

// Each sleeve is fitted in the upper arm's local frame. The elbow and
// shoulder can turn independently of the thorax. The moving skin, including
// the joint blends, defines a fresh inner envelope on every pose.
const around = 96,
  length = 32,
  stride = length + 1;
export { around as sleeveColumns, length as sleeveRows };
const tau = 2 * Math.PI;
const clamp = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + t * (b - a);
const unit = Array.from({ length: around }, (_, i) => [
  Math.sin((tau * i) / around),
  Math.cos((tau * i) / around),
]);
// Include the shoulder blade behind the joint. When the arm rotates
// overhead the back of the gusset can be 60 mm above its local origin.
const firstStation = -8,
  sections = 31,
  planes = 16;
const planeX = Float64Array.from({ length: planes }, (_, i) => unit[(i * around) / planes][0]);
const planeZ = Float64Array.from({ length: planes }, (_, i) => unit[(i * around) / planes][1]);
const underarm = 56,
  across = 10;
const origin = new Vector3(0, 1193, 35);
// The inner sleeve starts below the armpit, where the arm separates
// from the torso. Leave the material between those surfaces to the gusset.
const openingAt = (outward, c, relaxed) => 36 + 7 * c + 109 * (1 - outward) ** (1.56 - 0.24 * relaxed);
const cuffAt = (c) => 155 - 12 * c;
function allowance(outward, t, slack) {
  return (
    Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.68) *
    (0.52 + 0.48 * slack) *
    (0.06 + 0.94 * outward) *
    (27 + 10 * t)
  );
}

// Evaluate the fixed pattern once. Only the moving arm, material
// displacement and ease change from frame to frame.
function pattern(sign) {
  const shape = new Float64Array(around * stride * 3);
  for (let i = 0; i < around; i++) {
    const a = (tau * i) / around;
    const outward = 0.5 + 0.5 * sign * unit[i][0];
    for (let j = 0; j <= length; j++) {
      const t = clamp((j - 4) / 22);
      const phase = 11 * a + 1.4 * Math.sin(3 * a + 2.4 * t) + sign * t * 2.9;
      const pleat =
        Math.sin(phase) -
        0.34 * Math.cos(2 * phase) +
        0.48 * Math.cos(17 * a - 3.4 * t + 0.67 * Math.sin(6 * a));
      const gather = j < 4 ? 4 - j : j > 26 ? j - 26 : 0;
      const offset = j < 4 ? [7, 3, 0, 1.3][j] : j > 26 ? [0, 1.5, 0, 1, 3, 8, 11][gather] : 0;
      const wrinkles =
        (0.35 + Math.abs(2 * t - 1)) * (j <= 1 || j >= 30 ? 2.1 : j < 4 || j > 26 ? 0.4 : 4.7);
      const k = 3 * (i * stride + j);
      shape[k] = (j < 4 ? -3.2 : 1.65) * gather + (j === 0 || j === length ? 2 * pleat : 0);
      shape[k + 1] = allowance(outward, t, 1);
      shape[k + 2] = offset + wrinkles * pleat;
    }
  }
  return shape;
}

function armFrame(body, side) {
  const { bones, boneInverses } = body.skeleton;
  const id = (name) => bones.findIndex((b) => b.name === side + name);
  const local = (index) =>
    new Vector3()
      .setFromMatrixPosition(boneInverses[index].clone().invert())
      .applyMatrix4(body.bindMatrix.clone().invert())
      .multiplyScalar(1000);
  const joint = id("Arm");
  const shoulder = local(joint),
    axis = local(id("ForeArm")).sub(shoulder).normalize();
  const right = new Vector3(-axis.y, axis.x, 0).normalize();
  const front = axis.clone().cross(right).normalize();
  const sign = Math.sign(shoulder.x);
  // The joint is slightly outside the centre of the upper arm.
  shoulder.addScaledVector(right, -6 * sign).addScaledVector(front, -5);
  // Only a bind-pose upper arm can support its own sleeve. A raised
  // forearm or wrist may pass this section during a reach.
  const vertices = [],
    forearm = [];
  const p = new Vector3(),
    bind = body.geometry.attributes.nrBind;
  for (let i = 0; i < bind.count; i++) {
    // The shoulder blade blends into the arm above the armpit. Its
    // rear edge has mostly spine weight, yet still fills the sleeve.
    if (bind.getW(i) >= 0.982 || bind.getX(i) * sign < 116) continue;
    const y = p.fromBufferAttribute(bind, i).sub(shoulder).dot(axis);
    if (y >= -92 && y < 224 && (bind.getW(i) < 0.54 || (y < 148 && p.lengthSq() - y * y < 86 * 86)))
      vertices.push(i);
    if (y >= 224 && bind.getW(i) < 0.54 && bind.getY(i) > 896) forearm.push(i);
  }
  return {
    joint,
    sign,
    shape: pattern(sign),
    shoulder,
    axis,
    right,
    front,
    vertices: Uint32Array.from(vertices),
    forearm: Uint32Array.from(forearm),
    ceiling: new Float32Array(around * sections),
    cuff: new Float32Array(around),
    opening: new Float32Array(around),
    inverse: new Matrix4(),
    limits: new Float32Array(sections * planes),
  };
}

function fit(arm, contact) {
  const { limits, joint, shoulder, axis, right, front } = arm;
  const inverse = arm.inverse.copy(contact.palette[joint]).invert();
  const p = new Vector3();
  // The gathered insert unfolds when the arm sweeps or lifts. Measure
  // that change from the actual humerus direction in the rib frame.
  p.copy(axis).transformDirection(contact.palette[joint]);
  arm.relaxed = clamp((-p.y - 0.71) / 0.21) * clamp((0.29 - Math.abs(p.z)) / 0.24);
  limits.fill(0);
  for (let m = 0; m < arm.vertices.length; m++) {
    const i = arm.vertices[m];
    if (contact.posed[i]) p.copy(contact.posed[i]);
    else {
      const attributes = contact.mesh.geometry.attributes;
      contact.skin(attributes, i);
      p.fromBufferAttribute(attributes.position, i).applyMatrix4(contact.matrix);
    }
    p.applyMatrix4(inverse).multiplyScalar(1000).sub(shoulder);
    const y = p.dot(axis);
    if (y < -100 || y > 236) continue;
    const x = p.dot(right),
      z = p.dot(front);
    for (
      let j = Math.max(0, Math.ceil((y - 28) * 0.1 - firstStation));
      j <= Math.min(sections - 1, (y + 28) * 0.1 - firstStation);
      j++
    ) {
      const fall = 0.002 * (y - (j + firstStation) * 10) ** 2;
      for (let k = 0; k < planes; k++) {
        const idx = j * planes + k;
        limits[idx] = Math.max(limits[idx], x * planeX[k] + z * planeZ[k] - fall);
      }
    }
  }
  // A folded forearm presses the outer folds inwards. In the same
  // cylindrical frame, sample its near side as a ceiling on puff height.
  // Never add it to the upper-arm hull, which would inflate the sleeve.
  const { ceiling, forearm } = arm;
  ceiling.fill(215);
  for (let k = 0; k < forearm.length; k++) {
    const v = contact.posed[forearm[k]];
    if (!v) continue;
    p.copy(v).applyMatrix4(inverse).multiplyScalar(1000).sub(shoulder);
    const y = p.dot(axis);
    if (y < -20 || y > 210) continue;
    const x = p.dot(right),
      z = p.dot(front);
    const r = Math.hypot(x, z);
    if (r > 142) continue;
    const u = (around * Math.atan2(x, z)) / tau;
    const station = y * 0.1 - firstStation;
    for (let i = Math.ceil(u - 6); i <= u + 6; i++) {
      const start = ((around + i) % around) * sections;
      const target = r - 5 + 0.34 * (i - u) ** 2;
      for (let j = Math.ceil(station - 3); j <= Math.min(sections - 1, station + 3); j++) {
        const limit = target + 1.4 * (j - station) ** 2;
        ceiling[start + j] = Math.min(ceiling[start + j], limit);
      }
    }
  }
  // The cuff rides toward the shoulder in a deep bend. Estimate the
  // last usable station from the approaching forearm, with room for
  // the gathered edge. Limit the bias along the ring to avoid spikes.
  for (let i = 0; i < around; i++) {
    let end = cuffAt(unit[i][1]);
    for (let j = 13; j < sections - 1; j++) {
      const room = ceiling[i * sections + j] - 45;
      if (room < 40) end = Math.min(end, (firstStation + j) * 10 - 14 + 2.8 * Math.max(0, room));
    }
    arm.cuff[i] = Math.max(77, end);
  }
  for (const sign of [1, -1]) {
    for (let k = 0; k < around * 2; k++) {
      const i = (around * 2 + sign * k) % around;
      arm.cuff[i] = Math.min(arm.cuff[i], arm.cuff[(i - sign + around) % around] + 3.7);
    }
  }
  for (let i = 0; i < around; i++) {
    const [s, c] = unit[i];
    const start = openingAt(0.5 + 0.5 * s * arm.sign, c, arm.relaxed);
    arm.opening[i] = Math.min(start, arm.cuff[i] - Math.min(21, cuffAt(c) - start));
  }
  // Fill sparse sections at a bounded slope without snapping from one
  // silhouette vertex to the next as a joint flexes.
  for (let i = planes; i < limits.length; i++) limits[i] = Math.max(limits[i], limits[i - planes] - 4);
  for (let i = limits.length - planes - 1; i >= 0; i--)
    limits[i] = Math.max(limits[i], limits[i + planes] - 4);
}

function radius(arm, s, c, y) {
  const u = Math.max(0, Math.min(sections - 1, y * 0.1 - firstStation)),
    j = Math.min(sections - 2, Math.floor(u));
  let r = 139;
  for (let k = 0; k < planes; k++) {
    const h = s * planeX[k] + c * planeZ[k];
    if (h <= 0.1) continue;
    const i = j * planes + k;
    r = Math.min(r, (mix(arm.limits[i], arm.limits[i + planes], u - j) + 3.6) / h);
  }
  return Math.max(32, r + 14 * clamp((r - 96) / 22) * clamp((-c - 0.76) / 0.19));
}

function clearance(arm, i, y, r) {
  const v = Math.max(0, Math.min(sections - 1, y * 0.1 - firstStation));
  const j = Math.min(sections - 2, Math.floor(v));
  const k = i * sections + j;
  return Math.max(0, mix(arm.ceiling[k], arm.ceiling[k + 1], v - j) - r);
}

// Periodic interpolation on the 8 x 5 NeDO grid. Stitches at both ends
// stay fixed. Inside the sleeve retain the remaining tangential slip.
function shift(field, side, u, t, k) {
  if (!field) return 0;
  const i = Math.floor(u),
    j = Math.min(3, Math.floor(t));
  const a = (side * 40 + j * 8 + i) * 3 + k,
    b = (side * 40 + j * 8 + ((i + 1) % 8)) * 3 + k;
  return 1000 * mix(mix(field[a], field[b], u - i), mix(field[a + 24], field[b + 24], u - i), t - j);
}

export class Sleeves {
  profile = new Float64Array(2 * 5 * 8 * 3);
  constructor(body, parent, material, bodiceStride) {
    this.arms = ["Left", "Right"].map((side) => armFrame(body, side));
    const index = [],
      ids = [],
      weights = [],
      uv = [];
    for (const arm of this.arms) {
      for (let i = 0; i <= around; i++) {
        for (let j = 0; j <= length; j++) {
          const n = ids.length / 4;
          ids.push(arm.joint, 0, 0, 0);
          weights.push(1, 0, 0, 0);
          uv.push(i / around, j / length);
          if (i && j) index.push(n - stride - 1, n - stride, n - 1, n - stride, n, n - 1);
        }
      }
    }
    this.connections = [];
    const spine = body.skeleton.bones.findIndex((b) => b.name === "Spine01");
    for (const [side, { sign }] of this.arms.entries()) {
      for (let i = 0; i <= underarm; i++) {
        const col = (37 + sign * (27 + Math.floor(i / 2)) + 148) % 148;
        const hem = (around - sign * i) % around;
        const end = i % 2 ? (col + sign + 148) % 148 : col;
        this.connections.push({
          body: col * bodiceStride,
          other: end * bodiceStride,
          arm: side * stride * (around + 1) + hem * stride,
          start: ids.length / 4,
          span: across,
          fraction: i / underarm,
          side,
        });
        for (let j = 0; j <= across; j++) {
          const n = ids.length / 4;
          ids.push(spine, 0, 0, 0);
          weights.push(1, 0, 0, 0);
          uv.push((0.34 * j) / across, i / underarm);
          if (i && j) index.push(n - across - 2, n - across - 1, n - 1, n - across - 1, n, n - 1);
        }
      }
    }
    const g = new BufferGeometry();
    g.setIndex(index);
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    g.setAttribute("position", new Float32BufferAttribute((ids.length / 4) * 3, 3));
    g.setAttribute("skinIndex", new Uint16BufferAttribute(ids, 4));
    g.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    const mesh = (this.mesh = new SkinnedMesh(g, material));
    mesh.name = "Gathered sleeves";
    mesh.bind(body.skeleton, body.bindMatrix);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
  }

  prepare(contact, slack) {
    for (const [side, arm] of this.arms.entries()) {
      fit(arm, contact);
      for (let j = 0; j <= 4; j++) {
        for (let i = 0; i < 8; i++) {
          const [s, c] = unit[(i * around) / 8];
          const outward = 0.5 + 0.5 * arm.sign * s;
          const column = (i * around) / 8;
          const y = mix(arm.opening[column], arm.cuff[column], j / 4);
          const k = 3 * (40 * side + j * 8 + i);
          const r = radius(arm, s, c, y);
          this.profile[k] = r * 0.001;
          this.profile[k + 1] = y * 0.001;
          this.profile[k + 2] =
            Math.min(allowance(outward, j / 4, slack), clearance(arm, (i * around) / 8, y, r)) * 0.001;
        }
      }
    }
  }
  update(tint, contact, pane, field, slack, torso) {
    const { geometry, material } = this.mesh;
    material.color.copy(tint);
    const pos = geometry.attributes.position,
      p = new Vector3();
    for (const [side, arm] of this.arms.entries()) {
      const { sign, right, front, axis, shoulder, shape } = arm;
      const base = side * stride * (around + 1);
      for (let i = 0; i < around; i++) {
        const [s, c] = unit[i];
        const outward = 0.5 + 0.5 * sign * s;
        const opening = arm.opening[i];
        const end = arm.cuff[i];
        for (let j = 0; j <= length; j++) {
          const t = clamp((j - 4) / 22);
          const lift = shift(field, side, (i * 8) / around, t * 4, 1);
          const dx = shift(field, side, (i * 8) / around, t * 4, 0);
          const dz = shift(field, side, (i * 8) / around, t * 4, 2);
          const k = 3 * (i * stride + j);
          const y = mix(opening, end, t) + 0.55 * lift + shape[k];
          const puff = shape[k + 1] * (0.52 + 0.48 * slack);
          const r = radius(arm, s, c, y);
          const sh = dx * s + dz * c,
            slide = (dx * c - dz * s) * 0.64;
          const room = 0.18 + 0.82 * clamp(2.3 * outward);
          const flare = Math.min(
            clearance(arm, i, y, r),
            Math.max(0, puff + room * (shape[k + 2] + sh * 0.7)),
          );
          p.copy(shoulder)
            .addScaledVector(axis, y)
            .addScaledVector(right, (r + flare) * s + slide * c)
            .addScaledVector(front, (r + flare) * c - slide * s);
          pos.setXYZ(base + i * stride + j, p.x * 0.001, p.y * 0.001, p.z * 0.001);
        }
      }
      pos.array.set(pos.array.subarray(3 * base, 3 * (base + stride)), 3 * (base + around * stride));
    }
    // Sew the two already posed edges together. As an arm rises, the
    // underarm gusset unrolls and its folds flatten under tension.
    const a = new Vector3(),
      b = new Vector3(),
      q = new Vector3(),
      bodice = this.mesh.parent.geometry.attributes;
    const seam = ({ body, other, arm, start }) => {
      contact.skin(bodice, body);
      a.fromBufferAttribute(bodice.position, body).applyMatrix4(contact.matrix).add(origin);
      if (body !== other) {
        contact.skin(bodice, other);
        a.lerp(
          p.fromBufferAttribute(bodice.position, other).applyMatrix4(contact.matrix).add(origin),
          0.5,
        );
      }
      contact.skin(geometry.attributes, arm);
      b.fromBufferAttribute(pos, arm).applyMatrix4(contact.matrix).add(origin);
      pos.setXYZ(start, a.x * 0.001, a.y * 0.001, a.z * 0.001);
      pos.setXYZ(start + across, b.x * 0.001, b.y * 0.001, b.z * 0.001);
    };
    for (const link of this.connections) {
      seam(link);
      const { start, fraction, side } = link;
      const arm = this.arms[side];
      const drop = clamp((174 - a.distanceTo(b)) / 123) * slack;
      const phase = Math.PI * fraction;
      for (let j = 1; j < across; j++) {
        const t = j / across;
        p.lerpVectors(a, b, t);
        const hang = Math.sin(Math.PI * t);
        const fold = 3.7 * Math.sin(22 * t + 3 * Math.sin(phase));
        // Fan the insert around the rib cage. A purely forward bulge
        // folds its edges inward and leaves a slit above the armpit.
        const sidewall = Math.sin(phase);
        const ease = hang * (17 + drop * (13 + fold));
        p.x +=
          arm.sign *
          (ease * sidewall +
            hang *
              arm.relaxed *
              (2 +
                (1 - sidewall ** 3) *
                  (17 - 17 * clamp((fraction - 0.39) * 4) + 6 * clamp(1 - fraction * 6))));
        p.y +=
          hang * (7 + drop * (11 + fold)) * (0.5 + 0.5 * sidewall) +
          hang * arm.relaxed * (22 * clamp((fraction - 0.55) * 5) + 3 * sidewall);
        p.z += (ease + arm.relaxed * hang * 8 * clamp(1 - 3 * fraction)) * Math.cos(phase) ** 5;
        // The back edge of the insert can cut across the deltoid.
        // Slide it outward over the same fit used by the free panel.
        q.copy(p).sub(origin).applyMatrix4(arm.inverse).multiplyScalar(1000).sub(arm.shoulder);
        const y = q.dot(arm.axis);
        if (y > -92 && y < 160) {
          const x = q.dot(arm.right),
            z = q.dot(arm.front),
            r = Math.hypot(x, z);
          if (r > 1) {
            const extra = radius(arm, x / r, z / r, y) - r;
            if (extra > 0) {
              const d = extra * Math.min(1, hang * 2.1, (y + 92) / 18);
              q.addScaledVector(arm.right, (d * x) / r).addScaledVector(arm.front, (d * z) / r);
              p.copy(q)
                .add(arm.shoulder)
                .multiplyScalar(0.001)
                .applyMatrix4(contact.palette[arm.joint])
                .add(origin);
            }
          }
        }
        // The insert can also lie across the chest during a backswing.
        // Use the same moving radial surface as the front of the blouse.
        const z = p.z + 8;
        if (z > 25) {
          const r = Math.hypot(p.x, z);
          const bound = torso.boundary(Math.atan2(p.x, z), p.y);
          const lift = (clamp((z - 25) / 23) * Math.max(0, bound + 3 - r)) / r;
          p.x += p.x * lift;
          p.z += z * lift;
        }
        pos.setXYZ(start + j, p.x * 0.001, p.y * 0.001, p.z * 0.001);
      }
    }
    if (pane) {
      pane.constrain(geometry.attributes, 0.7);
      // Avoid applying the soft glass bevel twice on stitched vertices.
      for (const link of this.connections) seam(link);
    }
    pos.needsUpdate = true;
    garmentNormals(geometry);
    const normal = geometry.attributes.normal;
    for (let side = 0; side < 2; side++)
      for (let j = 0; j < stride; j++) {
        const i = side * stride * (around + 1) + j,
          k = i + around * stride;
        p.fromBufferAttribute(normal, i).add(q.fromBufferAttribute(normal, k)).normalize();
        normal.setXYZ(i, p.x, p.y, p.z);
        normal.setXYZ(k, p.x, p.y, p.z);
      }
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

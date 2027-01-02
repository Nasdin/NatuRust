// Linear skinning averages rotations. A point shared by two bones loses
// radius in the plane normal to their relative rotation axis. Undo that
// contraction in bind space, before the contact and garment passes.
import { Quaternion, Vector3 } from "three";

export function jointShape(mesh) {
  const { skeleton } = mesh;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const bind = mesh.bindMatrix.clone().invert();
  const frames = skeleton.boneInverses.map((m) => {
    const transform = m.clone().invert().premultiply(bind);
    const centre = new Vector3(),
      rotation = new Quaternion();
    transform.decompose(centre, rotation, new Vector3());
    return { centre, rotation };
  });
  const joints = [];
  for (const side of ["Left", "Right"]) {
    // Smoothly limit compensation at deep bends and multi-bone seams.
    // Distances use the local mesh units (metres).
    for (const [name, limit] of [
      ["Arm", 0.015],
      // High elbow flexion with a turned palm needs nearly the same
      // allowance as a bent knee to preserve the outside of the joint.
      ["ForeArm", 0.023],
      ["Hand", 0.009],
      ["Leg", 0.024],
    ]) {
      const bone = skeleton.getBoneByName(side + name);
      const id = skeleton.bones.indexOf(bone),
        parent = skeleton.bones.indexOf(bone.parent);
      const { centre, rotation } = frames[id];
      const pairs = [];
      for (let i = 0; i < skinIndex.count; i++) {
        let a = 0,
          b = 0;
        for (let j = 4 * i; j < 4 * i + 4; j++) {
          if (skinIndex.array[j] === id) a += skinWeight.array[j];
          if (skinIndex.array[j] === parent) b += skinWeight.array[j];
        }
        if (a * b > 1e-6) pairs.push(3 * i, 4 * a * b);
      }
      joints.push({
        bone,
        centre,
        limit,
        parent: frames[parent].rotation,
        inverse: rotation.clone().invert(),
        pairs: Float32Array.from(pairs),
      });
    }
  }
  const delta = new Quaternion();
  return (p) => {
    for (const { bone, centre, limit, parent, inverse, pairs } of joints) {
      // Both bases are relative to the mesh. Moving the whole character
      // or the camera cannot change a joint's response.
      delta.copy(parent).multiply(bone.quaternion).multiply(inverse).normalize();
      const sine2 = delta.x ** 2 + delta.y ** 2 + delta.z ** 2;
      if (sine2 < 1e-10) continue;
      const r = 1 / Math.sqrt(sine2),
        x = delta.x * r,
        y = delta.y * r,
        z = delta.z * r;
      for (let j = 0; j < pairs.length; j += 2) {
        const k = pairs[j];
        const u = p[k] - centre.x,
          v = p[k + 1] - centre.y,
          w = p[k + 2] - centre.z;
        const along = u * x + v * y + w * z;
        const a = u - along * x,
          b = v - along * y,
          c = w - along * z;
        // Squared radial scale is 1 - 4 w0 w1 sin²(angle/2).
        const loss = pairs[j + 1] * sine2;
        const gain = 1 / Math.sqrt(Math.max(0.01, 1 - loss)) - 1;
        const scale = gain / Math.sqrt(1 + (gain * gain * (a * a + b * b + c * c)) / (limit * limit));
        p[k] += a * scale;
        p[k + 1] += b * scale;
        p[k + 2] += c * scale;
      }
    }
  };
}

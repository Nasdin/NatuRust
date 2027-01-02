import { Vector3 } from "three";
import { palmDown } from "./exercise.js";

// The GLB splits the hands into UV islands. Give coincident vertices one
// constraint in the Rust fit, then scatter to every copy on the skin.
function fit(mesh, uniforms, api, sign) {
  const {
    index,
    attributes: { nrBind },
  } = mesh.geometry;
  const left = sign > 0;
  const wrist = (left ? uniforms.nrWristL : uniforms.nrWristR).value;
  const rotation = palmDown(sign);
  const p = new Vector3();
  const ids = new Int32Array(nrBind.count).fill(-1);
  const weld = new Map(),
    coords = [],
    slots = [],
    faces = [];
  for (let i = 0; i < nrBind.count; i++) {
    if (nrBind.getX(i) * sign < 286 || nrBind.getY(i) > 946 || nrBind.getW(i) > 0.4) continue;
    p.fromBufferAttribute(nrBind, i);
    const key = Math.round(p.x * 1000) + "/" + Math.round(p.y * 1000) + "/" + Math.round(p.z * 1000);
    p.sub(wrist).applyQuaternion(rotation);
    if (!weld.has(key)) {
      weld.set(key, weld.size);
      // Register the knuckles in the same chart as the nail material.
      coords.push(p.x * sign - (left ? 0 : 3.3), p.y + (left ? 19 : 28), p.z + (left ? 0 : 11.1));
    }
    ids[i] = weld.get(key);
    slots.push(i);
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = ids[index.getX(i)],
      b = ids[index.getX(i + 1)],
      c = ids[index.getX(i + 2)];
    if (a >= 0 && b >= 0 && c >= 0) faces.push(a, b, c);
  }
  const addr = api.hand_points(weld.size);
  const tri = api.hand_faces(faces.length / 3);
  if (!addr || !tri) throw new Error("Unsupported hand topology");
  new Float64Array(api.memory.buffer, addr, coords.length).set(coords);
  new Uint32Array(api.memory.buffer, tri, faces.length).set(faces);
  if (!api.hand_fit()) throw new Error("Invalid hand surface");
  const result = new Float64Array(api.memory.buffer, addr, 4 * coords.length);
  const inverse = rotation.invert();
  function delta(start) {
    const out = new Float32Array(slots.length * 3);
    for (const [k, i] of slots.entries()) {
      const v = 3 * ids[i];
      p.set(
        sign * (result[start + v] - coords[v]),
        result[start + v + 1] - coords[v + 1],
        result[start + v + 2] - coords[v + 2],
      );
      p.applyQuaternion(inverse)
        .multiplyScalar(0.001)
        .toArray(out, 3 * k);
    }
    return out;
  }
  return {
    left,
    slots: Uint32Array.from(slots, (k) => 3 * k),
    support: delta(0),
    curl: delta(coords.length),
    peace: delta(coords.length * 2),
    fist: delta(coords.length * 3),
  };
}

export function fingers(mesh, uniforms, api) {
  const hands = [fit(mesh, uniforms, api, -1), fit(mesh, uniforms, api, 1)];
  return (positions, motion, phase) => {
    uniforms.nrPalmLoad.value = 0;
    const v = motion === 2 ? api.dance_peace(phase) : 0;
    for (const { left, slots, support, curl, peace, fist } of hands) {
      const weight = api.hand_cue(motion, phase, left);
      if (!weight) continue;
      if (weight > 0) uniforms.nrPalmLoad.value = weight;
      const offsets = weight > 0 ? support : motion === 2 ? fist : curl;
      const amount = Math.abs(weight) * (1 - v);
      for (let k = 0; k < slots.length; k++) {
        const i = slots[k];
        positions[i] += offsets[k * 3] * amount + peace[k * 3] * v;
        positions[i + 1] += offsets[k * 3 + 1] * amount + peace[k * 3 + 1] * v;
        positions[i + 2] += offsets[k * 3 + 2] * amount + peace[k * 3 + 2] * v;
      }
    }
  };
}

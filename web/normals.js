// The torso, face and limbs all deform. Transporting the rest normal by
// a single joint misses a changing fold at an elbow or a moving eyelid.
// Work on welded, posed triangles so UV chart splits do not split the light.
import { DynamicDrawUsage, Float32BufferAttribute, Matrix4 } from "three";

export function posedNormals(mesh) {
  const { geometry, skeleton } = mesh;
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  const vertices = [];
  const weld = new Map();
  const offsets = new Uint32Array(position.count);
  const p = position.array,
    joint = skinIndex.array,
    weight = skinWeight.array;
  for (let i = 0; i < position.count; i++) {
    const k = i * 3;
    const key =
      Math.round(p[k] * 1e6) + "/" + Math.round(p[k + 1] * 1e6) + "/" + Math.round(p[k + 2] * 1e6);
    if (!weld.has(key)) {
      weld.set(key, vertices.length * 3);
      vertices.push(i);
    }
    offsets[i] = weld.get(key);
  }
  const slots = Uint32Array.from(vertices);
  const facets = Uint32Array.from(geometry.index.array, (i) => offsets[i]);
  const coords = new Float32Array(3 * slots.length);
  const n = new Float32Array(coords.length);
  const spread = new Float32Array(n.length);
  const soft = new Float32BufferAttribute(3 * position.count, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("nrDiffuse", soft);
  const matrices = new Float64Array(skeleton.bones.length * 16);
  const matrix = new Matrix4();
  function pose() {
    for (let i = 0; i < skeleton.bones.length; i++) {
      matrix
        .multiplyMatrices(mesh.bindMatrixInverse, skeleton.bones[i].matrixWorld)
        .multiply(skeleton.boneInverses[i])
        .multiply(mesh.bindMatrix)
        .toArray(matrices, 16 * i);
    }
    for (let t = 0; t < slots.length; t++) {
      const i = slots[t],
        k = i * 3;
      const x = p[k],
        y = p[k + 1],
        z = p[k + 2];
      let a = 0,
        b = 0,
        c = 0;
      for (let j = 4 * i; j < 4 * i + 4; j++) {
        const w = weight[j];
        if (!w) continue;
        const o = joint[j] * 16;
        a += w * (matrices[o] * x + matrices[o + 4] * y + matrices[o + 8] * z + matrices[o + 12]);
        b += w * (matrices[o + 1] * x + matrices[o + 5] * y + matrices[o + 9] * z + matrices[o + 13]);
        c += w * (matrices[o + 2] * x + matrices[o + 6] * y + matrices[o + 10] * z + matrices[o + 14]);
      }
      coords[3 * t] = a;
      coords[3 * t + 1] = b;
      coords[3 * t + 2] = c;
    }
  }

  return () => {
    pose();
    n.fill(0);
    for (let i = 0; i < facets.length; i += 3) {
      const a = facets[i],
        b = facets[i + 1],
        c = facets[i + 2];
      const ux = coords[b] - coords[a],
        uy = coords[b + 1] - coords[a + 1],
        uz = coords[b + 2] - coords[a + 2];
      const vx = coords[c] - coords[a],
        vy = coords[c + 1] - coords[a + 1],
        vz = coords[c + 2] - coords[a + 2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      for (let j = i; j < i + 3; j++) {
        const t = facets[j];
        n[t] += x;
        n[t + 1] += y;
        n[t + 2] += z;
      }
    }
    // Diffuse irradiance varies more slowly than the surface reflection.
    // Integrate across adjacent triangles, never across a gap between arms
    // or folds. Use the sharp and broad fields separately in the shader.
    spread.fill(0);
    for (let i = 0; i < facets.length; i += 3) {
      const a = facets[i],
        b = facets[i + 1],
        c = facets[i + 2];
      for (let j = 0; j < 3; j++) {
        const sum = n[a + j] + n[b + j] + n[c + j];
        spread[a + j] += sum;
        spread[b + j] += sum;
        spread[c + j] += sum;
      }
    }
    for (let i = 0; i < position.count; i++) {
      const t = offsets[i];
      const x = n[t],
        y = n[t + 1],
        z = n[t + 2];
      const a = spread[t],
        b = spread[t + 1],
        c = spread[t + 2];
      const sharp = 1 / Math.max(1e-14, Math.sqrt(x * x + y * y + z * z));
      const broad = 1 / Math.max(1e-14, Math.sqrt(a * a + b * b + c * c));
      soft.setXYZ(i, a * broad, b * broad, c * broad);
      normal.setXYZ(i, x * sharp, y * sharp, z * sharp);
    }
    soft.needsUpdate = normal.needsUpdate = true;
  };
}

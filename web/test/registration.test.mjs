// Test actual indexed triangles and the imported skeleton. Agreement with
// the input anchors is a rendering check, not a human validation score.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Ray, Triangle, Vector3 } from "three";
import { Athlete } from "../athlete.js";
import { Engine, conditions, animationVolumes, points } from "../engine.js";
import { Paths } from "../stage.js";
import { loadFigure } from "./figure.mjs";

const bytes = await readFile(new URL("../../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
const engine = new Engine(new WebAssembly.Instance(module), module);
const paths = new Paths(engine.wasm);
const origin = new Vector3(0, 1193, 35);
const settings = { motion: 3, arms: 27, follow: true, outfit: "tape", fabric: "#95afcd" };
const unit = { softness: 1, damping: 1 };
const actor = async () => {
  const { scene, animations } = await loadFigure();
  return new Athlete(scene, animations);
};

function anchors(avatar, pointsAtRest, side) {
  const { attributes, index } = avatar.mesh.geometry;
  const xyz = attributes.position;
  const triangle = new Triangle(),
    nearest = new Vector3();
  const anchors = points.map((name, j) => ({
    side,
    name,
    j,
    d: Infinity,
    target: new Vector3()
      .fromArray(pointsAtRest, j * 3)
      .multiplyScalar(1000)
      .add(origin),
  }));
  for (let k = 0; k < index.count; k += 3) {
    const i = index.array[k];
    if (
      avatar.trunk[i] < 0.36 ||
      xyz.getY(i) < 1.115 ||
      xyz.getY(i) > 1.32 ||
      xyz.getZ(i) < 0.006 ||
      (side ? -1 : 1) * xyz.getX(i) < -0.015
    )
      continue;
    triangle.setFromAttributeAndIndices(xyz, i, index.array[k + 1], index.array[k + 2]);
    triangle.a.multiplyScalar(1000);
    triangle.b.multiplyScalar(1000);
    triangle.c.multiplyScalar(1000);
    for (const anchor of anchors) {
      // A local search suffices to bound the distance from above.
      if (anchor.target.distanceToSquared(triangle.a) > 100) continue;
      triangle.closestPointToPoint(anchor.target, nearest);
      const d = nearest.distanceTo(anchor.target);
      if (d >= anchor.d) continue;
      const bc = triangle.getBarycoord(nearest, new Vector3());
      if (!bc) continue;
      anchor.d = d;
      anchor.face = index.array.slice(k, k + 3);
      anchor.weights = bc.toArray();
    }
  }
  return anchors;
}

function skinned(mesh, j, out) {
  out.fromBufferAttribute(mesh.geometry.attributes.position, j);
  mesh.applyBoneTransform(j, out);
  return out.applyMatrix4(mesh.matrixWorld);
}

test("the 36 fits and four 750 mL blends stay registered to the moving surface", async () => {
  const avatar = await actor();
  avatar.group.rotation.set(0.24, -0.43, 0.16);
  avatar.group.position.set(14, -17, 11);
  const p = new Vector3(),
    marker = new Vector3(),
    actual = new Vector3();
  let restMax = 0,
    restSum = 0,
    poseMax = 0,
    squared = 0,
    n = 0,
    movedCount = 0;
  for (const volume of animationVolumes)
    for (const condition of conditions) {
      engine.configure({ volume, condition, ...unit });
      avatar.fit(engine.rest, volume);
      const attached = engine.rest.flatMap((side, i) => anchors(avatar, side, i));
      for (const a of attached) {
        assert.ok(a.d < 0.3, `${volume} ${condition} ${a.name} ${a.d} mm at rest`);
        restMax = Math.max(restMax, a.d);
        restSum += a.d;
        n++;
      }
      // Keep the same triangles and barycentric coordinates throughout.
      // Searching for a new nearest surface at every frame would hide sliding.
      for (const motion of [3, 0, 6]) {
        engine.wasm.reset();
        const count = motion === 3 ? 1 : Math.floor(0.64 * engine.wasm.clip_len(motion)) + 1;
        for (let i = 0; i < count; i++) engine.advance(motion, i);
        const { path, phase } = paths.at(motion, count);
        avatar.update(engine.moved, { ...settings, motion }, path, phase, engine.gaps);
        avatar.group.updateMatrixWorld(true);
        for (const { j, name, side, face, weights } of attached) {
          marker
            .fromArray(engine.rest[side], 3 * j)
            .add(p.fromArray(engine.moved[side], 3 * j))
            .multiplyScalar(1000)
            .applyMatrix4(avatar.chest);
          actual.set(0, 0, 0);
          face.forEach((v, k) => actual.addScaledVector(skinned(avatar.mesh, v, p), weights[k]));
          const error = marker.distanceTo(actual);
          assert.ok(error < 1.5, `${volume} ${condition} ${name} clip ${motion}: ${error} mm`);
          poseMax = Math.max(poseMax, error);
          squared += error * error;
          movedCount++;
        }
      }
    }
  avatar.dispose();
  assert.equal(n, 40 * 38);
  assert.equal(movedCount, 3 * n);
  console.log(
    "Rest mean/max and posed RMS/max in mm",
    [restSum / n, restMax, Math.sqrt(squared / movedCount), poseMax].map((x) => x.toFixed(4)),
  );
});

test("raising both arms keeps all five garment meshes attached to the torso", async () => {
  const avatar = await actor();
  const { path, phase } = paths.at(3, 0);
  const p = new Vector3(),
    expected = new Vector3();
  let worst = 0;
  for (const volume of [400, 984.55]) {
    engine.configure({ volume, condition: "none", ...unit, slack: 1 });
    avatar.fit(engine.rest, volume);
    for (const outfit of ["dress", "sports", "top", "bra", "bikini"]) {
      avatar.update(engine.moved, { ...settings, outfit, arms: 135 }, path, phase, engine.gaps);
      avatar.group.updateMatrixWorld(true);
      const cloth = avatar.garment.mesh;
      const xyz = cloth.geometry.attributes.position;
      for (let i = 0; i < xyz.count; i++) {
        expected.fromBufferAttribute(xyz, i).multiplyScalar(1000).sub(origin).applyMatrix4(avatar.chest);
        worst = Math.max(worst, skinned(cloth, i, p).distanceTo(expected));
      }
    }
  }
  assert.ok(worst < 2, `Arm drag ${worst} mm`);
  avatar.dispose();
});

// In the hip band, an outward ray from each shorts vertex must meet the
// skirt. Group-local X rays are independent of the orbit camera. Bin the
// triangles in Y and Z to avoid a full surface search per vertex.
function checkSkirt(avatar) {
  const { position } = avatar.skirt.geometry.attributes;
  const { index } = avatar.skirt.geometry;
  const grid = new Map();
  const bin = (v) => Math.floor(v / 17),
    key = (y, z) => y * 1024 + z;
  for (let i = 0; i < index.count; i += 3) {
    const triangle = new Triangle().setFromAttributeAndIndices(
      position,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    );
    const { a, b, c } = triangle;
    for (let y = bin(Math.min(a.y, b.y, c.y)); y <= bin(Math.max(a.y, b.y, c.y)); y++) {
      for (let z = bin(Math.min(a.z, b.z, c.z)); z <= bin(Math.max(a.z, b.z, c.z)); z++) {
        const cell = key(y, z);
        if (!grid.has(cell)) grid.set(cell, []);
        grid.get(cell).push(triangle);
      }
    }
  }
  const inverse = avatar.group.matrixWorld.clone().invert();
  const bind = avatar.mesh.geometry.attributes.nrBind;
  const ray = new Ray(),
    hit = new Vector3();
  let count = 0;
  for (let i = 0; i < bind.count; i++) {
    if (bind.getY(i) < 622 || bind.getY(i) > 965 || avatar.trunk[i] < 0.95) continue;
    const p = skinned(avatar.mesh, i, ray.origin).applyMatrix4(inverse);
    ray.direction.set(p.x < 0 ? -1 : 1, 0, 0);
    const triangles = grid.get(key(bin(p.y), bin(p.z)));
    assert.ok(
      triangles?.some(({ a, b, c }) => ray.intersectTriangle(a, b, c, false, hit)),
      "Skirt breach at vertex " + i,
    );
    count++;
  }
  assert.ok(count > 5000);
}

test("Satin has a continuous waist and anchored straps throughout the reach", async () => {
  const a = await actor();
  const fit = {
    ...settings,
    motion: 10,
    outfit: "dress",
    arms: 24,
    volume: 743.54,
    condition: "none",
    softness: 1.5,
    damping: 1,
    slack: 1,
  };
  engine.configure(fit);
  a.fit(engine.rest, fit.volume);
  const p = new Vector3(),
    q = new Vector3();
  let waist = 0,
    strap = 0;
  const period = engine.wasm.clip_len(10);
  assert.equal(period, 1920);
  for (let n = 0; n < 2 * period; n++) {
    engine.advance(10, n);
    if (n < period || n % 30) continue;
    const { path, phase } = paths.at(10, n + 1);
    a.group.rotation.set(path.pitch, path.yaw, path.roll, "YXZ");
    a.group.position.set(path.x, path.y, path.z);
    a.update(engine.moved, fit, path, phase, engine.gaps, engine.panel);
    a.group.updateMatrixWorld(true);
    const garment = a.garment.mesh;
    const skirt = a.skirt.geometry.attributes.position;
    assert.ok(skirt.array.every(Number.isFinite));
    if (n % 120 === 0) checkSkirt(a);
    for (let i = 0; i < 149; i++) {
      skinned(garment, 33 * i + 32, p);
      q.fromBufferAttribute(skirt, i).applyMatrix4(a.skirt.matrixWorld);
      waist = Math.max(waist, p.distanceTo(q));
    }
    const straps = a.garment.straps;
    for (const { front, back, base } of straps.ribbons) {
      for (const [endpoint, idx] of [
        [front, base + 2],
        [back, base + 182],
      ]) {
        skinned(garment, endpoint, p);
        skinned(straps.mesh, idx, q);
        strap = Math.max(strap, p.distanceTo(q));
      }
    }
  }
  assert.ok(waist < 0.001, `Waist detached by ${waist} mm`);
  assert.ok(strap < 5, `Strap is more than its seam allowance from dress: ${strap} mm`);
  // Changing to a study surface removes the entire garment and keeps the
  // unmodified underlying geometry. Re-entering Satin has no painted layer.
  const { path, phase } = paths.at(10, period);
  const render = (outfit) =>
    a.update(engine.moved, { ...fit, outfit }, path, phase, engine.gaps, engine.panel);
  render("dress");
  const body = a.mesh.geometry.attributes.position.array.slice();
  for (const outfit of ["tape", "form", "dress"]) {
    render(outfit);
    assert.deepEqual(a.mesh.geometry.attributes.position.array, body);
    assert.equal(a.garment.mesh.visible, outfit === "dress");
    assert.equal(a.skirt.visible, outfit === "dress");
    assert.equal(a.uniforms.nrForm.value, { form: 1, tape: 2, dress: 0 }[outfit]);
    assert.ok(a.mesh.geometry.attributes.nrLining.array.every((v) => v === 0));
  }
  a.dispose();
});

import { motionNames } from "../lab-settings.js";
// Test actual indexed triangles and the imported skeleton. Agreement with
// the input anchors is a rendering check, not a human validation score.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Line3, Ray, Triangle, Vector3 } from "three";
import { Athlete } from "../athlete.js";
import { Engine, conditions, animationVolumes, points } from "../engine.js";
import { styles } from "../pattern.js";
import { Paths } from "../stage.js";
import { tableY } from "../table.js";
import { loadFigure } from "./figure.mjs";

const bytes = await readFile(new URL("../../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
const engine = new Engine(new WebAssembly.Instance(module), module);
const paths = new Paths(engine.wasm);
const origin = new Vector3(0, 1193, 35);
const settings = { motion: 3, arms: 27, follow: true, outfit: "tape", fabric: "#95afcd" };
const unit = { softness: 1, damping: 1 };
const actor = async (api) => {
  const { scene, animations } = await loadFigure();
  return new Athlete(scene, animations, api);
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
      for (const motion of [3, 0, 6, 2]) {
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
  assert.equal(movedCount, 4 * n);
  console.log(
    "Rest mean/max and posed RMS/max in mm",
    [restSum / n, restMax, Math.sqrt(squared / movedCount), poseMax].map((x) => x.toFixed(4)),
  );
});

test("posed shoulder, elbow, wrist and knee surfaces retain their joint radii", async (t) => {
  const a = await actor();
  t.after(() => a.dispose());
  const fit = {
    ...settings,
    volume: 750,
    condition: "none",
    softness: 1.5,
    damping: 1,
    slack: 1,
    outfit: "dress",
  };
  engine.configure(fit);
  a.fit(engine.rest, fit.volume);
  const { mesh } = a;
  const { skeleton, geometry } = mesh,
    { skinIndex, skinWeight } = geometry.attributes;
  // Use the actual weighted vertices where a pair of bones meet. A
  // rotation about their joint must leave the distance to it unchanged.
  const groups = [];
  for (const bone of skeleton.bones.filter((b) => /(Left|Right)(Arm|ForeArm|Hand|Leg)$/.test(b.name))) {
    const child = skeleton.bones.indexOf(bone),
      parent = skeleton.bones.indexOf(bone.parent);
    const pivot = new Vector3()
      .setFromMatrixPosition(skeleton.boneInverses[child].clone().invert())
      .applyMatrix4(mesh.bindMatrix.clone().invert());
    const samples = [];
    for (let i = 0; i < skinIndex.count; i++) {
      let u = 0,
        v = 0;
      for (let k = 4 * i; k < 4 * i + 4; k++) {
        if (skinIndex.array[k] === child) u += skinWeight.array[k];
        if (skinIndex.array[k] === parent) v += skinWeight.array[k];
      }
      if (u > 0.2 && v > 0.2 && u + v > 0.999)
        samples.push([i, new Vector3().fromArray(a.base, 3 * i).distanceTo(pivot) * 1000]);
    }
    assert.ok(samples.length > 50, bone.name);
    groups.push({ bone, samples });
  }
  assert.equal(groups.length, 8);
  a.group.rotation.set(-0.18, 0.46, -0.21);
  a.group.position.set(154, -63, 130);
  const p = new Vector3(),
    centre = new Vector3();
  let n = 0,
    linear = 0,
    corrected = 0;
  for (const [motion, frame] of [
    [10, 165],
    [0, 10],
    [9, 11],
    [2, 0],
    [2, 135],
    [2, 420],
    [2, 746],
  ]) {
    engine.wasm.reset();
    for (let j = 0; j < frame; j++) engine.advance(motion, j);
    const { path, phase } = paths.at(motion, frame + 1);
    a.update(engine.moved, { ...fit, motion }, path, phase, engine.gaps, engine.panel, engine.contact);
    a.group.updateMatrixWorld(true);
    for (const { bone, samples } of groups) {
      bone.getWorldPosition(centre);
      let before = 0,
        after = 0;
      for (const [i, d] of samples) {
        mesh.applyBoneTransform(i, p.fromArray(a.base, 3 * i)).applyMatrix4(mesh.matrixWorld);
        before += (p.distanceTo(centre) - d) ** 2;
        after += (skinned(mesh, i, p).distanceTo(centre) - d) ** 2;
      }
      const baseline = Math.sqrt(before / samples.length),
        rms = Math.sqrt(after / samples.length);
      assert.ok(
        rms <= 0.55 * baseline + 0.02,
        `${bone.name} motion ${motion} ${rms} mm from ${baseline}`,
      );
      n += samples.length;
      linear += before;
      corrected += after;
    }
  }
  t.diagnostic(
    `Joint radius RMS over ${n} samples, linear ${Math.sqrt(linear / n).toFixed(3)} mm, corrected ${Math.sqrt(corrected / n).toFixed(3)} mm`,
  );
});

test("raising both arms keeps every bodice attached to the torso", async () => {
  const avatar = await actor();
  const { path, phase } = paths.at(3, 0);
  const p = new Vector3(),
    expected = new Vector3();
  let worst = 0;
  for (const volume of [400, 984.55]) {
    engine.configure({ volume, condition: "none", ...unit, slack: 1 });
    avatar.fit(engine.rest, volume);
    for (const outfit of styles) {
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

// Shoot horizontal rays away from the body. For a moving hem use the
// pelvis frame and include both panels where a ray crosses the seam.
function checkSkirt(avatar, exercise = false) {
  const { hem, geometry, matrixWorld } = avatar.skirt;
  const inverse = exercise
    ? hem.bone.matrixWorld.clone().multiply(hem.bind).invert()
    : avatar.group.matrixWorld.clone().invert();
  const position = geometry.attributes.position
    .clone()
    .applyMatrix4(inverse.clone().multiply(matrixWorld));
  const { index } = geometry;
  const grid = new Map();
  const bin = (v) => Math.floor(v / 17),
    key = (y, z) => y * 1024 + z;
  const insert = (triangle) => {
    const { a, b, c } = triangle;
    for (let y = bin(Math.min(a.y, b.y, c.y)); y <= bin(Math.max(a.y, b.y, c.y)); y++) {
      for (let z = bin(Math.min(a.z, b.z, c.z)); z <= bin(Math.max(a.z, b.z, c.z)); z++) {
        const cell = key(y, z);
        if (!grid.has(cell)) grid.set(cell, []);
        grid.get(cell).push(triangle);
      }
    }
  };
  for (let i = 0; i < index.count; i += 3) {
    insert(
      new Triangle().setFromAttributeAndIndices(
        position,
        index.getX(i),
        index.getX(i + 1),
        index.getX(i + 2),
      ),
    );
  }
  if (exercise) {
    let prev;
    for (let col = 0; col < 149; col++) {
      const row = Array.from({ length: 4 }, (_, j) =>
        skinned(avatar.garment.mesh, 33 * col + 32 - j, new Vector3()).applyMatrix4(inverse),
      );
      if (prev)
        for (let i = 1; i < 4; i++) {
          insert(new Triangle(prev[i - 1], row[i - 1], prev[i]));
          insert(new Triangle(prev[i], row[i - 1], row[i]));
        }
      prev = row;
    }
  }
  const bind = avatar.mesh.geometry.attributes.nrBind;
  const ray = new Ray(),
    hit = new Vector3();
  let count = 0;
  for (let i = 0; i < bind.count; i++) {
    if (
      bind.getY(i) < (exercise ? 460 : 622) ||
      bind.getY(i) > (exercise ? 975 : 965) ||
      avatar.trunk[i] < 0.95
    )
      continue;
    const p = skinned(avatar.mesh, i, ray.origin).applyMatrix4(inverse);
    if (exercise && (p.y < 600 || p.y > 967)) continue;
    ray.direction.set(p.x < 0 ? -1 : 1, 0, 0);
    const triangles = grid.get(key(bin(p.y), bin(p.z)));
    assert.ok(
      triangles?.some(({ a, b, c }) => ray.intersectTriangle(a, b, c, false, hit)),
      "Skirt breach at vertex " + i,
    );
    count++;
  }
  assert.ok(count > (exercise ? 3000 : 5000));
}

test("the joined dress covers the hips during a stride, jump, dance and push-up", async () => {
  const a = await actor(engine.wasm);
  const fit = {
    ...settings,
    ...unit,
    softness: 1.5,
    condition: "none",
    volume: 750,
    outfit: "dress",
    slack: 1,
    arms: 24,
  };
  engine.configure(fit);
  a.fit(engine.rest, fit.volume);
  for (const motion of [0, 7, 8, 9, 2]) {
    const steps = engine.wasm.clip_len(motion);
    engine.wasm.reset();
    for (let n = 0; n < 2 * steps; n++) {
      engine.advance(motion, n);
      if (n < steps || (n - steps) % (motion === 2 ? 30 : Math.ceil(steps / 10))) continue;
      const { path, phase } = paths.at(motion, n + 1);
      a.update(engine.moved, { ...fit, motion }, path, phase, engine.gaps, engine.panel, engine.contact);
      a.group.updateMatrixWorld(true);
      checkSkirt(a, true);
    }
  }
  a.dispose();
});

// An independent ray test on skinned triangles catches tunnelling between
// samples of the live collision grid. Use only the arm away from the shared
// edge at the axilla. All positions below are thorax-local millimetres.
function checkArm(a) {
  const inverse = a.chest.clone().invert();
  const {
    index,
    attributes: { nrBind },
  } = a.mesh.geometry;
  const local = (mesh, i) => skinned(mesh, i, new Vector3()).applyMatrix4(inverse);
  const arms = [[], []];
  const include = (i) => a.trunk[i] < 0.5 && nrBind.getY(i) > 923;
  for (let i = 0; i < index.count; i += 3) {
    const j = index.getX(i),
      k = index.getX(i + 1),
      l = index.getX(i + 2);
    if (!include(j) || !include(k) || !include(l)) continue;
    const v = local(a.mesh, j);
    const b = local(a.mesh, k),
      c = local(a.mesh, l);
    if (Math.min(v.z, b.z, c.z) > 255 || Math.max(v.z, b.z, c.z) < 0) continue;
    arms[v.x < 0 ? 1 : 0].push([v, b, c]);
  }
  const ray = new Ray(),
    hit = new Vector3();
  let samples = 0;
  const check = (mesh, i) => {
    const p = local(mesh, i);
    if (p.z < 0 || p.y > 104 || Math.abs(p.x) < 42) return;
    ray.origin.set(0, p.y, p.z);
    ray.direction.set(Math.sign(p.x), 0, 0);
    let low = Infinity,
      high = -Infinity;
    for (const [u, v, w] of arms[p.x < 0 ? 1 : 0]) {
      if (!ray.intersectTriangle(u, v, w, false, hit)) continue;
      low = Math.min(low, Math.abs(hit.x));
      high = Math.max(high, Math.abs(hit.x));
    }
    if (high > low) samples++;
    assert.ok(
      Math.abs(p.x) <= low + 0.2 || Math.abs(p.x) >= high - 0.2,
      `Arm intersects vertex ${i} at ${p.toArray()}`,
    );
  };
  for (let i = 0; i < 75 * 33; i++) check(a.garment.mesh, i);
  for (let i = 0; i < nrBind.count; i++) {
    if (
      a.trunk[i] > 0.76 &&
      nrBind.getY(i) > 1050 &&
      nrBind.getY(i) < 1295 &&
      nrBind.getZ(i) > 15 &&
      Math.abs(nrBind.getX(i)) > 45
    )
      check(a.mesh, i);
  }
  assert.ok(samples > 1400);
}

function checkReach(a, path) {
  for (const { sign, arm, leg } of a.exercise.sides) {
    const id = sign > 0 ? "left" : "right";
    const elbow = a.group.worldToLocal(arm.mid.getWorldPosition(new Vector3()));
    const expected = new Vector3(...["X", "Y", "Z"].map((k) => path[id + k]));
    assert.ok(elbow.distanceTo(expected) < 0.01, "The mesh elbow must follow the Rust contact geometry");
    const wrist = arm.tip.getWorldPosition(new Vector3());
    const [x, , z] = path.hands[sign > 0 ? 1 : 0];
    assert.ok(
      wrist.distanceTo(new Vector3(x, tableY + (sign > 0 ? 19 : 40), z)) < 0.01,
      "Wrist slipped off the table",
    );
    const foot = leg.tip.getWorldPosition(new Vector3());
    assert.ok(foot.distanceTo(leg.end.clone().add(new Vector3(0, 0, 84))) < 0.01, "Ankle drift");
  }
}

test("the full width of every strap remains sewn to the posed front and back", async (t) => {
  const a = await actor(engine.wasm);
  t.after(() => a.dispose());
  const fit = {
    ...settings,
    ...unit,
    softness: 1.5,
    volume: 750,
    condition: "none",
    arms: 24,
    slack: 1,
  };
  engine.configure(fit);
  a.fit(engine.rest, fit.volume);
  a.group.rotation.set(-0.23, 0.54, 0.1);
  a.group.position.set(8, -40, 55);
  let worst = 0,
    samples = 0;
  const seam = new Line3(),
    needle = new Vector3(),
    foot = new Vector3();
  for (const motion of [3, 0, 9, 10]) {
    const index = Math.floor(0.32 * engine.wasm.clip_len(motion));
    engine.wasm.reset();
    for (let n = 0; n <= index; n++) engine.advance(motion, n);
    const { path, phase } = paths.at(motion, index + 1);
    for (const outfit of styles) {
      a.update(
        engine.moved,
        { ...fit, motion, outfit },
        path,
        phase,
        engine.gaps,
        engine.panel,
        engine.contact,
      );
      a.group.updateMatrixWorld(true);
      const { mesh, straps } = a.garment;
      for (const { front, back, base } of straps.ribbons) {
        for (const [anchor, start] of [
          [front, base],
          [back, base + 180],
        ]) {
          for (let j = 0; j < 5; j++) {
            skinned(straps.mesh, start + j, needle);
            let min = Infinity;
            for (let k = -10; k < 10; k++) {
              if (anchor + k * straps.stride < 0) continue;
              skinned(mesh, anchor + k * straps.stride, seam.start);
              skinned(mesh, anchor + (k + 1) * straps.stride, seam.end);
              seam.closestPointToPoint(needle, true, foot);
              min = Math.min(min, foot.distanceTo(needle));
            }
            assert.ok(
              min < 2.51,
              `${outfit}, motion ${motion}, stitch ${start + j} is ${min} mm from seam`,
            );
            worst = Math.max(worst, min);
            samples++;
          }
        }
      }
    }
  }
  t.diagnostic(`${samples} stitches, largest distance ${worst.toFixed(4)} mm including 2.5 mm inset`);
});

// Ray-test the span as well as the seam. A ribbon with two perfect
// attachments can still float above or intersect a moving shoulder.
test("all strap cuts follow the posed shoulders between their seams", async (t) => {
  const a = await actor(engine.wasm);
  t.after(() => a.dispose());
  const fit = {
    ...settings,
    softness: 1.5,
    damping: 1,
    volume: 750,
    arms: 24,
    condition: "none",
    slack: 1,
  };
  engine.configure(fit);
  a.fit(engine.rest, fit.volume);
  const {
    index,
    attributes: { nrBind },
  } = a.mesh.geometry;
  const vertices = new Array(nrBind.count);
  for (let i = 0; i < nrBind.count; i++) {
    const h = nrBind.getY(i);
    // Exclude the chin and ears above the collar. In a low bend the
    // same ray can leave the shoulder and then hit the tilted head.
    if (h > 1160 && h < 1412) vertices[i] = new Vector3();
  }
  const triangles = [];
  for (let i = 0; i < index.count; i += 3) {
    const p = vertices[index.getX(i)],
      q = vertices[index.getX(i + 1)],
      r = vertices[index.getX(i + 2)];
    if (p && q && r) triangles.push(new Triangle(p, q, r));
  }
  const ray = new Ray(),
    point = new Vector3(),
    hit = new Vector3();
  const gaps = [];
  let attempted = 0;
  for (let motion = 0; motion < motionNames.length; motion++) {
    const n = engine.wasm.clip_len(motion),
      pre = engine.wasm.warmup(motion);
    engine.wasm.reset();
    for (let j = 0; j < pre; j++) engine.advance(motion, j);
    let tick = 0;
    const phases =
      !process.env.NATURUST_SWEEP || n <= 1
        ? [0.27]
        : motion === 2
          ? Array.from({ length: 56 }, (_, i) => i / 56)
              .concat(0.27)
              .sort((a, b) => a - b)
          : [0.03, 0.19, 0.34, 0.48, 0.71, 0.92];
    for (const f of phases) {
      const k = Math.floor(f * n);
      for (; tick <= k; tick++) engine.advance(motion, tick);
      const { path, phase } = paths.at(motion, k + 1);
      for (const outfit of styles) {
        a.update(
          engine.moved,
          { ...fit, motion, outfit },
          path,
          phase,
          engine.gaps,
          engine.panel,
          engine.contact,
        );
        a.group.updateMatrixWorld(true);
        const inv = a.chest.clone().invert();
        // Bin triangles in thorax coordinates. Each ray stays at constant X.
        const bins = new Map();
        const bin = (x) => Math.floor(x / 8);
        vertices.forEach((v, i) => skinned(a.mesh, i, v).applyMatrix4(inv).add(origin));
        for (const tri of triangles) {
          const { a: p, b: q, c: r } = tri;
          const right = bin(Math.max(p.x, q.x, r.x));
          for (let j = bin(Math.min(p.x, q.x, r.x)); j <= right; j++) {
            if (!bins.has(j)) bins.set(j, []);
            bins.get(j).push(tri);
          }
        }
        const { mesh, ribbons } = a.garment.straps;
        for (const { base } of ribbons)
          for (let row = 9; row <= 27; row += 2)
            for (const side of [0, 2, 4]) {
              skinned(mesh, base + 5 * row + side, point)
                .applyMatrix4(inv)
                .add(origin);
              ray.origin.set(point.x, 1300, 0);
              ray.direction.subVectors(point, ray.origin).normalize();
              let radius = -Infinity;
              attempted++;
              for (const tri of bins.get(bin(point.x)) || []) {
                if (ray.intersectTriangle(tri.a, tri.b, tri.c, false, hit))
                  radius = Math.max(radius, hit.distanceTo(ray.origin));
              }
              if (!Number.isFinite(radius)) continue;
              const gap = point.distanceTo(ray.origin) - radius;
              assert.ok(
                gap > 0,
                `${outfit} penetrated the shoulder by ${-gap} mm at ${motion}/${k}, row ${row}`,
              );
              gaps.push(gap);
            }
      }
    }
  }
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  assert.ok(gaps.length > 0.96 * attempted, `${gaps.length} of ${attempted} rays hit the shoulder`);
  assert.ok(median < 4.9, `Median gap ${median} mm`);
  t.diagnostic(
    `${gaps.length} shoulder rays, minimum ${gaps[0].toFixed(2)} mm, median ${median.toFixed(2)} mm`,
  );
});

for (const [motion, label] of [
  [10, "Satin"],
  [6, "Wipe"],
  [12, "Counter"],
])
  test(label + " keeps the waist, straps and arms registered throughout the reach", async (t) => {
    const a = await actor(engine.wasm);
    const fit = {
      ...settings,
      motion,
      outfit: "dress",
      arms: 24,
      volume: 750,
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
      seamAngle = 0,
      strap = 0;
    const period = engine.wasm.clip_len(motion);
    assert.equal(period, motion === 12 ? 1130 : (motion === 10 ? 14 : 5) * 120);
    let clearance = Infinity;
    const arm = a.armSurface.arm;
    for (let n = 0; n < 2 * period; n++) {
      engine.advance(motion, n);
      if (n < period || (n - period) % 30) continue;
      const { path, phase } = paths.at(motion, n + 1);
      a.group.rotation.set(path.pitch, path.yaw, path.roll, "YXZ");
      a.group.position.set(path.x, path.y, path.z);
      a.update(engine.moved, fit, path, phase, engine.gaps, engine.panel, engine.contact);
      a.group.updateMatrixWorld(true);
      const garment = a.garment.mesh;
      const skirt = a.skirt.geometry.attributes.position;
      assert.ok(skirt.array.every(Number.isFinite));
      checkReach(a, path);
      for (const i of arm) {
        skinned(a.mesh, i, p);
        if (p.z > 352 && p.z < 868 && Math.abs(p.x) < 520) clearance = Math.min(clearance, p.y - tableY);
      }
      const angles = a.exercise.sides.map(({ arm }) => {
        const direction = a.group
          .worldToLocal(arm.mid.getWorldPosition(new Vector3()))
          .sub(a.group.worldToLocal(arm.root.getWorldPosition(new Vector3())));
        return (Math.atan2(direction.z, -direction.y) * 180) / Math.PI;
      });
      const swing = Math.max(-1, Math.min(1, (angles[0] - angles[1]) / 62));
      assert.ok(Math.abs(path.arm - swing) < 0.00001, "input arm drive and posed skeleton differ");
      if ((motion === 10 ? [570, 960, 1200] : [0, 240, 360]).includes(n % period)) checkArm(a);
      if (n % 120 === 0 || n % period === 1470) checkSkirt(a);
      for (let i = 0; i < skirt.count; i += 149) {
        assert.ok(
          p.fromBufferAttribute(skirt, i).distanceTo(q.fromBufferAttribute(skirt, i + 148)) < 0.001,
          "Open dress seam",
        );
      }
      for (let i = 0; i < 149; i++) {
        skinned(garment, 33 * i + 32, p);
        q.fromBufferAttribute(skirt, i).applyMatrix4(a.skirt.matrixWorld);
        waist = Math.max(waist, p.distanceTo(q));
        // Independently transform a normal by the weighted joint rotations.
        const j = 33 * i + 32;
        const { normal, skinIndex, skinWeight } = garment.geometry.attributes;
        p.set(0, 0, 0);
        for (let k = 4 * j; k < 4 * j + 4; k++) {
          const weight = skinWeight.array[k];
          if (!weight) continue;
          const b = skinIndex.array[k];
          q.fromBufferAttribute(normal, j)
            .transformDirection(garment.bindMatrix)
            .transformDirection(garment.skeleton.boneInverses[b])
            .transformDirection(garment.skeleton.bones[b].matrixWorld);
          p.addScaledVector(q, weight);
        }
        q.fromBufferAttribute(a.skirt.geometry.attributes.normal, i).transformDirection(
          a.skirt.matrixWorld,
        );
        seamAngle = Math.max(seamAngle, p.angleTo(q));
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
    t.diagnostic(`Minimum forearm clearance ${clearance.toFixed(2)} mm`);
    assert.ok(clearance > -0.01 && Number.isFinite(clearance));
    assert.ok(waist < 0.001, `Waist detached by ${waist} mm`);
    assert.ok(seamAngle < 0.001, `Waist normals diverged by ${seamAngle} radians`);
    assert.ok(strap < 5, `Strap is more than its seam allowance from dress: ${strap} mm`);
    // Changing to a study surface removes the entire garment and keeps the
    // unmodified underlying geometry. Re-entering Satin has no painted layer.
    const { path, phase } = paths.at(motion, period);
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

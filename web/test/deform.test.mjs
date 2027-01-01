import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Vector3 } from "three";
import { Engine } from "../engine.js";
import { Athlete } from "../athlete.js";
import { labSettings } from "../lab-settings.js";
import { Paths } from "../stage.js";
import { Take } from "../take.js";
import { loadFigure } from "./figure.mjs";

const bytes = await readFile(new URL("../../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
async function rig(t, volume = 750) {
  const engine = new Engine(new WebAssembly.Instance(module), module);
  const settings = { ...labSettings(), volume };
  const { scene, animations } = await loadFigure();
  const actor = new Athlete(scene, animations, engine.wasm);
  t.after(() => actor.dispose());
  engine.configure(settings);
  actor.fit(engine.rest, volume);
  const paths = new Paths(engine.wasm);
  const draw = (motion, n) => {
    const { path, phase } = paths.at(motion, n + 1);
    actor.update(
      engine.moved,
      { ...settings, motion },
      path,
      phase,
      engine.gaps,
      engine.panel,
      engine.contact,
    );
    actor.group.updateMatrixWorld(true);
  };
  return { engine, settings, actor, draw };
}
const maxAbs = (arr) => arr.reduce((r, v) => Math.max(r, Math.abs(v)), 0);
const difference = (x, y) => maxAbs(x.map((v, i) => v - y[i]));

test("all motion presets share the same mesh, skeleton, body fit and material coordinates", async (t) => {
  const { actor, engine, draw } = await rig(t);
  const mesh = actor.mesh,
    skeleton = mesh.skeleton;
  const base = actor.base.slice(),
    material = mesh.geometry.attributes.nrBind.array.slice();
  const pos = mesh.geometry.attributes.position.array;
  const render = (motion) => {
    engine.wasm.reset();
    for (let n = 0; n <= 17; n++) engine.advance(motion, n);
    draw(motion, 17);
    assert.equal(actor.mesh, mesh);
    assert.equal(actor.mesh.skeleton, skeleton);
    assert.deepEqual(actor.base, base);
    assert.deepEqual(mesh.geometry.attributes.nrRest.array, base);
    assert.deepEqual(mesh.geometry.attributes.nrBind.array, material);
    assert.ok(pos.every(Number.isFinite));
    assert.ok(Number.isFinite(actor.body.work));
    assert.equal(actor.skirt.visible, true);
  };
  render(0);
  const jog = pos.slice(),
    body = actor.body.row.slice();
  const bones = skeleton.bones.map((b) => b.matrixWorld.clone());
  assert.ok(maxAbs(body) > 0.002);
  assert.ok(actor.body.weights.every((v) => v.length > 0));
  draw(0, 17);
  assert.deepEqual(pos, jog);
  for (let motion = 1; motion <= 10; motion++) render(motion);
  engine.wasm.memory.grow(1);
  render(0);
  assert.deepEqual(pos, jog);
  assert.deepEqual(actor.body.row, body);
  for (const [i, b] of skeleton.bones.entries())
    assert.ok(
      difference(b.matrixWorld.elements, bones[i].elements) < 1e-5,
      "Pose changed on replay at " + b.name,
    );
  actor.group.rotation.y = 1.1;
  draw(0, 17);
  assert.deepEqual(pos, jog);
});

test("body impulses, gravity changes and relaxation survive recording and interpolation", async (t) => {
  const { engine, actor, draw, settings } = await rig(t);
  settings.motion = 3;
  const take = new Take(0, settings);
  const viewer = {
    engine,
    pose: new Paths(engine.wasm).at(3, 0),
    scale: 1,
    yaw: 0,
    pitch: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
  };
  const hold = (n) => {
    for (let j = 0; j < n; j++) engine.hold(1 / 120);
  };
  draw(3, 0);
  const neutral = actor.body.row.slice();
  take.capture(0, settings, viewer);
  engine.wasm.impulse(0);
  hold(40);
  draw(3, 0);
  take.capture(333, settings, viewer);
  assert.ok(difference(neutral, actor.body.row) > 0.001);
  const mid = take.at(0.1665).contact.response;
  const peak = engine.contact.response;
  assert.equal(peak.length, 42);
  for (let i = 0; i < 42; i++) assert.ok(Math.abs(peak[i] - 2 * mid[i]) < 1e-10);
  hold(510);
  assert.ok(maxAbs(engine.contact.response) < 1e-7);
  assert.deepEqual(take.at(0.333).contact.response, peak);
  engine.pose({ ...settings, weightless: true });
  hold(180);
  assert.ok(engine.contact.response[25] > 0.001);
  engine.pose(settings);
  engine.wasm.reset();
  assert.equal(maxAbs(engine.contact.response), 0);
});

// A localized collapse can hide behind accurate marker positions. Track
// the same triangles in mm², including the transition from chest to arm.
test("the shoulder mesh limits extreme area changes through Satin and Run", async (t) => {
  const { engine, actor, draw } = await rig(t);
  const mesh = actor.mesh,
    { attributes, index } = mesh.geometry;
  const rest = (i) => new Vector3().fromArray(actor.base, 3 * i).multiplyScalar(1000);
  const points = new Map();
  function point(i) {
    if (!points.has(i)) points.set(i, new Vector3());
    return points.get(i);
  }
  const faces = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    const A = rest(a),
      B = rest(b),
      C = rest(c);
    const mid = A.clone()
      .add(B)
      .add(C)
      .multiplyScalar(1 / 3);
    const x = Math.abs(mid.x);
    if (x < 128 || x > 247 || mid.y < 1125 || mid.y > 1375 || mid.z < -84) continue;
    const twice = B.sub(A).cross(C.sub(A)).length();
    if (twice >= 0.01) faces.push({ a: point(a), b: point(b), c: point(c), twice });
  }
  assert.ok(faces.length > 10000);
  const u = new Vector3(),
    v = new Vector3();
  for (const motion of [10, 0]) {
    const stride = motion === 10 ? 5 : 1;
    const steps = engine.wasm.clip_len(motion),
      dt = engine.wasm.interval(motion);
    const warm = Math.ceil(3.6 / dt / steps) * steps;
    engine.wasm.reset();
    for (let i = 0; i < warm; i++) engine.advance(motion, i);
    let count = 0,
      sum = 0,
      worst = 0;
    for (let i = 0; i < steps; i++) {
      engine.advance(motion, i);
      if (i % stride || (!process.env.NATURUST_SWEEP && (i / stride) % 11)) continue;
      draw(motion, i);
      for (const [j, p] of points) {
        p.fromBufferAttribute(attributes.position, j);
        mesh.applyBoneTransform(j, p).applyMatrix4(mesh.matrixWorld);
      }
      let outliers = 0;
      for (const { a, b, c, twice } of faces) {
        const ratio = u.subVectors(b, a).cross(v.subVectors(c, a)).length() / twice;
        if (!Number.isFinite(ratio)) assert.fail(`Nonfinite area at motion ${motion}, step ${i}`);
        if (ratio < 0.3 || ratio > 3) outliers++;
      }
      worst = Math.max(worst, outliers);
      sum += outliers;
      count++;
    }
    if (process.env.NATURUST_SWEEP) assert.equal(count, motion === 10 ? 336 : 111);
    const mean = sum / count;
    t.diagnostic(
      `Motion ${motion}, ${count} frames × ${faces.length} triangles, mean ${mean.toFixed(2)} and peak ${worst} outside 0.3–3× rest area`,
    );
    assert.ok(worst < faces.length * 0.016, `Peak distortion on motion ${motion}: ${worst} triangles`);
    assert.ok(mean < faces.length * 0.007, `Mean distortion on motion ${motion}: ${mean} triangles`);
  }
});

// Integrate normal velocity over the actual moving triangles. The area
// vector varies quadratically. Its average is its midpoint plus one
// twelfth of the cross product of the two edge changes. This oracle uses
// neither the pressure weights nor the projection's boundary formula.
function sweptML(ath) {
  const pos = ath.mesh.geometry.attributes.position.array,
    orig = ath.base,
    list = ath.mesh.geometry.index.array,
    work = [0, 0];
  const active = new Set(ath.motion.vertices);
  const V = () => new Vector3(),
    ba = V(),
    bb = V(),
    bc = V(),
    da = V(),
    db = V(),
    dc = V(),
    sum = V(),
    slope = V(),
    u = V(),
    v = V();
  for (let i = 0; i < list.length; i += 3) {
    const a = 3 * list[i],
      b = 3 * list[i + 1],
      c = 3 * list[i + 2];
    if (!active.has(a) && !active.has(b) && !active.has(c)) continue;
    const side = orig[a] + orig[b] + orig[c] < 0 ? 1 : 0;
    ba.fromArray(orig, a);
    bb.fromArray(orig, b);
    bc.fromArray(orig, c);
    da.fromArray(pos, a).sub(ba);
    db.fromArray(pos, b).sub(bb);
    dc.fromArray(pos, c).sub(bc);
    sum.addVectors(da, db).add(dc);
    bb.sub(ba);
    bc.sub(ba);
    db.sub(da);
    dc.sub(da);
    u.copy(bb).addScaledVector(db, 0.5);
    v.copy(bc).addScaledVector(dc, 0.5);
    const diff = u.cross(v).dot(sum) + slope.crossVectors(db, dc).dot(sum) / 12;
    work[side] += (diff * 1e6) / 6;
  }
  return work;
}

for (const volume of [750, 984.55]) {
  test(
    "Satin at " + volume + " mL preserves swept volume and separates raw and refined motion",
    async (t) => {
      const { actor, engine, draw } = await rig(t, volume);
      const period = engine.wasm.clip_len(10);
      let max = 0;
      const frames = process.env.NATURUST_SWEEP
        ? null
        : new Set([0, 110, 235, 240, 490, 570, 920, 960, 1100, 1345, 1630]);
      for (let i = 0; i < period * 2; i++) {
        engine.advance(10, i);
        const n = i - period;
        if (n < 0 || (frames ? !frames.has(n) : n % 5)) continue;
        const raw = engine.moved.map((v) => v.slice()),
          panel = engine.panel.slice();
        draw(10, n);
        assert.deepEqual(engine.moved, raw);
        assert.deepEqual(engine.panel, panel);
        assert.ok(actor.body.work > 0);
        const tissue = difference(actor.body.control[0], raw[0]);
        const cloth = difference(actor.body.panel, panel);
        assert.ok(tissue > 1e-9 && tissue <= 0.002001);
        assert.ok(cloth > 1e-6 && cloth <= 3.001);
        max = Math.max(max, maxAbs(sweptML(actor)));
      }
      assert.ok(max < 0.001, "Residual swept volume in mL " + max);
      t.diagnostic("Largest change per side " + max.toPrecision(4) + " mL");
    },
  );
}

test("NeDO can be compared on a paused frame without changing the take or solver", async (t) => {
  const { engine, actor, settings, draw } = await rig(t);
  assert.ok(settings.nedo);
  assert.equal(labSettings({ search: "?nedo=0&map=1" }).nedo, false);
  assert.ok(labSettings({ search: "?map=1" }).motionMap);
  for (const motion of [10, 0]) {
    engine.wasm.reset();
    for (let n = 0; n < 116; n++) engine.advance(motion, n);
    const raw = engine.moved.map((v) => v.slice());
    draw(motion, 115);
    const pos = actor.mesh.geometry.attributes.position;
    const corrected = pos.array.slice();
    assert.ok(actor.body.work > 0);
    actor.surface(true, true);
    assert.equal(actor.uniforms.nrNet.value, 2);
    assert.equal(actor.garment.grid.value, 2);
    actor.surface(false);
    assert.equal(actor.uniforms.nrNet.value, 0);
    settings.nedo = false;
    draw(motion, 115);
    assert.equal(actor.body.work, 0);
    assert.ok(difference(corrected, pos.array) > 1e-6);
    assert.deepEqual(engine.moved, raw);
    settings.nedo = true;
    draw(motion, 115);
    assert.deepEqual(pos.array, corrected);
  }
});

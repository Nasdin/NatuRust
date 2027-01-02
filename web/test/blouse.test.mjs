// Exercise the fitted triangles and recorded control fields. A changing
// shader or a moving body alone must not count as simulated clothing.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Vector3 } from "three";
import { Athlete } from "../athlete.js";
import { garmentNormals } from "../normals.js";
import { Engine, points } from "../engine.js";
import { bake, header, measure, pose, studyLink, pulseStats } from "../../tools/blouse-study.mjs";
import { checkCloth } from "./cloth-contact.mjs";
import { dress, labSettings } from "../lab-settings.js";
import { Take } from "../take.js";
import { Timeline } from "../timeline.js";
import { Paths } from "../stage.js";
import { loadFigure } from "./figure.mjs";

const wasm = await WebAssembly.compile(
  await readFile(new URL("../../dist/naturust-simd.wasm", import.meta.url)),
);
const linked = () => labSettings({ search: "?outfit=blouse&motion=dance&light=window&view=split" });
const xyz = (mesh) => mesh.geometry.attributes.position.array.slice();
const maxChange = (a, b) => a.reduce((d, x, i) => Math.max(d, Math.abs(x - b[i])), 0);
const vertex = (mesh, i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
const surfaces = (a) => [
  a.garment.mesh,
  a.garment.sleeves.mesh,
  a.garment.corset.mesh,
  a.garment.corset.trim.mesh,
  a.garment.straps.mesh,
  a.skirt,
];

async function rig(t, s = linked()) {
  const engine = new Engine(new WebAssembly.Instance(wasm), wasm);
  engine.configure(s);
  const { scene, animations } = await loadFigure();
  const actor = new Athlete(scene, animations, engine.wasm);
  t.after(() => actor.dispose());
  actor.fit(engine.rest, s.volume);
  const paths = new Paths(engine.wasm);
  const timeline = new Timeline(engine);
  const draw = (step, settings = s, data = engine) => {
    actor.update(data.moved, settings, step.path, step.phase, data.gaps, data.panel, data.contact);
    actor.group.updateMatrixWorld(true);
  };
  const seek = (i) => {
    const p = timeline.seek(s, i, []);
    const step = paths.at(s.motion, p.step, p.time);
    draw(step);
    return step;
  };
  return { engine, actor, draw, seek, s };
}

test("the indexed normal pass matches Three.js on deformed clothing and reuses its buffers", async (t) => {
  const { actor, seek } = await rig(t);
  for (const frame of [0, 271]) {
    seek(frame);
    for (const mesh of surfaces(actor)) {
      const g = mesh.geometry.clone();
      g.computeVertexNormals();
      const expected = g.attributes.normal.array.slice();
      g.deleteAttribute("normal");
      garmentNormals(g);
      const buffer = g.attributes.normal.array;
      assert.deepEqual(buffer, expected);
      garmentNormals(g);
      assert.equal(g.attributes.normal.array, buffer);
      assert.deepEqual(buffer, expected);
      g.dispose();
    }
  }
});

test("with skin and pose held fixed the NeDO fields move the actual bodice and each sleeve", async (t) => {
  const { engine, actor, seek, s } = await rig(t);
  assert.equal(s.outfit, "blouse");
  assert.equal(s.slack, 0.88);
  seek(307);
  const { garment: g, body } = actor;
  const raw = engine.panel.slice();
  const refined = body.panel.slice();
  const field = body.sleeves(g.sleeves, s).slice();
  const control = body.sleeves(g.sleeves, { ...s, nedo: false }).slice();
  const pose = xyz(actor.mesh);
  const cloth = (panel, sleeves) => {
    g.update(actor.tint, engine.gaps, panel, s.slack, actor.chest, actor.armSurface, null, sleeves);
    return surfaces(actor).map(xyz);
  };
  const [shirt, puffs, waist] = cloth(refined, field);
  const [other, plain, fixed] = cloth(raw, control);
  assert.deepEqual(xyz(actor.mesh), pose);
  assert.deepEqual(engine.panel, raw);
  const torso = 1000 * maxChange(shirt, other);
  assert.ok(torso > 0.004, torso);
  // Each closed ring grid ends before the underarm inserts.
  const n = 3 * 97 * 33;
  const differences = [0, 1].map(
    (i) => 1000 * maxChange(puffs.subarray(i * n, (i + 1) * n), plain.subarray(i * n, (i + 1) * n)),
  );
  assert.ok(
    differences.every((d) => d > 0.01),
    differences.join(),
  );
  assert.ok(maxChange(waist, fixed) < 1e-6, "the stays must not inherit panel slip");
  assert.deepEqual(cloth(refined, field)[0], shirt);
  t.diagnostic(
    "Peak vertex component change in mm (bodice, sleeves) " +
      [torso, ...differences].map((v) => v.toFixed(3)).join(", "),
  );
});

test("the sleeve opening stays sewn to the blouse during extreme arm poses and fit changes", async (t) => {
  const { engine, actor, draw, s } = await rig(t);
  const paths = new Paths(engine.wasm);
  let worst = 0;
  for (const [volume, arms, motion, index] of [
    [100, 6, 3, 0],
    [984.55, 145, 3, 0],
    [750, 24, 10, 277],
    [750, 24, 9, 123],
    [750, 24, 2, 468],
    [750, 24, 12, 565],
  ]) {
    Object.assign(s, { volume, arms, motion });
    engine.configure(s);
    actor.fit(engine.rest, volume);
    for (let i = 0; i <= index; i++) engine.advance(motion, i);
    draw(paths.at(motion, index + 1));
    if (arms === 145) checkCloth(actor, index);
    const { mesh, sleeves } = actor.garment;
    for (const patch of surfaces(actor)) {
      const { position, normal } = patch.geometry.attributes;
      assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
    }
    for (const { arm, body, other, start, span } of sleeves.connections) {
      const a = vertex(sleeves.mesh, start),
        b = vertex(sleeves.mesh, start + span);
      const edge = vertex(mesh, body).lerp(vertex(mesh, other), 0.5);
      worst = Math.max(worst, a.distanceTo(edge), b.distanceTo(vertex(sleeves.mesh, arm)));
    }
    for (let i = 0; i < 33; i++)
      assert.ok(vertex(mesh, i).distanceTo(vertex(mesh, 148 * 33 + i)) < 0.001);
    actor.surface(true);
    assert.equal(actor.garment.grid.value, 1);
    assert.equal(actor.garment.corset.trim.mesh.visible, false);
    actor.surface(false);
    assert.equal(actor.garment.corset.trim.mesh.visible, true);
  }
  assert.ok(worst < 0.001, "unstitched edge by " + worst + " mm");
});

test("a paused pose, a seek and an isolated replay preserve the same layered garment", async (t) => {
  const { engine, actor, draw, s, seek } = await rig(t);
  const take = new Take(0, s);
  const pose = seek(201);
  const viewer = { engine, scale: 1, pitch: 0, yaw: 0, zoom: 1, panX: 0, panY: 0, pose };
  take.capture(0, s, viewer);
  const expected = surfaces(actor).map(xyz);
  assert.ok(actor.body.sleeveWork > 0);
  draw(pose);
  assert.deepEqual(surfaces(actor).map(xyz), expected);
  seek(244);
  seek(201);
  assert.deepEqual(surfaces(actor).map(xyz), expected);
  engine.wasm.impulse(0);
  for (let k = 0; k < 32; k++) engine.hold(1 / 120);
  take.capture(333, s, viewer);
  const swing = take.at(0.333).contact.swing;
  assert.ok(swing.some((v) => Math.abs(v) > 1e-4));
  assert.deepEqual(
    take.at(0.1665).contact.swing,
    swing.map((v) => v * 0.5),
  );
  draw(pose);
  const moved = surfaces(actor).map(xyz);
  assert.ok(maxChange(expected[1], moved[1]) > 0.0001);
  const prev = actor.garment;
  dress(s, "form");
  draw(pose);
  assert.equal(prev.mesh.visible, false);
  assert.equal(actor.skirt.visible, false);
  dress(s, "dress");
  draw(pose);
  assert.equal(prev.sleeves.mesh.parent, null);
  assert.equal(prev.corset.trim.mesh.parent, null);
  take.capture(467, s, viewer);
  assert.equal(take.at(0.4).settings.outfit, "blouse");
  const replay = await rig(t);
  for (const [time, reference] of [
    [0, expected],
    [0.333, moved],
  ]) {
    const sample = take.at(time);
    replay.draw(sample.step, sample.settings, sample);
    assert.deepEqual(surfaces(replay.actor).map(xyz), reference);
  }
});

test("the knits span a hollow in the same pose and keep the fitted band", async (t) => {
  const { actor, seek, draw, s } = await rig(t, labSettings({ search: "?motion=rest&outfit=top" }));
  for (const style of ["top", "sports"]) {
    dress(s, style);
    const frame = seek(0);
    const { garment, mesh } = actor;
    const skin = xyz(mesh);
    const knit = xyz(garment.mesh);
    const jersey = garment.jersey;
    const { stride, columns } = jersey;
    // Same pose and panel, first without the thread projection.
    jersey.project = () => {};
    draw(frame);
    const fitted = xyz(garment.mesh);
    delete jersey.project;
    draw(frame);
    assert.deepEqual(xyz(mesh), skin);
    assert.deepEqual(xyz(garment.mesh), knit);
    const gap = (i, j) => 1000 * (knit[3 * (stride * i + j) + 2] - fitted[3 * (stride * i + j) + 2]);
    const center = (columns - 1) / 2;
    const lift = Math.max(...Array.from({ length: stride }, (_, j) => gap(center, j)));
    assert.ok(lift > 2, style + " bridge in mm " + lift);
    for (let i = 0; i < columns; i++) {
      assert.ok(Math.abs(gap(i, 0)) < 0.05, "moved neckline");
      assert.ok(Math.abs(gap(i, stride - 1)) < 0.05, "moved hem");
    }
    t.diagnostic(style + " centre lift in mm " + lift.toFixed(2));
  }
});

const range = (values) => Math.max(...values) - Math.min(...values);

test("the pulse report recovers a delayed harmonic, rejects partial cycles and ignores offsets", () => {
  const rows = Array.from({ length: 36 }, (_, i) => {
    const phase = (i * Math.PI) / 6;
    return [i, i / 24, 26 * Math.sin(phase), 123 + 7 * Math.sin(phase - Math.PI / 2), 18];
  });
  const stats = pulseStats(rows, 3);
  assert.equal(stats.range, 14);
  assert.ok(Math.abs(stats.lagMs - 125) < 1e-8);
  assert.deepEqual(pulseStats(rows, 4), { range: 0, lagMs: null });
  assert.throws(() => pulseStats(rows.slice(1), 3), /complete cycles/);
});

test("Pulse is a pure 2 Hz input and retains the open-loop N3 calibration", () => {
  const engine = new Engine(new WebAssembly.Instance(wasm), wasm);
  const settings = labSettings(new URL(studyLink, "https://example.org/"));
  const { motion } = settings;
  engine.configure({ ...settings, feedback: false });
  const api = engine.wasm,
    n3 = points.indexOf("N3") * 3 + 1;
  assert.equal(api.interval(motion), 1 / 120);
  assert.equal(api.clip_len(motion), 60);
  assert.equal(api.warmup(motion), 1080);
  const samples = [];
  for (let i = 0; i < 1140; ++i) {
    const drive = Array.from({ length: 10 }, (_, k) => api.channel(motion, i % 60, k));
    const y = 0.026 * Math.sin((i * Math.PI) / 30);
    assert.ok(Math.abs(drive[1] - (-9.80665 + (4 * Math.PI) ** 2 * y)) < 1e-10);
    assert.ok(drive.every((v, axis) => axis === 1 || v === 0));
    assert.equal(api.step(1 / 120, ...drive), 1);
    if (i >= 1080 && i % 5 === 0) samples.push(1000 * engine.moved[0][n3]);
  }
  assert.ok(Math.abs(range(samples) - 39.93701807) < 1e-5, String(range(samples)));
});

test("skin and layered garment match the measured turntable, with no triangle crossings in one cycle", async (t) => {
  const { engine, actor } = await rig(t, labSettings(new URL(studyLink, "https://example.org/")));
  const { frames, settings, rest } = bake(engine);
  actor.fit(rest, settings.volume);
  const [first, ...rows] = (
    await readFile(new URL("../../assets/demos/layered-cloth.csv", import.meta.url), "utf8")
  )
    .trim()
    .split("\n");
  assert.equal(first, header);
  assert.equal(rows.length, 360);
  assert.equal(frames.length, 360);
  const samples = [];
  for (let i = 0; i < (process.env.NATURUST_SWEEP ? frames.length : 12); ++i) {
    pose(actor, settings, frames[i]);
    checkCloth(actor, i);
    const row = measure(actor, settings, frames[i], i);
    const ref = rows[i].split(",").map(Number);
    assert.equal(row.length, ref.length);
    assert.ok(maxChange(row, ref) < 0.001, "measurement drift at frame " + i);
    samples.push(row);
  }
  const travel = (id) => range(samples.map((r) => r[id]));
  assert.ok(travel(5) > 30 && travel(5) < travel(3));
  assert.ok(travel(7) < 0.2 * travel(5));
  assert.ok(travel(8) > 2 && travel(9) > 2);
  const last = frames[samples.length - 1];
  assert.equal(measure(actor, { ...settings, nedo: false }, last, 0)[3], 1000 * last.moved[0][43]);
});

test("the drape slider can stay fixed as a new pattern is fitted and reset", () => {
  const engine = new Engine(new WebAssembly.Instance(wasm), wasm);
  const s = linked();
  engine.configure(s);
  const record = (outfit) => {
    engine.setGarment({ ...s, outfit });
    engine.wasm.reset();
    for (let i = 0; i <= 307; i++) engine.advance(s.motion, i);
    return engine.panel.slice();
  };
  const blouse = record("blouse"),
    slip = record("dress");
  assert.ok(maxChange(blouse, slip) > 0.001);
  assert.deepEqual(blouse, record("blouse"));
});

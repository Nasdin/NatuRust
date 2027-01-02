import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Vector3 } from "three";
import { initialShot, labSettings, selectMotion, motionNames } from "../lab-settings.js";
import { Athlete } from "../athlete.js";
import { Engine, defaultFit } from "../engine.js";
import { loadFigure } from "./figure.mjs";
import { Paths } from "../stage.js";
import { advanceDisplay, Take, takeFps } from "../take.js";
import { Timeline } from "../timeline.js";

const read = (name) => readFile(new URL("../../dist/" + name, import.meta.url));
const module = await WebAssembly.compile(await read("naturust.wasm"));
const defaults = {
  motion: 6,
  ...defaultFit,
  slack: 1,
  outfit: "dress",
  frame: "beauty",
  speed: 1,
  follow: true,
  fabric: "#95afcd",
  arms: 24,
  turn: 0,
  lean: 0,
  tilt: 0,
  weightless: false,
};
function lab(changes = {}) {
  const engine = new Engine(new WebAssembly.Instance(module), module);
  engine.configure({ ...defaults, ...changes });
  return engine;
}
function run(engine, n, motion = 3) {
  for (let i = 0; i < n; i++) engine.advance(motion, i);
}
const tip = (side) => side[14 * 3 + 2] * 1000;

test("Satin and its dress are selected on arrival and reset, with deep links kept intact", async () => {
  const html = (await read("index.html")).toString();
  assert.match(html, /data-motion="10" aria-pressed="true"/);
  assert.match(html, /value="dress" selected>Satin dress/);
  for (const compact of [true, false]) {
    const initial = labSettings({}, compact);
    assert.equal(initial.motion, 10);
    assert.equal(initial.volume, 750);
    assert.equal(initial.outfit, "dress");
    assert.equal(initial.condition, "none");
    assert.equal(initial.softness, 1.5);
    assert.ok(initial.nedo);
    assert.equal(initial.motionMap, false);
    assert.equal(initial.mode, compact ? "solid" : "split");
    const other = labSettings({ hash: "#film", search: "?motion=run&outfit=tape" }, compact);
    assert.deepEqual(other, initial);
    const link = labSettings({ hash: "#lab", search: "?motion=run&outfit=dress" }, compact);
    assert.equal(link.motion, 0);
    assert.equal(link.outfit, "dress");
    assert.equal(labSettings({ search: "?motion=run" }, compact).outfit, "dress");
    assert.equal(labSettings({ search: "?outfit=form&motion=rest" }, compact).outfit, "form");
    assert.deepEqual(labSettings({}, compact), initial);
  }
});

test("switching actions preserves the chosen character, material and manual framing", () => {
  const state = labSettings({ search: "?outfit=top&frame=portrait&volume=400&support=bra" });
  Object.assign(state, { softness: 1.23, damping: 0.85, slack: 0.31 });
  const before = { ...state };
  for (const motion of [6, 4, 1, 2, 7, 0, 8, 9, 3, 5, 10]) {
    selectMotion(state, motion);
    assert.deepEqual(state, { ...before, motion });
  }
  const table = labSettings({ search: "?frame=table" });
  selectMotion(table, 6);
  assert.equal(table.frame, "table");
  selectMotion(table, 8);
  assert.equal(table.frame, "full");
  selectMotion(table, 6);
  assert.equal(table.frame, "beauty");
});

test("Dance keeps the Satin fit and makes room for the hands on desktop and mobile", () => {
  for (const compact of [true, false]) {
    const start = labSettings({}, compact);
    const linked = labSettings({ hash: "#lab", search: "?motion=dance" }, compact);
    assert.equal(linked.volume, 750);
    assert.deepEqual(linked, { ...start, motion: 2, frame: "portrait" });
    selectMotion(start, 2);
    assert.deepEqual(start, linked);
    selectMotion(start, 10);
    assert.deepEqual(start, labSettings({}, compact));
  }
});

test("a linked shot opens at the chosen orbit and only uses available swatches", () => {
  const palette = [{ title: "Ruby", dataset: { fabric: "#962348" } }];
  const search = "?orbit=-90&fabric=ruby";
  assert.deepEqual(initialShot({ search, hash: "#lab" }, palette), {
    yaw: -Math.PI / 2,
    fabric: "#962348",
  });
  const front = { yaw: 0, fabric: undefined };
  assert.deepEqual(initialShot({ search, hash: "#film" }, palette), front);
  for (const angle of ["-181", "360", "NaN", "Infinity", "90rad"]) {
    assert.deepEqual(initialShot({ search: `?orbit=${angle}&fabric=fff` }, palette), front);
  }
});

test("point and drape views follow WASM memory growth without moving the rig", () => {
  const engine = lab();
  run(engine, 35, 0);
  const frame = engine.moved.map((v) => v.slice());
  const gaps = engine.gaps.slice();
  const rest = engine.rest.map((v) => v.slice());
  engine.wasm.memory.grow(1);
  assert.deepEqual(engine.moved, frame);
  assert.deepEqual(engine.gaps, gaps);
  assert.deepEqual(engine.rest, rest);
  run(engine, 70, 0);
  assert.notDeepEqual(engine.moved, frame);
});

test("the initial lab fit carries into local recordings", async () => {
  assert.deepEqual(defaultFit, { volume: 750, condition: "none", softness: 1.5, damping: 1 });
  const html = (await read("index.html")).toString();
  assert.match(html, /id="volume"[^>]*max="9"[^>]*value="7"/);
  assert.match(html, /id="volumeOut" for="volume">750 mL/);
  assert.match(html, /id="softness"[^>]*value="1\.5"/);
  const active = Array.from(
    html.matchAll(/data-condition="([^"]+)"[^>]*aria-pressed="true"/g),
    ([, v]) => v,
  );
  assert.deepEqual(active, ["none"]);
  const take = new Take(0, labSettings());
  for (const [key, value] of Object.entries(defaultFit)) assert.equal(take.initial[key], value);
  assert.equal(take.initial.lightRig, "sunset");
  assert.equal(take.initial.outfit, "dress");
});

test("a pointer tap between frames has a local effect and releases cleanly", () => {
  const e = lab(),
    w = e.wasm;
  assert.equal(w.grip(0, 19, 0, 0, 0), 0);
  assert.equal(w.grip(0, 14, NaN, 0, 0), 0);
  assert.equal(w.release_control(3), 0);
  assert.equal(w.move_body(Infinity, 0, 0), 0);
  assert.equal(w.interacting(), 0);
  assert.equal(w.grip(0, 14, 0, 0, -24), 1);
  assert.equal(w.release_control(0), 1);
  run(e, 8);
  assert.ok(tip(e.moved[0]) < -10);
  assert.ok(Math.abs(tip(e.moved[1])) < 1e-7);
  run(e, 420);
  assert.equal(w.interacting(), 0);
  assert.ok(e.moved.every((side) => side.every((d) => Math.abs(d) < 1e-7)));
});

test("two hands hold and release independently, with a bounded compression for each fit", () => {
  let previous = Infinity;
  for (const condition of ["none", "bikini", "bra", "sports"]) {
    const e = lab({ condition }),
      w = e.wasm;
    for (const i of [0, 1]) assert.equal(w.grip(i, 14, 0, 0, -1000), 1);
    run(e, 150);
    const depth = -tip(e.moved[0]);
    assert.ok(depth > 30 && depth < 42.001 && depth < previous);
    assert.ok(Math.abs(depth + tip(e.moved[1])) < 1e-7);
    previous = depth;
    w.release_control(0);
    run(e, 160);
    assert.ok(Math.abs(tip(e.moved[0])) < 0.05);
    assert.ok(Math.abs(depth + tip(e.moved[1])) < 1e-7);
    w.reset();
    run(e, 1);
    assert.equal(w.interacting(), 0);
    assert.ok(e.moved.every((side) => side.every((d) => Math.abs(d) < 1e-7)));
  }
});

test("pose rotates gravity, drape reacts, and a weightless pose is orientation-independent", () => {
  const a = lab(),
    b = lab({ lean: 70 }),
    c = lab({ lean: 70, slack: 0 });
  for (const e of [a, b, c]) run(e, 360);
  assert.ok(b.gaps[37] > a.gaps[37] + 10);
  assert.ok(c.gaps[37] < b.gaps[37]);
  assert.notEqual(tip(a.moved[0]), tip(b.moved[0]));
  const d = lab({ weightless: true }),
    e = lab({ weightless: true, lean: 90, tilt: -80 });
  for (const l of [d, e]) run(l, 90);
  assert.deepEqual(d.moved, e.moved);
  assert.equal(d.wasm.body_pose(3, 0), 0);
  assert.equal(d.wasm.drape(-1), 0);
  assert.equal(d.wasm.weightless(2), 0);
});

test("forward and reverse scrubs preserve exact tissue, arm, cloth and plot state after gestures and refits", () => {
  const e = lab(),
    w = e.wasm,
    timeline = new Timeline(e);
  const history = [];
  const settings = { ...defaults, motion: 10 };
  assert.equal(w.restore_checkpoint(0), 0);
  assert.equal(w.save_checkpoint(64), 0);
  assert.equal(w.save_checkpoint(2), 0);
  assert.throws(() => timeline.seek(settings, w.clip_len(10), history), /frame/);
  const snapshot = (engine) => ({
    moved: engine.moved.map((x) => x.slice()),
    panel: engine.panel.slice(),
    gaps: engine.gaps.slice(),
    contact: engine.contact,
  });
  for (const motion of [10, 0, 2, 6, 3]) {
    settings.motion = motion;
    const count = w.clip_len(motion),
      dt = w.interval(motion);
    const check = [count - 1, Math.floor(count * 0.445), 0, Math.floor(count * 0.8)];
    const straight = lab(settings),
      expected = new Map(),
      pre = w.warmup(motion);
    for (let i = 0; i < pre + count; i++) {
      straight.advance(motion, i);
      if (check.includes(i - pre)) expected.set(i - pre, snapshot(straight));
    }
    for (const target of check) {
      const pose = timeline.seek(settings, target, history);
      assert.deepEqual(pose, { step: pre + target + 1, time: target * dt });
      assert.deepEqual(snapshot(e), expected.get(target));
      assert.deepEqual(history.at(-1).xyz, e.moved);
      assert.ok(Math.abs(history[0].t - (pose.time - 3)) < dt + 1e-8);
      assert.ok(timeline.rows.length <= 64);
      assert.equal(w.impulse(0), 1);
      run(e, 12, motion);
    }
    e.configure(settings);
    assert.equal(w.restore_checkpoint(0), 0);
    timeline.seek(settings, 0, history);
    assert.deepEqual(snapshot(e), expected.get(0));
  }
  settings.motion = 10;
  timeline.seek(settings, 397, history);
  const first = snapshot(e);
  settings.softness = 1.18;
  settings.slack = 0.13;
  e.tune(settings);
  e.setDrape(settings.slack);
  timeline.seek(settings, 397, history);
  assert.notDeepEqual(first.panel, e.panel);
  const second = lab(settings);
  run(second, w.warmup(10) + 398, 10);
  assert.deepEqual(snapshot(e), snapshot(second));
  const oldAdvance = e.advance.bind(e);
  let steps = 0;
  e.advance = (...args) => {
    steps++;
    oldAdvance(...args);
  };
  timeline.seek({ ...settings, metric: "area", speed: 0.25 }, 380, history);
  assert.ok(steps < 27);
});

test("changing arm spread wakes the held contact rig without advancing the clip", () => {
  const e = lab(),
    w = e.wasm;
  const paths = new Paths(w);
  run(e, 35, 0);
  assert.equal(w.interacting(), 0);
  e.armPose({ arms: 11, follow: false });
  assert.equal(w.interacting(), 1);
  const dt = w.interval(3);
  for (let i = 0; i < 420; i++) e.hold(dt);
  assert.equal(w.interacting(), 0);
  e.armPose({ arms: 24, follow: true });
  assert.equal(w.interacting(), 1);
  const path = paths.at(0, 35).path;
  e.hold(dt, path);
  assert.ok(e.moved.every((side) => side.every(Number.isFinite)));
  assert.equal(w.arm_pose(146, true), 0);
});

test("expression cues keep live, paused and recorded timing independent of the warmup and gait loop", () => {
  const engine = lab(),
    w = engine.wasm,
    paths = new Paths(w);
  for (let motion = 0; motion < motionNames.length; motion++) {
    const dt = w.interval(motion);
    const i = Math.round(1.27 / dt);
    const live = paths.at(motion, w.warmup(motion) + i + 1, i * dt);
    const guide = paths.at(motion, i + 1);
    assert.deepEqual(live, guide);
    assert.deepEqual(live, paths.at(motion, w.warmup(motion) + i + 1, i * dt));
    if (motion === 10) assert.equal(guide.path.eyelid, w.sweep_pose(i, 9));
    else if (motion === 3) assert.equal(guide.path.eyelid, 0);
    else assert.ok(guide.path.eyelid > 0.99);
  }
  const settings = { ...defaults, motion: 0 };
  const take = new Take(0, settings);
  const viewer = { engine, scale: 1, yaw: 0, pitch: 0, panX: 0, panY: 0, zoom: 1 };
  viewer.pose = paths.at(0, 211, 1.245);
  take.capture(0, settings, viewer);
  const start = viewer.pose.path.eyelid;
  viewer.pose = paths.at(0, 217, 1.281);
  take.capture(36, settings, viewer);
  const end = viewer.pose.path.eyelid;
  assert.notEqual(start, end);
  assert.equal(take.at(0.018).step.path.eyelid, (start + end) * 0.5);
  assert.ok(paths.at(0, 211 + w.clip_len(0), 1.245 + 2 / 3).path.eyelid < 0.1);
});

test("body gestures excite the fitted readouts while squeeze displaces both sides locally", () => {
  const e = lab(),
    w = e.wasm;
  assert.equal(w.impulse(2), 0);
  w.impulse(0);
  run(e, 46);
  assert.ok(Math.abs(w.body_offset(0)) > 0.1);
  assert.ok(Math.abs(tip(e.moved[0])) > 0.01);
  w.reset();
  w.impulse(1);
  run(e, 20);
  assert.ok(e.moved[0][42] < -0.01 && e.moved[1][42] > 0.01);
  assert.equal(w.body_offset(0), 0);
  w.reset();
  w.move_body(500, -100, 0);
  run(e, 80);
  assert.ok(Math.abs(w.body_offset(0) - 100) < 0.01);
  w.release_control(2);
  run(e, 400);
  assert.equal(w.body_offset(0), 0);
});

test("a stalled display preserves every stride in a five-second 24 fps take", () => {
  const motion = 0;
  const settings = { ...defaults, motion };
  const engine = lab(settings),
    paths = new Paths(engine.wasm);
  const viewer = { engine, scale: 1, zoom: 1, yaw: 0, pitch: 0, panX: 0, panY: 0 };
  const dt = engine.wasm.interval(motion);
  const period = engine.wasm.clip_len(motion) * dt;
  let step = 0,
    elapsed = 0,
    previous = 0;
  const take = new Take(0, settings);
  function advance(delta) {
    elapsed += delta;
    while (step * dt <= elapsed + 1e-9) engine.advance(motion, step++);
  }
  function sample(time) {
    const pose = paths.at(motion, step, elapsed);
    take.capture(time, settings, viewer, pose);
  }
  advance(0);
  sample(0);
  // Only five visible redraws. Several complete strides occur between them.
  for (const time of [16, 510, 2250, 3421, 5000]) {
    advanceDisplay(previous, time, advance, sample);
    sample(time);
    previous = time;
  }
  assert.ok(Math.abs(elapsed - 5) < 1e-9);
  for (let i = 0; i < 5 * takeFps; i++) {
    const time = i / takeFps;
    const actual = take.at(time).step.phase;
    const expected = (time / period) % 1;
    const error = Math.abs(actual - expected);
    assert.ok(Math.min(error, 1 - error) <= dt / period + 1e-9, "stride phase at frame " + i);
  }
  // Ordinary playback remains bounded after a long wait.
  advanceDisplay(0, 5000, (delta) => assert.equal(delta, 0.25));
});

test("recorded takes snapshot the live WASM arrays, camera and wrists, even across a cycle boundary", () => {
  const e = lab(),
    paths = new Paths(e.wasm);
  const settings = { ...defaults };
  const viewer = { engine: e, scale: 2, yaw: 0, pitch: 0, panX: 10, panY: -20, zoom: 1 };
  const take = new Take(100, settings);
  assert.throws(() => take.at(0), /no frames/);
  viewer.pose = paths.at(6, e.wasm.clip_len(6));
  e.advance(6, 599);
  const before = e.moved[0].slice();
  assert.equal(take.capture(100, settings, viewer), 5);
  assert.equal(take.frames[0].view.panX, 5);
  viewer.pose = paths.at(6, 1);
  viewer.panX = 50;
  e.wasm.impulse(1);
  run(e, 8);
  take.capture(200, settings, viewer);
  const mid = take.at(0.05);
  assert.equal(mid.view.panX, 15);
  assert.ok(mid.step.phase > 0.999 && mid.step.phase < 1);
  assert.deepEqual(take.at(0).moved[0], before);
  assert.ok(Math.abs(2 * mid.moved[0][44] - before[44] - e.moved[0][44]) < 1e-8);
  assert.equal(mid.step.path.hands.length, 2);
  assert.ok(mid.step.path.hands.flat().every(Number.isFinite));
  settings.motion = 8;
  settings.volume = 100;
  viewer.pose = paths.at(8, 1);
  assert.equal(take.capture(5150, settings, viewer), 0);
  assert.equal(take.at(2).settings.motion, 6);
  assert.equal(take.at(6).settings.motion, 8);
  assert.equal(take.initial.volume, 750);
});

test("a recorded Dance wraps without reversing the turn and cuts cleanly on a seek", () => {
  const settings = labSettings({ search: "?motion=dance" });
  const engine = lab(settings),
    paths = new Paths(engine.wasm);
  const viewer = { engine, scale: 1, yaw: 0, pitch: 0, panX: 0, panY: 0, zoom: 1 };
  const take = new Take(0, settings);
  const n = engine.wasm.clip_len(2);
  for (const [time, step, segment] of [
    [0, n, 0],
    [25, n + 2, 0],
    [50, 961, 1],
    [75, 841, 2],
  ]) {
    take.capture(time, settings, viewer, { ...paths.at(2, step), segment });
  }
  const mid = take.at(0.0125).step;
  const first = paths.at(2, 1).path;
  for (const key of ["yaw", "spin", "headYaw"])
    assert.ok(Math.abs(mid.path[key] + 2 * Math.PI - first[key]) < 0.001);
  assert.ok(Math.min(mid.phase, 1 - mid.phase) < 1e-9);
  assert.equal(take.at(0.0625).step.phase, 960 / n);
  assert.equal(take.at(0.075).step.phase, 840 / n);
});

test("the packaged avatar and fitted cloth move together without changing the input geometry", async () => {
  const { scene, animations } = await loadFigure();
  const a = new Athlete(scene, animations),
    e = lab(),
    paths = new Paths(e.wasm);
  const { path, phase } = paths.at(6, 101);
  a.fit(e.rest, defaults.volume);
  a.update(e.moved, defaults, path, phase, e.gaps);
  const geometry = a.garment.mesh.geometry;
  assert.equal(geometry.attributes.position.count, 149 * 33);
  const before = geometry.attributes.position.array.slice();
  const weights = geometry.attributes.skinWeight;
  for (let i = 0; i < weights.count; i++) {
    const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-5);
  }
  e.wasm.grip(0, 14, 15, 10, -30);
  run(e, 20);
  a.update(e.moved, defaults, path, phase, e.gaps);
  const after = geometry.attributes.position.array;
  assert.ok(after.every(Number.isFinite));
  assert.ok(after.some((v, i) => Math.abs(v - before[i]) > 0.005));
  const neutral = a.original.slice();
  for (const [outfit, volume] of [
    ["sports", 984.55],
    ["top", 100],
    ["form", 400],
    ["tape", 400],
    ["dress", 534.21],
    ["blouse", 750],
  ]) {
    e.configure({ ...defaults, volume });
    a.fit(e.rest, volume);
    a.update(e.moved, { ...defaults, outfit }, path, phase, e.gaps);
    assert.equal(a.skirt.visible, outfit === "dress" || outfit === "blouse");
    assert.ok(a.mesh.geometry.attributes.position.array.every(Number.isFinite));
    if (["tape", "form"].includes(outfit)) assert.ok(!a.garment?.mesh.visible);
    else assert.ok(a.garment.mesh.geometry.attributes.position.array.every(Number.isFinite));
  }
  assert.deepEqual(neutral, a.original);
  a.dispose();
});

test("all outfits keep the face, lashes, shadow pass and camera on the solid side", async (t) => {
  const { scene, animations } = await loadFigure();
  const a = new Athlete(scene, animations);
  t.after(() => a.dispose());
  const e = lab();
  const { path, phase } = new Paths(e.wasm).at(10, 200);
  const camera = {},
    renderer = { render: t.mock.fn() };
  const optics = t.mock.method(a.optics, "render", () => {});
  const sky = t.mock.method(a.sky, "update", () => {});
  const lashes = t.mock.method(a.fringe, "update");
  a.fit(e.rest, defaults.volume);
  const material = a.mesh.material;
  let count = 0;
  for (const outfit of ["dress", "sports", "tape", "bra", "form", "top", "bikini", "blouse"]) {
    const s = { ...labSettings(), outfit, scatter: 1.19, detail: 0.74 };
    a.update(e.moved, s, path, phase, e.gaps);
    assert.equal(lashes.mock.callCount(), ++count);
    assert.equal(a.mesh.material, material);
    assert.equal(a.uniforms.nrScatter.value, 1.19);
    assert.equal(a.uniforms.nrDetail.value, 0.74);
    a.surface(true);
    assert.equal(a.fringe.visible, false);
    a.render(renderer, scene, camera, s);
    assert.equal(renderer.render.mock.callCount(), count);
    a.surface(false);
    assert.equal(a.fringe.visible, true);
    a.render(renderer, scene, camera, s);
    assert.equal(sky.mock.callCount(), count);
    assert.equal(optics.mock.callCount(), count);
    assert.equal(optics.mock.calls.at(-1).arguments.at(-1), s);
  }
});

test("tape keeps its swatch through split rendering and outfit changes", async () => {
  const { scene, animations } = await loadFigure();
  const a = new Athlete(scene, animations);
  const e = lab();
  const { path, phase } = new Paths(e.wasm).at(6, 101);
  a.fit(e.rest, defaults.volume);
  for (const fabric of ["#95afcd", "#962348", "#287d82", "#2a3145", "#d7c9ae"]) {
    for (const outfit of ["sports", "tape"]) {
      a.update(e.moved, { ...defaults, outfit, fabric }, path, phase, e.gaps);
      for (const mesh of [true, false]) {
        a.surface(mesh);
        assert.equal(a.uniforms.nrNet.value, Number(mesh));
        assert.equal(a.uniforms.nrForm.value, outfit === "tape" ? 2 : 0);
        assert.equal("#" + a.uniforms.nrFabric.value.getHexString(), fabric);
      }
    }
  }
  a.dispose();
});

test("push-up palms and toes stay planted, jump clears the deck, and running is repeatable", async () => {
  const { scene, animations } = await loadFigure();
  const a = new Athlete(scene, animations),
    paths = new Paths(lab().wasm);
  const skeleton = a.mesh.skeleton;
  const { position, skinIndex, skinWeight } = a.mesh.geometry.attributes;
  const groups = new Map(["LeftHand", "RightHand", "LeftToeBase", "RightToeBase"].map((k) => [k, []]));
  for (let i = 0; i < position.count; i++) {
    let j = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, j)) j = k;
    groups.get(skeleton.bones[skinIndex.getComponent(i, j)].name)?.push(i);
  }
  function place(motion, index) {
    const { path, phase } = paths.at(motion, index + 1);
    a.group.rotation.set(path.pitch, path.yaw, path.roll, "YXZ");
    a.group.position.set(path.x, path.y, path.z);
    a.exercise.apply(motion, phase, path);
    a.group.updateMatrixWorld(true);
    return path;
  }
  function clearance(points) {
    let y = Infinity;
    for (const i of points) {
      const p = a.mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i));
      y = Math.min(y, p.applyMatrix4(a.mesh.matrixWorld).y);
    }
    return y + 1193;
  }
  for (const i of [0, 55, 100, 150]) {
    place(9, i);
    for (const [name, group] of groups) assert.ok(Math.abs(clearance(group)) < 2, name + " " + i);
  }
  const { tableY } = await import("../table.js");
  for (const i of [0, 140, 245, 280, 355, 480, 599]) {
    place(6, i);
    assert.ok(Math.abs(clearance(groups.get("LeftHand")) - 1193 - tableY) < 1.5);
    assert.ok(Math.abs(clearance(groups.get("RightHand")) - 1193 - tableY - 12) < 1.5);
  }
  for (const i of [0, 80, 120]) {
    const path = place(8, i);
    for (const side of ["Right", "Left"])
      assert.ok(Math.abs(clearance(groups.get(side + "ToeBase")) - path.lift) < 2);
  }
  for (const m of [0, 7]) {
    const foot = () => skeleton.getBoneByName("LeftFoot").getWorldPosition(new Vector3());
    place(m, 0);
    const start = foot();
    place(m, 24);
    assert.ok(start.distanceTo(foot()) > 50);
    place(m, 0);
    assert.ok(start.distanceTo(foot()) < 1e-4);
  }
  a.dispose();
});

test("a paused reach retains gravity in the visible pose during a gesture", () => {
  const a = lab({ lean: 8, tilt: 2 }),
    b = lab({ lean: 50, tilt: -4 });
  const pose = { pitch: (42 * Math.PI) / 180, roll: (-6 * Math.PI) / 180 };
  for (const e of [a, b]) e.wasm.impulse(0);
  for (let i = 0; i < 240; i++) {
    a.hold(1 / 120, pose);
    b.advance(3, i);
  }
  for (const side of [0, 1])
    for (let i = 0; i < 57; i++) {
      assert.ok(Math.abs(a.moved[side][i] - b.moved[side][i]) < 1e-10);
    }
  assert.ok(Math.abs(a.gaps[37] - b.gaps[37]) < 1e-8);
  assert.equal(a.wasm.hold(0.01, Infinity, 0, 0), 0);
});

test("the moving contact plane survives a recording, a deep grip and release", async () => {
  const { scene, animations } = await loadFigure();
  const actor = new Athlete(scene, animations);
  for (const volume of [400, 750, 984.55]) {
    const settings = { ...defaults, volume, motion: 10 };
    const e = lab(settings),
      control = lab(settings),
      w = e.wasm;
    actor.attachSolver(w);
    actor.fit(e.rest, volume);
    const viewer = { engine: e, scale: 1, panX: 0, panY: 0, yaw: 0, pitch: 0, zoom: 1 };
    const steps = w.clip_len(10) + 241;
    const poses = new Paths(w);
    run(e, steps, 10);
    run(control, steps, 10);
    viewer.pose = poses.at(10, steps);
    const { path, phase } = viewer.pose;
    const take = new Take(0, settings);
    take.capture(0, settings, viewer);
    const plane = e.contact.plane;
    if (volume === 750) assert.ok(Math.abs(plane) > 0.004);
    for (let i = 0; i < 480; i++) e.hold(1 / 120, path);
    const neutral = e.moved.map((side) => side.slice());
    for (const s of [0, 1]) assert.ok(w.grip(s, 14, s === 0 ? -50 : 50, 0, -42));
    for (let i = 0; i < 60; i++) e.hold(1 / 120, path);
    take.capture(500, settings, viewer);
    assert.ok(Math.abs(take.at(0.25).contact.plane - (plane + e.contact.plane) / 2) < 1e-12);
    assert.ok(take.at(0.25).contact.pressing);
    for (let j = 0; j < 19; j++) {
      const x = (s) => e.rest[s][j * 3] + e.moved[s][j * 3];
      assert.ok(x(0) > x(1), "Anchor order reversed at " + j);
    }
    for (const s of [0, 1]) assert.ok(e.moved[s][44] < neutral[s][44] - 0.022);
    actor.update(e.moved, settings, path, phase, e.gaps, e.panel, e.contact);
    const { position, nrBind, nrDiffuse } = actor.mesh.geometry.attributes;
    assert.ok(nrDiffuse.array.every(Number.isFinite));
    for (const k of actor.motion.vertices) {
      const j = k / 3;
      if (nrBind.getY(j) > 1230 || nrBind.getY(j) < 1146 || nrBind.getZ(j) < 132) continue;
      const side = Math.sign(actor.base[k]);
      assert.ok(
        side * (position.getX(j) - e.contact.plane) > -1e-7,
        "A triangle crossed the contact plane",
      );
    }
    const held = position.array.slice();
    w.release_control(0);
    w.release_control(1);
    for (let i = 0; i < 540; i++) e.hold(1 / 120, path);
    assert.equal(w.interacting(), 0);
    // The unforced pose still settles slowly on the largest fit. Compare
    // against an independent no-grip simulation at the same instant.
    for (let i = 0; i < 480 + 60 + 540; i++) control.hold(1 / 120, path);
    assert.deepEqual(e.moved, control.moved);
    const t = take.at(0.5);
    actor.update(t.moved, t.settings, t.step.path, t.step.phase, t.gaps, t.panel, t.contact);
    assert.deepEqual(position.array, held);
    // Changing to Rest releases the arm load. The same two modes keep
    // their momentum and settle, without teleporting the seam to zero.
    const prior = e.contact.plane;
    e.advance(3, 0);
    assert.ok(Math.abs(e.contact.plane - prior) < 0.003);
    run(e, 1080);
    assert.ok(Math.abs(e.contact.plane) < 1e-5);
    e.wasm.reset();
    assert.equal(e.contact.plane, 0);
  }
  actor.dispose();
});

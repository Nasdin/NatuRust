import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Ray, Vector3, Triangle, OrthographicCamera } from "three";
import { attachHands } from "../hands.js";
import { bindGlass } from "../glass-controls.js";
import { Engine, animationVolumes } from "../engine.js";
import { glassDefaults, labSettings } from "../lab-settings.js";
import { Athlete } from "../athlete.js";
import { loadFigure } from "./figure.mjs";
import { Lenses, Paths, physicalSettings, place } from "../stage.js";
import { Take } from "../take.js";
import { glassDirection, videoRequest } from "../minimax.js";

const bytes = await readFile(new URL("../../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
function rig(volume = 750, motion = 3) {
  const engine = new Engine(new WebAssembly.Instance(module), module);
  engine.configure({ ...labSettings(), volume, motion });
  engine.advance(motion, 0);
  return engine;
}
const saved = (e) => e.moved.map((side) => side.slice());
const maxChange = (a, b) => Math.max(...a.map((x, k) => Math.abs(x - b[k])));
function hold(engine, frames) {
  for (let i = 0; i < frames; i++) engine.hold(1 / 120);
}
function checkContact(engine) {
  const [angle, d, u, v, w, h] = engine.glass;
  const s = Math.sin((angle * Math.PI) / 180),
    c = Math.cos((angle * Math.PI) / 180);
  let flat = 0;
  for (let i = 0; i < 2; i++) {
    const p = engine.moved[i].map((x, k) => 1000 * (x + engine.rest[i][k]));
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k],
        y = p[k + 1],
        z = p[k + 2];
      assert.ok(Math.hypot(x, y, z) < 450);
      if (Math.abs(c * x - s * z - u) > w || Math.abs(y - v) > h) continue;
      const gap = d - s * x - c * z;
      assert.ok(gap >= 4 - 1e-7, `crossed the plane by ${4 - gap} mm at ${angle}°`);
      if (gap < 4.05) flat++;
    }
  }
  return flat;
}

test("a finite glass pane presses both sides and releases them on every fit", () => {
  for (const volume of animationVolumes) {
    const e = rig(volume),
      before = saved(e);
    assert.equal(e.glass, null);
    e.setGlass(glassDefaults);
    hold(e, 40);
    assert.deepEqual(e.moved, before);
    e.setGlass({ ...glassDefaults, depth: 100 });
    hold(e, 90);
    const snap = e.contact;
    assert.ok(checkContact(e) >= 2);
    assert.ok(snap.glass[7] > 15);
    for (let side = 0; side < 2; side++) {
      assert.ok(maxChange(e.moved[side], before[side]) > 0.015);
      assert.ok(
        e.moved[side].some((v, i) => i % 3 === 1 && Math.abs(v) > 0.001),
        "spread in plane",
      );
    }
    e.setGlass(null);
    assert.equal(e.glass, null);
    hold(e, 1);
    assert.ok(maxChange(e.moved[0], before[0]) > 0.01, "no pop on removal");
    hold(e, 400);
    assert.equal(e.wasm.interacting(), 0);
    assert.deepEqual(e.moved, before);
    assert.ok(snap.glass[7] > 15, "a recorded contact is immutable");
  }
});

test("side contact is unilateral, bounded, and ends at the pane edge", () => {
  for (const angle of [90, -90]) {
    const e = rig(),
      before = saved(e);
    const near = angle > 0 ? 0 : 1;
    e.setGlass({ ...glassDefaults, angle, depth: 100 });
    hold(e, 80);
    assert.ok(checkContact(e) > 0);
    assert.ok(maxChange(e.moved[near], before[near]) > 0.042);
    assert.deepEqual(e.moved[1 - near], before[1 - near]);
    e.setGlass({ ...glassDefaults, angle, depth: 100, x: -Math.sign(angle) * 150 });
    hold(e, 420);
    assert.equal(e.glass[7], 0);
    assert.ok(maxChange(e.moved[near], before[near]) < 1e-8);
  }
});

test("malformed glass commands leave the previous state alone, and reset removes it", () => {
  const e = rig();
  e.setGlass({ ...glassDefaults, depth: 85 });
  hold(e, 60);
  const pose = e.glass;
  for (const invalid of [
    { angle: 91 },
    { angle: NaN },
    { depth: -1 },
    { depth: 102 },
    { x: -151 },
    { y: Infinity },
  ]) {
    assert.throws(() => e.setGlass({ ...glassDefaults, ...invalid }), RangeError);
    assert.deepEqual(e.glass, pose);
  }
  assert.equal(e.wasm.glass_set(0, 0, 0, 0, 2), 0);
  e.wasm.reset();
  assert.equal(e.glass, null);
});

test("a complete demo withdraws between angles, follows simulation time and can be interrupted", () => {
  const e = rig();
  e.setGlass({ ...glassDefaults, loop: true });
  for (const angle of [0, -90, 90]) {
    hold(e, 65);
    assert.ok(Math.abs(angle - e.glass[0]) < 0.05);
    assert.ok(checkContact(e) > 1);
    assert.ok(e.glass[6] >= (angle === 0 ? 82 : 93));
    hold(e, 80);
    assert.ok(e.glass[6] < 1);
    assert.equal(e.glass[7], 0);
    hold(e, 55);
  }
  assert.ok(e.wasm.interacting());
  e.setGlass({ ...glassDefaults, angle: 55, y: 75, x: -95, depth: 60 });
  hold(e, 400);
  assert.ok(Math.abs(e.glass[0] - 55) < 1e-7);
  assert.equal(e.wasm.interacting(), 0);
});

test("only the lab's 3D views open a linked glass scene", () => {
  for (const query of ["1", "press", "loop"]) {
    const search = "?glass=" + query;
    const s = labSettings({ hash: "#lab", search });
    assert.equal(s.glass.loop, query === "loop");
    assert.equal(s.frame, "contact");
    assert.equal(labSettings({ hash: "#film", search }).glass, null);
    assert.equal(labSettings({ search: search + "&view=points" }).glass, null);
  }
  assert.equal(labSettings().glass, null);
  assert.equal(labSettings({ search: "?glass=off" }).glass, null);
});

// Evaluate the actual weighted vertices, independently of GlassPane's
// projection. A line on a screen or a moved landmark cannot pass this.
function inspect(mesh, pane, trunk) {
  const inverse = pane.matrixWorld.clone().invert();
  const p = new Vector3();
  let patch = 0;
  const points = [];
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
    points.push(p.clone());
    assert.ok(Number.isFinite(p.lengthSq()));
    if (Math.abs(p.x) > 195 || Math.abs(p.y) > 117) continue;
    const depth = p.z + 3.5;
    if (trunk && trunk[i] < 0.54) {
      assert.ok(depth < 0 || depth > 7, "an arm intersected the sheet");
    } else {
      assert.ok(depth <= 0.01, `surface through glass by ${depth} mm`);
      if (depth > -4.2) patch++;
    }
  }
  // An edge can cut a triangle even with all three vertices clear.
  const box = pane.bounds.clone().expandByScalar(-0.01);
  const index = mesh.geometry.index.array;
  const triangle = new Triangle();
  for (let i = 0; i < index.length; i += 3) {
    const a = points[index[i]],
      b = points[index[i + 1]],
      c = points[index[i + 2]];
    if (Math.max(a.z, b.z, c.z) < box.min.z) continue;
    triangle.set(a, b, c);
    assert.ok(!box.intersectsTriangle(triangle), "a triangle crosses the glass edge");
  }
  return patch;
}

// From inside the rib cage, look for the silhouette of the hanging fold.
// It must clear the skin even when a waist row bends up under the chest.
function checkSatin(actor) {
  const cloth = actor.garment.mesh;
  const inv = actor.chest.clone().invert();
  const point = (mesh, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
  const vertices = Array.from({ length: cloth.geometry.attributes.position.count }, (_, i) =>
    point(cloth, i),
  );
  const index = cloth.geometry.index.array;
  const triangles = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = vertices[index[i]],
      b = vertices[index[i + 1]],
      c = vertices[index[i + 2]];
    if (Math.max(a.y, b.y, c.y) > -70 && Math.min(a.y, b.y, c.y) < -15 && Math.max(a.z, b.z, c.z) > 65)
      triangles.push([a, b, c]);
  }
  const ray = new Ray(),
    hit = new Vector3();
  let count = 0;
  for (const k of actor.motion.vertices) {
    const p = point(actor.mesh, k / 3);
    if (p.y <= -70 || p.y >= -15 || p.z < 80 || Math.abs(p.x) > 90) continue;
    ray.origin.set(0, p.y, -43);
    ray.direction.copy(p).sub(ray.origin).normalize();
    let max = 0;
    for (const [a, b, c] of triangles)
      if (ray.intersectTriangle(a, b, c, false, hit)) max = Math.max(max, hit.distanceTo(ray.origin));
    assert.ok(max + 0.2 >= p.distanceTo(ray.origin), "exposed skin below the fold");
    count++;
  }
  assert.ok(count > 100);
}

function checkVolume(actor) {
  const p = actor.mesh.geometry.attributes.position.array;
  const pressure = actor.pressure;
  for (const [i, tri] of pressure.sides.entries()) {
    const residual =
      pressure.rest[i] - pressure.measure(tri, p).volume + pressure.curtain(pressure.rims[i], p);
    assert.ok(Math.abs(residual) * 1e6 < 8, `volume error ${residual * 1e6} mL`);
  }
}

function checkArms(actor, api, motion, n) {
  const inverse = actor.chest.clone().invert();
  ["Left", "Right"].forEach((side, i) => {
    ["Arm", "ForeArm", "Hand"].forEach((name, j) => {
      const bone = actor.mesh.skeleton.getBoneByName(side + name);
      const p = new Vector3()
        .setFromMatrixPosition(bone.matrixWorld)
        .applyMatrix4(inverse)
        .add(new Vector3(3.25723, 0, -31.7255));
      for (let k = 0; k < 3; k++) {
        const diff = p.getComponent(k) - api.arm_joint(motion, n, i, j, k);
        assert.ok(Math.abs(diff) < 0.03, `joint diverged by ${diff} mm on ${side} ${name}`);
      }
    });
  });
}

test("the same finite plane contains the skinned torso, cloth and straps with a moving camera", async (t) => {
  const e = rig();
  const { scene, animations } = await loadFigure();
  const a = new Athlete(scene, animations, e.wasm);
  t.after(() => a.dispose());
  const paths = new Paths(e.wasm);
  const lenses = new Lenses();
  const settings = { ...labSettings(), frame: "contact" };
  a.fit(e.rest, 750);
  for (const [motion, n, angle, outfit] of [
    [3, 0, 0, "top"],
    [0, 78, 45, "sports"],
    [10, 78, 0, "dress"],
    [10, 78, -90, "dress"],
    [6, 78, 90, "bra"],
    [8, 78, 0, "bikini"],
  ]) {
    settings.motion = motion;
    settings.outfit = outfit;
    e.wasm.reset();
    for (let i = 0; i <= n; i++) e.advance(motion, i);
    const { path, phase } = paths.at(motion, n + 1);
    const view = { pitch: 0.14, yaw: -0.4, zoom: 1.2, panX: 39, panY: -57 };
    const camera = lenses.for(settings, a);
    const { orientation, offset } = place(camera, null, 553, 451, settings, view, [15, -5, 0], path, a);
    a.group.quaternion.copy(orientation);
    a.group.position.copy(offset);
    const draw = () => {
      a.update(e.moved, settings, path, phase, e.gaps, e.panel, e.contact);
      a.group.updateMatrixWorld(true);
    };
    e.setGlass({ ...glassDefaults, angle, depth: 96 });
    for (let k = 0; k < 90; k++) e.hold(1 / 120, path);
    draw();
    checkArms(a, e.wasm, motion, n);
    const patches = inspect(a.mesh, a.pane, a.trunk);
    assert.ok(patches > 25, `missing flat patch on ${motion} at ${angle}°, ${patches} vertices`);
    assert.ok(inspect(a.garment.mesh, a.pane) > 5, "missing cloth contact");
    inspect(a.garment.straps.mesh, a.pane);
    if (outfit === "dress") checkSatin(a);
    const center = new Vector3().setFromMatrixPosition(a.pane.matrixWorld).project(camera);
    assert.ok(a.pane.hit(camera, center.x, center.y, 0));
    assert.ok(!a.pane.hit(camera, 4, -4, 0));
    if (motion === 3) {
      const front = new OrthographicCamera(-300, 300, 300, -300, 1, 2500);
      const target = new Vector3().setFromMatrixPosition(a.pane.matrixWorld);
      for (const side of [1, -1]) {
        front.position.set(0, 0, side * 900).applyMatrix4(a.pane.matrixWorld);
        front.lookAt(target);
        front.updateMatrixWorld();
        assert.ok(a.pane.hit(front, 0, 0, 0));
        assert.equal(a.pane.hit(front, 0, 0, 0, a), side === 1, "a nearer body blocks the rear grab");
      }
    }
    const p = a.mesh.geometry.attributes.position.array;
    checkVolume(a);
    draw();
    checkArms(a, e.wasm, motion, n);
    if (motion === 3) {
      const surface = p.slice();
      settings.outfit = "form";
      draw();
      assert.deepEqual(p, surface, "hiding the cloth cannot change the body");
      settings.outfit = outfit;
    }
    e.setGlass(null);
    for (let k = 0; k < 380; k++) e.hold(1 / 120, path);
    draw();
    assert.equal(a.pane.visible, false);
    if (outfit === "dress") checkSatin(a);
    assert.deepEqual(e.contact.turns, [0, 0]);
    checkArms(a, e.wasm, motion, n);
  }
});

test("recording preserves a moving pane, the arm correction and its removal", () => {
  const engine = rig(750, 10);
  const settings = { ...labSettings(), glass: { ...glassDefaults, depth: 88 } };
  const paths = new Paths(engine.wasm);
  const viewer = {
    engine,
    scale: 1,
    yaw: 0.2,
    pitch: 0,
    panX: 0,
    panY: 0,
    zoom: 1,
    pose: paths.at(10, 1),
  };
  const take = new Take(0, settings);
  engine.setGlass(settings.glass);
  hold(engine, 40);
  take.capture(0, settings, viewer);
  const pose = engine.glass;
  settings.glass.angle = 90;
  engine.setGlass(settings.glass);
  hold(engine, 40);
  take.capture(100, settings, viewer);
  const side = engine.glass;
  settings.glass = null;
  engine.setGlass(null);
  take.capture(200, settings, viewer);
  engine.wasm.reset();
  assert.equal(take.initial.glass.angle, 0);
  assert.deepEqual(take.at(0).contact.glass, pose);
  assert.ok(take.at(0.05).contact.turns.some((v) => Math.abs(v) > 0.01));
  const mid = take.at(0.05);
  const glass = mid.contact.glass;
  assert.equal(glass[0], (pose[0] + side[0]) / 2);
  assert.ok(Math.abs(glass[2] + 251 * Math.sin((glass[0] * Math.PI) / 180)) < 1e-6);
  assert.ok(checkContact({ glass, rest: engine.rest, moved: mid.moved }) > 0);
  assert.deepEqual(take.at(0.15).contact.glass, side);
  assert.equal(take.at(0.2).contact.glass, null);
});

test("a seek restores pressure and freezes a paused loop at its exact phase", () => {
  const e = rig();
  const manual = { ...glassDefaults, angle: 23, x: 15, y: -41, depth: 94 };
  e.restoreGlass(manual, true);
  const pose = e.glass;
  assert.equal(pose[6], 94);
  assert.ok(checkContact(e) > 0);
  const moved = saved(e);
  e.wasm.reset();
  e.advance(3, 0);
  e.restoreGlass(manual);
  assert.deepEqual(e.glass, pose);
  assert.deepEqual(e.moved, moved);
  const loop = { ...glassDefaults, loop: true };
  e.setGlass(loop);
  hold(e, 173);
  const time = e.glass[8];
  const angle = e.glass[0];
  assert.ok(angle < -10 && angle > -90);
  e.wasm.glass_pause(true);
  hold(e, 400);
  assert.equal(e.wasm.interacting(), 0);
  assert.equal(e.glass[0], angle);
  e.wasm.reset();
  e.advance(3, 0);
  e.restoreGlass({ ...loop, seconds: time }, true);
  assert.equal(e.glass[0], angle);
  assert.equal(e.glass[8], time);
  // A preset and a performance have intentionally different time origins.
  const preset = physicalSettings({ ...labSettings(), glass: { ...loop, seconds: time } });
  assert.deepEqual(preset.glass, loop);
  assert.equal(physicalSettings({ ...preset, mode: "points" }).glass, undefined);
  e.wasm.glass_pause(false);
  assert.ok(e.wasm.interacting());
  hold(e, 1);
  assert.ok(e.glass[0] < angle);
  assert.throws(() => e.setGlass({ ...loop, seconds: Infinity }), RangeError);
  assert.throws(() => e.setGlass({ ...loop, seconds: -1 }), RangeError);
});

test("pointer release, pinch, keyboard and cancellation restore the requested load", (t) => {
  const canvas = Object.assign(new EventTarget(), {
    dataset: {},
    style: {},
    setPointerCapture() {},
    hasPointerCapture() {
      return false;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 960, height: 720 };
    },
  });
  const controls = {};
  const getElementById = (id) =>
    (controls[id] ??= {
      style: { setProperty() {} },
      min: id === "glassAngle" ? -90 : 0,
      max: 100,
      setAttribute(name, value) {
        this[name] = value;
      },
      querySelector() {
        return {};
      },
    });
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { getElementById });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const engine = rig();
  const settings = labSettings();
  const view = {
    engine,
    canvas,
    translation: new Vector3(),
    hits: [],
    scale: 1,
    zoom: 1,
    panX: 0,
    panY: 0,
    settings,
    athlete: {
      pane: { visible: true, hit: () => true, projectDrag: () => (x, y) => ({ x, y, normal: 0 }) },
    },
    lenses: { for() {} },
    home() {},
  };
  const ctl = (view.glass = bindGlass(
    view,
    settings,
    () => {},
    () => {},
  ));
  attachHands(view);
  const send = (type, pointerId = 1, clientX = 240) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        clientX,
        clientY: 200,
        pointerId,
        pointerType: "touch",
        button: 0,
      }),
    );
  const key = (key, shiftKey = false) =>
    canvas.dispatchEvent(Object.assign(new Event("keydown"), { key, shiftKey }));
  const tick = (n) => {
    for (let i = 0; i < n; i++) {
      engine.hold(1 / 120);
      ctl.step(1 / 120);
    }
    ctl.readout();
  };
  ctl.sync();
  key("g");
  assert.equal(settings.frame, "contact");
  send("pointerdown");
  send("pointerup");
  tick(12);
  assert.ok(engine.glass[6] > 80, "short tap held for solver steps");
  tick(60);
  assert.ok(engine.glass[6] < 0.1);
  controls.glassLoop.onclick();
  tick(65);
  const time = engine.glass[8];
  assert.ok(engine.glass[6] > 82);
  for (const event of ["pointercancel", "lostpointercapture", "blur", "pinch"]) {
    send("pointerdown");
    send("pointermove", 1, 320);
    if (event === "pinch") {
      send("pointerdown", 2, 700);
      send("pointerup", 2, 700);
      send("pointerup");
    } else if (event === "blur") window.dispatchEvent(new Event("blur"));
    else send(event);
    assert.equal(settings.glass.loop, true, event);
    assert.equal(settings.glass.seconds, time, event);
    assert.equal(settings.glass.x, 0);
  }
  send("pointerdown");
  send("pointermove", 1, 272);
  send("pointerup", 1, 272);
  assert.equal(settings.glass.loop, false);
  assert.equal(settings.glass.depth, 0);
  assert.equal(settings.glass.x, 32);
  tick(3);
  assert.ok(engine.glass[6] < 60, "a quick drag must not receive a tap hold");
  key("ArrowUp", true);
  key("ArrowLeft", true);
  assert.equal(settings.glass.x, 22);
  assert.equal(settings.glass.y, 10);
  for (let k = 0; k < 20; k++) key("ArrowRight", true);
  assert.equal(settings.glass.x, 150);
  controls.glassPress.onclick();
  tick(55);
  send("pointerdown");
  send("pointerup");
  tick(45);
  assert.equal(settings.glass.depth, 94);
  controls.glassReset.onclick();
  assert.deepEqual(settings.glass, glassDefaults);
  key("G");
  assert.equal(settings.glass, null);
  assert.equal(settings.frame, "beauty");
  settings.frame = "full";
  key("g");
  settings.frame = "contact";
  key("g");
  assert.equal(settings.frame, "contact", "removing glass must keep a user-selected view");
});

test("the pane clears arms, shoulders and the waist at the drag limits", async (t) => {
  const engine = rig();
  const { scene, animations } = await loadFigure();
  const actor = new Athlete(scene, animations, engine.wasm);
  t.after(() => actor.dispose());
  actor.fit(engine.rest, 750);
  const paths = new Paths(engine.wasm);
  for (const [motion, angle, x, y] of [
    [0, -90, -150, -100],
    [7, -15, 150, -100],
    [9, 20, -150, 100],
    [10, -45, -150, 100],
    [10, 0, 150, -100],
    [10, 90, 0, -100],
  ]) {
    const state = { ...labSettings(), motion, outfit: motion === 10 ? "dress" : "sports" };
    engine.wasm.reset();
    for (let k = 0; k <= 78; k++) engine.advance(motion, k);
    const { path, phase } = paths.at(motion, 79);
    engine.setGlass({ angle, depth: 100, x, y });
    for (let k = 0; k < 90; k++) engine.hold(1 / 120, path);
    actor.update(engine.moved, state, path, phase, engine.gaps, engine.panel, engine.contact);
    actor.group.updateMatrixWorld(true);
    checkArms(actor, engine.wasm, motion, 78);
    inspect(actor.mesh, actor.pane, actor.trunk);
    inspect(actor.garment.mesh, actor.pane);
    inspect(actor.garment.straps.mesh, actor.pane);
    if (actor.skirt.visible) inspect(actor.skirt, actor.pane);
  }
});

test("swinging arms make room before the wrist reaches the sheet", () => {
  for (const motion of [0, 9]) {
    const e = rig(750, motion);
    e.restoreGlass({ ...glassDefaults, loop: true });
    let last = e.contact.turns;
    const frames = Math.ceil(5 / e.wasm.interval(motion));
    for (let i = 0; i < frames; i++) {
      e.advance(motion, i);
      const turns = e.contact.turns;
      assert.ok(maxChange(last, turns) < 0.08, "abrupt shoulder turn on frame " + i);
      last = turns;
    }
  }
});

test("generation instructions include glass even when added halfway through a recording", () => {
  const clear = { contact: { glass: null } };
  const withPane = { contact: { glass: null } };
  const take = { frames: [clear, withPane, clear] };
  assert.equal(glassDirection({ take }), "");
  withPane.contact.glass = new Float64Array(10);
  const shot = videoRequest("data:image/png;base64,YQ==", "data:video/mp4;base64,YQ==", "", {
    motion: 3,
    take,
  });
  assert.match(shot.content[0].text, /glass pane/);
  assert.match(glassDirection({ glass: glassDefaults }), /rebound/);
  assert.equal(glassDirection({}), "");
});

test("full travel scales with the fitted depth and leaves room to redistribute volume", async (t) => {
  const e = rig();
  const { scene, animations } = await loadFigure();
  const actor = new Athlete(scene, animations, e.wasm);
  t.after(() => actor.dispose());
  const paths = new Paths(e.wasm);
  for (const volume of animationVolumes) {
    const settings = { ...labSettings(), motion: 3, volume, outfit: "top" };
    e.configure(settings);
    actor.fit(e.rest, volume);
    e.advance(3, 0);
    e.restoreGlass({ ...glassDefaults, depth: 100 });
    const { path, phase } = paths.at(3, 1);
    hold(e, 60);
    actor.update(e.moved, settings, path, phase, e.gaps, e.panel, e.contact);
    actor.group.updateMatrixWorld(true);
    assert.ok(checkContact(e) > 0);
    checkVolume(actor);
  }

  // The rearward swing of the running rig can pull its landmarks behind
  // the skin. An oblique press must leave the moving side room to spread.
  const settings = { ...labSettings(), motion: 0, volume: 859.93, outfit: "top" };
  e.configure(settings);
  actor.fit(e.rest, settings.volume);
  for (let i = 0; i <= 67; i++) e.advance(settings.motion, i);
  e.restoreGlass({ ...glassDefaults, angle: -45, depth: 100 });
  const { path, phase } = paths.at(settings.motion, 68);
  for (let i = 0; i < 12; i++) e.hold(1 / 120, path);
  actor.update(e.moved, settings, path, phase, e.gaps, e.panel, e.contact);
  actor.group.updateMatrixWorld(true);
  checkContact(e);
  assert.ok(e.glass[7] > 30 && inspect(actor.mesh, actor.pane, actor.trunk) > 25);
  checkVolume(actor);
});

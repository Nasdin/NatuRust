import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Vector3 } from "three";
import { Engine } from "../engine.js";
import { Athlete } from "../athlete.js";
import { labSettings, motionNames } from "../lab-settings.js";
import { focusDistance } from "../optics.js";
import { Paths, Lenses, place, cameraState } from "../stage.js";
import { palmDown, platform } from "../exercise.js";
import { tableY } from "../table.js";
import { contactShadows } from "../contact-shadows.js";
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
  const { actor, engine, draw, settings } = await rig(t);
  settings.scatter = 0.65;
  settings.detail = 1.15;
  const mesh = actor.mesh,
    skeleton = mesh.skeleton;
  const base = actor.base.slice(),
    material = mesh.geometry.attributes.nrBind.array.slice();
  const pos = mesh.geometry.attributes.position.array;
  const { nrAxis, nrZones, nrDiffuse } = mesh.geometry.attributes;
  const axis = nrAxis.array.slice(),
    zones = nrZones.array.slice();
  assert.equal(nrDiffuse.itemSize, 4);
  assert.ok(nrDiffuse.array.every((x, i) => i % 4 !== 3 || x === 0));
  const render = (motion) => {
    engine.wasm.reset();
    for (let n = 0; n <= 17; n++) engine.advance(motion, n);
    draw(motion, 17);
    assert.equal(actor.mesh, mesh);
    assert.equal(actor.uniforms.nrScatter.value, 0.65);
    assert.equal(actor.uniforms.nrDetail.value, 1.15);
    assert.equal(actor.mesh.skeleton, skeleton);
    assert.deepEqual(actor.base, base);
    assert.deepEqual(mesh.geometry.attributes.nrRest.array, base);
    assert.deepEqual(mesh.geometry.attributes.nrBind.array, material);
    assert.deepEqual(nrAxis.array, axis);
    assert.deepEqual(nrZones.array, zones);
    assert.ok(nrDiffuse.array.every((x) => Number.isFinite(x) && Math.abs(x) <= 1.00001));
    assert.equal(
      actor.uniforms.nrLid.value,
      engine.wasm.face_cue(motion, 17 * engine.wasm.interval(motion), 0),
    );
    if (motion === 0) {
      assert.ok(nrDiffuse.array.some((x, i) => i % 4 === 3 && x < -0.05));
      assert.ok(nrDiffuse.array.some((x, i) => i % 4 === 3 && x > 0.05));
    }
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
  for (let motion = 1; motion < motionNames.length; motion++) render(motion);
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

test("manual spread drives the arm patches and the fibres stay on the same face through a blink", async (t) => {
  const { actor, engine, draw, settings } = await rig(t);
  const { fringe, body } = actor;
  settings.follow = false;
  draw(3, 0);
  const neutral = body.row.slice();
  settings.arms = 88;
  engine.armPose(settings);
  draw(3, 0);
  assert.ok(difference(neutral.slice(6, 18), body.row.slice(6, 18)) > 0.0001);
  // The learned pass couples adjacent patches. Numerical noise may
  // reach the abdomen, but moving the arms must not shift the legs.
  assert.ok(difference(neutral.slice(18), body.row.slice(18)) < 1e-12);
  assert.equal(body.fields.size, 1);
  settings.follow = true;
  settings.arms = 24;
  engine.armPose(settings);
  const [hair] = fringe.children;
  const roots = hair.geometry.attributes.position;
  assert.ok(roots.count > 20000 && roots.array.every(Number.isFinite));
  hair.geometry.computeBoundingBox();
  assert.ok(hair.geometry.boundingBox.min.y > 1.49);
  assert.ok(hair.geometry.boundingBox.max.y < 1.7);
  const p = fringe.geometry.attributes.position;
  draw(0, 0);
  const open = p.array.slice();
  const rootsRest = roots.array.slice();
  const hairPose = hair.matrixWorld.clone();
  draw(0, Math.round(1.27 / engine.wasm.interval(0)));
  assert.ok(actor.uniforms.nrLid.value > 0.99);
  assert.ok(p.array.every(Number.isFinite));
  assert.ok(difference(open, p.array) > 0.005);
  assert.ok(fringe.fibres.filter((f) => f.track).length >= 140);
  actor.surface(true);
  assert.equal(fringe.visible, false);
  actor.surface(false);
  assert.equal(fringe.visible, true);
  draw(0, 0);
  assert.deepEqual(p.array, open);
  assert.deepEqual(hair.matrixWorld.elements, hairPose.elements);
  draw(10, 140);
  assert.ok(!hairPose.equals(hair.matrixWorld));
  assert.deepEqual(roots.array, rootsRest);
  assert.ok(hair.matrixWorld.equals(fringe.matrixWorld));
});

test("the face camera keeps the posed skull in shot and matches the recorded camera on every motion", async (t) => {
  const { actor, engine, draw, settings } = await rig(t);
  const paths = new Paths(engine.wasm),
    lenses = new Lenses();
  const viewer = { panX: 0, panY: 0, yaw: 0.19, pitch: 0.026, zoom: 1, panInPixels: true };
  const shoot = (motion, n, view, w, h, frame = "face") => {
    const preset = { ...settings, motion, frame };
    const { path } = paths.at(motion, n + 1);
    const cam = lenses.for(preset, actor);
    const { orientation, offset, scale, aim } = place(
      cam,
      null,
      w,
      h,
      preset,
      view,
      [0, 0, 0],
      path,
      actor,
    );
    actor.group.quaternion.copy(orientation);
    actor.group.position.copy(offset);
    draw(motion, n);
    aim?.();
    if (frame !== "face") {
      assert.equal(cam.position.x, 0);
      assert.equal(cam.position.y, 0);
      return;
    }
    assert.equal(cam.isPerspectiveCamera, true);
    actor.sky.update(cam);
    const eye = new Vector3(0.003, 1.536, 0.096)
      .applyMatrix4(actor.headBind)
      .applyMatrix4(actor.head.matrixWorld);
    const depth = focusDistance(cam, actor, "face");
    assert.ok(depth > cam.near && depth < cam.far);
    assert.ok(Math.abs(cam.position.z - eye.z - depth) < 1e-6);
    // The first blocker is rigidly attached to the skull. Applying the
    // inverse view must put it back in place, including after panning.
    const head = new Vector3(0.003, 1.557, -0.007)
      .applyMatrix4(actor.headBind)
      .applyMatrix4(actor.head.matrixWorld);
    const blockers = actor.uniforms.nrBlocker.value;
    assert.ok(blockers.every((p) => p.toArray().every(Number.isFinite) && p.w > 0));
    const actual = new Vector3().copy(blockers[0]).applyMatrix4(cam.matrixWorld);
    assert.ok(head.distanceTo(actual) < 1e-5);
    const crown = new Vector3();
    const { nrBind } = actor.mesh.geometry.attributes;
    let top = -Infinity;
    for (let i = 0; i < nrBind.count; i++)
      if (nrBind.getY(i) > 1540) {
        actor.mesh.getVertexPosition(i, crown).applyMatrix4(actor.mesh.matrixWorld).project(cam);
        top = Math.max(top, crown.y);
      }
    if (!view.panY) assert.ok(top > 0.41 && top < 0.976, `Hairline reached ${top} on ${motion}/${n}`);
    return { scale, cam: cam.position.clone(), offset };
  };
  for (let i = 0; i < motionNames.length; i++) {
    const n = Math.floor(engine.wasm.clip_len(i) * 0.37);
    const live = shoot(i, n, viewer, 850, 430);
    const guide = shoot(i, n, cameraState({ ...viewer, scale: live.scale }), 576, 768);
    assert.ok(live.cam.distanceTo(guide.cam) < 1e-5);
    assert.ok(live.offset.distanceTo(guide.offset) < 1e-5);
    const pan = { ...viewer, panX: 22, panY: -46 };
    const moved = shoot(i, n, pan, 850, 430);
    const replay = shoot(i, n, cameraState({ ...pan, scale: live.scale }), 576, 768);
    assert.ok(moved.cam.distanceTo(live.cam) < 1e-5);
    assert.ok(moved.offset.distanceTo(live.offset) > 40);
    assert.ok(moved.cam.distanceTo(replay.cam) < 1e-5);
    assert.ok(moved.offset.distanceTo(replay.offset) < 1e-5);
  }
  shoot(0, 0, viewer, 850, 430, "full");
  shoot(10, 0, viewer, 850, 430, "beauty");
});

test("the Dance rig stays continuous through both forearm twists and the turn seam", async (t) => {
  const { actor, engine } = await rig(t);
  const paths = new Paths(engine.wasm);
  const { bones } = actor.mesh.skeleton;
  const previous = bones.map((bone) => bone.quaternion.clone());
  const n = engine.wasm.clip_len(2);
  // A change of twist branch can flip an elbow while leaving the wrist
  // target and bone lengths unchanged. Include the last-to-first step.
  for (let i = 0; i <= n; i++) {
    const { phase, path } = paths.at(2, i + 1);
    actor.exercise.apply(2, phase, path);
    for (const [k, bone] of bones.entries()) {
      if (i) {
        const angle = previous[k].angleTo(bone.quaternion);
        assert.ok(angle < 0.1, `${bone.name} jumped ${angle} radians at sample ${i}`);
      }
      previous[k].copy(bone.quaternion);
    }
  }
});

test("the default Dance camera keeps the posed hands in frame through the sweep and turn", async (t) => {
  const { actor, engine, draw } = await rig(t);
  const settings = labSettings({ search: "?motion=dance" });
  const paths = new Paths(engine.wasm);
  const camera = new Lenses().for(settings, actor);
  const view = { panX: 0, panY: 0, yaw: 0, pitch: 0, zoom: 1 };
  const { mesh } = actor;
  const { nrBind } = mesh.geometry.attributes;
  const hands = [];
  for (let i = 0; i < nrBind.count; i++) {
    if (Math.abs(nrBind.getX(i)) > 350 && nrBind.getY(i) < 946) hands.push(i);
  }
  assert.ok(hands.length > 100);
  const p = new Vector3();
  // The limiting aspect ratio exercises both the horizontal and vertical
  // crop. Wider windows and portrait exports each gain space on one axis.
  for (const i of [0, 120, 216, 240, 255, 270, 285, 300, 335, 420, 495, 744, 797, 979, 1365, 1635]) {
    const { path } = paths.at(2, i + 1);
    const { orientation, offset } = place(
      camera,
      null,
      1080,
      1260,
      settings,
      view,
      [0, 0, 0],
      path,
      actor,
    );
    actor.group.quaternion.copy(orientation);
    actor.group.position.copy(offset);
    draw(2, i);
    let extent = 0;
    for (const j of hands) {
      mesh.getVertexPosition(j, p).applyMatrix4(mesh.matrixWorld).project(camera);
      extent = Math.max(extent, Math.abs(p.x), Math.abs(p.y));
    }
    assert.ok(extent < 0.98, `Hand reached ${extent} at sample ${i}`);
  }
});

test("the posed soles and fingertip pads meet their moving support surfaces", async (t) => {
  const { engine, actor, settings, draw } = await rig(t);
  const paths = new Paths(engine.wasm),
    ground = platform(),
    camera = new Lenses().orthographic;
  const { mesh } = actor,
    { nrBind } = mesh.geometry.attributes;
  const feet = [[], []],
    pads = Array.from({ length: 10 }, () => []);
  const point = new Vector3();
  for (let i = 0; i < nrBind.count; i++) {
    point.fromBufferAttribute(nrBind, i);
    const left = point.x > 0;
    if (point.y < 85) feet[+left].push(i);
    if (Math.abs(point.x) < 300 || point.y > 855) continue;
    const wrist = actor.uniforms[left ? "nrWristL" : "nrWristR"].value;
    point.sub(wrist).applyQuaternion(palmDown(left ? 1 : -1));
    const x = left ? point.x : -point.x - 3.3;
    const digit = x < -22 ? 0 : x < 3 ? 1 : x < 23 ? 2 : x < 37 ? 3 : 4;
    if (point.z + (left ? 0 : 11.1) > [130, 165, 170, 155, 132][digit]) pads[digit + 5 * left].push(i);
  }
  assert.ok(pads.every((p) => p.length > 40));
  const view = { panX: 0, panY: 0, yaw: 0.57, pitch: 0.16, zoom: 1, panInPixels: true };
  let peak = 0,
    count = 0,
    contact = 0,
    reach = 0,
    margin = Infinity,
    air = 0;
  const lowest = (ids, inv) => {
    let y = Infinity;
    for (const i of ids) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
      y = Math.min(y, point.y);
    }
    return y;
  };
  for (let motion = 0; motion < motionNames.length; motion++) {
    const n = engine.wasm.clip_len(motion),
      every = process.env.NATURUST_SWEEP || motion === 2 ? 1 : Math.ceil(n / 10);
    const state = { ...settings, frame: "full", motion };
    for (let k = 0; k < n; k += every) {
      const { path, phase } = paths.at(motion, k + 1);
      const { orientation, offset } = place(
        camera,
        ground,
        820,
        408,
        state,
        view,
        [0, 0, 0],
        path,
        actor,
      );
      actor.group.position.copy(offset);
      actor.group.quaternion.copy(orientation);
      // Hands on the table and floor hold a fixed shape. The calf
      // patches end above these sole samples. Reuse the deformed skin
      // and advance its skeleton between full draws.
      if (!k) draw(motion, k);
      else {
        actor.exercise.apply(motion, phase, path);
        actor.group.updateMatrixWorld(true);
      }
      ground.group.updateMatrixWorld(true);
      const inv = ground.group.matrixWorld.clone().invert();
      const h = feet.map((ids) => lowest(ids, inv) + 1193 - (path.lift || 0));
      const low = Math.min(...h);
      if (motion === 0) {
        if (low > 15) air++;
        assert.ok(low > -0.1, `Run below floor by ${-low} mm`);
      } else {
        if (motion === 2) {
          // The right foot steps in and out, the left lifts through the
          // turn. At least one sole must always support the dancer.
          assert.ok(Math.abs(low) < 0.6, `Dance lost contact at ${k}, soles ${h}`);
          h[0] -= 128 * path.pivot * (1 - path.pivot);
          h[1] -= 86 * path.trail;
        }
        const residual = motion === 7 ? Math.abs(low) : maxAbs(h);
        peak = Math.max(residual, peak);
        assert.ok(residual < (motion === 9 ? 1.6 : 0.6), `Sole gap ${residual} mm at ${motion}/${k}`);
      }
      count++;
      if (![6, 9, 10, 12].includes(motion)) continue;
      const cloth = ground.table.cloth.matrixWorld.clone().invert();
      for (const [j, ids] of pads.entries()) {
        const wiping = j < 5 && motion !== 9;
        const plane = motion === 9 ? -1193 : tableY + (wiping ? 12 : 0);
        const gap = Math.abs(lowest(ids, inv) - plane);
        contact++;
        reach = Math.max(reach, gap);
        assert.ok(gap < 1.2, `Digit ${j} gap ${gap} at ${motion}/${k}`);
        if (wiping)
          for (const id of ids) {
            mesh.getVertexPosition(id, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(cloth);
            if (point.y < 14)
              margin = Math.min(margin, 87 - Math.abs(point.x), 102.5 - Math.abs(point.z));
          }
      }
    }
  }
  assert.ok(air > 0);
  assert.ok(margin > 3 && Number.isFinite(margin), `Wiping fingers missed the towel by ${-margin}`);
  t.diagnostic(
    `${count} poses, maximum sole error ${peak.toFixed(3)} mm. ${contact} pad contacts, maximum gap ${reach.toFixed(3)} mm, towel margin ${margin.toFixed(2)} mm.`,
  );
  ground.group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
});

test("the platform and cloth use the same moving contact samples through a push-up and a jump", async (t) => {
  const { engine, actor, settings, draw } = await rig(t);
  const ground = platform(),
    paths = new Paths(engine.wasm);
  const camera = new Lenses().orthographic;
  const update = contactShadows(ground, actor.mesh);
  const uniforms = (mesh) => {
    const shader = { vertexShader: "", fragmentShader: "", uniforms: {} };
    mesh.material.onBeforeCompile(shader, {});
    return shader.uniforms.nrContacts.value;
  };
  const points = uniforms(ground.side);
  assert.equal(points, uniforms(ground.table.cloth.children[0]));
  assert.equal(points, uniforms(ground.table.top));
  assert.equal(ground.side.receiveShadow, true);
  const heights = (motion, time) => {
    const n = Math.round(engine.wasm.clip_len(motion) * time);
    const { path } = paths.at(motion, n + 1);
    const state = { ...settings, motion, frame: "full" };
    const view = { panX: 55, panY: -172, pitch: 0.55, yaw: 0.19, zoom: 3, panInPixels: true };
    const { orientation, offset } = place(camera, ground, 744, 456, state, view, [0, 0, 0], path, actor);
    actor.group.quaternion.copy(orientation);
    actor.group.position.copy(offset);
    draw(motion, n);
    update();
    return points.map((v) => ground.group.worldToLocal(v.clone()).y + 1193);
  };
  for (const t of [0, 0.25, 0.5, 0.75]) {
    const h = heights(9, t);
    for (let k = 0; k < 12; k += 3) assert.ok(Math.abs(Math.min(...h.slice(k, k + 3))) < 8, h.join(","));
  }
  const air = heights(8, 0.52);
  assert.ok(Math.min(...air) > 120);
  const landed = heights(8, 0.95);
  assert.ok(Math.min(...landed) < 9);
  ground.group.traverse((p) => {
    p.geometry?.dispose();
    p.material?.dispose();
  });
});

test("Rust checks contact at the displayed shoulders, elbows and wrists across the whole rig", async (t) => {
  const { engine, actor } = await rig(t);
  const api = engine.wasm,
    paths = new Paths(api);
  const inverse = actor.chest.clone();
  const point = new Vector3(),
    offset = point.clone().set(3.25723, 0, -31.7255);
  const chains = ["Left", "Right"].map((side) =>
    ["Arm", "ForeArm", "Hand"].map((joint) => actor.mesh.skeleton.getBoneByName(side + joint)),
  );
  let worst = 0,
    samples = 0;
  assert.ok(Number.isNaN(api.arm_joint(motionNames.length, 0, 1, 2, 0)));
  assert.ok(Number.isNaN(api.arm_joint(0, 111, 1, 2, 0)));
  assert.equal(api.arm_pose(NaN, true), 0);
  for (const [arms, follow] of [
    [24, true],
    [6, true],
    [131, false],
  ]) {
    engine.armPose({ arms, follow });
    for (let motion = 0; motion < motionNames.length; motion++) {
      const count = api.clip_len(motion);
      for (let n = 0; n < count; n += arms === 24 ? 1 : Math.ceil(count / 7)) {
        const { path, phase } = paths.at(motion, n + 1);
        if (!actor.exercise.apply(follow ? motion : -1, phase, path))
          actor.placeArms(follow ? path.arm : 0, arms);
        actor.group.updateMatrixWorld(true);
        inverse.multiplyMatrices(actor.spine.matrixWorld, actor.spineInverse).invert();
        for (const [s, chain] of chains.entries())
          for (const [j, bone] of chain.entries()) {
            point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse).add(offset);
            for (let k = 0; k < 3; k++) {
              const error = Math.abs(point.getComponent(k) - api.arm_joint(motion, n, s, j, k));
              if (!(error < 0.03))
                assert.fail(
                  `Arm error ${error} mm at ${motion}/${n} ${bone.name} axis ${k} spread ${arms}`,
                );
              worst = Math.max(worst, error);
              samples++;
            }
          }
      }
    }
  }
  t.diagnostic(`${samples} joint coordinates, worst difference ${worst.toFixed(5)} mm`);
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
test("the shoulder mesh limits extreme area changes through Satin, Wipe, Run and Dance", async (t) => {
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
  for (const motion of [10, 6, 0, 2]) {
    const stride = motion === 0 ? 1 : 5;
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
    if (process.env.NATURUST_SWEEP) assert.equal(count, Math.ceil(steps / stride));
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

test("all other motions conserve swept volume on the same dense mesh, including landing and release", async (t) => {
  const { engine, actor, draw } = await rig(t);
  const api = engine.wasm;
  let peak = 0,
    count = 0;
  for (const motion of motionNames.keys()) {
    if (motionNames[motion] === "satin") continue;
    api.reset();
    const n = api.clip_len(motion),
      warm = api.warmup(motion);
    assert.equal(warm % n, 0);
    assert.ok(warm * api.interval(motion) >= 3.6 - 1e-10);
    for (let i = 0; i < warm; i++) engine.advance(motion, i);
    const stride = process.env.NATURUST_SWEEP ? 1 : Math.ceil(n / 7);
    for (let i = 0; i < n; i++) {
      engine.advance(motion, i);
      if (i % stride) continue;
      draw(motion, i);
      const error = maxAbs(sweptML(actor));
      if (!(error < 0.001)) assert.fail(`${error} mL residual in clip ${motion} at sample ${i}`);
      peak = Math.max(peak, error);
      count++;
    }
  }
  t.diagnostic(`${count} samples, maximum residual ${peak.toPrecision(4)} mL`);
});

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
  const area = labSettings({ search: "?map=area" });
  assert.equal(area.motionMap, true);
  assert.equal(area.metric, "area");
  assert.equal(labSettings({ search: "?map=other" }).motionMap, false);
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
    actor.surface(true, true, "area");
    assert.equal(actor.uniforms.nrNet.value, 3);
    assert.equal(actor.fringe.visible, false);
    assert.deepEqual(pos.array, corrected);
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

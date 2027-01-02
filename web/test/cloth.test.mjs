import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Box3, Euler, Vector3 } from "three";
import { labSettings, motionNames } from "../lab-settings.js";
import { zoomAt } from "../hands.js";
import { platform } from "../exercise.js";
import { panelStrain } from "../satin.js";
import { bridge } from "../jersey.js";
import { cameraState, Lenses, Paths, place } from "../stage.js";
import { Table, tableY } from "../table.js";

const { instance } = await WebAssembly.instantiate(
  await readFile(new URL("../../dist/naturust.wasm", import.meta.url)),
);
const api = instance.exports;
const paths = new Paths(api);

test("knit tension bridges hollows without moving the contact peaks or a neighbouring thread", () => {
  const knots = new Int32Array(7);
  for (const tension of [0, 0.5, 1]) {
    const support = [4, 8, 5, 2, 11, 3, 1];
    const taut = [4, 8, 9, 10, 11, 6, 1];
    for (const stride of [1, 3, 65]) {
      const surface = new Float32Array(7 * stride + 2).fill(-3);
      const expected = surface.slice();
      support.forEach((height, i) => {
        const k = 1 + i * stride;
        surface[k] = height;
        expected[k] = height + tension * (taut[i] - height);
      });
      bridge(surface, 1, support.length, stride, knots, tension);
      assert.deepEqual(surface, expected);
    }
  }
});

test("the bias-cut panel separates compression and shear from rigid motion", () => {
  const delta = new Float64Array(315);
  const strain = new Float64Array(delta.length);
  const rotation = new Euler(0.7, -0.3, 1.25);
  const move = new Vector3(27, 49, -12);
  for (const [width, height, slip] of [
    [1, 1, 0],
    [0.91, 1.04, 0],
    [1.06, 0.87, 0],
    [1, 1, 0.18],
  ]) {
    for (let row = 0; row <= 6; row++)
      for (let column = 0; column <= 14; column++) {
        const x = column / 7 - 1,
          v = row / 6;
        const rest = new Vector3(x * 145, 44 * x * x * (1 - v) - 247 * v, 0);
        const stretched = new Vector3(width * rest.x + slip * rest.y, height * rest.y, 0);
        stretched
          .applyEuler(rotation)
          .add(move)
          .sub(rest)
          .toArray(delta, 3 * (15 * row + column));
      }
    panelStrain(delta, strain);
    for (let k = 0; k < strain.length; k += 3) {
      assert.ok(Math.abs(strain[k] - (1 - width)) < 1e-10);
      assert.ok(Math.abs(strain[k + 1] - (1 - Math.hypot(height, slip))) < 1e-10);
      assert.ok(Math.abs(strain[k + 2] - 0.5 * width * slip) < 1e-10);
    }
  }
  panelStrain(null, strain);
  assert.ok(strain.every((x) => x === 0));
});

test("the close-up lens is shared and both strokes begin at the same mark", () => {
  const lenses = new Lenses(),
    settings = labSettings();
  const view = { yaw: 0, pitch: 0.026, zoom: 1, panX: 0, panY: 0 };
  for (const follow of [true, false]) {
    for (let motion = 0; motion < motionNames.length; motion++) {
      const camera = lenses.for({ ...settings, motion, follow }, true);
      assert.equal(camera, lenses.portrait);
      assert.ok(camera.isPerspectiveCamera);
    }
  }
  for (const [w, h] of [
    [840, 446],
    [320, 480],
    [576, 768],
  ]) {
    const shot = (motion) => {
      const { path } = paths.at(motion, 1);
      const camera = lenses.for({ ...settings, motion }, true);
      const { orientation, offset, scale } = place(
        camera,
        null,
        w,
        h,
        { ...settings, motion },
        view,
        [0, 0, 0],
        path,
        true,
      );
      return {
        orientation,
        offset,
        scale,
        lens: camera.projectionMatrix.clone(),
        gaze: [path.headPitch, path.headYaw, path.headRoll],
      };
    };
    assert.deepEqual(shot(6), shot(10));
  }
  assert.ok(Number.isNaN(api.table_pose(0, 0, 0)));
  assert.ok(Number.isNaN(api.table_pose(6, 600, 12)));
});

test("all three wipe paths keep the towel inside the active worktop", (t) => {
  assert.equal(tableY, 1000 * api.table_height());
  const table = new Table();
  const cloth = new Box3(),
    surface = new Box3();
  let count = 0,
    margin = Infinity;
  for (const motion of [10, 12, 6]) {
    for (let n = 0; n < api.clip_len(motion); n++) {
      table.follow(paths.at(motion, n + 1).path, motion === 12);
      assert.equal(table.bench.visible, motion !== 12);
      assert.equal(table.island.visible, motion === 12);
      table.group.updateMatrixWorld(true);
      surface.setFromObject(motion === 12 ? table.islandTop : table.top);
      cloth.setFromObject(table.cloth);
      assert.ok(Math.abs(surface.max.y - cloth.min.y) < 0.001);
      for (const key of ["x", "z"]) {
        margin = Math.min(margin, cloth.min[key] - surface.min[key], surface.max[key] - cloth.max[key]);
      }
      count++;
    }
  }
  assert.equal(count, 3410);
  assert.ok(margin > 9, `Insufficient clearance from the rounded edge: ${margin} mm`);
  t.diagnostic(`Minimum towel clearance over ${count} samples, ${margin.toFixed(1)} mm`);
});

test("panning a live camera and replaying a take keep the table and avatar together", () => {
  const ground = platform(),
    lenses = new Lenses();
  const settings = labSettings();
  const { path } = paths.at(10, 83);
  const viewer = { panX: 85, panY: -41, yaw: 0.43, pitch: 0.61, zoom: 1.21, panInPixels: true };
  for (const frame of ["beauty", "table", "full"]) {
    settings.frame = frame;
    const camera = lenses.for(settings, true);
    const position = (w, h, view) => {
      const { scale, offset } = place(camera, ground, w, h, settings, view, [0, 0, 0], path, true);
      assert.ok(ground.table.group.visible);
      return { scale, offset, table: ground.group.position.clone() };
    };
    const base = position(840, 458, { ...viewer, panX: 0, panY: 0 });
    const live = position(840, 458, viewer);
    const take = position(576, 768, cameraState({ ...viewer, scale: live.scale }));
    for (const key of ["offset", "table"]) {
      const shift = live[key].clone().sub(base[key]).multiplyScalar(live.scale);
      assert.ok(shift.distanceTo(new Vector3(85, 41, 0)) < 1e-7);
      assert.ok(live[key].distanceTo(take[key]) < 1e-7);
    }
  }
});
test("pinch and wheel zoom preserve the chosen point, including at 4x in a recording", () => {
  const camera = new Lenses().orthographic;
  const viewer = { panX: 13, panY: -81, zoom: 1, pitch: 0.03, yaw: 0.1, panInPixels: true };
  const settings = { ...labSettings(), motion: 7, frame: "full" };
  const { path } = paths.at(7, 14);
  const draw = (v, w = 820, h = 440) => place(camera, null, w, h, settings, v, [0, 0, 0], path, true);
  const x = -14,
    y = 76;
  const local = () =>
    new Vector3((x - viewer.panX) / draw(viewer).scale, (y - viewer.panY) / draw(viewer).scale, 0);
  const anchor = { ...viewer },
    point = local();
  for (const factor of [0.1, 1, 1.6, 2.4, 24]) {
    zoomAt(viewer, factor, x, y, anchor);
    assert.ok(local().distanceTo(point) < 1e-7);
  }
  assert.equal(viewer.zoom, 4);
  assert.ok(viewer.panY < -450);
  const live = draw(viewer);
  const take = draw(cameraState({ ...viewer, scale: live.scale }), 576, 768);
  assert.ok(live.offset.distanceTo(take.offset) < 1e-7);
  zoomAt(viewer, 0.25, x, y);
  assert.ok(local().distanceTo(point) < 1e-7);
});

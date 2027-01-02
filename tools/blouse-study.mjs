// Motion Lab's layered clothing study. The browser turntable and the
// headless measurement use the same fixed-rate samples and fitted meshes.
import { points } from "../web/engine.js";
import { labSettings } from "../web/lab-settings.js";
import { Paths } from "../web/stage.js";
import { rows } from "../web/garment.js";
import { join } from "../web/blouse.js";
import { sleeveColumns, sleeveRows } from "../web/sleeves.js";

export const studyLink =
  "?outfit=blouse&motion=pulse&view=solid&light=window&lightDirection=-50&elevation=32&volume=859.93&softness=1&damping=0.6&support=none&tab=fit#lab";
export const fps = 24;
export const frameCount = 15 * fps;

export function bake(engine) {
  const settings = labSettings(new URL(studyLink, "https://example.org/"));
  const { motion } = settings;
  const api = engine.wasm;
  const stepSize = 1 / (fps * api.interval(motion));
  if (!Number.isInteger(stepSize)) throw new Error("Motion must divide into whole solver steps.");
  engine.configure(settings);
  const paths = new Paths(api);
  const first = api.warmup(motion);
  let step = 0;
  // Store the response fields once. Camera, lighting and surface passes
  // have no say in the solver clock. Never wrap or seek at a camera cut.
  const frames = Array.from({ length: frameCount }, (_, i) => {
    for (; step <= first + i * stepSize; step++) engine.advance(motion, step);
    return {
      ...paths.at(motion, step, i / fps),
      moved: engine.moved.map((side) => side.slice()),
      contact: engine.contact,
      gaps: engine.gaps.slice(),
      panel: engine.panel.slice(),
    };
  });
  return { frames, rest: engine.rest, settings };
}

export function pose(actor, settings, { moved, path, phase, gaps, panel, contact }) {
  actor.update(moved, settings, path, phase, gaps, panel, contact);
  actor.group.updateMatrixWorld(true);
}

export const header =
  "frame,t_s,drive_y_mm,N3_left_y_mm,N3_right_y_mm,blouse_y_mm,blouse_z_mm,stay_y_mm,sleeve_left_y_mm,sleeve_right_y_mm";

// Follow fixed material coordinates on the skinned surfaces. Inverting the
// posed chest cancels stage translation, camera orbit and root calibration.
// The N3 columns are displacements, the garment columns local coordinates.
export function measure(actor, settings, frame, index) {
  const local = actor.chest.clone().invert();
  const p = actor.group.position.clone();
  const patch = (mesh, a, b, lo, hi, stride = rows + 1, start = 0) => {
    const center = p.clone().setScalar(0);
    for (let i = a; i <= b; i++)
      for (let j = lo; j <= hi; j++)
        center.add(
          mesh
            .getVertexPosition(start + i * stride + j, p)
            .applyMatrix4(mesh.matrixWorld)
            .applyMatrix4(local),
        );
    return center.divideScalar((1 + b - a) * (1 + hi - lo));
  };
  const { mesh, sleeves } = actor.garment;
  const bodice = patch(mesh, 25, 49, 7, 16);
  const stays = patch(mesh, 25, 49, join, join);
  const n3y = 3 * points.indexOf("N3") + 1;
  const control = settings.nedo === false ? frame.moved : actor.body.control;
  const offsets = control.map((side) => 1000 * side[n3y]);
  const stride = sleeveRows + 1,
    middle = sleeveRows / 2;
  const arms = [0, 1].map(
    (k) =>
      patch(sleeves.mesh, 0, sleeveColumns - 1, middle, middle, stride, k * (sleeveColumns + 1) * stride)
        .y,
  );
  return [index, index / fps, frame.path.y, ...offsets, bodice.y, bodice.z, stays.y, ...arms];
}

export function csv(row) {
  if (!row.every(Number.isFinite)) throw new Error("Non-finite measurement");
  return [row[0], ...row.slice(1).map((x) => x.toFixed(5))].join(",");
}

// Fit the fundamental on the exact sample grid. Positive phase lag means
// the landmark reaches its maximum after the chest. Report a signed lag
// within half a cycle. A constant signal has no meaningful phase.
export function pulseStats(rows, column) {
  if (!rows.length || rows.length % (fps / 2) !== 0)
    throw new Error("Phase requires complete cycles at 24 fps");
  const phase = (index) => {
    let sine = 0,
      cosine = 0;
    for (const row of rows) {
      const theta = 4 * Math.PI * row[1];
      sine += row[index] * Math.sin(theta);
      cosine += row[index] * Math.cos(theta);
    }
    return Math.hypot(sine, cosine) < 1e-8 ? null : Math.atan2(-cosine, sine);
  };
  const values = rows.map((row) => row[column]);
  const lag = phase(column),
    drive = phase(2);
  const angle = lag - drive;
  return {
    range: Math.max(...values) - Math.min(...values),
    lagMs:
      lag === null || drive === null
        ? null
        : (1000 * Math.atan2(Math.sin(angle), Math.cos(angle))) / (4 * Math.PI),
  };
}

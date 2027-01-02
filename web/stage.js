// Common camera and skeleton placement for live viewing and offline recording.
// All world-space coordinates are millimetres, including the floor and the
// displacement returned by the input controller.
import { Euler, Quaternion, Vector3, OrthographicCamera, PerspectiveCamera } from "three";
import { rigPath, tableMotion } from "./path.js";
import { lightingDefaults } from "./lighting.js";

const vec = (...a) => new Vector3(...a);
const rotation = (...angles) => new Quaternion().setFromEuler(new Euler(...angles, "YXZ"));
const rad = Math.PI / 180;
export const homePitch = 0.026;
// Keep separate camera transforms. Tracking the skull must never shift
// the fixed table camera after a user changes framing during a take.
const faceDistance = 940;
export const physicalKeys = [
  "volume",
  "condition",
  "softness",
  "damping",
  "motion",
  "speed",
  "outfit",
  "fabric",
  "arms",
  "frame",
  "follow",
  ...Object.keys(lightingDefaults),
  "lean",
  "turn",
  "tilt",
  "slack",
  "weightless",
  "nedo",
  "iterations",
  "feedback",
];
export function physicalSettings(state) {
  const settings = Object.fromEntries(physicalKeys.map((k) => [k, state[k] ?? lightingDefaults[k]]));
  if (state.glass && state.mode !== "points") {
    // Presets start at the first frame. A Take records the actual pose
    // separately, including a grab or release halfway through a loop.
    const { angle, depth, x, y, loop } = state.glass;
    settings.glass = { angle, depth, x, y, loop };
  }
  return settings;
}
export function readBody(api) {
  return [0, 1, 2].map((i) => api.body_offset(i));
}
export function cameraState(v) {
  return {
    yaw: v.yaw,
    pitch: v.pitch,
    zoom: v.zoom,
    panX: v.panX / v.scale || 0,
    panY: v.panY / v.scale || 0,
  };
}
export class Paths {
  constructor(api) {
    this.api = api;
    this.clips = new Map();
  }
  at(motion, step, seconds) {
    if (!this.clips.has(motion)) this.clips.set(motion, rigPath(this.api, motion));
    const loop = this.clips.get(motion);
    const i = Math.max(0, step - 1) % loop.length;
    // The skeleton loops every stride. Expression time excludes solver
    // warmup and can continue over multiple strides, even when recording.
    const time = seconds ?? Math.max(0, step - 1) * this.api.interval(motion);
    const cue = (k) => this.api.face_cue(motion, time, k);
    const path = {
      ...loop[i],
      eyelid: cue(0),
      jaw: cue(1),
      smile: cue(2),
      lookDown: cue(3),
      lookSide: cue(4),
    };
    return { path, phase: i / loop.length };
  }
}

export class Lenses {
  orthographic = new OrthographicCamera();
  portrait = new PerspectiveCamera();
  headshot = new PerspectiveCamera();
  for(settings, actor) {
    if (actor && settings.frame === "face") return this.headshot;
    return actor && settings.frame === "beauty" ? this.portrait : this.orthographic;
  }
}

export function place(camera, ground, w, h, state, view, body, path, actor, points = false) {
  const { motion, frame, follow } = state;
  const upright = follow && (motion === 0 || motion === 7) && actor;
  const push = follow && motion === 9 && actor;
  const jump = follow && motion === 8 && actor;
  const full = actor && frame === "full",
    portrait = actor && frame === "portrait",
    face = actor && frame === "face";
  const wiping = follow && tableMotion(motion) && actor;
  const counter = wiping && frame === "table";
  const kitchen = counter && motion === 12;
  const closeup = actor && frame === "beauty";
  const contact = actor && frame === "contact";
  // Tall panels and the two MP4 formats have enough room for a full
  // portrait above the glass. Wide panels stay centred on the contact.
  const tall = contact && !points && h / w >= 1.2;
  const track = follow && !upright;
  const centered = push && !full;
  const [width, height] = points
    ? [495, 295]
    : contact
      ? [tall ? 635 : 570, 485]
      : full
        ? push
          ? [2230, 1250]
          : jump
            ? [1150, 2240]
            : [1120, 2050]
        : face
          ? [428, 507]
          : counter
            ? kitchen
              ? [597, 879]
              : [835, 1195]
            : portrait
              ? motion === 2
                ? [1080, 1260]
                : [618, 965]
              : closeup
                ? [404, 728]
                : [560, 502];
  const scale = Math.min(w / width, h / height) * view.zoom;
  if (camera.isPerspectiveCamera) {
    const distance = face ? faceDistance : 470;
    camera.position.set(0, 0, distance);
    camera.fov = (2 * Math.atan(h / (2 * scale * distance))) / rad;
    camera.aspect = w / h;
    camera.near = 5;
  } else {
    camera.left = -w / (2 * scale);
    camera.right = -camera.left;
    camera.top = h / (2 * scale);
    camera.bottom = -camera.top;
    camera.position.set(0, 0, 2850);
  }
  camera.far = 5200;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // Ride with the thorax in Contact view. Global translation and tilt
  // cancel out in that frame, but still drive the solver, the skeleton and
  // the fabric. Leave the hands, shake, orbit, pan and zoom independent.
  if (contact) {
    if (ground) ground.group.visible = false;
    const orientation = new Quaternion().setFromEuler(
      new Euler(view.pitch + 0.21, view.yaw + 0.22, 0, "XYZ"),
    );
    const offset = vec(...body)
      .sub(vec(0, 0, 100))
      .applyQuaternion(orientation);
    if (tall) offset.y -= Math.max(0, 575 - (h * width) / (2 * w)) / view.zoom;
    const perMM = view.panInPixels ? scale : 1;
    offset.x += view.panX / perMM;
    offset.y -= view.panY / perMM;
    return { scale, orientation, offset };
  }
  const angle = new Quaternion().setFromEuler(
    new Euler(
      view.pitch +
        (face
          ? push
            ? -0.92
            : 0
          : push
            ? 0.19
            : kitchen
              ? 0.286 - homePitch
              : counter
                ? 0.25
                : full
                  ? 0.11
                  : closeup
                    ? 0.139
                    : 0),
      view.yaw + (push ? (face ? 0.41 : 1.14) : 0),
      0,
      "XYZ",
    ),
  );
  const torso = rotation(
    state.lean * rad + (track ? path.pitch : 0),
    state.turn * rad + (track ? path.yaw : 0),
    state.tilt * rad + (track ? path.roll : 0),
  );
  const orientation = angle.clone().multiply(torso);
  const center = full
    ? push
      ? -900
      : jump
        ? -260
        : -354
    : kitchen
      ? -130
      : counter
        ? -2
        : portrait
          ? motion === 2
            ? -52
            : 110
          : closeup
            ? wiping
              ? 31
              : 106
            : actor
              ? -20
              : 0;
  // Keep the lens fixed. The table is farther along the floor than the
  // standing mark. Orbit around the performer, not the camera's near plane.
  const pivot = closeup && wiping ? 268 : 0;
  const rotated = !full && !centered && Math.abs(state.tilt) + Math.abs(state.lean) > 40;
  const anchor = vec(0, -center, 0).applyQuaternion(rotated ? orientation : angle);
  if (pivot) anchor.sub(vec(0, 0, pivot).applyQuaternion(angle));
  if (closeup) anchor.z -= 100;
  // Live pointer deltas use CSS pixels. A recorded camera already
  // contains millimetres, independent of the export resolution.
  const perMM = view.panInPixels ? scale : 1;
  anchor.x += view.panX / perMM;
  anchor.y -= view.panY / perMM;
  const offset = anchor.clone();
  if (track && !(motion === 9 && !actor)) {
    const move = vec(path.x, path.y, path.z);
    if (centered) move.sub(vec(0, -925, 490));
    offset.add(move.applyQuaternion(angle));
  }
  offset.add(vec(...body).applyQuaternion(orientation));
  if (ground) {
    ground.group.visible = !!(full || wiping);
    ground.side.visible = ground.shadow.visible = !!full;
    ground.table.group.visible = !!wiping;
    if (wiping) ground.table.follow(path, motion === 12);
    ground.group.quaternion.copy(angle);
    ground.group.position.copy(anchor);
    ground.shadow.scale.set(push ? 412 : 365, push ? 1150 : 275, 1);
    ground.shadow.material.uniforms.strength.value = jump ? Math.max(0.2, 1 - path.lift / 200) : 1;
  }
  // The skull moves relative to the thorax. Sample its actual transform
  // after posing, so a guide and a live orbit frame the same expression.
  // Keep manual pan and body gestures independent of the camera target.
  const aim = face
    ? () => {
        const head = vec(0.003, 1.54, 0.008)
          .applyMatrix4(actor.headBind)
          .applyMatrix4(actor.head.matrixWorld);
        const gesture = vec(...body).applyQuaternion(orientation);
        camera.position.x = head.x - view.panX / perMM - gesture.x;
        camera.position.z = head.z + faceDistance - gesture.z;
        // Project the far crown as well. Leave room for the bun as the head
        // bows, easing through the point where it rises above the hairline.
        const bun = vec(0.003, 1.663, -0.139)
          .applyMatrix4(actor.headBind)
          .applyMatrix4(actor.head.matrixWorld);
        const distanceScale = (camera.position.z - bun.z) / faceDistance;
        const excess = bun.y - head.y + 70 - 216 * distanceScale;
        const rise = 0.5 * (excess + Math.hypot(excess, 12));
        camera.position.y = head.y - 70 + rise + view.panY / perMM - gesture.y;
        camera.updateMatrixWorld();
      }
    : null;
  return { scale, orientation, offset, aim };
}

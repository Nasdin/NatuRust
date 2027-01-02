import { cameraState, physicalSettings, readBody } from "./stage.js";

// MiniMax H3 reads reference frames at 24 Hz regardless of container metadata.
export const takeFps = 24;
export const takeSeconds = 5;

// A display can miss many frames while a tab remains visible. Advance the
// real solver through the gap, sampling intermediate poses for the encoder.
// Only the last pose needs a display render. Outside a recording keep the
// normal 250 ms limit on catch-up work.
export function advanceDisplay(previous, now, step, capture) {
  const elapsed = Math.max(0, (now - previous) / 1000);
  if (!capture) return step(Math.min(0.25, elapsed));
  const seconds = Math.min(takeSeconds, elapsed);
  const parts = Math.max(1, Math.ceil(seconds * takeFps));
  const dt = seconds / parts;
  for (let i = 1; i < parts; i++) {
    step(dt);
    capture(previous + 1000 * dt * i);
  }
  step(dt);
}

// A plane turning through a large angle does not follow a chord. Blend
// its clearance from the moving surface, then rebuild the tangent offset
// from the recorded slide just as Face::new does in the solver.
function replayGlass(a, b, moved, blend, numbers, offset) {
  const first = a.contact.glass,
    last = b.contact.glass;
  if (!first || !last || first === last) return first;
  const pose = numbers(first, last);
  if (first[0] === last[0] && first[9] === last[9]) return pose;
  pose[2] = offset(pose[0], pose[1], pose[9]);
  function support(face, delta) {
    const radians = (face[0] * Math.PI) / 180;
    const s = Math.sin(radians),
      c = Math.cos(radians);
    let furthest = 0;
    for (let i = 0; i < 2; i++) {
      const rest = a.rest[i],
        side = delta[i];
      for (let j = 0; j < side.length; j += 3) {
        const x = 1000 * (rest[j] + side[j]);
        const z = 1000 * (rest[j + 2] + side[j + 2]);
        const y = 1000 * (rest[j + 1] + side[j + 1]);
        const u = Math.max(0, Math.abs(c * x - s * z - face[2]) - face[4]);
        const v = Math.max(0, Math.abs(y - face[3]) - face[5]);
        furthest = Math.max(furthest, s * x + c * z - (u * u + v * v) / 22);
      }
    }
    return furthest;
  }
  const clearance = pose[1] - blend(support(first, a.moved), support(last, b.moved));
  pose[1] = support(pose, moved) + clearance;
  pose[2] = offset(pose[0], pose[1], pose[9]);
  return pose;
}

// Record the evaluated simulation, never a webcam or a screen. Store up to
// 60 model samples/s and resample at the video codec's exact timestamps.
export class Take {
  constructor(start, settings) {
    this.start = start;
    this.initial = physicalSettings(settings);
    this.frames = [];
  }

  capture(now, settings, viewer, pose = viewer.pose) {
    const t = Math.max(0, (now - this.start) / 1000);
    const { engine } = viewer;
    const last = this.frames.at(-1);
    if (!last || t >= takeSeconds || t - last.t >= 1 / 60 - 0.0008) {
      this.glassOffset ??= engine.wasm.glass_offset;
      this.frames.push({
        t: last ? t : 0,
        settings: physicalSettings(settings),
        view: cameraState(viewer),
        step: pose,
        body: readBody(engine.wasm),
        contact: engine.contact,
        rest: engine.rest,
        gaps: engine.gaps.slice(),
        panel: engine.panel?.slice(),
        moved: engine.moved.map((side) => side.slice()),
      });
    }
    return Math.max(0, takeSeconds - t);
  }

  at(t) {
    if (!this.frames.length) throw new Error("The recording has no frames.");
    const i = this.frames.findIndex((f) => f.t > t);
    if (i < 0) return this.frames.at(-1);
    if (i === 0) return this.frames[0];
    const a = this.frames[i - 1],
      b = this.frames[i];
    // A deliberate seek starts a new shot. Never interpolate through the
    // skipped time or mistake a reverse scrub for the end of a loop.
    if (a.step.segment !== b.step.segment) return a;
    if (
      [
        "motion",
        "volume",
        "condition",
        "frame",
        "follow",
        "feedback",
        "outfit",
        "iterations",
        "nedo",
      ].some((k) => a.settings[k] !== b.settings[k])
    )
      return a;
    if (t === a.t) return a;
    const f = (t - a.t) / (b.t - a.t);
    const blend = (x, y) => x + (y - x) * f;
    const numbers = (x, y) => x.map((n, k) => blend(n, y[k]));
    const record = (x, y) =>
      Object.fromEntries(
        Object.entries(x).map(([k, v]) => [k, typeof v === "number" ? blend(v, y[k]) : v]),
      );
    const p = a.step.path,
      q = b.step.path;
    const path = record(p, q);
    if (p.hands) path.hands = p.hands.map((v, i) => numbers(v, q.hands[i]));
    const w = b.step.phase < a.step.phase ? 1 : 0;
    // Dance ends one revolution from its first sample. Treat both sides
    // of the seam as the same heading when a video frame straddles it.
    if (w && p.spin !== undefined) {
      for (const k of ["spin", "yaw", "headYaw"]) path[k] = blend(p[k], q[k] - 2 * Math.PI);
    }
    const moved = a.moved.map((side, i) => numbers(side, b.moved[i]));
    return {
      t,
      view: record(a.view, b.view),
      body: numbers(a.body, b.body),
      contact: {
        pressing: a.contact.pressing || b.contact.pressing,
        plane: blend(a.contact.plane, b.contact.plane),
        turns:
          a.contact.turns && b.contact.turns ? numbers(a.contact.turns, b.contact.turns) : undefined,
        glass: replayGlass(a, b, moved, blend, numbers, this.glassOffset),
        response:
          a.contact.response && b.contact.response
            ? numbers(a.contact.response, b.contact.response)
            : undefined,
      },
      settings: record(a.settings, b.settings),
      step: { phase: blend(a.step.phase, b.step.phase + w) % 1, path },
      gaps: numbers(a.gaps, b.gaps),
      panel: a.panel && b.panel ? numbers(a.panel, b.panel) : undefined,
      moved,
    };
  }
}

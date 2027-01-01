import { cameraState, physicalSettings, readBody } from "./stage.js";

// Record the evaluated simulation, never a webcam or a screen. Store up to
// 60 model samples/s and resample at the video codec's exact timestamps.
export class Take {
  constructor(start, settings) {
    this.start = start;
    this.initial = physicalSettings(settings);
    this.frames = [];
  }

  capture(now, settings, viewer) {
    const t = Math.max(0, (now - this.start) / 1000);
    const { engine, pose } = viewer;
    const last = this.frames.at(-1);
    if (!last || t >= 5 || t - last.t >= 1 / 60 - 0.0008) {
      this.frames.push({
        t: last ? t : 0,
        settings: physicalSettings(settings),
        view: cameraState(viewer),
        step: pose,
        body: readBody(engine.wasm),
        contact: engine.contact,
        gaps: engine.gaps.slice(),
        panel: engine.panel?.slice(),
        moved: engine.moved.map((side) => side.slice()),
      });
    }
    return Math.max(0, 5 - t);
  }

  at(t) {
    if (!this.frames.length) throw new Error("The recording has no frames.");
    const i = this.frames.findIndex((f) => f.t > t);
    if (i < 0) return this.frames.at(-1);
    if (i === 0) return this.frames[0];
    const a = this.frames[i - 1],
      b = this.frames[i];
    if (
      ["motion", "volume", "condition", "frame", "follow"].some((k) => a.settings[k] !== b.settings[k])
    )
      return a;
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
    return {
      t,
      view: record(a.view, b.view),
      body: numbers(a.body, b.body),
      contact: {
        pressing: a.contact.pressing || b.contact.pressing,
        plane: blend(a.contact.plane, b.contact.plane),
        response:
          a.contact.response && b.contact.response
            ? numbers(a.contact.response, b.contact.response)
            : undefined,
      },
      settings: record(a.settings, b.settings),
      step: { phase: blend(a.step.phase, b.step.phase + w) % 1, path },
      gaps: numbers(a.gaps, b.gaps),
      panel: a.panel && b.panel ? numbers(a.panel, b.panel) : undefined,
      moved: a.moved.map((side, i) => numbers(side, b.moved[i])),
    };
  }
}

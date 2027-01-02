// Keep the graph and the solver on the same sample, both during playback
// and while dragging the timeline. The live and cached rows are immutable.
export function gapStats(samples) {
  const sides = [],
    center = [];
  for (let i = 0; i < samples.length; i++) (Math.abs(i - 37) <= 7 ? center : sides).push(samples[i]);
  const median = (items) => {
    items.sort((a, b) => a - b);
    const k = Math.floor(items.length / 2);
    return items.length % 2 ? items[k] : (items[k - 1] + items[k]) / 2;
  };
  return [median(center), median(sides)];
}

export function appendSample(engine, history, t) {
  history.push({
    t,
    gap: gapStats(engine.gaps),
    force: engine.fabricLoad,
    xyz: engine.moved.map((v) => v.slice()),
  });
  while (history.length && history[0].t < t - 3) history.shift();
}

export class Timeline {
  constructor(engine) {
    this.engine = engine;
    this.rows = [];
  }

  seek(state, index, history) {
    const { engine, rows } = this;
    const api = engine.wasm;
    const { motion, volume, condition, softness, damping, arms, follow, slack, lean, tilt, weightless } =
      state;
    const count = api.clip_len(motion);
    if (!Number.isInteger(index) || index < 0 || index >= count)
      throw new RangeError("Unknown motion frame.");
    const dt = api.interval(motion);
    const pre = api.warmup(motion);
    // View, colour, playback speed and post-solve visualization controls
    // have no effect on the physical trajectory, so they can reuse it.
    const key = JSON.stringify([
      motion,
      volume,
      condition,
      softness,
      damping,
      arms,
      follow,
      slack,
      state.feedback,
      state.outfit,
      lean,
      tilt,
      weightless,
    ]);
    const stride = Math.ceil(count / 64);
    const slot = Math.min(Math.floor(index / stride), rows.length - 1);
    let start;
    history.length = 0;
    if (key === this.key && slot >= 0 && engine.restore(slot)) {
      history.push(...rows[slot]);
      start = slot * stride + 1;
    } else {
      this.key = key;
      rows.length = 0;
      api.reset();
      // Plot precisely three seconds of real samples, including pre-roll.
      start = -Math.min(pre, Math.floor(3 / dt));
      for (let i = 0; i < pre + start; i++) engine.advance(motion, i);
    }
    for (let i = start; i <= index; i++) {
      engine.advance(motion, pre + i);
      appendSample(engine, history, i * dt);
      if (i >= 0 && i % stride === 0) {
        if (!api.save_checkpoint(i / stride)) throw new Error("Could not save the animation frame.");
        rows.push(history.slice());
      }
    }
    return { step: pre + index + 1, time: index * dt };
  }
}

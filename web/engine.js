import { asset } from "./assets.js";
import { study } from "./pattern.js";
// The host schedules solver steps and reads the 38 control points,
// the interaction response, and the fabric from WebAssembly memory.
export const points = [
  "T1",
  "T2",
  "U1",
  "U2",
  "U3",
  "U4",
  "U5",
  "M1",
  "M2",
  "M3",
  "M4",
  "M5",
  "N1",
  "N2",
  "N3",
  "N4",
  "N5",
  "B2",
  "B3",
];
export const volumes = [100, 200, 300, 400, 534.21, 635.07, 743.54, 859.93, 984.55];
// The solver tables stay discrete. The avatar adds one interpolated preset.
export const animationVolumes = [...volumes, 750].sort((a, b) => a - b);
export const conditions = ["none", "bra", "sports", "bikini"];
// Reset, deep links and local recordings start with the same fit.
// Keep native calibration and parity tests at their original unit gains.
export const defaultFit = Object.freeze({
  volume: 750,
  condition: "none",
  softness: 1.5,
  damping: 1,
});

export class Engine {
  constructor(instance, module) {
    this.module = module;
    this.wasm = instance.exports;
  }

  fork() {
    return new Engine(new WebAssembly.Instance(this.module), this.module);
  }

  configure({
    volume,
    condition,
    softness,
    damping,
    slack,
    feedback = false,
    outfit,
    lean = 0,
    tilt = 0,
    weightless = false,
    arms,
    follow,
  }) {
    const index = conditions.indexOf(condition);
    // Both the 3D figure and photo mesh use the adult rig.
    if (!this.wasm.configure(volume, index, softness, damping, 1)) {
      throw new RangeError("Unsupported model or tuning");
    }
    this.panelView = this.gapView = this.frameViews = undefined;
    if (slack != null) this.setGarment({ outfit, slack, feedback });
    this.armPose({ arms, follow });
    if (lean || tilt || weightless) this.pose({ lean, tilt, weightless });
    this.rest = [this.read(0, true).slice(), this.read(1, true).slice()];
  }

  restore(slot) {
    if (!this.wasm.restore_checkpoint(slot)) return false;
    // Restoring replaces the allocated cloth arrays even if the WASM
    // memory buffer itself did not grow.
    this.panelView = this.gapView = this.frameViews = undefined;
    return true;
  }

  armPose({ arms = 24, follow = true }) {
    if (!this.wasm.arm_pose(arms, follow)) throw new RangeError("Invalid arm spread");
  }

  pose({ lean, tilt, weightless }) {
    if (
      !this.wasm.body_pose((lean * Math.PI) / 180, (tilt * Math.PI) / 180) ||
      !this.wasm.weightless(Number(weightless))
    )
      throw new RangeError("Invalid body orientation");
  }

  setGarment({ outfit, slack, feedback }) {
    this.setDrape(slack);
    if (!this.wasm.garment_pattern(Number(outfit === "blouse")))
      throw new RangeError("Could not fit the cloth pattern.");
    // A different cut changes the NeDO graph even at constant volume.
    // Finish allocations before the renderer borrows any panel or skin views.
    this.wasm.refine_buffer();
    this.setFeedback(feedback && !study(outfit));
  }

  setDrape(slack) {
    if (!this.wasm.drape(slack)) throw new RangeError("Choose a fabric drape between 0 and 1.");
  }

  setFeedback(enabled) {
    if (!this.wasm.fabric_feedback(Number(enabled)))
      throw new RangeError("Invalid cloth feedback setting.");
  }

  get fabricLoad() {
    const f = this.wasm.fabric_force;
    return [0, 1].map((side) => Math.hypot(f(side, 0), f(side, 1), f(side, 2)));
  }

  read(side, rest) {
    const address = this.wasm.frame(side, rest);
    if (!address) throw new Error("Initialize the model first");
    return new Float64Array(this.wasm.memory.buffer, address, 57);
  }

  // Lazy initialisation of a motion or a new fit can grow WASM memory.
  // Reacquire views at the point of use, even outside the animation loop.
  get moved() {
    if (this.frameViews?.[0].buffer !== this.wasm.memory.buffer)
      this.frameViews = [this.read(0, false), this.read(1, false)];
    return this.frameViews;
  }

  setGlass(glass) {
    if (!glass) return this.wasm.glass_clear();
    const { angle, depth, x, y, loop } = glass;
    if (
      ![angle, depth, x, y].every(Number.isFinite) ||
      !this.wasm.glass_set(angle, depth, x, y, Number(!!loop), glass.seconds ?? 0)
    )
      throw new RangeError("Invalid glass position.");
  }

  // Use only after loading a fresh, free pose. Direct manipulation goes
  // through setGlass so that motion and release keep their inertia.
  restoreGlass(glass, paused = false) {
    this.setGlass(glass);
    if (glass && !this.wasm.glass_restore(paused)) throw new RangeError("Invalid glass time.");
  }

  get glass() {
    const ptr = this.wasm.glass_pose();
    // This pose is also the collision surface for recorded frames.
    return ptr ? new Float64Array(this.wasm.memory.buffer, ptr, 10).slice() : null;
  }

  get contact() {
    const address = this.wasm.live_offsets();
    // Record a snapshot so a saved gesture cannot change on a later frame.
    const response = address
      ? new Float64Array(this.wasm.memory.buffer, address, 14 * 3).slice()
      : undefined;
    const swing = this.wasm.live_swing();
    return {
      pressing: !!this.wasm.interacting(),
      plane: this.wasm.contact_offset(),
      response,
      swing: swing ? new Float64Array(this.wasm.memory.buffer, swing, 6).slice() : undefined,
      glass: this.glass,
      turns: [this.wasm.glass_arm(0), this.wasm.glass_arm(1)],
    };
  }

  get gaps() {
    if (this.gapView?.buffer !== this.wasm.memory.buffer) {
      const address = this.wasm.neckline();
      this.gapView = address ? new Float64Array(this.wasm.memory.buffer, address, 75) : undefined;
    }
    return this.gapView;
  }

  get panel() {
    if (this.panelView?.buffer !== this.wasm.memory.buffer) {
      const address = this.wasm.panel();
      this.panelView = address
        ? new Float64Array(this.wasm.memory.buffer, address, 15 * 7 * 3)
        : undefined;
    }
    return this.panelView;
  }

  advance(clip, frame) {
    if (!this.wasm.play(clip, frame)) throw new Error("Could not advance motion");
  }

  hold(dt, { pitch = 0, roll = 0, arm = 0 } = {}) {
    if (!this.wasm.hold(dt, pitch, roll, arm)) throw new Error("Could not hold the current pose");
  }

  tune({ softness, damping }) {
    if (!this.wasm.tune(softness, damping)) throw new RangeError("Invalid tuning");
  }
}

// Validate a one-instruction module (i32.const 0, i8x16.splat). The
// capability probe performs no downloads and needs no user-agent list.
export function engineUrl(wasm = WebAssembly) {
  const simd = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 8, 1, 6, 0, 65, 0, 253, 15, 11,
  ]);
  return wasm.validate(simd) ? "./naturust-simd.wasm" : "./naturust.wasm";
}

export async function loadEngine(url) {
  const path = url ?? engineUrl();
  try {
    return await instantiate(path);
  } catch (error) {
    // If a newer vector build has not reached the cache yet, keep the
    // lab available. Always respect an explicitly requested module.
    if (url != null || path === "./naturust.wasm") throw error;
    return instantiate("./naturust.wasm");
  }
}

async function instantiate(url) {
  const response = await fetch(asset(url));
  if (!response.ok) throw new Error("WebAssembly download failed (" + response.status + ")");
  const streaming =
    WebAssembly.instantiateStreaming &&
    response.headers.get("Content-Type")?.startsWith("application/wasm");
  const { instance, module } = streaming
    ? await WebAssembly.instantiateStreaming(response)
    : await WebAssembly.instantiate(await response.arrayBuffer());
  return new Engine(instance, module);
}

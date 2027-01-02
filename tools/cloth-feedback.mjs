// Reproduce the two runs shown in assets/cloth-feedback.mp4 without WebGL.
// Compare the solver samples exported to CSV, before display refinement.
import { readFile } from "node:fs/promises";
import { Engine, points } from "../web/engine.js";
import { labSettings } from "../web/lab-settings.js";

// This published comparison samples 150 frames, independent of the lab recorder.
const fps = 30,
  seconds = 5;
const module = await WebAssembly.compile(
  await readFile(new URL("../dist/naturust.wasm", import.meta.url)),
);
const off = new Engine(new WebAssembly.Instance(module), module);
const on = off.fork();
const settings = labSettings({
  search: "?motion=satin&outfit=dress&slack=0.08&volume=750&support=none",
});
const { motion } = settings;
const dt = off.wasm.interval(motion);
const n3 = 3 * points.indexOf("N3");

for (const e of [off, on]) {
  e.configure({ ...settings, feedback: e === on });
  for (let i = 0; i < e.wasm.warmup(motion); i++) e.advance(motion, i);
}

console.log("frame,t_s,cloth_left_N,cloth_right_N,shift_left_N3_mm,shift_right_N3_mm");
for (let i = 0, step = 0; i < fps * seconds; i++) {
  const t = i / fps;
  // Match the paired reference recordings, including the first step at t = 0.
  for (; step <= Math.floor(t / dt); step++) {
    off.advance(motion, step);
    on.advance(motion, step);
  }
  const shift = on.moved.map((side, k) => {
    const reference = off.moved[k];
    const delta = side.slice(n3, n3 + 3).map((v, j) => 1000 * (v - reference[n3 + j]));
    return Math.hypot(...delta);
  });
  console.log([i, ...[t, ...on.fabricLoad, ...shift].map((v) => v.toFixed(6))].join(","));
}

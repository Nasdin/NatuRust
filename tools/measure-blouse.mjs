// Run after the web build. Uses the actual rig without decoding its textures.
import { readFile } from "node:fs/promises";
import { Athlete } from "../web/athlete.js";
import { Engine } from "../web/engine.js";
import { checkCloth } from "../web/test/cloth-contact.mjs";
import { loadFigure } from "../web/test/figure.mjs";
import { bake, csv, header, measure, pose, pulseStats } from "./blouse-study.mjs";

const check = process.argv.includes("--check");
const mod = await WebAssembly.compile(
  await readFile(new URL("../dist/naturust-simd.wasm", import.meta.url)),
);
const engine = new Engine(new WebAssembly.Instance(mod), mod);
const { scene, animations } = await loadFigure();
const actor = new Athlete(scene, animations, engine.wasm);
const { settings, rest, frames } = bake(engine);
actor.fit(rest, settings.volume);
const rows = [];
for (const [i, frame] of frames.entries()) {
  pose(actor, settings, frame);
  if (check) checkCloth(actor, i);
  rows.push(measure(actor, settings, frame, i));
}
actor.dispose();
if (process.argv.includes("--summary")) {
  console.log("signal,range_mm,lag_ms");
  const labels = header.split(",");
  for (let i = 2; i < labels.length; i++) {
    const { range, lagMs } = pulseStats(rows, i);
    console.log([labels[i], range.toFixed(5), lagMs?.toFixed(3) ?? ""].join(","));
  }
} else {
  console.log(header);
  for (const row of rows) console.log(csv(row));
}

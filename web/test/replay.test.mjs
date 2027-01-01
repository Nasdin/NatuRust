import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Engine, defaultFit } from "../engine.js";
import { references, compare, trace, tableCSV } from "../replay.js";

const load = (file) => readFile(new URL("../../" + file, import.meta.url));
const refs = references(await load("dist/replay.zip"));
const module = await WebAssembly.compile(await load("dist/naturust.wasm"));
const lab = new Engine(new WebAssembly.Instance(module), module);
lab.configure(defaultFit);

test("all 52 browser replays reproduce native ranges, component RMSE and quality flags", async () => {
  const rows = (await load("validation/results.csv")).toString().trim().split(/\r?\n/).slice(1);
  const engine = lab.fork();
  assert.equal(refs.cases.length, 52);
  assert.equal(refs.cases.filter((c) => c.quality === "doubtful").length, 6);
  assert.equal(new Set(refs.cases.map((c) => [c.key, c.volume, c.condition].join("/"))).size, 52);
  const before = lab.moved[0].slice();
  for (const [index, record] of refs.cases.entries()) {
    const { volume, condition, key, role, quality } = record;
    const sample = compare(engine, refs, record);
    const { rangeRust, rangeFEM, r } = trace(sample);
    assert.ok(r <= 1 && r >= -1);
    const n = key === "dance" ? 330 : key === "run_unseen" ? 111 : 123;
    assert.equal(sample.times.length, n);
    const scores = [rangeFEM, rangeRust, sample.rmse].map((v) => v.toFixed(3));
    assert.equal(
      [volume, condition, key.split("_")[0], role, ...scores, quality].join(","),
      rows[index],
    );
  }
  assert.deepEqual(lab.moved[0], before);
});

test("frame timestamps and every exported column correspond to the selected trajectories", () => {
  const sample = compare(lab.fork(), refs, refs.cases[1]);
  const rows = tableCSV(sample)
    .trim()
    .split("\n")
    .map((line) => line.split(","));
  assert.equal(rows.length, 112);
  assert.equal(rows[0].length, 115);
  for (let k = 0; k < 57; k++) {
    const t = trace(sample, Math.floor(k / 3), k % 3);
    for (let i = 0; i < 111; i++) {
      assert.equal(Number(rows[i + 1][0]), sample.times[i]);
      assert.equal(Number(rows[i + 1][2 * k + 1]), t.a[i]);
      assert.equal(Number(rows[i + 1][2 * k + 2]), t.b[i]);
    }
  }
  assert.equal(rows[0][87], "N3_y_rust_mm");
});

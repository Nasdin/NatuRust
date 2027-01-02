import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { conditions, Engine, engineUrl, loadEngine } from "../engine.js";
import { dress, motionNames, labSettings, iterationOptions } from "../lab-settings.js";
import { styles, study } from "../pattern.js";
import { physicalSettings } from "../stage.js";
import { Timeline } from "../timeline.js";

const load = async (name) =>
  WebAssembly.compile(await readFile(new URL("../../dist/" + name, import.meta.url)));
const portable = await load("naturust.wasm");
const simd = await load("naturust-simd.wasm");
function start(settings, module = simd) {
  const e = new Engine(new WebAssembly.Instance(module), module);
  e.configure(settings);
  return e;
}

test("the browser selects one compatible module and both solve the same 157-node problem", () => {
  assert.equal(engineUrl({ validate: () => false }), "./naturust.wasm");
  assert.equal(engineUrl(), "./naturust-simd.wasm");
  const s = labSettings({ search: "?motion=satin&slack=0.45" });
  const run = (module) => {
    const e = start(s, module);
    const api = e.wasm;
    for (let n = 0; n < 180; n++) e.advance(s.motion, n);
    // Preparing this fit can grow WASM memory and detach the old buffer.
    const ptr = api.refine_buffer();
    const x = new Float64Array(api.memory.buffer, ptr, 3 * 157);
    x.fill(0.0015, 0, 42);
    x.set(e.moved[0], 42);
    x.set(e.moved[1], 99);
    x.set(
      e.panel.map((v) => v * 0.001),
      156,
    );
    const initial = x.slice();
    let decrease = 0;
    const proposals = [];
    for (const count of iterationOptions) {
      x.set(initial);
      const reduction = api.refine_iterations(s.slack, count);
      assert.equal(api.refine_stat(0), 157);
      assert.equal(api.refine_stat(1), count);
      assert.ok(api.refine_stat(2) > 0 && api.refine_stat(2) <= count);
      assert.equal(reduction, api.refine_stat(3) - api.refine_stat(4));
      assert.ok(api.refine_stat(5) > 0);
      assert.ok(reduction > 0 && reduction >= decrease);
      decrease = reduction;
      assert.ok(x.every(Number.isFinite));
      for (const start of [42, 99])
        assert.deepEqual(x.slice(start, start + 6), initial.slice(start, start + 6));
      proposals.push({ count, reduction, final: x.slice() });
    }
    assert.ok(proposals[2].reduction > proposals[0].reduction);
    x.set(initial);
    api.refine(s.slack);
    assert.deepEqual(x, proposals[2].final);
    return proposals;
  };
  const a = run(portable),
    b = run(simd);
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i].reduction - b[i].reduction) < 1e-10);
    assert.ok(a[i].final.every((x, j) => Math.abs(x - b[i].final[j]) < 1e-9));
  }
});

test("a missing vector build falls back to the matching portable build", async (t) => {
  const requests = [];
  globalThis.document = { querySelector: () => ({ src: "https://example.org/demo/app.js?v=abc123" }) };
  t.after(() => {
    delete globalThis.document;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    if (url.includes("-simd")) return new Response(null, { status: 404 });
    return new Response(await readFile(new URL("../../dist/naturust.wasm", import.meta.url)));
  });
  const engine = await loadEngine();
  engine.configure(labSettings());
  assert.deepEqual(requests, ["./naturust-simd.wasm?v=abc123", "./naturust.wasm?v=abc123"]);
  await assert.rejects(loadEngine("./naturust-simd.wasm"), /404/);
  assert.equal(requests.length, 3);
});

test("cloth feedback changes the driven body at fixed support, drape alone stays one-way", (t) => {
  const settings = labSettings();
  assert.equal(settings.condition, "none");
  assert.equal(settings.feedback, true);
  assert.equal(settings.iterations, 5);
  for (const motion of [10, 6, 0]) {
    const trial = (slack, feedback) => start({ ...settings, motion, slack, feedback });
    const loose = trial(1, true),
      fitted = trial(0.08, true),
      free = trial(1, false),
      tight = trial(0.08, false);
    const n = loose.wasm.clip_len(motion);
    const warm = loose.wasm.warmup(motion);
    let travel = 0,
      load = 0,
      fabric = 0;
    for (let i = 0; i < warm + n; i++) {
      for (const e of [loose, fitted, free, tight]) e.advance(motion, i);
      if (i < warm) continue;
      assert.deepEqual(free.moved, tight.moved);
      assert.deepEqual(free.fabricLoad, [0, 0]);
      assert.deepEqual(tight.fabricLoad, [0, 0]);
      load = Math.max(load, ...fitted.fabricLoad);
      const delta = loose.moved[0].slice(42, 45).map((x, j) => 1000 * (x - fitted.moved[0][42 + j]));
      travel = Math.max(travel, Math.hypot(...delta));
      fabric = Math.max(fabric, Math.abs(free.panel[23] - tight.panel[23]));
    }
    assert.ok(travel > 1 && travel < 25);
    assert.ok(fabric > 1);
    assert.ok(load > 0 && load < 10);
    t.diagnostic(
      `Motion ${motion}, ${n} samples, peak left N3 change ${travel.toFixed(3)} mm, peak fitted load ${load.toFixed(3)} N`,
    );
  }
});

test("all 150 paired guide samples reproduce the published N3 distances and cloth forces", async () => {
  const script = new URL("../../tools/cloth-feedback.mjs", import.meta.url);
  const data = new URL("../../assets/demos/cloth-feedback.csv", import.meta.url);
  const run = execFileSync(process.execPath, [fileURLToPath(script)], { encoding: "utf8" });
  const parse = (text) =>
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(","));
  const [keys, ...actual] = parse(run);
  const [header, ...reference] = parse(await readFile(data, "utf8"));
  assert.deepEqual(keys, header);
  assert.equal(reference.length, 150);
  assert.equal(actual.length, reference.length);
  for (const [i, row] of actual.entries()) {
    assert.equal(Number(row[0]), i);
    assert.equal(row.length, 6);
    for (const [k, value] of row.entries()) {
      assert.ok(
        Math.abs(Number(value) - Number(reference[i][k])) < 1e-4,
        "Frame " + i + ", " + header[k],
      );
    }
  }
});

test("feedback is preserved through seeks, recomputed on a switch and absent without cloth", () => {
  const s = labSettings({ search: "?motion=wipe&graph=force&slack=0.45&tab=fit&iterations=15" });
  assert.equal(s.graph, "force");
  assert.equal(s.tab, "fit");
  const e = start(s),
    timeline = new Timeline(e);
  assert.equal(e.wasm.fabric_feedback(2), 0);
  assert.ok(Number.isNaN(e.wasm.fabric_force(2, 0)));
  const capture = () => {
    const history = [];
    timeline.seek(s, 253, history);
    assert.deepEqual(history.at(-1).force, e.fabricLoad);
    return { moved: e.moved.map((v) => v.slice()), force: e.fabricLoad, panel: e.panel.slice() };
  };
  const first = capture();
  assert.ok(first.force.some((f) => f > 0.01));
  timeline.seek(s, 350, []);
  assert.deepEqual(capture(), first);
  s.feedback = false;
  e.setFeedback(false);
  const second = capture();
  assert.deepEqual(second.force, [0, 0]);
  assert.notDeepEqual(second.moved, first.moved);
  s.feedback = true;
  e.setFeedback(true);
  assert.deepEqual(capture(), first);
  for (const outfit of ["form", "tape"]) {
    dress(s, outfit);
    assert.equal(s.slack, 0);
    assert.equal(s.graph, "motion");
    e.configure(s);
    assert.deepEqual(capture().force, [0, 0]);
  }
});

test("changing outfit preserves the rig and matched loads throughout the wardrobe", (t) => {
  const defaults = labSettings({ search: "?frame=face&graph=motion&light=sunset" });
  const engine = start(defaults);
  const cases = [{}];
  if (process.env.NATURUST_SWEEP) {
    cases.push(
      { volume: 100, arms: 6, softness: 2, damping: 0.25 },
      { volume: 984.55, arms: 145, softness: 2, damping: 0.25 },
    );
  }
  let configurations = 0;
  for (const fit of cases) {
    for (const motion of motionNames.keys()) {
      for (const condition of conditions) {
        const initial = { ...defaults, ...fit, motion, condition };
        const s = { ...initial };
        const byDrape = new Map();
        let rest;
        for (const outfit of [...styles, "tape", "form"]) {
          dress(s, outfit);
          assert.deepEqual(s, { ...initial, outfit, slack: s.slack });
          engine.configure(s);
          rest ??= engine.rest;
          assert.deepEqual(engine.rest, rest);
          const samples = [];
          const steps = process.env.NATURUST_SWEEP ? Math.max(100, engine.wasm.clip_len(motion)) : 24;
          for (let i = 0; i < steps; i++) {
            engine.advance(motion, i);
            if (i % 11 && i !== steps - 1) continue;
            const force = engine.fabricLoad;
            if (study(outfit)) assert.deepEqual(force, [0, 0]);
            assert.ok(force.every(Number.isFinite) && engine.panel.every(Number.isFinite));
            const moved = engine.moved.map((side) => side.slice());
            assert.ok(moved.every((side) => side.every(Number.isFinite)));
            samples.push({ moved, force });
          }
          // Cuts with the same drape currently share one contact panel.
          // The two landmark covers have no garment reaction at all.
          const key = study(outfit) ? "covers" : s.slack;
          if (byDrape.has(key)) assert.deepEqual(samples, byDrape.get(key));
          else byDrape.set(key, samples);
          configurations++;
        }
      }
    }
  }
  t.diagnostic(configurations + " combinations of fit, motion, support and outfit");
});

test("only valid solver settings enter the lab and recording", () => {
  const defaults = labSettings();
  for (const iterations of iterationOptions) {
    const s = labSettings({ search: `?feedback=0&iterations=${iterations}&slack=0.249&graph=force` });
    const guide = physicalSettings(s);
    assert.equal(guide.iterations, iterations);
    assert.equal(guide.feedback, false);
    assert.equal(guide.slack, 0.25);
    dress(s, "sports");
    assert.equal(s.feedback, false);
    assert.equal(s.graph, "force");
    assert.equal(s.condition, "none");
  }
  for (const search of [
    "?iterations=0&slack=-1&graph=bad",
    "?iterations=100000&slack=Infinity",
    "?iterations=NaN&slack= ",
    "?iterations=3.75",
  ])
    assert.deepEqual(labSettings({ search }), defaults);
  assert.deepEqual(
    labSettings({ search: "?iterations=30&feedback=0&tab=fit", hash: "#film" }),
    defaults,
  );
  const study = labSettings({ search: "?outfit=form&graph=force&slack=0.55" });
  assert.equal(study.slack, 0);
  assert.equal(study.graph, "motion");
  dress(study, "tape");
  assert.equal(physicalSettings(study).slack, 0);
  study.nedo = false;
  dress(study, "top");
  const take = physicalSettings(study);
  assert.equal(take.slack, 0.45);
  assert.equal(take.nedo, false);
  assert.equal(take.feedback, true);
});

test("a pattern swap after memory growth refreshes skin, cloth and solver views", () => {
  const s = labSettings({ search: "?motion=counter&outfit=blouse" });
  for (const module of [portable, simd]) {
    const e = start(s, module);
    for (const outfit of ["dress", "blouse", "blouse", "dress"]) {
      e.advance(s.motion, 81);
      const old = [e.moved[0], e.gaps, e.panel];
      e.wasm.memory.grow(1);
      e.setGarment({ ...s, outfit });
      const ptr = e.wasm.refine_buffer();
      const current = [e.moved[0], e.gaps, e.panel];
      const buffer = e.wasm.memory.buffer;
      const x = new Float64Array(buffer, ptr, 3 * 157);
      x.fill(0);
      x.set(current[0], 42);
      assert.ok(Number.isFinite(e.wasm.refine_iterations(s.slack, 5)));
      for (let i = 0; i < 3; i++) {
        assert.notEqual(old[i].buffer, current[i].buffer);
        assert.equal(current[i].buffer, e.wasm.memory.buffer);
        assert.ok(current[i].length && current[i].every(Number.isFinite));
      }
    }
  }
});

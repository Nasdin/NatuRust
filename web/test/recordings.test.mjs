import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { MeshStandardMaterial, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Athlete } from "../athlete.js";
import { motionBundle, packTake } from "../motion-bundle.js";
import { packWan, wanBundle } from "../wan-bundle.js";
import { outlineClip } from "../outline-clip.js";
import { bindRecorder } from "../recordings.js";
import { Engine } from "../engine.js";
import { labSettings } from "../lab-settings.js";
import { homePitch } from "../stage.js";
import { advanceDisplay, counterTake, longFrames, Take, takeFps, takeSeconds } from "../take.js";

const read = (file) => readFile(new URL("../../" + file, import.meta.url));

test("the Python tools load with either ZIP and stay out of the initial viewer", async () => {
  const root = new URL("../../dist/", import.meta.url);
  const files = await readdir(root);
  async function importsKit(entry) {
    assert.ok(entry);
    const queue = new Set([entry]);
    for (const file of queue) {
      const code = await read("dist/" + file);
      if (code.includes("def default_guide(") || code.includes("Compare a take ·")) return true;
      // Follow static ES imports only. A dynamic import waits for a user action.
      for (const [, name] of code.toString().matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g))
        queue.add(name);
    }
    return false;
  }
  assert.equal(await importsKit("app.js"), false);
  for (const prefix of ["motion-bundle-", "wan-bundle-"])
    assert.equal(await importsKit(files.find((name) => name.startsWith(prefix))), true);
});
const graphFile = "motion-h3.json";
const graph = JSON.parse(await read("comfyui/" + graphFile));

test("ComfyUI opens with the portrait, guide and prompt clear of the editor controls", async () => {
  for (const name of [graphFile, "counter-h3.json", "counter-h3-refine.json", "counter-wan.json"]) {
    const { nodes, extra } = JSON.parse(await read("comfyui/" + name));
    const {
      scale,
      offset: [dx, dy],
    } = extra.ds;
    const cards = nodes.map(({ id, pos: [x, y], size: [w, h] }) => ({
      id,
      left: (x + dx) * scale,
      top: (y + dy - 30) * scale, // LiteGraph draws the title above the node.
      right: (x + dx + w) * scale,
      bottom: (y + dy + h) * scale,
    }));
    for (const [i, a] of cards.entries()) {
      for (const b of cards.slice(i + 1)) {
        assert.ok(
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          `${name} · nodes ${a.id} and ${b.id} overlap`,
        );
      }
    }
    // At 1280 × 720 the sidebar, run bar, minimap and zoom controls take the edges.
    const primary = name === "counter-wan.json" ? [7, 8, 5, 6] : [1, 2, 7];
    for (const id of primary) {
      const { left, top, right, bottom } = cards.find((card) => card.id === id);
      assert.ok(left >= 60 && top >= 90 && right <= 1010 && bottom <= 660, `${name} · node ${id}`);
      assert.ok(right - left >= 230, `${name} · node ${id} too small to preview`);
    }
  }
});

test("each offline comparison points to the original take and permits its own script", async () => {
  for (const [zip, source, count] of [
    ["counter-wan", "review/original.mp4", 226],
    ["counter-example", "input/naturust-counter-satin.mp4", 226],
    ["motion-example", "input/naturust-mesh.mp4", 120],
  ]) {
    const files = unzipSync(await read("dist/" + zip + ".zip"));
    const page = strFromU8(files["compare.html"]);
    assert.ok(files[source].length > 0);
    assert.ok(page.includes(`data-source="${source}"`));
    assert.ok(page.includes(`data-count="${count}"`));
    assert.match(strFromU8(files["README.txt"]), /Open compare\.html/);
    assert.match(page, /default-src 'none'/);
    assert.doesNotMatch(page, /https?:\/\/|\bfetch\(|SCRIPT_HASH|ORIGINAL_FILE|FRAME_COUNT/);
    const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
    const digest = createHash("sha256").update(script).digest("base64");
    assert.ok(page.includes(`script-src 'sha256-${digest}'`));
  }
});

test("the quick comparison follows WebM takes and only embeds local filenames", async () => {
  const preview = strFromU8(await read("web/compare-take.html"));
  const stub = Uint8Array.of(1);
  const kit = (name) => packTake(stub, stub, name, "table", longFrames, { preview });
  const files = unzipSync(new Uint8Array(await kit("exercise.webm").arrayBuffer()));
  assert.match(strFromU8(files["compare.html"]), /data-source="input\/exercise\.webm"/);
  for (const name of ["../take.mp4", 'a"b.mp4', "test.html"]) {
    assert.throws(() => kit(name), /Missing recording/);
  }
});

test("the Wipe ZIP is the real lab take with an importable graph and matching portrait", async () => {
  const files = unzipSync(await read("dist/motion-example.zip"));
  assert.deepEqual(JSON.parse(strFromU8(files[graphFile])), graph);
  assert.equal(Object.keys(files).length, 6);
  assert.ok((await read("comfyui/get_models.py")).equals(files["get_models.py"]));
  assert.ok(!("run.py" in files));
  for (const [type, source] of [
    ["LoadImage", "web/media/table.png"],
    ["LoadVideo", "assets/demos/naturust-mesh.mp4"],
  ]) {
    const filename = graph.nodes.find((n) => n.type === type).widgets_values[0];
    assert.ok((await read(source)).equals(files["input/" + filename]));
  }
  const instructions = strFromU8(files["README.txt"]);
  const models = graph.nodes.flatMap((n) => n.properties.models ?? []);
  assert.equal(models.length, 5);
  assert.match(instructions, /get_models\.py "MODELS" --download/);
  assert.doesNotMatch(instructions, /undefined|refine\/|--hd/);
  for (const model of models) {
    assert.ok(instructions.includes("models/" + model.directory + "/" + model.name));
    assert.ok(instructions.includes(model.url));
    assert.match(model.hash, /^[0-9a-f]{64}$/);
    assert.ok(instructions.includes(model.hash));
  }
});

test("H3 receives every frame followed by four holds, then saves 120 frames at 24 fps", () => {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const links = new Map(graph.links.map((l) => [l[0], l]));
  assert.equal(nodes.size, graph.nodes.length);
  assert.equal(links.size, graph.links.length);
  for (const [id, from, out, to, index, type] of graph.links) {
    const output = nodes.get(from).outputs[out],
      input = nodes.get(to).inputs[index];
    assert.ok(output.links.includes(id));
    assert.equal(input.link, id);
    assert.equal(input.type, type);
    assert.equal(output.type, type);
    assert.ok(nodes.get(from).order < nodes.get(to).order);
  }
  function source(node, port, type) {
    const input = node.inputs.find((i) => i.name === port);
    const upstream = nodes.get(links.get(input.link)[1]);
    assert.equal(upstream.type, type);
    return upstream;
  }
  const saved = graph.nodes.find((n) => n.type === "SaveVideo");
  const output = source(saved, "video", "CreateVideo");
  const trim = source(output, "images", "ImageFromBatch");
  const decode = source(trim, "image", "VAEDecode");
  const sampler = source(decode, "samples", "SamplerCustomAdvanced");
  const h3 = source(sampler, "latent_image", "MiniMaxH3ReferenceToVideo");
  const guide = source(sampler, "guider", "BasicGuider");
  assert.equal(source(guide, "conditioning", h3.type), h3);
  const lora = source(guide, "model", "LoraLoaderModelOnly");
  assert.deepEqual(lora.widgets_values, ["h3_character_swap_v1.5.safetensors", 1]);
  const steps = source(sampler, "sigmas", "BasicScheduler");
  assert.equal(source(steps, "model", lora.type), lora);
  assert.deepEqual(steps.widgets_values, ["simple", 20, 1]);
  source(h3, "ref_images.ref_image_0", "LoadImage");
  const batch = source(h3, "ref_videos.ref_video_0", "BatchImagesNode");
  const frames = source(batch, "images.image0", "GetVideoComponents");
  source(frames, "video", "LoadVideo");
  const hold = source(batch, "images.image1", "RepeatImageBatch");
  const last = source(hold, "image", "ImageFromBatch");
  assert.equal(source(last, "image", frames.type), frames);
  const count = takeFps * takeSeconds;
  assert.equal(count, 120);
  assert.equal(output.widgets_values[0], takeFps);
  assert.deepEqual(last.widgets_values, [count - 1, 1]);
  assert.deepEqual(hold.widgets_values, [4]);
  const [prompt, width, height, total] = h3.widgets_values;
  assert.match(prompt, /<Picture 1>/);
  assert.match(prompt, /<Video 1>/);
  assert.deepEqual([width, height, total], [576, 768, count + hold.widgets_values[0]]);
  assert.equal(total % 17, 5);
  assert.deepEqual(trim.widgets_values, [0, count]);
});

test("personal ZIPs wire the exact WebM or MP4 to Load Video without changing the template", async () => {
  for (const [filename, sample] of [
    ["naturust-avatar-1.webm", "jersey"],
    ["naturust-mesh-2.mp4", "table"],
  ]) {
    const video = new Uint8Array([1, 2, 3]),
      portrait = new Uint8Array([4, 5, 6]);
    const zip = packTake(video, portrait, filename, sample);
    assert.equal(zip.type, "application/zip");
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    const { nodes } = JSON.parse(strFromU8(files[graphFile]));
    const name = (type) => nodes.find((n) => n.type === type).widgets_values[0];
    assert.equal(name("LoadVideo"), filename);
    assert.deepEqual(files["input/" + filename], video);
    assert.equal(name("LoadImage"), "naturust-" + sample + ".png");
    assert.deepEqual(files["input/" + name("LoadImage")], portrait);
    assert.equal(Object.keys(files).length, 4);
  }
  const aborted = AbortSignal.abort();
  await assert.rejects(motionBundle(new Blob(), "mesh", 6, aborted), { name: "AbortError" });
  await assert.rejects(wanBundle(null, new Blob(), 12, aborted), { name: "AbortError" });
  await assert.rejects(outlineClip(null, new Blob(), aborted), { name: "AbortError" });
  await assert.rejects(Athlete.load(undefined, aborted), { name: "AbortError" });
});

test("cancelling a take during texture decode leaves the viewer and retry independent", async (t) => {
  const previous = globalThis.document;
  globalThis.document = { querySelector: () => ({ src: "https://example.org/app.js?v=test" }) };
  t.after(() => {
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  const glb = await read("web/media/athlete.glb");
  const fetchFigure = t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    assert.equal(url, "./athlete.glb?v=test");
    signal?.throwIfAborted();
    return new Response(glb);
  });
  // Parse the shipped rig with a stand-in for the browser-only JPEG decoder.
  const parse = GLTFLoader.prototype.parseAsync;
  const closed = [];
  let decode;
  t.mock.method(GLTFLoader.prototype, "parseAsync", function (bytes, path) {
    const onDecode = decode;
    this.register(() => ({
      name: "test:bitmap",
      loadMaterial: async () => {
        const map = new Texture({ close: () => closed.push(map) });
        return new MeshStandardMaterial({ map: onDecode ? onDecode(map) : map });
      },
    }));
    return parse.call(this, bytes, path);
  });
  decode = () => null;
  await assert.rejects(Athlete.load(), /figure texture/);
  decode = null;
  const viewer = await Athlete.load();
  const controller = new AbortController();
  let cancelled;
  decode = (map) => {
    cancelled = map;
    controller.abort();
    return map;
  };
  await assert.rejects(Athlete.load(undefined, controller.signal), { name: "AbortError" });
  assert.deepEqual(closed, [cancelled]);
  decode = null;
  const retry = await Athlete.load();
  assert.equal(fetchFigure.mock.callCount(), 2, "only the failed and successful initial loads fetch");
  assert.notEqual(retry.mesh.skeleton, viewer.mesh.skeleton);
  assert.notEqual(
    retry.mesh.geometry.attributes.position.array,
    viewer.mesh.geometry.attributes.position.array,
  );
  retry.dispose();
  assert.deepEqual(closed, [cancelled, retry.mesh.material.map]);
  viewer.dispose();
  assert.equal(closed.at(-1), viewer.mesh.material.map);
});

test("recording locks every source and cancellation restores the current surface", async (t) => {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id))
      elements.set(id, {
        dataset: {},
        hidden: id === "takeFiles",
        disabled: false,
        querySelector: (part) => element(id + "/" + part),
        hasAttribute: () => false,
        removeAttribute() {},
        scrollIntoView() {},
      });
    return elements.get(id);
  }
  const previous = globalThis.document;
  globalThis.document = { getElementById: element };
  t.after(() => {
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  const state = { mode: "mesh", motion: 6 };
  const recorder = bindRecorder({}, state);
  const button = element("recordClip"),
    label = button.querySelector("span");
  recorder.sync();
  assert.equal(label.textContent, "Record mesh · 5 s");
  const sources = ["photoChoose", "photoExample", "photoRemove", "defaults", "takeMode"];
  await button.onclick();
  assert.ok(recorder.active);
  for (const id of sources) assert.ok(element(id).disabled);
  state.mode = "split";
  recorder.sync();
  assert.equal(label.textContent, "Cancel recording");
  await button.onclick();
  assert.equal(label.textContent, "Record avatar · 5 s");
  for (const id of sources) assert.equal(element(id).disabled, false);
  assert.equal(recorder.busy, false);
  assert.ok(element("takeFiles").hidden);
  assert.ok(element("recordTimer").hidden);
  const length = element("takeMode");
  length.value = "long";
  length.onchange();
  assert.equal(label.textContent, "Record avatar · 9.4 s");
  state.motion = 12;
  state.follow = true;
  recorder.sync();
  assert.equal(length.value, "cycle");
  assert.equal(label.textContent, "Export avatar · 9.4 s");
  state.glass = {};
  recorder.sync();
  assert.equal(length.value, "long");
  length.value = "short";
  length.onchange();
  assert.equal(label.textContent, "Record avatar · 5 s");
});

test("Counter exports an independent 226-frame cycle at five solver steps per video frame", async () => {
  const module = await WebAssembly.compile(await read("dist/naturust-simd.wasm"));
  const engine = new Engine(new WebAssembly.Instance(module), module);
  const settings = labSettings({ search: "?motion=counter&outfit=dress&light=window&view=solid" });
  assert.equal(settings.frame, "table");
  assert.equal(settings.outfit, "dress");
  engine.configure(settings);
  engine.advance(12, 31);
  const before = engine.moved.map((v) => v.slice());
  const view = { engine, yaw: 0, pitch: homePitch, scale: 2, zoom: 1, panX: 6, panY: 0 };
  const take = counterTake(view, settings);
  assert.deepEqual([take.width, take.height, take.frames.length, take.frameCount], [608, 896, 226, 226]);
  assert.deepEqual(engine.moved, before);
  let reversals = 0,
    sign = 0,
    x;
  const first = take.at(0);
  for (let i = 0; i < longFrames; i++) {
    const f = take.at(i / 24);
    assert.equal(f.view.panX, 3);
    assert.equal(f.view.pitch, homePitch);
    assert.ok(Math.abs(f.step.phase - i / 226) < 1e-10);
    assert.deepEqual(f.step.path.hands[1], first.step.path.hands[1]);
    const next = f.step.path.hands[0][0];
    if (x !== undefined) {
      const direction = Math.sign(next - x);
      if (direction !== sign && sign) reversals++;
      sign = direction;
    }
    x = next;
  }
  assert.equal(reversals, 5);
  const live = new Take(0, settings, longFrames);
  let steps = 0;
  live.capture(0, settings, view, first.step);
  advanceDisplay(
    0,
    10000,
    () => steps++,
    (t) => live.capture(t, settings, view, first.step),
    live.duration,
  );
  assert.equal(steps, longFrames);
  assert.equal(live.frames.length, longFrames);
  assert.equal(live.capture(10000, settings, view, first.step), 0);
  assert.throws(() => new Take(0, settings, 224), RangeError);
});

function checkPair(files, editor, script, size, links) {
  const workflow = JSON.parse(strFromU8(files[editor]));
  const api = JSON.parse(strFromU8(files[script]));
  const nodes = new Map(workflow.nodes.map((n) => [n.id, n]));
  assert.equal(nodes.size, size);
  assert.equal(workflow.links.length, links);
  assert.equal(Object.keys(api).length, nodes.size);
  for (const [id, src, out, dest, slot, type] of workflow.links) {
    const a = nodes.get(src),
      b = nodes.get(dest),
      input = b.inputs[slot];
    assert.ok(a.order < b.order);
    assert.equal(a.outputs[out].type, type);
    assert.ok(a.outputs[out].links.includes(id));
    assert.equal(input.type, type);
    assert.equal(input.link, id);
    assert.deepEqual(api[dest].inputs[input.name], [String(src), out]);
  }
  for (const [id, n] of nodes) assert.equal(api[id].class_type, n.type);
  const weights = workflow.nodes.flatMap((n) => n.properties.models ?? []);
  const instructions = strFromU8(files["README.txt"]);
  assert.doesNotMatch(instructions, /undefined/);
  for (const m of weights) {
    assert.match(m.hash, /^[0-9a-f]{64}$/);
    assert.match(m.url, /\/resolve\/[0-9a-f]{40}\//);
    assert.ok(instructions.includes(m.url));
    assert.ok(instructions.includes(m.hash));
  }
  return { workflow, api, nodes, weights };
}

function checkLongGraph(files, filename, portrait) {
  const { workflow, api, nodes, weights } = checkPair(
    files,
    graphFile,
    "api/motion-h3.api.json",
    21,
    23,
  );
  assert.equal(nodes.get(1).widgets_values[0], portrait);
  assert.equal(nodes.get(2).widgets_values[0], filename);
  assert.equal(api[1].inputs.image, portrait);
  assert.equal(api[2].inputs.file, filename);
  assert.equal(api[3].class_type, "GetVideoComponents");
  const h3 = api[7].inputs;
  assert.deepEqual(h3["ref_videos.ref_video_0"], ["3", 0]);
  assert.deepEqual(nodes.get(7).widgets_values, [h3.prompt, 608, 896, 226, "match"]);
  assert.deepEqual([h3.width, h3.height, h3.length, api[21].inputs.fps], [608, 896, 226, 24]);
  assert.equal(api[24].class_type, "SaveLatent");
  assert.equal(api[11].inputs.steps, 4);
  assert.deepEqual(
    [9, 28, 20].map((i) => api[i].inputs.strength_model),
    [0.8, 0.45, 1],
  );
  assert.ok(
    !workflow.nodes.some((n) =>
      ["ImageFromBatch", "RepeatImageBatch", "BatchImagesNode"].includes(n.type),
    ),
  );
  assert.equal(weights.length, 7);
  const hd = checkPair(files, "refine/motion-h3-refine.json", "api/motion-h3-refine.api.json", 27, 29);
  assert.equal(hd.weights.length, 8);
  for (const key of [1, 2, 7, 9, 13, 20, 28]) {
    assert.deepEqual(hd.api[key].inputs, api[key].inputs);
    assert.deepEqual(hd.nodes.get(key).widgets_values, nodes.get(key).widgets_values);
  }
  assert.equal(hd.api[25].inputs.latent, "naturust-satin-226.latent");
  assert.deepEqual(hd.api[27].inputs, {
    model: ["26", 0],
    samples: ["25", 0],
    width: 992,
    height: 1472,
  });
  assert.equal(hd.api[26].inputs.model_name, hd.weights.at(-1).name);
  assert.equal(hd.api[12].inputs.sampler_name, "euler");
  assert.equal(hd.api[11].inputs.steps, 3);
  assert.equal(hd.api[11].inputs.denoise, 0.22);
  assert.equal(hd.api[21].inputs.fps, 24);
  return { workflow, api, hd };
}

async function checkReview(files) {
  for (const [source, name] of [
    ["tools/compare_counter.py", "compare.py"],
    ["tools/counter-report.html", "counter-report.html"],
    ["assets/icon.svg", "icon.svg"],
  ]) {
    assert.ok((await read(source)).equals(files["review/" + name]), name);
  }
  assert.match(strFromU8(files["README.txt"]), /python review\/compare\.py/);
  assert.match(strFromU8(files["README.txt"]), /python run\.py --run --review take-01/);
  assert.match(strFromU8(files["run.py"]), /"--review"/);
}

test("the 226-frame starter and personal ZIPs have equivalent editor and API graphs", async () => {
  const starter = unzipSync(await read("dist/counter-example.zip"));
  await checkReview(starter);
  assert.ok(!Object.keys(starter).some((name) => name.startsWith("review/original.")));
  const { workflow, api, hd } = checkLongGraph(
    starter,
    "naturust-counter-satin.mp4",
    "naturust-counter-satin.png",
  );
  assert.deepEqual(workflow, JSON.parse(await read("comfyui/counter-h3.json")));
  assert.deepEqual(api, JSON.parse(await read("comfyui/counter-h3.api.json")));
  assert.deepEqual(hd.workflow, JSON.parse(await read("comfyui/counter-h3-refine.json")));
  assert.deepEqual(hd.api, JSON.parse(await read("comfyui/counter-h3-refine.api.json")));
  assert.match(strFromU8(starter["README.txt"]), /--hd --run/);
  assert.ok(
    (await read("assets/demos/counter-guide.mp4")).equals(starter["input/naturust-counter-satin.mp4"]),
  );
  assert.ok((await read("web/media/counter.png")).equals(starter["input/naturust-counter-satin.png"]));
  assert.ok((await read("comfyui/run.py")).equals(starter["run.py"]));
  assert.ok((await read("comfyui/get_models.py")).equals(starter["get_models.py"]));
  assert.match(strFromU8(starter["README.txt"]), /Add --hd to both/);
  assert.match(strFromU8(starter["README.txt"]), /python run\.py --run/);
  const demo = packTake(new Uint8Array([1, 2]), new Uint8Array([3]), "user.webm", "jersey", 226);
  const personal = checkLongGraph(
    unzipSync(new Uint8Array(await demo.arrayBuffer())),
    "user.webm",
    "naturust-jersey.png",
  );
  assert.doesNotMatch(personal.api[7].inputs.prompt, /kitchen|counter|cardigan/);
  assert.match(api[7].inputs.prompt, /kitchen/);
  assert.match(api[7].inputs.prompt, /ice-blue satin slip dress/);
  assert.doesNotMatch(api[7].inputs.prompt, /cardigan|sleeves/);
});

test("the Wan starter is the browser export with the same inputs in both graphs", async () => {
  const starter = unzipSync(await read("dist/counter-wan.zip"));
  await checkReview(starter);
  assert.ok((await read("assets/demos/counter-guide.mp4")).equals(starter["review/original.mp4"]));
  const { api, nodes, workflow, weights } = checkPair(
    starter,
    "motion-wan.json",
    "api/motion-wan.api.json",
    18,
    23,
  );
  assert.deepEqual(workflow, JSON.parse(await read("comfyui/counter-wan.json")));
  assert.deepEqual(api, JSON.parse(await read("comfyui/counter-wan.api.json")));
  assert.ok((await read("comfyui/run.py")).equals(starter["run.py"]));
  assert.ok((await read("comfyui/get_models.py")).equals(starter["get_models.py"]));
  assert.doesNotMatch(strFromU8(starter["README.txt"]), /--hd/);
  assert.equal(weights.length, 3);
  for (const [key, field, original] of [
    [7, "image", "web/media/counter.png"],
    [8, "file", "assets/demos/counter-outline.mp4"],
  ]) {
    const name = api[key].inputs[field];
    assert.equal(nodes.get(key).widgets_values[0], name);
    assert.ok((await read(original)).equals(starter["input/" + name]));
  }
  assert.equal(api[7].inputs.image, "naturust-counter-satin.png");
  assert.match(api[5].inputs.text, /ice-blue satin/);
  assert.equal(nodes.get(5).widgets_values[0], api[5].inputs.text);
  assert.equal(nodes.get(6).widgets_values[0], api[6].inputs.text);
  const settings = api[10].inputs;
  assert.deepEqual(
    [settings.width, settings.height, settings.length, settings.batch_size, settings.strength],
    [480, 704, 225, 1, 1],
  );
  assert.deepEqual(nodes.get(10).widgets_values, [480, 704, 225, 1, 1]);
  assert.deepEqual(api[15].inputs, { image: ["14", 0], batch_index: 224, length: 1 });
  assert.deepEqual(api[16].inputs, { "images.image0": ["14", 0], "images.image1": ["15", 0] });
  assert.equal(api[21].inputs.fps, 24);
  assert.equal(api[22].inputs["format.codec"], "h264");
  const { seed, steps, cfg, sampler_name, scheduler } = api[11].inputs;
  assert.deepEqual([seed, steps, cfg, sampler_name, scheduler], [27182818, 24, 5, "uni_pc", "simple"]);
  assert.ok(!workflow.nodes.some((n) => n.type.includes("MiniMax")));
});

test("a personal Wan kit uses the new clip and a matching portrait, with no Counter instructions", async () => {
  const outline = Uint8Array.of(1, 2, 3),
    portrait = Uint8Array.of(4, 5);
  const original = { bytes: new Uint8Array([4, 8, 2, 1]), ext: "mp4" };
  const zip = await packWan(outline, portrait, "webm", "jersey", original, {
    runner: "runner",
    models: "helper",
  });
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(files["review/original.mp4"], original.bytes);
  assert.equal(strFromU8(files["run.py"]), "runner");
  assert.equal(strFromU8(files["get_models.py"]), "helper");
  const { api, nodes } = checkPair(files, "motion-wan.json", "api/motion-wan.api.json", 18, 23);
  assert.equal(api[8].inputs.file, "naturust-outline-039058c6f2c0cb492c53.webm");
  assert.deepEqual(files["input/" + api[8].inputs.file], outline);
  assert.deepEqual(files["input/naturust-jersey.png"], portrait);
  assert.equal(api[7].inputs.image, "naturust-jersey.png");
  assert.equal(nodes.get(5).widgets_values[0], api[5].inputs.text);
  assert.doesNotMatch(api[5].inputs.text, /kitchen|towel|counter|satin/i);
  await assert.rejects(packWan(outline, portrait, "../../", "table"), /Unsupported outline/);
  await assert.rejects(
    packWan(outline, portrait, "mp4", "table", { ...original, ext: "../" }),
    /Missing original recording/,
  );
});

test("the two WebAssembly builds agree on the outline and never carry a frame into the next one", async () => {
  const outputs = [];
  for (const tag of ["", "-simd"]) {
    const {
      instance: { exports: w },
    } = await WebAssembly.instantiate(await read("dist/naturust" + tag + ".wasm"));
    const ptr = w.outline_buffer();
    const bytes = new Uint8Array(w.memory.buffer, ptr, 480 * 704 * 4);
    // Include a diagonal, sharp steps and low-contrast edges.
    for (let i = 0; i < bytes.length; i += 4) {
      const x = (i >> 2) % 480,
        y = Math.floor(i / 1920);
      bytes[i] = x > y ? 190 : 55;
      bytes[i + 1] = y % 180;
      bytes[i + 2] = (x * y) % 256;
      bytes[i + 3] = 255;
    }
    w.outline_frame();
    assert.equal(w.outline_buffer(), ptr);
    assert.ok(bytes.length > 0 && bytes.some((b, i) => !(i % 4) && b > 180));
    outputs.push(bytes.slice());
    bytes.fill(120);
    w.outline_frame();
    assert.ok(bytes.every((b, i) => b === (i % 4 === 3 ? 255 : 0)));
  }
  assert.deepEqual(...outputs);
});

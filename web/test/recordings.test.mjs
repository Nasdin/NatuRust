import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { Athlete } from "../athlete.js";
import { motionBundle, packTake } from "../motion-bundle.js";
import { bindRecorder } from "../recordings.js";
import { takeFps, takeSeconds } from "../take.js";

const read = (file) => readFile(new URL("../../" + file, import.meta.url));
const graphFile = "motion-h3.json";
const graph = JSON.parse(await read("comfyui/" + graphFile));

test("the Wipe ZIP is the real lab take with an importable graph and matching portrait", async () => {
  const files = unzipSync(await read("dist/motion-example.zip"));
  assert.deepEqual(JSON.parse(strFromU8(files[graphFile])), graph);
  assert.equal(Object.keys(files).length, 4);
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
  for (const model of models) {
    assert.ok(instructions.includes("models/" + model.directory + "/" + model.name));
    assert.ok(instructions.includes(model.url));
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
  await assert.rejects(Athlete.load(undefined, aborted), { name: "AbortError" });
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
  const sources = ["photoChoose", "photoExample", "photoRemove", "defaults"];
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
});

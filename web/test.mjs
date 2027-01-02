import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Engine, volumes, conditions } from "./engine.js";

const bytes = await readFile(new URL("../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
const golden = JSON.parse(await readFile(new URL("../tests/golden.json", import.meta.url)));
const defaults = { volume: 400, condition: "bra", softness: 1, damping: 1 };

test("the browser module has no imports and requires the adult confirmation", () => {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const api = new WebAssembly.Instance(module).exports;
  assert.equal(api.configure(400, 0, 1, 1, 0), 0);
  assert.equal(api.configure(500, 0, 1, 1, 1), 0);
  assert.equal(api.frame(0, false), 0);
  assert.equal(api.configure(400, 1, 1, 1, 1), 1);
  assert.equal(api.tune(1, 0), 0);
  assert.equal(api.frame(2, false), 0);
  assert.equal(api.play(11, 0), 0);
});

test("WebAssembly reproduces all 16,416 upstream golden coordinates", () => {
  const engine = new Engine(new WebAssembly.Instance(module));
  let maxError = 0,
    count = 0;
  for (const volume of volumes)
    for (const condition of conditions) {
      engine.configure({ ...defaults, volume, condition });
      const expected = golden[volume + "_" + condition];
      const dt = 1 / 120;
      for (let i = 0; i < 160; ++i) {
        const t = i * dt;
        const s = (hz, phase = 0) => Math.sin(2 * Math.PI * hz * t + phase);
        const ramp = Math.min(1, t / 0.3) ** 2;
        const drive = [
          3 * s(1.4),
          9 * s(2.8, 0.4),
          4 * s(2.8, 1.1),
          0.8 * s(2.8),
          2.2 * s(1.4, 0.7),
          0.7 * s(1.4, 2),
          14 * s(2.8, 1.6),
          19 * s(1.4, 2.2),
          6 * s(1.4, 3.5),
        ].map((x) => x * ramp);
        drive[1] -= 9.80665;
        assert.equal(engine.wasm.step(dt, ...drive, ramp * 0.9 * s(1.4, 0.2)), 1);
        if (i % 20 !== 19) continue;
        const row = expected[Math.floor(i / 20)];
        engine.moved[0].forEach((x, j) => {
          maxError = Math.max(maxError, Math.abs(1000 * x - row[j]));
          ++count;
        });
      }
    }
  assert.equal(count, 16416);
  assert.ok(maxError < 1e-6, "worst difference " + maxError + " mm");
  console.log("Maximum difference in mm", maxError);
});

test("both sides, all preset changes, eleven motion clips and reset", () => {
  const engine = new Engine(new WebAssembly.Instance(module));
  for (const volume of volumes)
    for (const condition of conditions) {
      engine.configure({ ...defaults, volume, condition });
      assert.equal(engine.rest[0][42], -engine.rest[1][42]);
      engine.tune({ softness: 1.5, damping: 0.5 });
      for (let clip = 0; clip < 11; ++clip) {
        assert.ok(engine.wasm.interval(clip) > 0);
        for (let i = 0; i < 420; ++i) engine.advance(clip, i);
        for (const side of engine.moved) {
          assert.ok(side.every(Number.isFinite));
          if (clip !== 3) assert.ok(side.some((x) => Math.abs(x) > 0.00001));
        }
      }
      engine.wasm.reset();
      engine.advance(3, 0);
      assert.ok(engine.moved.every((frame) => frame.every((x) => Math.abs(x) < 1e-9)));
    }
});

import { rigPath } from "./guide.js";
import { generatePortrait, getVideo, submitVideo, videoRequest } from "./minimax.js";

test("the film rig follows the current clip and never changes the lab's state", () => {
  const lab = new Engine(new WebAssembly.Instance(module), module);
  lab.configure(defaults);
  lab.advance(0, 5);
  const before = lab.moved.map((d) => d.slice());
  const rig = lab.fork();
  rig.configure({ ...defaults, volume: 743.54 });
  for (const [clip, count] of [111, 48, 390, 1, 600, 600, 600, 120, 240, 300, 14 * 120].entries()) {
    const path = rigPath(rig.wasm, clip);
    assert.equal(path.length, count);
    if (clip === 4) assert.ok(path[220].pitch > 0.35 && path[220].z > 120);
    if (clip === 5) assert.ok(path[220].yaw > 0.6);
    for (const sample of path) {
      const { hands, ...axes } = sample;
      assert.ok(Object.values(axes).every(Number.isFinite));
      if (clip === 6 || clip === 10) assert.ok(hands.flat().every(Number.isFinite));
    }
    if (clip === 1) {
      const heights = path.map((p) => p.y);
      assert.ok(Math.abs(Math.max(...heights) - Math.min(...heights) - 80) < 0.3);
    }
    rig.advance(clip, 3);
  }
  assert.deepEqual(lab.moved, before);
});

test("MiniMax contract from portrait through reference video, polling and result", async (t) => {
  const responses = [
    { data: [{ b64_json: "YWJj" }] },
    { task_id: "12345" },
    { task: { status: "queued" } },
    { task: { status: "running" } },
    { task: { status: "succeeded", content: { url: "https://cdn.example.com/result.mp4" } } },
  ];
  const transport = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.minimax.io");
    assert.equal(options.headers.Authorization, "Bearer example-only");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.ok(!JSON.stringify(options.body || "").includes("example-only"));
    return Response.json(responses.shift());
  });
  const key = "example-only";
  const portrait = await generatePortrait(key, "Satin dress");
  assert.equal(portrait.type, "image/jpeg");
  const image = "data:image/jpeg;base64,YWJj";
  const video = "data:video/mp4;base64,YWJj";
  const body = videoRequest(image, video, "Steady camera", { motion: 2 });
  assert.equal(body.model, "MiniMax-H3");
  assert.equal(body.duration, 5);
  assert.deepEqual(body.content[1], {
    type: "image_url",
    role: "reference_image",
    image_url: { url: image },
  });
  assert.deepEqual(body.content[2], {
    type: "video_url",
    role: "reference_video",
    video_url: { url: video },
  });
  assert.match(body.content[0].text, /swaying gently/);
  const id = await submitVideo(key, body);
  assert.equal(id, "12345");
  assert.equal((await getVideo(key, id)).status, "queued");
  assert.equal((await getVideo(key, id)).status, "running");
  assert.equal((await getVideo(key, id)).url, "https://cdn.example.com/result.mp4");
  assert.equal(responses.length, 0);
  const requests = transport.mock.calls.map((c) => c.arguments);
  assert.equal(requests[0][0], "https://api.minimax.io/v1/images/generations");
  assert.equal(JSON.parse(requests[0][1].body).model, "MiniMax-H3-Image");
  assert.equal(requests[1][0], "https://api.minimax.io/v2/video_generation");
  assert.equal(requests[2][0], "https://api.minimax.io/v2/query/video_generation/12345");
  assert.equal(requests.filter(([, opts]) => opts.method === "POST").length, 2);
});

test("no billing on invalid input, no retry or credential echo on a declined request", async (t) => {
  const transport = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "Sensitive text example-only" } }, { status: 401 }),
  );
  await assert.rejects(submitVideo("", {}), /pay-as-you-go/);
  await assert.rejects(getVideo("example-only", "../foreign"), /task ID/);
  assert.throws(() => videoRequest("https://other.invalid", "data:video/mp4;base64,YQ==", "", {}));
  assert.equal(transport.mock.callCount(), 0);
  await assert.rejects(
    submitVideo("example-only", {}),
    (e) => !e.message.includes("example-only") && /key/.test(e.message),
  );
  assert.equal(transport.mock.callCount(), 1);
});

test("do not open unexpected task links or retry failed or cancelled tasks", async (t) => {
  const responses = [
    { status: "succeeded", content: { url: "javascript:bad()" } },
    { status: "failed", error: { message: "sensitive detail" } },
    { status: "cancelled" },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(responses.shift()));
  await assert.rejects(getVideo("example-only", "123"), /invalid video link/);
  await assert.rejects(getVideo("example-only", "123"), /could not generate/);
  await assert.rejects(getVideo("example-only", "123"), /cancelled/);
});

test("MiniMax cancels before submission and rejects oversized reference inputs", async (t) => {
  const requests = t.mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected request");
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(submitVideo("example-only", {}, controller.signal), { name: "AbortError" });
  const img = "data:image/jpeg;base64,AAAA";
  const video = "data:video/mp4;base64,AAAA";
  assert.throws(() => videoRequest(img + "A".repeat(40_000_000), video, "", { motion: 4 }), /limit/);
  assert.throws(() => videoRequest(img, video, "x".repeat(7000), { motion: 4 }), /Shorten/);
  assert.match(videoRequest(img, video, "", { motion: 4 }).content[0].text, /leaning/);
  assert.equal(requests.mock.callCount(), 0);
});

// A deterministic, non-person image permits testing a whole clip in Node.
test("browser film filter runs the native mesh, holds rest and preserves the background", () => {
  const api = new WebAssembly.Instance(module).exports;
  const w = 160,
    h = 240,
    size = w * h * 4;
  const input = Uint8Array.from({ length: size }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 23 + Math.floor(i / 640) * 13) % 251,
  );
  assert.equal(api.film_start(w, h, 590, 0.52, 0.59, 0), 0);
  assert.equal(api.film_pixels(0), 0);
  assert.equal(api.film_start(w, h, 590, 0.52, 0.59, 1), 1);
  const pixels = (result) => new Uint8Array(api.memory.buffer, api.film_pixels(result), size);
  pixels(false).set(input);
  for (let i = 0; i < 6; i++) assert.equal(api.film_observe(), 1);
  assert.equal(api.film_fit(24, 400, 1, 1, 1), 1);
  assert.equal(api.film_render(2, 0), 1);
  assert.deepEqual(pixels(true), input);
  assert.equal(api.film_start(w, h, 590, 0.52, 0.59, 1), 1);
  for (let i = 0; i < 48; i++) api.film_pose(0.52, 0.59 + 0.035 * Math.sin(i / 2), 1, 0);
  assert.equal(api.film_fit(24, 400, 1, 1, 1), 1);
  pixels(false).set(input);
  assert.equal(api.film_render(17, 0), 1);
  assert.ok(Math.abs(api.film_tip(17, 0, 1)) > 0.0001);
  const first = pixels(true).slice();
  assert.ok(first.some((x, i) => x !== input[i]));
  assert.deepEqual(first.slice(0, w * 70 * 4), input.slice(0, w * 70 * 4));
  assert.equal(api.film_render(17, 1), 1);
  assert.ok(pixels(true).some((x, i) => x !== first[i]));
  assert.equal(api.film_fit(24, 400, 2, 1, 1), 1);
  assert.equal(api.film_render(17, 0), 1);
  assert.ok(pixels(true).some((x, i) => x !== first[i]));
  assert.equal(api.film_render(48, 0), 0);
  api.film_clear();
  assert.equal(api.film_pixels(0), 0);
});

test("every static preview and download resolves in the built site", async () => {
  const root = new URL("../dist/", import.meta.url);
  const refs = new Set();
  for (const entry of (await readdir(root)).filter((name) => /\.(?:html|js|css)$/.test(name))) {
    const content = await readFile(new URL(entry, root), "utf8");
    for (const [, path] of content.matchAll(
      /["'(]\.\/([\w.-]+\.(?:png|jpg|svg|wasm|woff2|mp4|vtt|zip|csv|css|js))(?:\?v=[a-f0-9]+)?["')]/g,
    ))
      refs.add(path);
  }
  for (const path of [
    "naturust-comfyui.zip",
    "naturust.wasm",
    "naturust-simd.wasm",
    "cloth-feedback.mp4",
    "wardrobe.mp4",
    "bounce.mp4",
    "bounce-mesh.mp4",
    "walkthrough.mp4",
    "walkthrough.vtt",
    "walkthrough.jpg",
    "motions.mp4",
    "motions.vtt",
    "motions.jpg",
    "skin.mp4",
    "skin.jpg",
    "skin.vtt",
    "photo-take.mp4",
    "photo-worker.js",
    "silk.png",
  ])
    assert.ok(refs.has(path), path);
  for (const path of refs) assert.ok((await readFile(new URL(path, root))).length > 0, path);
});

async function videoInfo(data) {
  const { Input, BufferSource, MP4 } = await import("mediabunny");
  const input = new Input({ source: new BufferSource(data), formats: [MP4] });
  try {
    const track = await input.getPrimaryVideoTrack();
    assert.equal(await track.getCodec(), "avc");
    const { packetCount, averagePacketRate } = await track.computePacketStats();
    return {
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      frames: packetCount,
      fps: averagePacketRate,
      duration: await track.computeDuration(),
    };
  } finally {
    input.dispose();
  }
}

test("the deployed glass, cloth and wardrobe clips each play for five seconds", async () => {
  for (const [name, width, height] of [
    ["glass", 576, 768],
    ["cloth-feedback", 1152, 960],
    ["wardrobe", 1728, 972],
  ]) {
    const file = new URL("../dist/" + name + ".mp4", import.meta.url);
    const video = await videoInfo(await readFile(file));
    assert.equal(video.width, width);
    assert.equal(video.height, height);
    assert.equal(video.frames, 150);
    assert.ok(Math.abs(video.fps - 30) < 0.001);
    assert.ok(Math.abs(video.duration - 5) < 0.001);
  }
});

test("the photo examples, local pose detector and five-second take ship together", async () => {
  const { examples } = await import("./photo-source.js");
  const file = (name) => readFile(new URL("../dist/" + name, import.meta.url));
  for (const name of examples) assert.ok((await file(name + ".png")).length > 0);
  const model = await readFile(new URL("./media/pose-lite.task", import.meta.url));
  assert.ok(model.equals(await file("pose-lite.task")));
  assert.ok((await file("vision_wasm_internal.js")).length > 0);
  assert.equal((await file("vision_wasm_internal.wasm")).readUInt32BE(), 0x0061736d);
  const video = await videoInfo(await file("photo-take.mp4"));
  assert.equal(video.frames, 120);
  assert.equal(video.fps, 24);
  assert.ok(Math.abs(video.duration - 5) < 0.001);
  assert.equal(video.width * 5, video.height * 4);
});

for (const [name, fps] of [
  ["walkthrough", 24],
  ["motions", 30],
  ["skin", 30],
]) {
  test(`${name} has a complete video track and matching English captions`, async () => {
    const file = (ext) => new URL(`../dist/${name}.${ext}`, import.meta.url);
    const video = await videoInfo(await readFile(file("mp4")));
    const { duration } = video;
    assert.equal(video.fps, fps);
    assert.equal(video.frames, Math.round(fps * duration));
    const vtt = await readFile(file("vtt"), "utf8");
    const [signature, ...cues] = vtt.trim().split(/\r?\n\r?\n/);
    assert.equal(signature, "WEBVTT");
    assert.ok(cues.length > 0);
    const seconds = (stamp) => stamp.split(":").reduce((t, n) => 60 * t + Number(n), 0);
    const chapters = [];
    let last = 0;
    for (const cue of cues) {
      const [stamp, ...lines] = cue.split(/\r?\n/);
      const [start, end] = stamp.split(" --> ").map(seconds);
      assert.ok(lines.join("").trim());
      chapters.push([start, lines[0].split(" · ")[0]]);
      assert.equal(start, last);
      assert.ok(end > start);
      last = end;
    }
    assert.ok(Math.abs(duration - last) < 0.001);
    if (name === "skin") {
      assert.equal(duration, 15);
      assert.equal(chapters.length, 3);
      assert.equal(video.width * 9, video.height * 16);
    }
    if (name === "motions") {
      assert.equal(duration, 55);
      assert.equal(chapters.length, 11);
      const page = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
      const selector = page.split('id="motionChapter"')[1].split("</select>")[0];
      const options = Array.from(
        selector.matchAll(/<option value="(\d+)">0:\d+ · ([^<]+)<\/option>/g),
        ([, t, label]) => [Number(t), label],
      );
      assert.deepEqual(options, chapters);
    }
  });
}

test("retired film links fall back to the close-up and no retired assets are shipped", async () => {
  const { clips, filmOptions, defaultClip } = await import("./shots.js");
  const { unzipSync } = await import("fflate");
  const root = new URL("../dist/", import.meta.url);
  assert.equal(defaultClip, "silk");
  assert.equal(filmOptions("?shot=aria").shot, defaultClip);
  assert.equal(Object.hasOwn(clips, "aria"), false);
  const html = await readFile(new URL("index.html", root), "utf8");
  const portraits = Array.from(html.matchAll(/data-look="([^"]+)"/g), (m) => m[1]);
  assert.deepEqual(
    portraits,
    Object.keys(clips).filter((id) => id !== "bounce"),
  );
  const files = await readdir(root);
  const kit = unzipSync(await readFile(new URL("naturust-comfyui.zip", root)));
  const retired = /\baria(?:\.png|-(?:track\.csv|(?:base|motion)\.mp4))\b/i;
  for (const path of [...files, ...Object.keys(kit)]) assert.doesNotMatch(path, retired);
  for (const path of Object.keys(kit).filter((p) => p.endsWith(".json")))
    assert.doesNotMatch(new TextDecoder().decode(kit[path]), retired);
});

test("the offline ComfyUI kit contains the exact tested module and every workflow input", async () => {
  const { unzipSync } = await import("fflate");
  const zip = unzipSync(await readFile(new URL("../dist/naturust-comfyui.zip", import.meta.url)));
  assert.ok(bytes.equals(zip["custom_nodes/naturust/naturust.wasm"]));
  assert.ok(zip["check_kit.py"].length > 0);
  const paths = Object.keys(zip);
  assert.ok(!paths.some((p) => p.includes("..") || p.endsWith(".safetensors") || p.startsWith("/")));
  for (const path of paths.filter((p) => p.startsWith("workflows/api/"))) {
    const read = (p) => JSON.parse(new TextDecoder().decode(zip[p]));
    const api = read(path),
      ui = read(path.replace("/api/", "/"));
    assert.equal(ui.nodes.length, Object.keys(api).length);
    for (const { id, type } of ui.nodes) {
      const item = api[id];
      assert.equal(item.class_type, type);
      if (type === "LoadVideo" || type === "LoadImage") {
        const media = item.inputs.file ?? item.inputs.image;
        assert.ok(zip["input/" + media], media);
      }
    }
    for (const [link, source, slot, target, port] of ui.links) {
      const input = ui.nodes.find((n) => n.id === target).inputs[port];
      assert.equal(input.link, link);
      assert.deepEqual(api[target].inputs[input.name], [String(source), slot]);
    }
  }
});

test("the starter kit matches Live Film framing and supplies each H3 shot at 24 fps", async () => {
  const { clips, references } = await import("./shots.js");
  const { unzipSync } = await import("fflate");
  const root = new URL("../dist/", import.meta.url);
  const zip = unzipSync(await readFile(new URL("naturust-comfyui.zip", root)));
  const graph = (name) => JSON.parse(new TextDecoder().decode(zip["workflows/api/" + name + ".json"]));
  const sample = graph("01-apply-to-video");
  const { center_x, center_y, view_width_mm } = sample[20].inputs;
  const { u, v, span, src } = clips.bounce;
  assert.deepEqual([center_x, center_y, view_width_mm], [u, v, span]);
  assert.equal(sample[1].inputs.file, src.slice(2));
  assert.ok((await readFile(new URL(src, root))).equals(zip["input/" + sample[1].inputs.file]));
  for (const [name, shot] of [
    ["03-minimax-h3-reference", "lean"],
    ["03b-minimax-h3-ruby", "lean"],
    ["03c-minimax-h3-table", "table"],
    ["03d-minimax-h3-silk", "silk"],
  ]) {
    const workflow = graph(name);
    const look = shot === "lean" ? "ruby" : shot;
    assert.equal(workflow[1].inputs.image, look + ".png");
    assert.equal(workflow[7].inputs.prompt, references[look].prompt);
    const file = workflow[2].inputs.file;
    assert.equal(file, shot + "-guide-24.mp4");
    const guide = zip["input/" + file];
    assert.ok((await readFile(new URL("../assets/" + file, import.meta.url))).equals(guide));
    assert.deepEqual(await videoInfo(guide), {
      width: 192,
      height: 256,
      fps: 24,
      frames: 124,
      duration: 124 / 24,
    });
  }
});

test("invalid WebAssembly inputs leave the current track and rendered film usable", () => {
  const api = new WebAssembly.Instance(module).exports;
  assert.equal(api.configure(400, 0, 1, 1, 1), 1);
  assert.equal(api.frame(0, 2), 0);
  assert.equal(api.film_start(96, 128, 590, 0.5, 0.58, 2), 0);
  assert.equal(api.film_start(96, 128, 590, 0.5, 0.58, 1), 1);
  for (let i = 0; i < 5; i++) assert.equal(api.film_pose(0.5, 0.58 + i * 0.003, 1, 0), 1);
  assert.equal(api.film_fit(24, 400, 1, 1, 1), 1);
  const tip = api.film_tip(2, 0, 1);
  assert.ok(Number.isFinite(tip));
  assert.equal(api.film_pixels(2), 0);
  assert.equal(api.film_render(2, 2), 1);
  assert.equal(api.film_render(2, 3), 0);
  for (const p of [
    [NaN, 0.4, 1, 0],
    [0.4, -1, 1, 0],
    [0.4, 0.4, 0, 0],
    [0.4, 0.4, 1, 10],
  ])
    assert.equal(api.film_pose(...p), 0);
  assert.equal(api.film_start(16, 16, 590, 0.5, 0.58, 1), 0);
  assert.equal(api.film_fit(24, 400, 1, 3, 1), 0);
  assert.equal(api.film_tip(2, 0, 1), tip);
  assert.equal(api.film_render(2, 0), 1);
});

test("custom kits keep portrait, motion, tuning, UI and API graphs in sync", async () => {
  const { customizeKit } = await import("./kit.js");
  const { unzipSync, strFromU8 } = await import("fflate");
  const { h3Guide } = await import("./guide.js");
  assert.equal(h3Guide.fps, 24);
  assert.equal((h3Guide.count - 5) % 17, 0);
  const original = await readFile(new URL("../dist/naturust-comfyui.zip", import.meta.url));
  const guide = new Uint8Array([1, 3, 5]);
  const custom = new Uint8Array([2, 4, 6]);
  for (const [look, motion] of [
    ["table", 2],
    ["ruby", 4],
    ["terrace", 5],
    ["custom", 0],
  ]) {
    const shot = {
      look,
      motion,
      volume: 635.07,
      condition: "sports",
      softness: 1.29,
      damping: 0.58,
      speed: 0.5,
    };
    const kit = unzipSync(customizeKit(original, guide, shot, custom));
    assert.deepEqual(kit["input/motion-24.mp4"], guide);
    if (look === "custom") assert.deepEqual(kit["input/portrait.jpg"], custom);
    for (const graph of ["02-portrait-to-video", "03-minimax-h3-reference"]) {
      const ui = JSON.parse(strFromU8(kit["workflows/" + graph + ".json"]));
      const api = JSON.parse(strFromU8(kit["workflows/api/" + graph + ".json"]));
      const input = (type) => Object.values(api).find((n) => n.class_type === type).inputs;
      const image = look === "custom" ? "portrait.jpg" : look + ".png";
      assert.equal(input("LoadImage").image, image);
      assert.equal(ui.nodes.find((n) => n.type === "LoadImage").widgets_values[0], image);
      if (graph.startsWith("03")) {
        assert.equal(input("LoadVideo").file, "motion-24.mp4");
        assert.match(input("MiniMaxH3ReferenceToVideo").prompt, /<Picture 1>.*<Video 1>/);
      } else {
        assert.equal(input("NatuRustFilm").damping, 0.58);
        assert.equal(input("NatuRustFilm").support, "sports");
        assert.equal(input("NatuRustFilm").volume_ml, "635.07");
      }
    }
  }
});

test("the published HTML versions all relative assets together", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const urls = [...html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length >= 8);
  const versions = new Set(urls.map((u) => new URL(u, "https://example.org/NatuRust/").search));
  assert.equal(versions.size, 1);
  assert.match([...versions][0], /^\?v=[a-f0-9]{16}$/);
});

test("film selection accepts only known shots, with frame-matched pose tracks", async () => {
  const { clips, selectClip, defaultClip } = await import("./shots.js");
  assert.equal(selectClip("?shot=constructor"), defaultClip);
  assert.equal(selectClip("?shot=https://example.org/video"), defaultClip);
  for (const [name, clip] of Object.entries(clips)) {
    assert.equal(selectClip("?shot=" + name), name);
    const api = new WebAssembly.Instance(module).exports;
    const info = async (url) =>
      videoInfo(await readFile(new URL("../dist/" + url.slice(2), import.meta.url)));
    const video = await info(clip.src);
    assert.deepEqual(await info(clip.result), video);
    assert.equal(video.fps, clip.fps);
    assert.equal(video.duration, 5);
    assert.equal(api.film_start(video.width, video.height, clip.span, clip.u, clip.v, 1), 1);
    const track = await readFile(new URL("../dist/" + clip.track.slice(2), import.meta.url), "utf8");
    const [header, ...rows] = track.trim().split(/\r?\n/);
    assert.equal(header, "u,v,scale,roll");
    assert.equal(rows.length, video.frames);
    for (const row of rows) assert.equal(api.film_pose(...row.split(",").map(Number)), 1);
    assert.equal(api.film_fit(clip.fps, 400, 1, 1, 1), 1);
    assert.ok(rows.some((_, i) => Math.abs(api.film_tip(i, 0, 1)) > 1e-5));
  }
});

test("film presets match the exact 3D guide samples and do not depend on seek order", () => {
  const api = new WebAssembly.Instance(module).exports;
  assert.ok(api.film_start(160, 240, 590, 0.525, 0.595, 1));
  for (let i = 0; i < 36; i++) assert.ok(api.film_pose(0.525, 0.595, 1, 0));
  assert.ok(api.film_fit(24, 400, 1, 1, 1));
  assert.ok(Math.abs(api.film_tip(14, 0, 1)) < 1e-12);
  for (let motion = 0; motion < 11; motion++) {
    const speed = motion === 4 ? 0.5 : 1;
    const dt = api.interval(motion);
    assert.ok(api.configure(400, 1, 1, 1, 1));
    assert.ok(api.film_fit_motion(24, 400, 1, 1, 1, motion, speed));
    for (let j = 0; j < api.warmup(motion); j++) assert.ok(api.play(motion, j));
    let index = 0;
    for (let i = 0; i < 36; i++) {
      const target = Math.floor(((i / 24) * speed) / dt);
      for (; index <= target; index++) assert.ok(api.play(motion, index));
      for (const side of [0, 1]) {
        const moved = new Float64Array(api.memory.buffer, api.frame(side, 0), 57);
        for (let axis = 0; axis < 3; axis++)
          assert.equal(api.film_tip(i, side, axis), moved[14 * 3 + axis]);
      }
    }
    const final = api.film_tip(35, 0, 1);
    assert.ok(api.film_render(35, 1));
    assert.ok(api.film_render(0, 0));
    assert.equal(api.film_tip(35, 0, 1), final);
    assert.equal(api.film_fit_motion(24, 400, 1, 1, 1, 11, 1), 0);
    assert.equal(api.film_fit_motion(24, 400, 1, 1, 1, motion, NaN), 0);
    assert.equal(api.film_tip(35, 0, 1), final);
  }
});

test("public film links replay an example, motion and comparison without local file names", async () => {
  const { filmOptions, filmUrl, defaultClip } = await import("./shots.js");
  const url = "https://nasdin.github.io/NatuRust-Nedo/?v=215#film";
  const link = new URL(filmUrl(url, "ruby", 1, "mesh"));
  assert.equal(link.searchParams.get("motion"), "bounce");
  assert.equal(link.hash, "#film");
  assert.equal(link.searchParams.get("v"), "215");
  assert.deepEqual(filmOptions(link.search), { shot: "ruby", motion: 1, mode: "mesh" });
  for (const mode of ["source", "mesh", "sim", "split"]) {
    for (let motion = -1; motion < 11; motion++) {
      const roundtrip = new URL(filmUrl(link.href, "bounce", motion, mode));
      assert.deepEqual(filmOptions(roundtrip.search), { shot: "bounce", motion, mode });
    }
  }
  assert.equal(filmUrl(link.href, "local film.mp4", 3, "mesh"), url);
  assert.deepEqual(filmOptions("?shot=constructor&motion=constructor&view=constructor"), {
    shot: defaultClip,
    motion: -1,
    mode: "sim",
  });
});

test("the Ruby lean kit anchors the portrait on frame 47 only for the tested timing", async () => {
  const { customizeKit } = await import("./kit.js");
  const { references } = await import("./shots.js");
  const { unzipSync, strFromU8 } = await import("fflate");
  const zip = await readFile(new URL("../dist/naturust-comfyui.zip", import.meta.url));
  for (const [motion, speed] of [
    [4, 1],
    [4, 0.5],
    [5, 1],
  ]) {
    const kit = unzipSync(
      customizeKit(zip, new Uint8Array([1, 2, 3]), {
        look: "ruby",
        motion,
        speed,
        volume: 400,
        condition: "bra",
        softness: 1,
        damping: 1,
      }),
    );
    const ui = JSON.parse(strFromU8(kit["workflows/03-minimax-h3-reference.json"]));
    const api = JSON.parse(strFromU8(kit["workflows/api/03-minimax-h3-reference.json"]));
    assert.equal(api[1].inputs.image, "ruby.png");
    assert.equal(api[2].inputs.file, "motion-24.mp4");
    assert.deepEqual(api[14].inputs.latent_image, ["7", 1]);
    assert.equal(api[22].inputs.filename_prefix, "NatuRust/AI-generated-H3-ruby");
    const anchored = motion === 4 && speed === 1;
    assert.equal(!!api[17], anchored);
    assert.deepEqual(api[10].inputs.conditioning, [anchored ? "17" : "7", 0]);
    if (anchored) {
      assert.equal(api[13].inputs.noise_seed, 27182818);
      assert.equal(api[7].inputs.prompt, references.ruby.prompt);
      assert.deepEqual(api[17].inputs, {
        positive: ["7", 0],
        latent: ["7", 1],
        frame_idx: 47,
        vae: ["5", 0],
        image: ["1", 0],
      });
      assert.deepEqual(ui.nodes.find((n) => n.id === 17).widgets_values, [47]);
    }
  }
});

test("the table guide keeps both hands on their surfaces throughout the five-second loop", async () => {
  const { Box3, Vector3 } = await import("three");
  const { Table, tableY, worktop } = await import("./table.js");
  const api = new WebAssembly.Instance(module).exports;
  const height = 1000 * api.table_height();
  const table = new Table();
  const path = rigPath(api, 6);
  const count = api.clip_len(6);
  assert.equal(count, 600);
  let stationary;
  const stroke = [];
  for (let i = 0; i < count; i++) {
    table.follow(path[i]);
    const joint = (side, j) =>
      new Vector3(...[0, 1, 2].map((k) => 1000 * api.wipe_joint(i, side, j, k)));
    const [shoulder, elbow, wrist, brace] = [joint(0, 0), joint(0, 1), joint(0, 2), joint(1, 2)];
    assert.ok(Math.abs(shoulder.distanceTo(elbow) - 285) < 1e-6);
    assert.ok(Math.abs(elbow.distanceTo(wrist) - 250) < 1e-6);
    assert.ok(Math.abs(wrist.y - height - 42) < 1e-6);
    assert.ok(Math.abs(brace.y - height - 30) < 1e-6);
    stationary ??= brace.clone();
    assert.equal(stationary.distanceTo(brace), 0);
    assert.ok(Math.abs(table.cloth.position.x - wrist.x - 10) < 1e-6);
    assert.equal(table.cloth.position.y, tableY);
    assert.ok(Math.abs(table.cloth.position.z - wrist.z - 94) < 1e-6);
    // The rotation and both towel layers must fit on the actual work surface.
    const towel = new Box3().setFromObject(table.cloth);
    assert.ok(towel.min.z > worktop.center - worktop.depth / 2);
    assert.ok(towel.max.z < worktop.center + worktop.depth / 2);
    assert.ok(Math.max(-towel.min.x, towel.max.x) < worktop.width / 2);
    stroke.push(table.cloth.position.x);
  }
  assert.ok(Math.max(...stroke) - Math.min(...stroke) > 260);
  assert.equal(stroke.at(0), stroke.at(-1));
  assert.ok(Number.isNaN(api.wipe_joint(600, 0, 0, 0)));
  assert.ok(Number.isNaN(api.wipe_joint(0, 2, 0, 0)));
  assert.ok(Number.isNaN(api.pose(6, 0, 8)));
});

test("the table project uses its own H3 first-frame guide and the selected portrait", async () => {
  const { customizeKit } = await import("./kit.js");
  const { unzipSync, strFromU8 } = await import("fflate");
  const zip = await readFile(new URL("../dist/naturust-comfyui.zip", import.meta.url));
  const kit = unzipSync(
    customizeKit(zip, new Uint8Array([1, 2, 3]), {
      look: "table",
      motion: 6,
      speed: 1,
      volume: 400,
      condition: "bra",
      softness: 1,
      damping: 1,
    }),
  );
  const api = JSON.parse(strFromU8(kit["workflows/api/03-minimax-h3-reference.json"]));
  assert.equal(api[1].inputs.image, "table.png");
  assert.equal(api[2].inputs.file, "motion-24.mp4");
  assert.equal(api[7].inputs.width, 576);
  assert.equal(api[7].inputs.height, 864);
  assert.equal(api[7].inputs.length, 124);
  assert.match(api[7].inputs.prompt, /folded ivory cleaning cloth/);
  assert.equal(api[17].inputs.frame_idx, 0);
  assert.equal(api[22].inputs.filename_prefix, "NatuRust/AI-generated-H3-table");
  assert.deepEqual(api[10].inputs.conditioning, ["17", 0]);
  assert.equal(api[13].inputs.noise_seed, 27182818);
  assert.ok(kit["input/table.png"].length > 0);
});

import { motionNames } from "./lab-settings.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { rigPath } from "./path.js";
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
  assert.equal(api.play(motionNames.length, 0), 0);
});

test("Dance exposes the turn, two hand signs and landing on the same WebAssembly clock", () => {
  const api = new WebAssembly.Instance(module).exports;
  const path = rigPath(api, 2);
  const n = path.length;
  assert.equal(n * api.interval(2), 14);
  assert.ok(Number.isNaN(api.dance_pose(n, 0)));
  assert.ok(Number.isNaN(api.dance_pose(0, 30)));
  assert.equal(api.dance_peace(NaN), 0);
  assert.equal(api.dance_peace(1 / 14), 1);
  assert.equal(api.dance_peace(1 + 1 / 14), 1);
  assert.equal(api.dance_peace(2 / 14), 0);
  for (const left of [false, true]) {
    assert.ok(api.hand_cue(2, 0, left) < -0.9);
    assert.ok(api.hand_cue(2, 2.3 / 14, left) > -0.2);
  }
  const back = path[n / 4];
  assert.ok(Math.abs(back.spin + Math.PI) < 1e-8);
  assert.equal(back.trail, 1);
  assert.equal(path[5 * 120].trail, 0);
  assert.ok(back.leftX > back.leftWristX && back.rightX < back.rightWristX);
  assert.ok(path.every((p) => Object.values(p).every(Number.isFinite)));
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

test("both sides, all preset changes, all motion clips and reset", () => {
  const engine = new Engine(new WebAssembly.Instance(module));
  for (const volume of volumes)
    for (const condition of conditions) {
      engine.configure({ ...defaults, volume, condition });
      assert.equal(engine.rest[0][42], -engine.rest[1][42]);
      engine.tune({ softness: 1.5, damping: 0.5 });
      for (let clip = 0; clip < motionNames.length; ++clip) {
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

test("the recording rig follows the current clip and never changes the lab's state", () => {
  const lab = new Engine(new WebAssembly.Instance(module), module);
  lab.configure(defaults);
  lab.advance(0, 5);
  const before = lab.moved.map((d) => d.slice());
  const rig = lab.fork();
  rig.configure({ ...defaults, volume: 743.54 });
  for (const [clip, count] of [
    111,
    48,
    14 * 120,
    1,
    600,
    600,
    600,
    120,
    240,
    300,
    14 * 120,
    60,
    1130,
  ].entries()) {
    const path = rigPath(rig.wasm, clip);
    assert.equal(path.length, count);
    if (clip === 4) assert.ok(path[220].pitch > 0.35 && path[220].z > 120);
    if (clip === 5) assert.ok(path[220].yaw > 0.6);
    for (const sample of path) {
      const { hands, ...axes } = sample;
      assert.ok(Object.values(axes).every(Number.isFinite));
      if (clip === 6 || clip === 10 || clip === 12) assert.ok(hands.flat().every(Number.isFinite));
    }
    if (clip === 1) {
      const heights = path.map((p) => p.y);
      assert.ok(Math.abs(Math.max(...heights) - Math.min(...heights) - 80) < 0.3);
    }
    rig.advance(clip, 3);
  }
  assert.deepEqual(lab.moved, before);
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
    "replay.zip",
    "counter-example.zip",
    "counter-wan.zip",
    "motion-example.zip",
    "naturust.wasm",
    "naturust-simd.wasm",
    "cloth-feedback.mp4",
    "layered-cloth.mp4",
    "glass.mp4",
    "wardrobe.mp4",
    "motions.mp4",
    "motions.vtt",
    "motions.jpg",
    "skin.mp4",
    "skin.jpg",
    "skin.vtt",
    "photo-take.mp4",
    "photo-worker.js",
    "photo-heif.js",
    "libheif.js",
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

test("the public Dance preview covers one complete loop at normal speed", async () => {
  const video = await videoInfo(await readFile(new URL("../dist/dance-loop.mp4", import.meta.url)));
  const api = new WebAssembly.Instance(module).exports;
  const duration = api.interval(2) * api.clip_len(2);
  assert.deepEqual([video.width, video.height, video.frames, video.fps], [1080, 1350, 420, 30]);
  assert.ok(Math.abs(video.duration - duration) < 0.001);
});

test("the mesh reference is a 5-second portrait MP4 with 120 frames", async () => {
  const take = await readFile(new URL("../assets/demos/naturust-mesh.mp4", import.meta.url));
  const { width, height, frames, fps, duration } = await videoInfo(take);
  assert.deepEqual([width, height, frames], [576, 768, 120]);
  assert.ok(Math.abs(fps - 24) < 0.001);
  assert.ok(Math.abs(duration - 5) < 0.001);
});

test("Counter and the clothing study retain every exported frame at 24 Hz", async () => {
  for (const [file, w, h, count] of [
    ["../assets/demos/counter-guide.mp4", 608, 896, 226],
    ["../assets/demos/counter-outline.mp4", 480, 704, 225],
    ["../dist/layered-cloth.mp4", 1920, 1080, 360],
  ]) {
    const { width, height, frames, fps, duration } = await videoInfo(
      await readFile(new URL(file, import.meta.url)),
    );
    assert.deepEqual([width, height, frames], [w, h, count]);
    assert.ok(Math.abs(fps - 24) < 0.001 && Math.abs(duration - count / 24) < 0.001);
  }
});

test("the photo examples, local pose detector and five-second take ship together", async () => {
  const { examples } = await import("./photo-source.js");
  const file = (name) => readFile(new URL("../dist/" + name, import.meta.url));
  const html = (await file("index.html")).toString();
  assert.deepEqual(
    Array.from(html.matchAll(/data-portrait="([a-z]+)"/g), ([, name]) => name),
    examples,
  );
  for (const name of examples) {
    assert.ok((await file(name + ".png")).length > 0);
    const preview = await file(name + "-preview.webp");
    assert.equal(preview.toString("ascii", 8, 12), "WEBP");
    assert.ok(preview.length < 32 * 1024);
  }
  const model = await readFile(new URL("./media/pose-lite.task", import.meta.url));
  assert.ok(model.equals(await file("pose-lite.task")));
  assert.ok((await file("vision_wasm_internal.js")).length > 0);
  assert.equal((await file("vision_wasm_internal.wasm")).readUInt32BE(), 0x0061736d);
  const decoder = await readFile(
    new URL("./node_modules/libheif-js/libheif-wasm/libheif-bundle.js", import.meta.url),
  );
  assert.ok(decoder.equals(await file("libheif.js")));
  assert.doesNotMatch(html, /libheif\.js|photo-heif\.js/);
  assert.match((await file("WEB-LICENSES.txt")).toString(), /libheif-js/);
  const video = await videoInfo(await file("photo-take.mp4"));
  assert.equal(video.frames, 120);
  assert.equal(video.fps, 24);
  assert.ok(Math.abs(video.duration - 5) < 0.001);
  assert.equal(video.width * 5, video.height * 4);
});

for (const [name, fps] of [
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

test("the public build only ships the lab, replay and local recording tools", async () => {
  const root = new URL("../dist/", import.meta.url);
  const files = await readdir(root);
  const page = await readFile(new URL("index.html", root), "utf8");
  const tabs = Array.from(page.matchAll(/<a href="#(\w+)" id="\w+Tab"/g), ([, name]) => name);
  assert.deepEqual(tabs, ["lab", "validation"]);
  assert.deepEqual(
    Array.from(page.matchAll(/<main id="(\w+)"/g), ([, name]) => name),
    tabs,
  );
  assert.match(page, /<button[^>]+id="recordClip"[^>]+disabled/);
  assert.match(page, /id="downloadClip"/);
  assert.match(page, /connect-src 'self' blob:; media-src 'self' blob:;/);
  assert.doesNotMatch(page, /type="password"|type="file"[^>]*video/);
  assert.deepEqual(files.filter((name) => name.endsWith(".mp4")).sort(), [
    "cloth-feedback.mp4",
    "dance-loop.mp4",
    "glass.mp4",
    "layered-cloth.mp4",
    "motions.mp4",
    "photo-take.mp4",
    "skin.mp4",
    "wardrobe.mp4",
  ]);
  assert.deepEqual(files.filter((name) => name.endsWith(".zip")).sort(), [
    "counter-example.zip",
    "counter-wan.zip",
    "motion-example.zip",
    "replay.zip",
  ]);
  for (const file of files) {
    assert.doesNotMatch(file, /-track\.csv$|^bounce\.csv$|^walkthrough\.|^(?:ruby|terrace|aria)\.png$/);
    if (/\.(?:js|html|txt|css)$/.test(file)) {
      const contents = await readFile(new URL(file, root), "utf8");
      assert.doesNotMatch(
        contents,
        /Live Film|Video Studio|LTX-Video|#(?:film|studio)Tab|api\.minimax|MINIMAX_API_KEY/i,
        file,
      );
    }
  }
  for (const name of ["naturust.wasm", "naturust-simd.wasm"]) {
    const built = await WebAssembly.compile(await readFile(new URL(name, root)));
    assert.ok(!WebAssembly.Module.exports(built).some((exp) => exp.name.startsWith("film_")));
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

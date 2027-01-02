import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PoseLandmarker } from "@mediapipe/tasks-vision";
import libheif from "libheif-js/wasm-bundle.js";
import { checkSize, imageSize, photoFile } from "../photo-file.js";

const root = "https://example.test/lab/";
const stripes = await readFile(new URL("./fixtures/stripes.heic", import.meta.url));

function worker(t, script) {
  const messages = [];
  const location = new URL(script + "?v=test", root);
  globalThis.self = {
    location,
    fetch: t.mock.fn(async () => ({ ok: true })),
    postMessage: (data, transfer) => messages.push({ data, transfer }),
  };
  globalThis.ImageData = class {
    constructor(pixels, width, height) {
      if (typeof pixels === "number") {
        height = width;
        width = pixels;
        pixels = new Uint8ClampedArray(width * height * 4);
      }
      Object.assign(this, { data: pixels, width, height });
    }
  };
  t.after(() => {
    delete globalThis.self;
    delete globalThis.ImageData;
    delete globalThis.OffscreenCanvas;
    delete globalThis.importScripts;
  });
  return messages;
}

test("the pose worker supplies its own canvas even without a Safari Version token or a document", async (t) => {
  const messages = worker(t, "photo-worker.js");
  self.navigator = {
    userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/142.0 Mobile/15E148 Safari/604.1",
  };
  globalThis.OffscreenCanvas = class {
    constructor(width, height) {
      Object.assign(this, { width, height });
    }
  };
  const points = Array.from({ length: 33 }, () => ({ x: 0.45, y: 0.32, z: 0, visibility: 1 }));
  const mask = new Float32Array([1]);
  const closeOutput = t.mock.fn(() => mask.fill(0));
  const closeDetector = t.mock.fn();
  const detect = t.mock.fn(() => ({
    landmarks: [points],
    worldLandmarks: [points],
    segmentationMasks: [{ width: 1, height: 1, getAsFloat32Array: () => mask }],
    close: closeOutput,
  }));
  const create = t.mock.method(PoseLandmarker, "createFromOptions", async () => ({
    detect,
    close: closeDetector,
  }));
  await import("../photo-worker.js");
  const pixels = new Uint8ClampedArray(8 * 8 * 4);
  await self.onmessage({ data: { width: 8, height: 8, pixels } });
  const [wasm, options] = create.mock.calls[0].arguments;
  assert.ok(options.canvas instanceof OffscreenCanvas);
  assert.equal(wasm.wasmBinaryPath, root + "vision_wasm_internal.wasm?v=test");
  assert.equal(options.baseOptions.modelAssetPath, root + "pose-lite.task?v=test");
  assert.equal(options.baseOptions.delegate, "CPU");
  assert.equal(detect.mock.calls[0].arguments[0].data, pixels);
  const [{ data, transfer }] = messages;
  assert.equal(data.poses[0][0], null);
  assert.deepEqual(data.poses[0][11], points[11]);
  assert.equal(data.mask.values[0], 1);
  assert.deepEqual(transfer, [data.mask.values.buffer]);
  assert.equal(closeOutput.mock.callCount(), 1);
  assert.equal(closeDetector.mock.callCount(), 1);
  await assert.rejects(self.fetch("https://other.test/file"), /Unexpected/);
  await assert.rejects(self.fetch(wasm.wasmBinaryPath, { method: "POST" }), /Unexpected/);
});

test("the worker reports a failed download and releases the incoming bitmap", async (t) => {
  const messages = worker(t, "photo-worker.js");
  const download = (self.fetch = t.mock.fn(async () => ({ ok: false })));
  globalThis.OffscreenCanvas = class {};
  t.mock.method(PoseLandmarker, "createFromOptions", async (_, { baseOptions }) =>
    self.fetch(baseOptions.modelAssetPath),
  );
  await import("../photo-worker.js?download");
  const close = t.mock.fn();
  await self.onmessage({ data: { close } });
  assert.equal(close.mock.callCount(), 1);
  assert.deepEqual(download.mock.calls[0].arguments, [
    root + "pose-lite.task?v=test",
    { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" },
  ]);
  assert.deepEqual(messages[0].data, { unavailable: true, downloadFailed: true });
});

test("a native picker can supply a missing or generic type but cannot disguise another format", async () => {
  for (const type of ["", "application/octet-stream", "image/heic", "image/heif"]) {
    const file = await photoFile(new File([stripes], "untitled", { type }));
    assert.deepEqual(await imageSize(file), [480, 640]);
  }
  await assert.rejects(imageSize(new Blob([stripes], { type: "image/jpeg" })), /decode/);
  await assert.rejects(photoFile(new File(["<svg>not an image</svg>"], "fake.HEIC")), /JPEG/);
  await assert.rejects(photoFile(new Blob([new Uint8Array(16 * 1024 * 1024 + 1)])), /16 MB/);
});

test("HEIF and AVIF check the largest tile extent and reject corrupt or oversized boxes", async () => {
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const box = (tag, ...fields) => {
    const b = Buffer.concat([Buffer.from(tag), ...fields]);
    return Buffer.concat([u32(b.length + 4), b]);
  };
  const ispe = (w, h) => box("ispe", u32(0), u32(w), u32(h));
  const metadata = (w, h) => box("meta", u32(0), box("iprp", box("ipco", ispe(512, 512), ispe(w, h))));
  const header = (brand) => box("ftyp", Buffer.from(brand), u32(0));
  const mdat = Buffer.concat([u32(1), Buffer.from("mdat"), u32(0), u32(16)]);
  for (const brand of ["heic", "avif"]) {
    const file = await photoFile(new Blob([header(brand), metadata(3024, 4032), mdat]));
    assert.equal(file.type, "image/" + brand);
    assert.deepEqual(await imageSize(file), [3024, 4032]);
    const raw = (...parts) => imageSize(new Blob([header(brand), ...parts], { type: file.type }));
    assert.throws(() => checkSize(128, 1024), /aspect/);
    assert.throws(() => checkSize(8000, 8000), /megapixels/);
    assert.deepEqual(await raw(metadata(8000, 8000)), [8000, 8000]);
    await assert.rejects(raw(metadata(500, 600), mdat.subarray(0, 12)), /decode/);
    await assert.rejects(raw(u32(4), Buffer.from("meta")), /decode/);
    await assert.rejects(raw(ispe(1000, 1000)), /decode/);
  }
});

test("the fallback decodes a real HEIC and transfers bounded RGBA pixels without ImageBitmap", async (t) => {
  // The 480 × 640 fixture contains two solid vertical stripes, red then blue.
  const messages = worker(t, "photo-heif.js");
  const imports = (globalThis.importScripts = t.mock.fn());
  self.libheif = () => libheif;
  await import("../photo-heif.js");
  await self.onmessage({ data: { file: new Blob([stripes]), limit: 320 } });
  assert.deepEqual(imports.mock.calls[0].arguments, ["./libheif.js?v=test"]);
  const [{ data, transfer }] = messages;
  assert.deepEqual([data.width, data.height], [240, 320]);
  assert.equal(data.pixels.byteLength, 240 * 320 * 4);
  assert.ok(data.pixels[0] > 245 && data.pixels.at(-2) > 245);
  assert.equal(transfer[0], data.pixels.buffer);
  // An original beyond the fallback budget must never allocate a display surface.
  const display = t.mock.fn();
  self.libheif = () => ({
    HeifDecoder: class {
      decode() {
        return [{ is_primary: () => true, get_width: () => 6048, get_height: () => 8064, display }];
      }
    },
  });
  await self.onmessage({ data: { file: new Blob([stripes]), limit: 1920 } });
  assert.deepEqual(messages[1].data, { tooLarge: true });
  assert.equal(display.mock.callCount(), 0);
});

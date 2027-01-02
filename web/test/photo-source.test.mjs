import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as photo from "../photo-source.js";
const example = new Blob([await readFile(new URL("../media/jersey.png", import.meta.url))], {
  type: "image/png",
});
const jpeg = new Blob([await readFile(new URL("../../assets/motions.jpg", import.meta.url))], {
  type: "image/jpeg",
});

test("read PNG, JPEG and WebP dimensions before starting a decoder", async () => {
  assert.deepEqual(await photo.imageSize(example), [1122, 1402]);
  const [w, h] = await photo.imageSize(jpeg);
  assert.ok(w > 256 && h > 128);
  for (const [sub, expected] of [
    ["565038580a00000000000000ff0300ff0100", [1024, 512]],
    ["565038200a0000001001009d012a00040002", [1024, 512]],
    ["5650384c0a0000002fff c37f00", [1024, 512]],
  ]) {
    const data = Buffer.from("524946461600000057454250" + sub.replaceAll(" ", ""), "hex");
    assert.deepEqual(await photo.imageSize(new Blob([data], { type: "image/webp" })), expected);
  }
});

test("reject corrupt, disguised and excessive image dimensions before decoding", async () => {
  const enormous = Buffer.from(await example.slice(0, 64).arrayBuffer());
  enormous.writeUInt32BE(90000, 16);
  const upload = (bytes) =>
    photo.readPortrait(new Blob([bytes], { type: "image/png" }), new AbortController().signal, () =>
      assert.fail("no decode"),
    );
  await assert.rejects(upload(enormous), /megapixels/i);
  await assert.rejects(upload("<svg/>"), /decode/i);
  await assert.rejects(upload(await jpeg.arrayBuffer()), /decode/i);
});

test("cancelling during decode releases the temporary image, even before bitmap creation", async (t) => {
  const ctl = new AbortController();
  let stopped = false;
  globalThis.Image = class {
    set src(value) {
      if (!value) stopped = true;
    }
    removeAttribute(key) {
      if (key === "src") stopped = true;
    }
    decode() {
      ctl.abort();
      return Promise.reject(new Error("interrupted"));
    }
  };
  t.after(() => {
    delete globalThis.Image;
  });
  await assert.rejects(
    photo.readPortrait(example, ctl.signal, () => assert.fail("no detector")),
    { name: "AbortError" },
  );
  assert.equal(stopped, true);
});

function shoulders() {
  const points = [];
  points[11] = { x: 0.7, y: 0.3, visibility: 1 };
  points[12] = { x: 0.3, y: 0.3, visibility: 1 };
  return { poses: [points] };
}

function simulateImport(t, detect) {
  const closed = [];
  let terminationCount = 0;
  globalThis.Image = class {
    naturalWidth = 1122;
    naturalHeight = 1402;
    async decode() {}
    removeAttribute() {}
  };
  globalThis.createImageBitmap = async (_, { resizeWidth: width, resizeHeight: height }) => ({
    width,
    height,
    close() {
      closed.push(width);
    },
  });
  globalThis.Worker = class {
    constructor(src) {
      assert.equal(src, "./photo-worker.js?v=sample");
    }
    postMessage(bitmap, transfer) {
      assert.equal(Math.max(bitmap.width, bitmap.height), 768);
      detect(this, bitmap, transfer);
    }
    terminate() {
      terminationCount++;
    }
  };
  const ids = new Map();
  const element = (id) => {
    if (!ids.has(id))
      ids.set(id, {
        dataset: {},
        classList: { remove() {} },
        querySelectorAll() {
          return [];
        },
        toggleAttribute() {},
        focus() {},
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
      });
    return ids.get(id);
  };
  globalThis.document = {
    querySelector: () => ({ src: "https://localhost.test/app.js?v=sample" }),
    getElementById: element,
  };
  t.after(() => {
    delete globalThis.Image;
    delete globalThis.document;
    delete globalThis.Worker;
    delete globalThis.createImageBitmap;
  });
  return { element, closed, terminations: () => terminationCount };
}

for (const failure of ["resize rejected", "resize ignored", "transfer rejected", "no bitmap support"]) {
  test("automatic fitting with transferable pixels when " + failure, async (t) => {
    let sent, drawn, buffer;
    const { closed, terminations } = simulateImport(t, (worker, pic, [item]) => {
      if (!pic.pixels) throw new DOMException("Cannot transfer bitmap", "DataCloneError");
      sent = pic;
      buffer = item;
      worker.onmessage({ data: shoulders() });
    });
    const canvases = [];
    document.createElement = (tag) => {
      assert.equal(tag, "canvas");
      const canvas = {
        getContext: () => ({
          drawImage(source, ...rect) {
            drawn = [source, ...rect];
          },
          getImageData(x, y, w, h) {
            return { data: new Uint8ClampedArray(4 * w * h) };
          },
        }),
      };
      canvases.push(canvas);
      return canvas;
    };
    const make = globalThis.createImageBitmap;
    if (failure === "no bitmap support") delete globalThis.createImageBitmap;
    else
      globalThis.createImageBitmap = (pic, opts) => {
        if (pic instanceof Image) return make(pic, opts);
        if (failure === "resize rejected") throw new TypeError("unsupported resize");
        if (failure === "resize ignored")
          return make(pic, { resizeWidth: pic.width, resizeHeight: pic.height });
        return make(pic, opts);
      };
    const result = await photo.readPortrait(example, new AbortController().signal, () => {});
    assert.equal(result.reason, undefined);
    assert.equal(result.fit.x, 0.5);
    assert.deepEqual(drawn, [result.bitmap, 0, 0, 616, 768]);
    assert.deepEqual([sent.width, sent.height, sent.pixels.byteLength], [616, 768, 616 * 768 * 4]);
    assert.equal(buffer, sent.pixels.buffer);
    assert.equal(terminations(), 1);
    assert.deepEqual([result.bitmap.width, result.bitmap.height], [1122, 1402]);
    assert.equal(canvases.at(-1).width, 0);
    photo.releasePhoto(result.bitmap);
    assert.ok(canvases.every((c) => c.width === 0 && c.height === 0));
    if (failure === "transfer rejected") assert.deepEqual(closed, [616, 1122]);
  });
}

test("rotated originals with an undersized first decode use the oriented image dimensions", async (t) => {
  const { closed } = simulateImport(t, (w) => w.onmessage({ data: shoulders() }));
  const header = Buffer.from(await example.slice(0, 64).arrayBuffer());
  header.writeUInt32BE(1000, 16);
  header.writeUInt32BE(5000, 20);
  const make = globalThis.createImageBitmap;
  globalThis.matchMedia = () => ({ matches: true });
  t.after(() => delete globalThis.matchMedia);
  globalThis.createImageBitmap = (source, opts) =>
    source instanceof Blob ? make(source, { resizeWidth: 384, resizeHeight: 77 }) : make(source, opts);
  globalThis.Image = class {
    naturalWidth = 5000;
    naturalHeight = 1000;
    async decode() {}
    removeAttribute() {}
  };
  const result = await photo.readPortrait(
    new Blob([header], { type: "image/png" }),
    new AbortController().signal,
    () => {},
  );
  assert.deepEqual([result.bitmap.width, result.bitmap.height], [1920, 384]);
  assert.equal(closed[0], 384);
  photo.releasePhoto(result.bitmap);
});

test("retry after a detector download failure reuses the same photo and starts animation", async (t) => {
  const { photoInput } = await import("../photo-input.js");
  let attempts = 0,
    installed;
  const { closed, element, terminations } = simulateImport(t, (w) =>
    w.onmessage({ data: attempts++ === 0 ? { unavailable: true, downloadFailed: true } : shoulders() }),
  );
  const input = photoInput((source) => {
    installed = source;
  });
  element("photoChoose").onclick();
  const consent = element("photoConsent"),
    picker = element("photoInput");
  assert.equal(picker.disabled, true);
  consent.checked = true;
  consent.onchange();
  assert.equal(picker.disabled, false);
  picker.files = [example];
  await picker.onchange();
  assert.match(element("photoNotice").textContent, /download/);
  assert.equal(element("retryDetection").hidden, false);
  assert.equal(installed, undefined);
  assert.deepEqual(closed, [616]);
  globalThis.Image = class {
    constructor() {
      assert.fail("decoded a second time");
    }
  };
  await element("retryDetection").onclick();
  assert.equal(terminations(), 2);
  assert.equal(element("photoDialog").open, false);
  assert.equal(installed.reason, undefined);
  assert.equal(installed.fit.x, 0.5);
  assert.equal(picker.disabled, true);
  assert.equal(picker.value, "");
  assert.deepEqual(closed, [616, 616]);
  photo.releasePhoto(installed.bitmap);
  assert.deepEqual(closed, [616, 616, 1122]);
});

test("a missed pose allows manual placement without a pointless detector retry", async (t) => {
  const { photoInput } = await import("../photo-input.js");
  const { element } = simulateImport(t, (w) => w.onmessage({ data: { poses: [] } }));
  const input = photoInput(
    () => {
      throw new Error("lost graphics context");
    },
    () => true,
  );
  element("photoConsent").checked = true;
  await input.open(example);
  assert.equal(element("retryDetection").hidden, true);
  assert.match(element("photoNotice").textContent, /shoulders/);
  element("manualFit").onclick();
  assert.match(element("photoNotice").textContent, /Graphics/);
});

test("cancelling a detector in flight terminates the worker and releases both temporary bitmaps", async (t) => {
  const ctrl = new AbortController();
  const { closed, terminations } = simulateImport(t, () => ctrl.abort());
  await assert.rejects(
    photo.readPortrait(example, ctrl.signal, () => {}),
    { name: "AbortError" },
  );
  assert.equal(terminations(), 1);
  assert.deepEqual(closed, [616, 1122]);
});

test("multiple detections never fall through to manual placement", async (t) => {
  const { closed, terminations } = simulateImport(t, (w) => w.onmessage({ data: { poses: [[], []] } }));
  await assert.rejects(
    photo.readPortrait(example, new AbortController().signal, () => {}),
    /one person/,
  );
  assert.equal(terminations(), 1);
  assert.deepEqual(closed, [616, 1122]);
});

test("a failed replacement keeps the importer usable and releases the pending image", async (t) => {
  const { photoInput } = await import("../photo-input.js");
  const { closed, element, terminations } = simulateImport(t, (w) =>
    w.onmessage({ data: { unavailable: true } }),
  );
  let attempts = 0;
  const input = photoInput(() => {
    attempts++;
    throw new Error("texture allocation");
  });
  await input.open(example);
  assert.equal(attempts, 0);
  assert.match(element("photoNotice").textContent, /permission/);
  element("photoConsent").checked = true;
  await input.open(example);
  assert.equal(element("photoFallback").hidden, false);
  assert.equal(terminations(), 1);
  assert.deepEqual(closed, [616]);
  element("manualFit").onclick();
  assert.equal(attempts, 1);
  assert.equal(element("photoDialog").open, true);
  assert.equal(element("photoFields").hidden, false);
  assert.match(element("photoNotice").textContent, /smaller image/);
  assert.equal(element("photoConsent").checked, false);
  assert.deepEqual(closed, [616, 1122]);
  element("photoConsent").checked = true;
  await input.open(example);
  input.close();
  assert.equal(attempts, 1);
  assert.equal(terminations(), 2);
  assert.deepEqual(closed, [616, 1122, 616, 1122]);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as photo from "../photo-source.js";
const example = new Blob([await readFile(new URL("../media/jersey.png", import.meta.url))], {
  type: "image/png",
});
const jpeg = new Blob([await readFile(new URL("../../assets/walkthrough.jpg", import.meta.url))], {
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

test("a failed second resize keeps the original texture available for manual alignment", async (t) => {
  const bitmap = {
    width: 1122,
    height: 1402,
    close() {
      assert.fail("lost original");
    },
  };
  let calls = 0;
  globalThis.Image = class {
    naturalWidth = 1122;
    naturalHeight = 1402;
    async decode() {}
    removeAttribute() {}
  };
  globalThis.createImageBitmap = async () => {
    if (calls++ === 0) return bitmap;
    throw new Error("resize");
  };
  t.after(() => {
    delete globalThis.Image;
    delete globalThis.createImageBitmap;
  });
  const pending = await photo.readPortrait(example, new AbortController().signal, () => {});
  assert.equal(pending.bitmap, bitmap);
  assert.match(pending.reason, /unavailable/);
});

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
    postMessage(bitmap) {
      assert.equal(bitmap.height, 768);
      detect(this);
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

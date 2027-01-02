import test from "node:test";
import assert from "node:assert/strict";
import { fitPortrait } from "../photo-fit.js";

// Rectified camera, 1,000 px per metre. Shoulder span 400 px.
function standing() {
  const p = [];
  for (const [i, x, y] of [
    [0, 0.47, 0.15],
    [11, 0.67, 0.32],
    [12, 0.27, 0.32],
    [13, 0.72, 0.56],
    [14, 0.22, 0.56],
    [15, 0.78, 0.75],
    [16, 0.16, 0.75],
    [23, 0.59, 0.82],
    [24, 0.35, 0.82],
  ])
    p[i] = { x, y, visibility: 0.99 };
  const world = p.map(({ x, y }) => ({ x: x - 0.47, y: y - 0.82, z: 0 }));
  return { poses: [p], world: [world] };
}

test("the shoulder frame places the projected fabric over the chest, off the image centre", () => {
  const fit = fitPortrait(standing(), 1000, 1000);
  assert.ok(Math.abs(fit.x - 0.47) < 0.001);
  assert.ok(fit.y > 0.43 && fit.y < 0.5);
  assert.ok(fit.width > 0.36 && fit.width < 0.45);
  assert.ok(fit.height > 0.25 && fit.height < 0.38);
  assert.equal(fit.angle, 0);
  assert.equal(fit.yaw, 0);
});

test("a crop can lose the hips, but a missing shoulder or a crowd must never pick an automatic target", () => {
  const d = standing(),
    p = d.poses[0];
  p[23].visibility = p[24].visibility = 0;
  p[23].x = p[24].x = 3;
  assert.ok(Math.abs(fitPortrait(d, 1000, 1000).x - 0.47) < 0.001);
  p[12].visibility = 0.17;
  assert.throws(() => fitPortrait(d, 1000, 1000), /shoulder/i);
  assert.throws(() => fitPortrait({ poses: [] }, 1000, 1000), /shoulder/i);
  assert.throws(() => fitPortrait({ poses: [p, p] }, 1000, 1000), /one person/i);
});

test("only detector input is rounded to an 8-pixel boundary, even for a rotated odd-sized photo", async () => {
  const { detectorSize } = await import("../photo-fit.js");
  for (const [w, h] of [
    [1122, 1402],
    [1402, 1122],
    [619, 302],
    [4000, 3000],
    [1, 1900],
  ]) {
    const [x, y] = detectorSize(w, h);
    assert.ok(x >= 8 && x <= 768 && x % 8 === 0);
    assert.ok(y >= 8 && y <= 768 && y % 8 === 0);
    if (Math.min(w, h) > 100) assert.ok(Math.abs(x / y - w / h) < 0.02);
  }
});

test("rotate and unrotate a placement in source pixels, including after a resize", async () => {
  const { panelTransform } = await import("../photo-fit.js");
  const f = { x: 0.36, y: 0.65, width: 0.47, height: 0.31, angle: 0.48 };
  for (const scale of [1, 0.5, 2]) {
    const { source, panel } = panelTransform(f, 900 * scale, 1500 * scale);
    const a = source(0, 0.5),
      b = source(1, 0.5);
    assert.ok(Math.abs(Math.hypot((b.x - a.x) * 900, (b.y - a.y) * 1500) - 0.47 * 900) < 1e-7);
    const { x, y } = source(0.13, 0.73),
      uv = panel(x, y);
    assert.ok(Math.abs(uv.u - 0.13) < 1e-8 && Math.abs(uv.v - 0.73) < 1e-8);
  }
});

test("the person mask, image edges and arms held across the torso stay protected", async () => {
  const { protection } = await import("../photo-fit.js");
  const d = standing(),
    p = d.poses[0];
  const values = new Float32Array(100 * 100).fill(1);
  for (let i = 0; i < 100; i++) values.fill(0, i * 100, i * 100 + 41);
  d.mask = { width: 100, height: 100, values };
  const weight = protection(d, 1000, 1000);
  assert.equal(weight(0.47, 0.48), 1);
  assert.equal(weight(0.39, 0.48), 0);
  assert.equal(weight(0.8, 0.999), 0);
  assert.equal(weight(0.68, 0.375), 0);
  p[15].x = 0.41;
  p[15].y = 0.46;
  const crossed = protection(d, 1000, 1000);
  assert.equal(crossed(0.47, 0.48), 0);
  assert.equal(crossed(0.45, 0.64), 1);
  assert.equal(protection({}, 1000, 1000)(0.5, 0.5), 1);
  assert.equal(protection({}, 1000, 1000)(1.04, 0.52), 0);
});

test("off-frame and rear-facing torsos need a new image or explicit alignment", () => {
  const d = standing(),
    p = d.poses[0];
  p[11].y = p[12].y = 0.95;
  assert.throws(() => fitPortrait(d, 1000, 1000), /frame|close/i);
  [p[11], p[12]] = [p[12], p[11]];
  assert.throws(() => fitPortrait(d, 1000, 1000), /front/i);
});

import { readFile } from "node:fs/promises";
import { Engine, defaultFit, animationVolumes } from "../engine.js";

const module = await WebAssembly.compile(
  await readFile(new URL("../../dist/naturust.wasm", import.meta.url)),
);
const length = 49 * 41,
  stride = 8;
function setup(opts = {}) {
  const e = new Engine(new WebAssembly.Instance(module), module);
  e.configure({ ...defaultFit, ...opts });
  const w = e.wasm;
  const addr = w.photo_prepare();
  assert.ok(addr);
  const cover = () => new Float32Array(w.memory.buffer, addr, length);
  const mesh = (pitch = 0, yaw = 0, strength = 1) => {
    const start = w.photo_project(pitch, yaw, strength);
    assert.ok(start);
    return new Float32Array(w.memory.buffer, start, length * stride).slice();
  };
  return { e, w, mesh, cover };
}
const motion = (a, i) => Math.hypot(a[i + 2] - a[i], a[i + 3] - a[i + 1]);

test("a photo starts as an identity texture on a curved surface, with fixed borders and a live grip", () => {
  const { e, w, mesh, cover } = setup();
  assert.ok(cover().every((v) => v === 1));
  const rest = mesh();
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < rest.length; i += stride) {
    assert.equal(motion(rest, i), 0);
    assert.equal(rest[i + 4], 1);
    low = Math.min(low, rest[i + 6]);
    high = Math.max(high, rest[i + 6]);
  }
  assert.ok(high - low > 60);
  assert.ok(w.grip(0, 14, 30, -36, -25));
  for (let i = 0; i < 28; i++) e.hold(1 / 120);
  const dragged = mesh();
  let left = 0,
    right = 0;
  for (let i = 0; i < dragged.length; i += stride) {
    const col = (i / stride) % 49,
      row = Math.floor(i / stride / 49);
    if (col === 0 || col === 48 || row === 0 || row === 40) assert.equal(motion(dragged, i), 0);
    if (col < 16) left = Math.max(left, motion(dragged, i));
    if (col > 32) right = Math.max(right, motion(dragged, i));
  }
  assert.ok(right > 0.035 && left < right * 0.08, { left, right });
  assert.ok(w.release_control(0));
  for (let i = 0; i < 360; i++) e.hold(1 / 120);
  const settled = mesh();
  for (let i = 0; i < settled.length; i += stride) assert.ok(motion(settled, i) < 0.001);
  w.photo_clear();
  assert.equal(w.photo_project(0, 0, 1), 0);
});

test("uncovered vertices are pinned, invalid projections fail safely and refitting drops the old panel", () => {
  const { e, w, mesh, cover } = setup();
  w.impulse(0);
  for (let i = 0; i < 17; i++) e.hold(1 / 120);
  cover().fill(0);
  const masked = mesh();
  for (let i = 0; i < masked.length; i += stride) {
    assert.equal(motion(masked, i), 0);
    assert.equal(masked[i + 4], 1);
    assert.equal(masked[i + 5], 0);
  }
  assert.equal(w.photo_project(NaN, 0, 1), 0);
  e.configure({ ...defaultFit, volume: 400 });
  assert.equal(w.photo_project(0, 0, 1), 0);
});

test("jump, squeeze, shake and a strong diagonal drag keep all projected faces oriented at every size", () => {
  const area = (a, b, c, n, buf) =>
    (buf[b + n] - buf[a + n]) * (buf[c + n + 1] - buf[a + n + 1]) -
    (buf[b + n + 1] - buf[a + n + 1]) * (buf[c + n] - buf[a + n]);
  for (const volume of animationVolumes) {
    const { e, w, mesh, cover } = setup({ volume });
    const mask = cover();
    for (let i = 0; i < length; i++) mask[i] = i % 49 === 10 || i % 49 === 11 ? 0 : 1;
    mask[0] = NaN;
    w.grip(0, 14, -70, 90, -45);
    w.impulse(0);
    for (let j = 0; j < 96; j++) {
      if (j === 36) {
        w.release_control(0);
        w.impulse(1);
      }
      e.advance(8, j);
      const buf = mesh(0.83, -0.44, 2);
      const full = cover();
      full.fill(1);
      const unobstructed = mesh(0.83, -0.44, 2);
      let reference = 0,
        visible = 0;
      for (let i = 0; i < length; i++) {
        const x = i % 49;
        if (x === 10 || x === 11) full[i] = 0;
        if (x > 31) {
          reference = Math.max(reference, motion(unobstructed, i * stride));
          visible = Math.max(visible, motion(buf, i * stride));
        }
      }
      assert.ok(visible >= 0.9 * reference, "opposite side damped to " + visible / reference);
      assert.ok(buf.every(Number.isFinite));
      for (let y = 0; y < 40; y++)
        for (let x = 0; x < 48; x++) {
          const a = stride * (x + y * 49),
            b = a + stride,
            c = a + stride * 49,
            d = c + stride;
          for (const [i, k, l] of [
            [a, b, c],
            [b, d, c],
          ]) {
            const rest = area(i, k, l, 0, buf),
              live = area(i, k, l, 2, buf);
            assert.ok(rest < 0 && live / rest > 0.149, volume + " mL, frame " + j);
          }
        }
    }
  }
});

test("a photo uses a fixed local example list and accepts bounded stills only", async () => {
  const { checkFile, examples } = await import("../photo-source.js");
  assert.ok(examples.includes("jersey") && !examples.includes("https://untrusted.example"));
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"])
    checkFile({ type, size: 15328 });
  for (const type of ["image/svg+xml", "video/mp4", "image/gif", "text/html", ""])
    assert.throws(() => checkFile({ type, size: 50 }), /JPEG/);
  assert.throws(() => checkFile({ type: "image/png", size: 0 }), /empty/);
  assert.throws(() => checkFile({ type: "image/png", size: 20 * 1024 * 1024 }), /MB/);
});

test("the portrait camera keeps the target on-screen and the full shot includes the entire image", async () => {
  const { photoRect } = await import("../photo-fit.js");
  for (const [iw, ih] of [
    [1122, 1402],
    [1921, 837],
    [485, 1021],
  ]) {
    for (const [pw, ph] of [
      [345, 452],
      [805, 440],
    ]) {
      const fit = { x: 0.7, y: 0.55, width: 0.35, height: 0.22 };
      const view = { zoom: 1, panX: 0, panY: 0 };
      for (const frame of ["full", "portrait", "close"]) {
        const { x, y, w, h } = photoRect(fit, iw, ih, pw, ph, frame, view);
        assert.ok(Math.abs(w / h - iw / ih) < 1e-6);
        assert.ok(x + w * fit.x > 0 && x + w * fit.x < pw && y + h * fit.y > 0 && y + h * fit.y < ph);
        if (frame === "full")
          assert.ok(x >= -0.01 && y >= -0.01 && x + w <= pw + 0.01 && y + h <= ph + 0.01);
      }
    }
  }
});

test("dragging the centre, a corner or the rotation handle uses the photographed coordinate frame", async () => {
  const { placementDrag, panelTransform } = await import("../photo-fit.js");
  const f = { x: 0.36, y: 0.48, width: 0.44, height: 0.24, angle: 0.41, pitch: 0.25, yaw: -0.04 };
  const r = { x: 30, y: 8, w: 400, h: 600 };
  const cx = r.x + f.x * r.w,
    cy = r.y + f.y * r.h;
  const moved = placementDrag(f, r, cx, cy)(cx + 40, cy - 30);
  assert.ok(Math.abs(moved.x - 0.46) < 1e-6 && Math.abs(moved.y - 0.43) < 1e-6);
  const a = panelTransform(f, r.w, r.h).source(1, 1);
  const x = r.x + a.x * r.w,
    y = r.y + a.y * r.h;
  const resized = placementDrag(f, r, x, y)(cx + 1.5 * (x - cx), cy + 1.5 * (y - cy));
  assert.ok(Math.abs(resized.width - 0.66) < 1e-6 && Math.abs(resized.height - 0.36) < 1e-6);
  assert.equal(resized.angle, f.angle);
  const top = (f.height * r.h) / 2 + 26;
  const turned = placementDrag(
    f,
    r,
    cx + Math.sin(f.angle) * top,
    cy - Math.cos(f.angle) * top,
  )(cx, cy - top);
  assert.ok(Math.abs(turned.angle) < 1e-6);
  assert.equal(turned.pitch, f.pitch);
});

test("a peak bounce reaches the cloth but eases across the pinned seams", () => {
  const { e, mesh } = setup();
  let peak = -1,
    g;
  for (let j = 0; j < 120; j++) {
    e.advance(1, j);
    if (e.moved[0][43] > peak) {
      peak = e.moved[0][43];
      g = mesh();
    }
  }
  let rise = 0,
    shear = 0;
  for (let row = 0; row < 41; row++)
    for (let col = 0; col < 48; col++) {
      const i = (row * 49 + col) * stride,
        b = i + stride;
      const dy = g[i + 3] - g[i + 1],
        next = g[b + 3] - g[b + 1];
      rise = Math.max(rise, -dy);
      shear = Math.max(shear, Math.abs((dy - next) / (g[b] - g[i])));
    }
  assert.ok(peak > 0.05 && rise > 0.07, "motion remains visible");
  assert.ok(rise < 0.175, "rise " + rise);
  assert.ok(shear < 1.35, "shear " + shear);
});

test("touching the two halves through different split panels drives separate grips, then releases", async (t) => {
  const { PhotoView } = await import("../photo-view.js");
  const { attachHands } = await import("../hands.js");
  const { Vector3 } = await import("three");
  const { e } = setup();
  const canvas = Object.assign(new EventTarget(), {
    dataset: {},
    style: {},
    setPointerCapture() {},
    hasPointerCapture() {
      return false;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1200, height: 800 };
    },
  });
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  let closed = false,
    selected;
  const view = {
    engine: e,
    canvas,
    translation: new Vector3(),
    settings: { mode: "split", tool: "touch", pressure: 25 },
    scale: 1,
    zoom: 1,
    panX: 0,
    panY: 0,
    onPoint: (i) => {
      selected = i;
    },
  };
  const fit = { x: 0.5, y: 0.5, width: 0.5, height: 0.3, angle: 0, pitch: 0, yaw: 0 };
  const source = {
    bitmap: {
      width: 600,
      height: 800,
      close() {
        closed = true;
      },
    },
    fit,
    detection: {},
  };
  const photo = (view.photo = new PhotoView(view, source, () => {}));
  Object.assign(photo, { mode: "split", split: true, panel: 600, rect: { x: 0, y: 0, w: 600, h: 800 } });
  photo.grid.update(e, 1);
  attachHands(view);
  const send = (type, pointerId, x, y) =>
    canvas.dispatchEvent(
      Object.assign(new Event("pointer" + type), {
        clientX: x,
        clientY: y,
        pointerId,
        pointerType: "touch",
        button: 0,
      }),
    );
  const hold = (n) => {
    for (let i = 0; i < n; i++) e.hold(1 / 120);
  };
  send("down", 6, 230, 400);
  assert.equal(view.touches.get(6).side, 1);
  assert.equal(selected, view.touches.get(6).point);
  send("down", 9, 970, 400);
  assert.equal(view.touches.get(9).side, 0);
  send("move", 6, 270, 415);
  send("move", 9, 930, 415);
  hold(20);
  const [left, right] = e.moved;
  assert.ok(left[42] < -0.003 && right[42] > 0.003);
  assert.equal(view.zoom, 1);
  send("cancel", 6, 270, 415);
  hold(96);
  assert.ok(e.moved[0][42] < -0.003 && Math.abs(e.moved[1][42]) < 0.001);
  send("up", 9, 930, 415);
  hold(360);
  assert.equal(view.touches.size, 0);
  assert.equal(e.wasm.interacting(), 0);
  send("down", 6, 21, 100);
  send("down", 9, 135, 100);
  send("move", 9, 200, 100);
  assert.ok(view.zoom > 1);
  view.cancelHands();
  photo.editing = true;
  send("down", 6, 21, 100);
  send("down", 9, 135, 100);
  send("move", 9, 200, 100);
  assert.deepEqual(photo.grid.fit, fit);
  photo.dispose();
  assert.ok(closed);
  assert.equal(view.touches.size, 0);
});

test("low coverage, large crops and unreliable side views require a manual fit", () => {
  const d = standing(),
    p = d.poses[0];
  const mask = { width: 100, height: 100, values: new Float32Array(10000) };
  assert.throws(() => fitPortrait({ ...d, mask }, 1000, 1000), /visibility|obscured/i);
  for (let y = 0; y < mask.height; y++) mask.values.fill(1, y * 100, y * 100 + 47);
  assert.throws(() => fitPortrait({ ...d, mask }, 1000, 1000), /visibility|obscured/i);
  mask.values.fill(1);
  assert.ok(Math.abs(fitPortrait({ ...d, mask }, 1000, 1000).width - 0.408) < 1e-6);
  d.world[0][11].z = 0.6;
  assert.throws(() => fitPortrait(d, 1000, 1000), /angle/i);
  d.world[0][11].z = 0;
  p[11].y = p[12].y = 0.78;
  assert.throws(() => fitPortrait(d, 1000, 1000), /frame/i);
  p[11].y = p[12].y = 0.26;
  p[11].x = 1.06;
  assert.throws(() => fitPortrait(d, 1000, 1000), /shoulder/i);
});
test("moderate yaw foreshortens the visible shoulder width, but not the drop to the torso", () => {
  const d = standing(),
    p = d.poses[0],
    a = 0.47,
    dx = 0.2 * Math.cos(a);
  p[11].x = 0.47 + dx;
  p[12].x = 0.47 - dx;
  const body = d.world[0];
  body[11].x = dx;
  body[12].x = -dx;
  body[11].z = 0.2 * Math.sin(a);
  body[12].z = -body[11].z;
  const f = fitPortrait(d, 1000, 1000);
  assert.ok(Math.abs(f.y - 0.4788) < 0.001);
  assert.ok(Math.abs(f.height - 0.312) < 0.002);
});

test("an oblique view unprojects a planar drag into the panel's local frame", async () => {
  const { PhotoView } = await import("../photo-view.js");
  const pitch = 0.77,
    yaw = 0.45,
    angle = -0.32;
  const frame = {
    grid: { fit: { pitch, yaw, angle, width: 0.5, height: 0.5 } },
    rect: { w: 444, h: 452 },
  };
  const { x, y } = PhotoView.prototype.local.call(frame, 21, 11);
  const horizontal = Math.cos(yaw) * x,
    vertical = Math.cos(pitch) * y + Math.sin(pitch) * Math.sin(yaw) * x;
  assert.ok(Math.abs(horizontal * Math.cos(angle) + vertical * Math.sin(angle) - 21) < 1e-6);
  assert.ok(Math.abs(horizontal * Math.sin(angle) - vertical * Math.cos(angle) - 11) < 1e-6);
});
test("tiny placements keep a draggable centre", async () => {
  const { placementDrag } = await import("../photo-fit.js");
  const f = { x: 0.5, y: 0.5, width: 0.04, height: 0.04, angle: 0 };
  const moved = placementDrag(f, { x: 0, y: 0, w: 400, h: 600 }, 200, 300)(204, 303);
  assert.ok(Math.abs(moved.x - 0.51) < 1e-8);
  assert.equal(moved.width, f.width);
});

test("an obscured wrist still protects the forearm up to a visible hand", async () => {
  const { protection } = await import("../photo-fit.js");
  for (let side = 0; side <= 1; side++) {
    const d = standing(),
      p = d.poses[0];
    p[15 + side].visibility = 0.15;
    const x = side ? 0.54 : 0.4;
    const fingertip = side ? 18 : 19;
    p[fingertip] = { x, y: 0.46, visibility: 0.8 };
    const masked = protection(d, 1000, 1000);
    assert.equal(masked(0.47, 0.48), 0);
    assert.equal(masked(0.47, 0.62), 1);
    p[fingertip].visibility = 0.1;
    assert.equal(protection(d, 1000, 1000)(0.47, 0.48), 1);
  }
});

test("extreme pan gestures leave part of the photo visible and can be reversed immediately", async () => {
  const { photoRect } = await import("../photo-fit.js");
  const fit = { x: 0.52, y: 0.49, width: 0.45, height: 0.21 };
  for (const zoom of [0.57, 1, 4]) {
    const view = { zoom, panX: 1e5, panY: -1e5 };
    const rect = () => photoRect(fit, 900, 1500, 300, 400, "portrait", view);
    const { x, y, h } = rect();
    assert.ok(x <= 245 && y + h >= 55);
    view.panX -= 8;
    view.panY += 6;
    const b = rect();
    assert.ok(Math.abs(b.x - x + 8) < 0.001 && Math.abs(b.y - y - 6) < 0.001);
  }
});

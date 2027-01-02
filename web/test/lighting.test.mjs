import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Color,
  HalfFloatType,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  UnsignedByteType,
  Vector3,
  Vector4,
} from "three";
import { Diffusion } from "../diffusion.js";
import { labSettings } from "../lab-settings.js";
import {
  lightingAt,
  lightingDefaults,
  lights,
  readLights,
  lightFor,
  shotLighting,
} from "../lighting.js";
import { captureSize, focusDistance, StudioCamera } from "../optics.js";
import { physicalSettings } from "../stage.js";
import { Take } from "../take.js";

const linked =
  "?tab=light&light=sunset&lightDirection=-57&elevation=13&scatter=.81&detail=1.198&exposure=-.27&lens=0&sweep=1";

test("every outfit starts in Sunset, with explicit lights preserved in guides", () => {
  for (const outfit of ["dress", "sports", "bikini", "bra", "top", "tape", "form"]) {
    const settings = labSettings({ search: "?outfit=" + outfit });
    assert.equal(settings.lightRig, "sunset");
    assert.equal(lightFor(settings.lightRig), lights.sunset);
    for (const name of Object.keys(lights)) {
      const other = labSettings({ search: "?outfit=" + outfit + "&light=" + name });
      assert.equal(physicalSettings(other).lightRig, name);
      assert.ok(shotLighting(other).startsWith(lights[name].name + " light"));
    }
  }
  for (const name of [undefined, "bad", "__proto__"]) assert.equal(lightFor(name), lights.sunset);
});

test("lighting links respect slider ranges, steps, workspace and reset defaults", () => {
  const settings = labSettings({ search: linked, hash: "#lab" });
  assert.equal(settings.tab, "light");
  assert.deepEqual(readLights(new URLSearchParams(linked)), {
    lightRig: "sunset",
    lightDirection: -57,
    elevation: 13,
    scatter: 0.8,
    detail: 1.2,
    exposure: -0.25,
    lens: false,
    sweep: true,
  });
  for (const [key, value] of Object.entries(lightingDefaults)) {
    assert.equal(labSettings()[key], value);
    assert.equal(physicalSettings({})[key], value);
    assert.equal(physicalSettings(settings)[key], settings[key]);
  }
  assert.deepEqual(labSettings({ search: linked, hash: "#film" }), labSettings());
  for (const light of ["bad", "constructor", "__proto__"]) {
    const invalid =
      "light=" +
      light +
      "&lightDirection=181&elevation=-31&detail=1.51&scatter=NaN&exposure=-Infinity&sweep=false&lens=";
    assert.deepEqual(readLights(new URLSearchParams(invalid)), lightingDefaults);
  }
});

test("a five-second light sweep loops smoothly from the chosen position without advancing a pose", () => {
  const still = labSettings();
  assert.equal(lightingAt(still, 2), still);
  for (const start of [-180, -82, -69, -32, 0, 42, 180]) {
    const settings = { ...still, sweep: true, lightDirection: start };
    const angle = (t) => lightingAt(settings, t).lightDirection;
    assert.ok(Math.abs(angle(0) - start) < 1e-10);
    let min = 180,
      max = -180;
    for (let i = 0; i < 150; i++) {
      const a = angle(i / 30);
      min = Math.min(min, a);
      max = Math.max(max, a);
      assert.ok(Math.abs(a - angle(5 + i / 30)) < 1e-10);
      assert.ok(Math.abs(a - angle((i + 1) / 30)) < 8);
    }
    assert.ok(min >= -180 && max <= 180 && min < -68 && max > 68);
    assert.equal(settings.lightDirection, start);
  }
});

test("a take interpolates measured light angles and keeps discrete rig and lens switches on their frame", () => {
  const a = labSettings({ search: linked });
  const b = {
    ...a,
    lightDirection: 27,
    lightRig: "softbox",
    exposure: 0.75,
    scatter: 0,
    detail: 1.4,
    lens: true,
    sweep: false,
  };
  const viewer = {
    engine: { wasm: { body_offset: () => 0 }, contact: { plane: 0 }, gaps: [], moved: [[], []] },
    pose: { phase: 0.25, path: { x: 44 } },
    scale: 1,
    panX: 0,
    panY: 0,
    zoom: 1,
    yaw: 0,
    pitch: 0,
  };
  const take = new Take(0, a);
  take.capture(0, a, viewer);
  take.capture(100, b, viewer);
  const mid = take.at(0.05);
  assert.equal(mid.settings.lightDirection, -15);
  assert.equal(mid.settings.exposure, 0.25);
  assert.equal(mid.settings.scatter, 0.4);
  assert.ok(Math.abs(mid.settings.detail - 1.3) < 1e-12);
  assert.equal(mid.settings.lightRig, "sunset");
  assert.equal(mid.settings.lens, false);
  assert.equal(mid.step.phase, 0.25);
  assert.deepEqual(take.at(0.1).settings, physicalSettings(b));
  assert.deepEqual(take.initial, physicalSettings(a));
});

test("the capture budget retains the guide size, caps large panels and preserves aspect", () => {
  for (const dims of [
    [576, 768],
    [192, 256],
    [956, 428],
    [1, 1],
  ])
    assert.deepEqual(captureSize(...dims), dims);
  for (const [w, h] of [
    [5120, 2160],
    [4320, 7860],
    [5600, 128],
    [400, 4700],
  ]) {
    const [x, y] = captureSize(w, h);
    assert.ok(x * y <= 2457600 && Math.max(x, y) <= 2560);
    assert.ok(Math.abs(x / w - y / h) < 1 / Math.min(w, h));
  }
});

function subject() {
  return {
    headBind: new Matrix4().makeScale(1000, 1000, 1000),
    head: { matrixWorld: new Matrix4().makeTranslation(0, 0, 70) },
    chest: new Matrix4().makeTranslation(0, 0, -42),
    uniforms: { nrScatter: { value: 1 } },
    diffusion: new Diffusion(),
  };
}

test("portrait focus follows the posed head and stays inside the clipping planes", () => {
  const actor = subject(),
    camera = new PerspectiveCamera(40, 1, 5, 5200);
  camera.position.z = 1000;
  camera.updateMatrixWorld();
  assert.equal(focusDistance(camera, actor, "face"), 834);
  assert.equal(focusDistance(camera, actor, "full"), 910);
  assert.ok(Math.abs(focusDistance(camera, actor, "beauty") - (0.62 * 834 + 0.38 * 910)) < 1e-8);
  actor.head.matrixWorld.makeTranslation(0, 0, 975);
  assert.equal(focusDistance(camera, actor, "face"), 5);
  actor.head.matrixWorld.makeTranslation(0, 0, -6000);
  assert.equal(focusDistance(camera, actor, "face"), 5200);
});

// Observe nested renders with actual Three.js targets, without requiring a
// display or a particular GPU in CI.
function rig(t, { hdr = true, msaa = true, width = 820, height = 874 } = {}) {
  const actor = subject(),
    optics = new StudioCamera(),
    camera = new PerspectiveCamera(30, 1, 5, 5200);
  camera.position.z = 1000;
  camera.updateMatrixWorld();
  const scene = { background: new Color(0x243544) };
  const background = scene.background;
  const calls = [];
  const gl = {
    RENDERBUFFER: 1,
    RGBA16F: 2,
    RGBA8: 3,
    DEPTH_COMPONENT24: 4,
    SAMPLES: 5,
    getInternalformatParameter: (_type, format) => new Int32Array(msaa || format !== 4 ? [4] : []),
  };
  const viewport = new Vector4(width, 0, width, height);
  const renderer = {
    target: null,
    alpha: 0.65,
    getContext: () => gl,
    extensions: { has: (name) => hdr && name === "EXT_color_buffer_float" },
    getCurrentViewport(v) {
      return v.copy(this.target?.viewport ?? viewport);
    },
    getRenderTarget() {
      return this.target;
    },
    setRenderTarget(value) {
      this.target = value;
    },
    getClearAlpha() {
      return this.alpha;
    },
    setClearAlpha(value) {
      this.alpha = value;
    },
    render(object) {
      if (object === scene) {
        assert.equal(this.alpha, 0);
        assert.equal(scene.background, null);
        calls.push([actor.diffusion.uniforms.nrPass.value, this.target]);
      } else {
        assert.equal(this.alpha, 0.65);
        assert.equal(scene.background, background);
        calls.push(["output", this.target]);
      }
    },
  };
  t.after(() => {
    actor.diffusion.dispose();
    optics.dispose();
  });
  return { actor, optics, renderer, scene, background, viewport, calls, camera };
}

test("the two skin passes stay within their panel and the lens resolves once to the screen", (t) => {
  const { actor, optics, renderer, scene, camera, calls, viewport } = rig(t);
  const settings = labSettings({ search: linked });
  optics.direction(new Vector3(41, 2, 3), new Vector3(41, 1, 3));
  optics.render(renderer, scene, camera, actor, settings);
  const u = optics.uniforms,
    transport = actor.diffusion.uniforms;
  assert.deepEqual(calls, [
    [1, actor.diffusion.target],
    [2, optics.target],
    ["output", null],
  ]);
  assert.equal(optics.target.texture.type, HalfFloatType);
  assert.equal(optics.target.samples, 4);
  assert.equal(transport.nrEnergy.value, null);
  assert.equal(transport.nrDepth.value, null);
  assert.deepEqual(transport.nrViewport.value.toArray(), [0, 0, 820, 874]);
  assert.equal(u.image.value, optics.target.texture);
  assert.equal(u.depth.value, optics.target.depthTexture);
  assert.equal(u.finish.value, 0);
  assert.equal(u.exposure.value, 2 ** -0.25);
  assert.equal(u.spill.value.getHex(), lights.sunset.spill);
  assert.deepEqual(u.source.value.toArray(), [0, 1, 0]);
  assert.ok(u.optics.value.w > 0);
  const first = optics.target;
  optics.render(renderer, scene, camera, actor, settings);
  assert.equal(optics.target, first);
  let released = false;
  first.addEventListener("dispose", () => {
    released = true;
  });
  viewport.z = 1250;
  optics.render(renderer, scene, camera, actor, settings);
  assert.ok(released);
  assert.equal(optics.target.width, 1250);
});

test("byte targets, unmatched depth samples, small panels and an unfiltered camera work independently", (t) => {
  const { actor, optics, renderer, scene, calls, viewport, camera } = rig(t, {
    hdr: false,
    msaa: false,
  });
  const render = () => optics.render(renderer, scene, camera, actor, labSettings());
  render();
  assert.equal(optics.target.samples, 0);
  for (const target of [optics.target, actor.diffusion.target])
    assert.equal(target.texture.type, UnsignedByteType);
  calls.length = 0;
  viewport.w = 239;
  render();
  assert.deepEqual(calls, [
    [0, optics.target],
    ["output", null],
  ]);
  calls.length = 0;
  viewport.w = 320;
  actor.uniforms.nrScatter.value = 0;
  optics.render(renderer, scene, new OrthographicCamera(-1, 1, 1, -1, 1, 6000), actor, labSettings());
  assert.deepEqual(calls, [
    [0, optics.target],
    ["output", null],
  ]);
  assert.equal(optics.uniforms.optics.value.w, 0);
});

test("a failed skin or final pass releases all nested bindings and restores clear state", (t) => {
  const { actor, optics, renderer, scene, background, camera } = rig(t);
  for (const pass of [1, 2]) {
    const parent = { viewport: new Vector4(0, 0, 426, 580) };
    renderer.target = parent;
    const u = actor.diffusion.uniforms;
    renderer.render = () => {
      if (u.nrPass.value === pass) throw Error("draw failed");
    };
    assert.throws(() => optics.render(renderer, scene, camera, actor, labSettings()), /draw failed/);
    assert.equal(renderer.target, parent);
    assert.equal(renderer.alpha, 0.65);
    assert.equal(scene.background, background);
    assert.equal(u.nrPass.value, 0);
    assert.equal(u.nrEnergy.value, null);
    assert.equal(u.nrDepth.value, null);
  }
});

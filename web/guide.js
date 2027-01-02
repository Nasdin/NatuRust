// Render a deterministic 5 s video using the model's own sample intervals,
// independent of display refresh, wall clock, or how fast the encoder runs.
import { Color, Scene, WebGLRenderer } from "three";
import { Paths, place, Lenses } from "./stage.js";
import { Athlete, lightStage } from "./athlete.js";
import { platform } from "./exercise.js";
import { lightingAt } from "./lighting.js";

export const width = 576,
  height = 768,
  fps = 30,
  seconds = 5;

import { rigPath } from "./path.js";
export { rigPath };

export async function createRig(lab, settings, size = { width, height }) {
  if (
    settings.look === "table" &&
    settings.motion === 6 &&
    !["face", "contact"].includes(settings.frame) &&
    !settings.take
  )
    settings = { ...settings, frame: "table" };
  const avatar = await Athlete.load();
  return new FilmRig(lab, settings, size, avatar);
}

class FilmRig {
  constructor(lab, settings, size, avatar) {
    this.settings = settings;
    this.engine = lab.fork();
    this.engine.configure(settings);
    this.paths = new Paths(this.engine.wasm);
    this.size = size;
    this.avatar = avatar;
    avatar.attachSolver(this.engine.wasm);
    this.avatar.fit(this.engine.rest, settings.volume);
    this.fit = [settings.volume, settings.condition].join("/");
    this.scene = new Scene();
    this.scene.background = new Color(0x243544);
    this.ground = platform();
    this.scene.add(avatar.group, this.ground.group);
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(size.width, size.height, false);
    this.light = lightStage(this.scene, this.renderer, this.ground, avatar);
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-label", "Clothed motion reference");
    this.lenses = new Lenses();
    this.dt = this.engine.wasm.interval(settings.motion);
    this.index = 0;
    if (!settings.take) {
      const warmup = this.engine.wasm.warmup(settings.motion);
      for (let i = 0; i < warmup; i++) this.engine.advance(settings.motion, i);
      this.engine.restoreGlass(settings.glass);
    }
    this.frame(0);
  }

  sample(time) {
    const settings = this.settings;
    if (settings.take) return settings.take.at(time % seconds);
    const target = Math.floor((time * settings.speed) / this.dt);
    for (; this.index <= target; this.index++) this.engine.advance(settings.motion, this.index);
    return {
      step: this.paths.at(settings.motion, this.index),
      view: { yaw: 0, pitch: 0.026, zoom: 1, panX: 0, panY: 0 },
      moved: this.engine.moved,
      gaps: this.engine.gaps,
      panel: this.engine.panel,
      contact: this.engine.contact,
      settings: lightingAt(settings, time),
      body: [0, 0, 0],
    };
  }

  frame(time) {
    const {
      settings,
      step: { path, phase },
      view,
      moved,
      body,
      gaps,
      panel,
      contact,
    } = this.sample(time);
    const fit = [settings.volume, settings.condition].join("/");
    if (this.fit !== fit) {
      this.engine.configure(settings);
      this.avatar.fit(this.engine.rest, settings.volume);
      this.fit = fit;
    }
    const { width, height } = this.size;
    const camera = this.lenses.for(settings, true);
    const { orientation, offset, aim } = place(
      camera,
      this.ground,
      width,
      height,
      settings,
      view,
      body,
      path,
      this.avatar,
    );
    this.avatar.group.position.copy(offset);
    this.avatar.group.quaternion.copy(orientation);
    this.avatar.update(moved, settings, path, phase, gaps, panel, contact);
    aim?.();
    this.light(settings, offset);
    this.avatar.surface(false);
    this.avatar.render(this.renderer, this.scene, camera, settings);
  }

  dispose() {
    this.avatar.dispose();
    this.ground.group.traverse((p) => {
      p.geometry?.dispose();
      p.material?.dispose();
    });
    this.canvas.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

// H3 uses 24 fps and accepts 17k + 5 frames. Pad the five second take
// with four copies of its last frame instead of changing its timing.
export const studioGuide = { width, height, fps, count: seconds * fps, bitrate: 3_600_000 };
export const h3Guide = { width: 192, height: 256, fps: 24, count: 124, bitrate: 1_000_000 };

export async function renderGuide(lab, settings, progress, signal, format = studioGuide) {
  const { Output, BufferTarget, Mp4OutputFormat, CanvasSource, canEncodeVideo } =
    await import("mediabunny");
  const { width, height, bitrate, count, fps } = format;
  if (!(await canEncodeVideo("avc", { width, height, bitrate }))) {
    throw new Error(
      "H.264 encoding is unavailable. Try a recent Chrome, Edge or Safari with WebCodecs enabled.",
    );
  }
  const rig = await createRig(lab, settings, format);
  const out = new Output({
    target: new BufferTarget(),
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
  });
  try {
    const source = new CanvasSource(rig.canvas, { codec: "avc", bitrate, keyFrameInterval: 1 });
    out.addVideoTrack(source, { frameRate: fps });
    await out.start();
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      rig.frame(Math.min(i, seconds * fps - 1) / fps);
      await source.add(i / fps, 1 / fps);
      if (i % 5 === 0) {
        progress(Math.round(((i + 1) * 100) / count), rig.canvas);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    signal.throwIfAborted();
    await out.finalize();
    progress(100, rig.canvas);
    return new Blob([out.target.buffer], { type: "video/mp4" });
  } catch (error) {
    if (out.state === "started") await out.cancel();
    throw error;
  } finally {
    rig.dispose();
  }
}

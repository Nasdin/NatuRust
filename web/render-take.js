import { Color, Scene, WebGLRenderer } from "three";
import { place, Lenses } from "./stage.js";
import { takeFps as fps } from "./take.js";
import { Athlete, lightStage } from "./athlete.js";
import { platform } from "./exercise.js";
import { clipEncoder } from "./clip-encoder.js";

// Keep scene placement and skinning identical in recordings and headless
// measurements. Callers prepare the fit before applying a captured sample.
export function poseTake(avatar, camera, ground, width, height, sample) {
  const {
    settings,
    step: { path, phase },
    view,
    moved,
    body,
    gaps,
    panel,
    contact,
  } = sample;
  const { orientation, offset, aim } = place(
    camera,
    ground,
    width,
    height,
    settings,
    view,
    body,
    path,
    avatar,
  );
  avatar.group.position.copy(offset);
  avatar.group.quaternion.copy(orientation);
  avatar.update(moved, settings, path, phase, gaps, panel, contact);
  aim?.();
  return offset;
}

class TakeRenderer {
  constructor(lab, settings, avatar, width, height) {
    this.engine = lab.fork();
    this.engine.configure(settings);
    this.avatar = avatar;
    avatar.attachSolver(this.engine.wasm);
    this.avatar.fit(this.engine.rest, settings.volume);
    this.fit = [settings.volume, settings.condition].join("/");
    this.outfit = settings.outfit;
    this.scene = new Scene();
    this.scene.background = new Color(0x243544);
    this.ground = platform();
    this.scene.add(avatar.group, this.ground.group);
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(width, height, false);
    this.light = lightStage(this.scene, this.renderer, this.ground, avatar);
    this.canvas = this.renderer.domElement;
    this.lenses = new Lenses();
  }

  frame(sample, mesh) {
    const { width, height } = this.canvas;
    const { settings } = sample;
    const fit = [settings.volume, settings.condition].join("/");
    if (this.fit !== fit) {
      this.engine.configure(settings);
      this.avatar.fit(this.engine.rest, settings.volume);
      this.fit = fit;
    } else if (this.outfit !== settings.outfit) this.engine.setGarment(settings);
    this.outfit = settings.outfit;
    const camera = this.lenses.for(settings, true);
    const offset = poseTake(this.avatar, camera, this.ground, width, height, sample);
    this.light(settings, offset);
    this.avatar.surface(mesh);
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

// Replay one immutable take at a fixed rate independent of display speed.
export async function renderTake(lab, take, mesh, progress, signal) {
  signal.throwIfAborted();
  const avatar = await Athlete.load(undefined, signal);
  let rig, encoder;
  try {
    signal.throwIfAborted();
    rig = new TakeRenderer(lab, take.initial, avatar, take.width, take.height);
    encoder = await clipEncoder(rig.canvas, fps, mesh ? 6_000_000 : 3_600_000, signal);
    const frames = take.frameCount;
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      rig.frame(take.at(i / fps), mesh);
      await encoder.add(i);
      if (i % 5 === 0) {
        progress(Math.round(((i + 1) * 100) / frames));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    return await encoder.finish();
  } catch (error) {
    encoder?.cancel();
    throw error;
  } finally {
    if (rig) rig.dispose();
    else avatar.dispose();
  }
}

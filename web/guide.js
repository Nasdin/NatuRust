// Render a deterministic 5 s video using the model's own sample intervals,
// independent of display refresh, wall clock, or how fast the encoder runs.
import { Color, OrthographicCamera, Scene, WebGLRenderer } from "three";
import { Mannequin } from "./mannequin.js";

export const width = 576,
  height = 768,
  fps = 30,
  seconds = 5;

// Recover a periodic display path. The source gives force and angular rates,
// not global poses. Remove DC terms at each integration to avoid drift.
function integrate(values, dt) {
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const dc = mean(values);
  let sum = 0;
  const out = values.map((x) => (sum += (x - dc) * dt));
  const offset = mean(out);
  return out.map((x) => x - offset);
}

export function rigPath(api, clip) {
  const n = api.clip_len(clip),
    dt = api.interval(clip);
  if (clip === 4 || clip === 5) {
    return Array.from({ length: n }, (_, i) => ({
      x: api.pose(clip, i, 0) * 1000,
      y: api.pose(clip, i, 1) * 1000,
      z: api.pose(clip, i, 2) * 1000,
      pitch: api.pose(clip, i, 3),
      yaw: api.pose(clip, i, 4),
      roll: api.pose(clip, i, 5),
      arm: 0,
    }));
  }
  const column = (k) => Array.from({ length: n }, (_, i) => api.channel(clip, i, k));
  const positions = [0, 1, 2].map((k) => integrate(integrate(column(k), dt), dt).map((x) => -1000 * x));
  const rotations = [3, 4, 5].map((k) => integrate(column(k), dt));
  const arms = column(9);
  // The camera follows the lateral travel of the dancing rig. Only the
  // display path is stabilized. Local surface displacements are untouched.
  const follow = Math.min(1, 38 / Math.max(1, ...positions[0].map(Math.abs)));
  return Array.from({ length: n }, (_, i) => ({
    x: positions[0][i] * follow,
    y: positions[1][i],
    z: positions[2][i],
    pitch: rotations[0][i],
    yaw: rotations[1][i],
    roll: rotations[2][i],
    arm: arms[i],
  }));
}

export class FilmRig {
  constructor(lab, settings, size = { width, height }) {
    this.engine = lab.fork();
    this.engine.configure(settings);
    this.clip = settings.motion;
    this.speed = settings.speed;
    this.dt = this.engine.wasm.interval(this.clip);
    this.path = rigPath(this.engine.wasm, this.clip);
    this.avatar = new Mannequin(this.engine.rest, true);
    this.scene = new Scene();
    this.scene.background = new Color(0x222d38);
    this.scene.add(this.avatar.group);
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setSize(size.width, size.height, false);
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-label", "3D mannequin motion reference");
    this.camera = new OrthographicCamera(-306, 306, 510, -306, 1, 3000);
    this.camera.position.z = 1200;
    this.index = 0;
    for (let t = 0; t < 3 * this.path.length; t++) this.engine.advance(this.clip, t);
    this.frame(0);
  }

  frame(time) {
    const target = Math.floor((time * this.speed) / this.dt);
    for (; this.index <= target; this.index++) this.engine.advance(this.clip, this.index);
    const pose = this.path[target % this.path.length];
    this.avatar.update(this.engine.moved);
    this.avatar.group.position.set(pose.x, pose.y, pose.z);
    this.avatar.group.rotation.set(pose.pitch, pose.yaw, pose.roll, "YXZ");
    for (const [pivot, sign] of this.avatar.arms) pivot.rotation.x = -sign * pose.arm * 0.38;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.avatar.dispose();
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
  const rig = new FilmRig(lab, settings, format);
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
        progress(Math.round((i * 100) / count));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    signal.throwIfAborted();
    await out.finalize();
    return new Blob([out.target.buffer], { type: "video/mp4" });
  } catch (error) {
    if (out.state === "started") await out.cancel();
    throw error;
  } finally {
    rig.dispose();
  }
}

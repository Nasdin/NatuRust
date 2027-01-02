import { Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import { Mannequin, positionAt } from "./mannequin.js";
import { study } from "./pattern.js";
import { points } from "./engine.js";
import { Lenses, Paths, homePitch, place, readBody } from "./stage.js";
import { platform } from "./exercise.js";
import { attachHands } from "./hands.js";

const colors = ["#ff8a55", "#67def8"];
export const edges = [
  [0, 1],
  [0, 2],
  [1, 3],
  [1, 4],
  [12, 17],
  [13, 17],
  [14, 18],
  [15, 18],
  [17, 18],
  ...[2, 7, 12].flatMap((row) => [0, 1, 2, 3].map((i) => [row + i, row + i + 1])),
  ...[2, 7].flatMap((row) => [0, 1, 2, 3, 4].map((i) => [row + i, row + i + 5])),
];

export function fitCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(width * scale),
    h = Math.round(height * scale);
  if (w !== canvas.width || h !== canvas.height) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

// Each stop matches a change of slope in the surface material.
function drawScale(ctx, panel, h, metric) {
  const area = metric === "area";
  const labels = area ? ["−30", "0", "+30"] : ["0", "4", "12", "32+"];
  const stops = area ? ["#20c6fa", "#455774", "#ff8050"] : ["#203c58", "#1bbdcf", "#ffda69", "#ff583e"];
  const narrow = panel < 380;
  const x = narrow ? 8 : 14,
    width = narrow ? 46 : 164,
    height = narrow ? 118 : 50;
  const y = h - height - 12;
  ctx.save();
  ctx.fillStyle = "#09121fe8";
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 7);
  ctx.fill();
  ctx.font = "500 10px Plex, monospace";
  ctx.textAlign = "left";
  ctx.fillStyle = "#e4f1fa";
  const title = area ? (narrow ? "%" : "SKIN AREA · %") : narrow ? "mm" : "SKIN OFFSET · mm";
  ctx.fillText(title, x + 12, y + 14);
  const startX = x + (narrow ? 9 : 13),
    startY = y + 22;
  const dx = narrow ? 0 : width - 30,
    dy = narrow ? height - 36 : 0;
  const band = ctx.createLinearGradient(startX, startY, startX + dx, startY + dy);
  for (const [i, color] of stops.entries()) band.addColorStop(i / (stops.length - 1), color);
  ctx.fillStyle = band;
  ctx.fillRect(startX, startY, dx || 4, dy || 4);
  ctx.fillStyle = "#d1deea";
  if (!narrow) ctx.textAlign = "center";
  for (const [i, label] of labels.entries()) {
    const f = i / (labels.length - 1);
    ctx.fillText(label, startX + (narrow ? 11 : f * dx), startY + (narrow ? f * dy + 4 : 18));
  }
  ctx.restore();
}

export class Viewer {
  panInPixels = true;

  constructor(engine, onPoint) {
    this.engine = engine;
    this.canvas = document.querySelector("#scene");
    this.overlay = document.querySelector("#overlay");
    this.lenses = new Lenses();
    this.scene = new Scene();
    this.paths = new Paths(engine.wasm);
    this.revision = 0;

    this.orientation = new Quaternion();
    this.translation = new Vector3();
    this.home();
    this.onPoint = onPoint;
    const context = this.canvas.getContext("webgl2", { alpha: true, antialias: true });
    if (context) {
      this.renderer = new WebGLRenderer({ canvas: this.canvas, context, alpha: true, antialias: true });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.canvas.addEventListener("webglcontextrestored", () => this.revision++);
    } else {
      this.pointsOnly();
    }
    attachHands(this);
  }

  pointsOnly() {
    for (const button of document.querySelectorAll("[data-mode]")) {
      if (button.dataset.mode !== "points") button.hidden = true;
      button.setAttribute("aria-pressed", String(button.dataset.mode === "points"));
    }
    this.mode = "points";
  }

  setModel(volume) {
    this.cancelHands();
    this.volume = volume;
    if (!this.renderer) return;
    this.avatar?.dispose();
    this.avatar = new Mannequin(this.engine.rest);
    this.scene.add(this.avatar.group);
    this.athlete?.fit(this.engine.rest, volume);
  }

  async loadFigure() {
    if (this.figureRequested) return;
    this.figureRequested = true;
    try {
      const { Athlete, lightStage } = await import("./athlete.js");
      const figure = await Athlete.load(this.engine.wasm);
      figure.fit(this.engine.rest, this.volume);
      this.athlete = figure;
      this.ground = platform();
      this.scene.add(figure.group, this.ground.group);
      this.lightStage = lightStage(this.scene, this.renderer, this.ground, figure);
      this.revision++;
      this.onReady?.();
    } catch (err) {
      console.error(err);
      const message = document.getElementById("figureError");
      message.textContent =
        "Couldn’t load the dressed figure. The training mesh still works. Reload to try again.";
      message.hidden = false;
    } finally {
      document.querySelector("#loader").hidden = true;
    }
  }

  home() {
    this.cancelHands?.();
    this.yaw = 0;
    this.pitch = homePitch;
    this.zoom = 1;
    this.panX = this.panY = 0;
    this.hits = [];
  }

  draw(settings, history, step, playbackTime) {
    if (this.photo) return this.photo.draw(settings);
    this.settings = settings;
    const { mode, markers, trails, point, outfit } = settings;
    const { ctx, width: w, height: h } = fitCanvas(this.overlay);
    if (!w || !h) return;
    const dots = this.mode === "points" || mode === "points";
    const realistic = !dots && !!this.renderer;
    if (realistic && !this.athlete) this.loadFigure();
    const dressed = realistic && this.athlete;
    const camera = this.lenses.for(settings, dressed);
    const split = !!(dressed && mode === "split");
    const panel = split ? w / 2 : w;
    this.pitch = Math.min(1.44, Math.max(-1.44, this.pitch));
    // At 1x keep the origin in view. When inspecting a full-body shot,
    // allow the top and bottom edges of the original frame into the centre.
    const limitY = 0.48 * h * Math.max(1, this.zoom);
    const limitX = 0.48 * Math.max(panel, Math.min(panel, h * 1.6) * this.zoom);
    this.panX = Math.max(-limitX, Math.min(limitX, this.panX));
    this.panY = Math.max(-limitY, Math.min(limitY, this.panY));
    const api = this.engine.wasm;
    const { path, phase } = this.paths.at(settings.motion, step, playbackTime);
    const body = readBody(api);
    this.translation.fromArray(body);
    const { scale, orientation, offset, aim } = place(
      camera,
      this.ground,
      panel,
      h,
      settings,
      this,
      body,
      path,
      dressed,
      dots,
    );
    this.scale = scale;
    this.orientation.copy(orientation);
    this.pose = { path, phase };
    if (this.renderer) {
      const renderer = this.renderer;
      if (w !== this.width || h !== this.height) {
        renderer.setSize(w, h, false);
        this.width = w;
        this.height = h;
      }
      this.avatar.group.visible = !dots && !dressed;
      if (this.athlete) this.athlete.group.visible = !!dressed;
      if (!dots) {
        const actor = dressed || this.avatar;
        actor.group.quaternion.copy(this.orientation);
        actor.group.position.copy(offset);
        if (dressed) {
          dressed.update(
            this.engine.moved,
            settings,
            path,
            phase,
            this.engine.gaps,
            this.engine.panel,
            this.engine.contact,
          );
          aim?.();
          this.lightStage(settings, offset);
        } else {
          this.avatar.wire(mode !== "solid", outfit, settings.fabric);
          this.avatar.update(this.engine.moved);
        }
      }
      renderer.setScissorTest(split);
      for (let i = 0; i < (split ? 2 : 1); ++i) {
        if (dressed)
          dressed.surface(
            mode === "mesh" || (split && i === 0),
            settings.motionMap && i === 0,
            settings.metric,
          );
        renderer.setViewport(i * panel, 0, panel, h);
        if (split) renderer.setScissor(i * panel, 0, panel, h);
        if (dressed) dressed.render(renderer, this.scene, camera, settings);
        else renderer.render(this.scene, camera);
      }
    }
    const project = (v) => {
      if (dressed) v.applyMatrix4(dressed.chest);
      else v.applyQuaternion(this.orientation).add(offset);
      const depth = v.z;
      v.project(camera);
      return [panel * 0.5 * (1 + v.x), h * 0.5 * (1 - v.y), depth];
    };
    const anchor = project(new Vector3(0, 0, 0));
    this.overBody = (x, y) =>
      Math.abs((x % panel) - anchor[0]) < scale * 196 &&
      Math.abs(y - anchor[1]) < scale * (dressed ? 433 : 196);
    this.hits = [];
    const projected = [0, 1].map((side) =>
      points.map((_, i) => {
        const [x, y, z] = project(positionAt(this.engine, side, i));
        this.hits.push({ x, y, z, i, side });
        if (split) this.hits.push({ x: x + panel, y, z, i, side });
        return [x, y];
      }),
    );
    if (split) {
      ctx.fillStyle = "#dae9ff33";
      ctx.fillRect(panel, 0, 1, h);
      ctx.textAlign = "center";
      ctx.font = "500 10px Plex, monospace";
      for (const [i, label] of [study(outfit) ? "BODY GRID" : "GARMENT MESH", "SOLID"].entries()) {
        if (i === 0 && settings.motionMap) continue;
        const x = i ? w - Math.min(panel / 2, 68) : Math.min(panel / 2, 68);
        ctx.fillStyle = "#0b141ddd";
        ctx.beginPath();
        ctx.roundRect(x - 50, h - 34, 100, 22, 6);
        ctx.fill();
        ctx.fillStyle = i ? "#e1e9ee" : "#70e9df";
        ctx.fillText(label, x, h - 19);
      }
    }
    if (dressed && settings.motionMap) drawScale(ctx, panel, h, settings.metric);
    for (const hand of this.touches.values()) {
      if (hand.kind !== "contact") continue;
      let [x, y] = projected[hand.side][hand.point];
      if (split && hand.x0 >= panel) x += panel;
      const color = colors[hand.side];
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(hand.x, hand.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hand.x, hand.y, 20, 0, Math.PI * 2);
      ctx.fillStyle = color + "2e";
      ctx.fill();
      ctx.stroke();
    }
    if (!markers && !dots && !trails) return;
    for (const side of [1, 0]) {
      const color = colors[side];
      const positions = projected[side];
      const [px, py] = positions[point];
      if (dots) {
        ctx.strokeStyle = color + "70";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const [a, b] of edges) {
          ctx.moveTo(...positions[a]);
          ctx.lineTo(...positions[b]);
        }
        ctx.stroke();
      }
      if (trails && history.length) {
        const base = this.engine.rest[side];
        const j = point * 3;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let k = history.length - 1; k >= 0; k--) {
          const row = history[k];
          if (row.t < history.at(-1).t - 0.2) break;
          const d = row.xyz[side];
          ctx.lineTo(
            ...project(
              new Vector3(
                1000 * (base[j] + d[j]),
                1000 * (base[j + 1] + d[j + 1]),
                1000 * (base[j + 2] + d[j + 2]),
              ),
            ),
          );
        }
        ctx.stroke();
      }
      if (markers || dots) {
        for (let i = 0; i < positions.length; i++) {
          const [x, y] = positions[i];
          ctx.beginPath();
          ctx.arc(x, y, i === point ? 4.6 : dots ? 3.5 : 2.85, 0, 2 * Math.PI);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = "#10151ebb";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(px, py, 8, 0, 2 * Math.PI);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (panel > 465 && !split) {
          const dir = side === 0 ? 1 : -1;
          const tx = Math.max(53, Math.min(w - 53, w * 0.5 + dir * scale * 260));
          const ty = Math.min(h - 68, Math.max(76, py - 43));
          if ((tx - px) * dir > 55) {
            ctx.beginPath();
            ctx.moveTo(px + dir * 9, py);
            ctx.lineTo(px + dir * 23, py);
            ctx.lineTo(px + dir * 23 + dir * (py - ty), ty);
            ctx.lineTo(tx - dir * 5, ty);
            ctx.strokeStyle = color + "a6";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = color;
            ctx.font = "500 12px Plex,monospace";
            ctx.textBaseline = "middle";
            ctx.textAlign = dir > 0 ? "left" : "right";
            ctx.fillText((side === 0 ? "L" : "R") + " · " + points[point], tx, ty);
          }
        }
      }
    }
  }
}

export function drawPlot(canvas, history, point, axis, graph = "motion") {
  const { ctx, width, height } = fitCanvas(canvas);
  if (width === 0 || height === 0) return;
  const end = history.at(-1)?.t ?? 0;
  const j = point * 3 + axis;
  const positive = graph !== "motion";
  const read = (row, side) => (positive ? row[graph][side] : row.xyz[side][j] * 1000);
  let max = graph === "force" ? 0 : 1;
  for (const row of history) max = Math.max(max, Math.abs(read(row, 0)), Math.abs(read(row, 1)));
  const range =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 50, 75, 100, 150, 250].find((v) => v > max * 1.02) || 300;
  const x0 = 34,
    y0 = 8,
    x1 = width - 8,
    y1 = height - 23;
  const atX = (t) => x1 + ((t - end) * (x1 - x0)) / 3;
  const atY = (v) => y0 + (y1 - y0) * (positive ? 1 - v / range : 0.5 - (0.5 * v) / range);
  ctx.font = "500 10px Plex,monospace";
  ctx.fillStyle = "#98a2ae";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  ctx.textAlign = "left";
  for (const v of positive ? [range, range / 2, 0] : [range, 0, -range]) {
    const y = atY(v);
    ctx.fillText((v > 0 && !positive ? "+" : "") + v, 0, y);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.strokeStyle = v ? "#ffffff14" : "#ffffff27";
    ctx.stroke();
  }
  ctx.setLineDash([2, 5]);
  for (let i = 0; i <= 6; i++) {
    const x = x0 + (i * (x1 - x0)) / 6;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
    ctx.strokeStyle = "#ffffff1a";
    ctx.stroke();
    ctx.textAlign = i === 0 ? "left" : i === 6 ? "right" : "center";
    if (i % 2 === 0) ctx.fillText(i === 6 ? "Now" : i / 2 - 3 + " s", x, height - 6);
  }
  ctx.setLineDash([]);
  for (const side of [1, 0]) {
    ctx.beginPath();
    for (const row of history) ctx.lineTo(atX(row.t), atY(read(row, side)));
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = colors[side];
    ctx.stroke();
    const current = history.length ? read(history.at(-1), side) : 0;
    ctx.beginPath();
    ctx.arc(x1, atY(current), 3.2, 0, 2 * Math.PI);
    ctx.fillStyle = colors[side];
    ctx.fill();
    document.querySelector(side ? "#readR" : "#readL").textContent =
      (current >= 0 && !positive ? "+" : "") + current.toFixed(positive ? 2 : 1);
  }
}

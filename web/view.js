import { OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import { Mannequin, positionAt } from "./mannequin.js";
import { points } from "./engine.js";

const colors = ["#ff8a55", "#67def8"];
const edges = [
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

export class Viewer {
  constructor(engine, onPoint) {
    this.engine = engine;
    this.canvas = document.querySelector("#scene");
    this.overlay = document.querySelector("#overlay");
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 1, 3000);
    this.scene = new Scene();
    this.home();
    this.onPoint = onPoint;
    const context = this.canvas.getContext("webgl2", { alpha: true, antialias: true });
    if (context) {
      this.renderer = new WebGLRenderer({ canvas: this.canvas, context, alpha: true, antialias: true });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    } else {
      this.pointsOnly();
    }
    this.attachControls();
  }

  pointsOnly() {
    for (const button of document.querySelectorAll("[data-mode]")) {
      if (button.dataset.mode !== "points") button.hidden = true;
      button.setAttribute("aria-pressed", String(button.dataset.mode === "points"));
    }
    this.mode = "points";
  }

  setModel() {
    if (!this.renderer) return;
    this.avatar?.dispose();
    this.avatar = new Mannequin(this.engine.rest);
    this.scene.add(this.avatar.group);
  }

  home() {
    this.yaw = -0.24;
    this.pitch = 0.095;
    this.zoom = 1;
    this.marked = [];
  }

  attachControls() {
    const el = this.canvas;
    let drag;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      this.yaw = drag.yaw + (e.clientX - drag.x) * 0.009;
      this.pitch = drag.pitch + (e.clientY - drag.y) * 0.006;
    });
    el.addEventListener("pointerup", (e) => {
      if (drag && Math.hypot(drag.x - e.clientX, drag.y - e.clientY) < 5) {
        const box = el.getBoundingClientRect();
        const clicked = this.marked
          .map(({ x, y, i }) => ({
            i,
            dist: Math.hypot(x - e.clientX + box.left, y - e.clientY + box.top),
          }))
          .sort((a, b) => a.dist - b.dist)[0];
        if (clicked?.dist < 16) this.onPoint(clicked.i);
      }
      drag = null;
    });
    el.addEventListener("lostpointercapture", () => {
      drag = null;
    });
    el.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        this.zoom *= Math.exp(-e.deltaY * 0.001);
      },
      { passive: false },
    );
    el.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") this.yaw -= 0.1;
      else if (e.key === "ArrowRight") this.yaw += 0.1;
      else if (e.key === "ArrowUp") this.pitch -= 0.1;
      else if (e.key === "ArrowDown") this.pitch += 0.1;
      else if (e.key === "+" || e.key === "=") this.zoom *= 1.1;
      else if (e.key === "-") this.zoom /= 1.1;
      else if (e.key === "Home") this.home();
      else return;
      e.preventDefault();
    });
  }

  draw({ mode, markers, trails, point }, history) {
    const { ctx, width: w, height: h } = fitCanvas(this.overlay);
    if (!w || !h) return;
    const camera = this.camera;
    const dots = this.mode === "points" || mode === "points";
    this.zoom = Math.min(2.35, Math.max(0.72, this.zoom));
    this.yaw = Math.min(1.45, Math.max(-1.45, this.yaw));
    this.pitch = Math.min(0.55, Math.max(-0.55, this.pitch));
    const scale = Math.min(w / (dots ? 495 : 570), h / (dots ? 284 : 479)) * this.zoom;
    camera.left = -w / (2 * scale);
    camera.right = -camera.left;
    camera.top = h / (2 * scale);
    camera.bottom = -camera.top;
    camera.position.z = 1100;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (this.renderer) {
      if (w !== this.width || h !== this.height) {
        this.renderer.setSize(w, h, false);
        this.width = w;
        this.height = h;
      }
      this.avatar.group.rotation.set(this.pitch, this.yaw, 0, "YXZ");
      this.avatar.group.visible = !dots;
      this.avatar.wire(mode === "mesh");
      if (!dots) this.avatar.update(this.engine.moved);
      this.renderer.render(this.scene, camera);
    }
    const sx = Math.sin(this.pitch),
      cx = Math.cos(this.pitch);
    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw);
    const project = ({ x, y, z }) => [
      w * 0.5 + scale * (x * cy + (y * sx + z * cx) * sy),
      h * 0.5 - scale * (y * cx - z * sx),
    ];
    this.marked = [];
    if (!markers && !dots && !trails) return;
    for (const side of [1, 0]) {
      const color = colors[side];
      const positions = points.map((_, i) => project(positionAt(this.engine, side, i)));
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
          this.marked.push({ x, y, i });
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
        if (w > 465) {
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

export function drawPlot(canvas, history, point, axis) {
  const { ctx, width, height } = fitCanvas(canvas);
  if (width === 0 || height === 0) return;
  const end = history.at(-1)?.t ?? 0;
  const j = point * 3 + axis;
  const read = (row, side) => row.xyz[side][j] * 1000;
  let max = 1;
  for (const row of history) max = Math.max(max, Math.abs(read(row, 0)), Math.abs(read(row, 1)));
  const range = [2, 5, 10, 20, 30, 50, 75, 100, 150, 250].find((v) => v > max * 1.02) || 300;
  const x0 = 34,
    y0 = 8,
    x1 = width - 8,
    y1 = height - 23;
  const atX = (t) => x1 + ((t - end) * (x1 - x0)) / 3;
  const atY = (v) => y0 + (y1 - y0) * (0.5 - (0.5 * v) / range);
  ctx.font = "500 10px Plex,monospace";
  ctx.fillStyle = "#98a2ae";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  ctx.textAlign = "left";
  for (const v of [range, 0, -range]) {
    const y = atY(v);
    ctx.fillText((v > 0 ? "+" : "") + v, 0, y);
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
      (current >= 0 ? "+" : "") + current.toFixed(1);
  }
}

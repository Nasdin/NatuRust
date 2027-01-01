import { Vector3 } from "three";
import { PhotoGrid } from "./photo-grid.js";
import { photoRect, placementDrag, ringOffset } from "./photo-fit.js";
import { readBody } from "./stage.js";
import { fitCanvas } from "./view.js";

function outline(ctx, fit, r) {
  const w = (fit.width * r.w) / 2,
    h = (fit.height * r.h) / 2;
  ctx.save();
  ctx.translate(r.x + fit.x * r.w, r.y + fit.y * r.h);
  ctx.rotate(fit.angle);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#fff";
  ctx.shadowColor = "#031319";
  ctx.shadowBlur = 4;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(-w, -h, 2 * w, 2 * h);
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.lineTo(0, -h - ringOffset);
  ctx.moveTo(-8, 0);
  ctx.lineTo(8, 0);
  ctx.moveTo(0, -8);
  ctx.lineTo(0, 8);
  ctx.stroke();
  for (const [x, y] of [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
    [0, -h - ringOffset],
  ]) {
    ctx.fillStyle = x === 0 ? "#ff804b" : "#113040";
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function label(ctx, x, y, text, color) {
  ctx.save();
  ctx.fillStyle = "#0b141de6";
  ctx.font = "500 10px Plex, monospace";
  ctx.textAlign = "center";
  const w = Math.max(90, ctx.measureText(text).width + 24);
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 15, w, 22, 6);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export class PhotoView {
  constructor(view, source, onEdit) {
    this.view = view;
    this.grid = new PhotoGrid(source);
    this.auto = source.fit;
    this.manual = !!source.reason;
    this.onEdit = onEdit;
    this.strength = 1;
    this.frame = "portrait";
  }

  place(fit) {
    this.grid.place(fit);
    this.view.revision++;
    this.onEdit(fit);
  }

  align(x, y) {
    const drag = placementDrag(this.grid.fit, this.rect, x, y);
    return (a, b) => this.place(drag(a, b));
  }

  local(dx, dy) {
    const { angle, width, height, pitch, yaw } = this.grid.fit;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    // Reverse the in-plane part of the yaw-then-pitch transform in
    // mesh/photo.rs. Pressure adds an independent local Z constraint.
    const x = (222 * (dx * c + dy * s)) / (width * this.rect.w * Math.cos(yaw));
    const up = (226 * (dx * s - dy * c)) / (height * this.rect.h);
    const y = (up - Math.sin(pitch) * Math.sin(yaw) * x) / Math.cos(pitch);
    return new Vector3(x, y, 0);
  }

  hitAt(x, y) {
    if (!this.rect || this.editing || this.mode === "original") return;
    const r = this.rect;
    if (this.split && x >= this.panel) x -= this.panel;
    const a = (x - r.x) / r.w,
      b = (y - r.y) / r.h;
    if (a < 0 || a > 1 || b < 0 || b > 1) return;
    const { u, v } = this.grid.map.panel(a, b);
    return this.grid.pick(u, v);
  }

  draw(settings) {
    const view = this.view,
      grid = this.grid;
    const { ctx, width: w, height: h } = fitCanvas(view.overlay);
    if (!w || !h) return;
    view.settings = settings;
    view.translation.fromArray(readBody(view.engine.wasm));
    if (w !== view.width || h !== view.height) {
      view.renderer.setSize(w, h, false);
      view.width = w;
      view.height = h;
    }
    this.mode = this.editing ? "mesh" : settings.mode;
    this.split = this.mode === "split";
    const pw = (this.panel = this.split ? w / 2 : w);
    const frame = this.editing ? "full" : this.frame;
    const r = (this.rect = photoRect(grid.fit, grid.width, grid.height, pw, h, frame, view));
    view.scale = (grid.fit.width * r.w) / 222;
    grid.update(view.engine, this.editing ? 0 : this.strength);
    grid.render(view.renderer, r, pw, h, this.mode, this.split);
    if (this.editing) {
      outline(ctx, grid.fit, r);
      return;
    }
    if (this.split) {
      ctx.fillStyle = "#0b141daa";
      ctx.fillRect(pw, 0, 1, h);
      label(ctx, Math.min(70, pw / 2), h - 19, "FITTED MESH", "#70e9df");
      label(ctx, w - Math.min(70, pw / 2), h - 19, "SIMULATED", "#fff");
    } else if (this.mode === "original") {
      label(ctx, w / 2, h - 19, "ORIGINAL · STILL", "#fff");
    }
    for (const hand of view.touches.values()) {
      if (hand.kind !== "contact") continue;
      ctx.strokeStyle = hand.side ? "#6ae9ff" : "#ff9c68";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hand.x, hand.y, 13, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }

  dispose() {
    this.view.cancelHands();
    if (this.view.photo === this) this.view.engine.wasm.photo_clear();
    this.grid.dispose();
  }
}

import { points } from "./engine.js";
import { edges, fitCanvas } from "./view.js";

const rust = "#ff8b57",
  fem = "#67def8",
  grid = "#303943";
const dot = (ctx, x, y, r, color, fill = true) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  if (fill) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.75;
    ctx.stroke();
  }
};
function line(ctx, x1, y1, x2, y2, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// Orthographic views of the left thorax in millimetres. Fit once for the
// complete sequence so a changing plot scale cannot mimic motion.
export function project(replay, view) {
  const { rest, reference, rust } = replay;
  const angle = { front: 0, side: Math.PI / 2, slant: 0.61 }[view];
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  let xmin = Infinity,
    ymin = Infinity,
    xmax = -Infinity,
    ymax = -Infinity;
  const transform = (data) => {
    const result = [];
    for (let j = 0; j < data.length; j += rest.length) {
      const frame = [];
      for (let k = 0; k < rest.length; k += 3) {
        const x = rest[k] + data[j + k],
          y = -(rest[k + 1] + data[j + k + 1]),
          z = rest[k + 2] + data[j + k + 2];
        const u = x * cos - z * sin;
        frame.push([u, y]);
        xmin = Math.min(xmin, u);
        xmax = Math.max(xmax, u);
        ymin = Math.min(ymin, y);
        ymax = Math.max(ymax, y);
      }
      result.push(frame);
    }
    return result;
  };
  const a = transform(rust),
    b = transform(reference);
  return { a, b, spanX: xmax - xmin, spanY: ymax - ymin, cx: (xmax + xmin) / 2, cy: (ymax + ymin) / 2 };
}

export function cloud(canvas, projection, frame, point) {
  const { ctx, width: w, height: h } = fitCanvas(canvas);
  const { a, b, spanX, spanY, cx, cy } = projection;
  const scale = Math.min((w - 85) / spanX, (h - 47) / spanY);
  if (!(scale > 0)) return [];
  const shift = ([x, y]) => [w / 2 + (x - cx) * scale, h / 2 + (y - cy) * scale];
  const step = 25 * scale;
  for (let x = (w / 2) % step; x < w; x += step)
    for (let y = (h / 2) % step; y < h; y += step) dot(ctx, x, y, 0.9, "#3b4654");
  const source = b[frame].map(shift),
    model = a[frame].map(shift);
  for (const [positions, color, fill] of [
    [source, fem, false],
    [model, rust, true],
  ]) {
    for (const [i, j] of edges) line(ctx, ...positions[i], ...positions[j], color + "83", 1.2);
    for (const [i, p] of positions.entries())
      dot(ctx, ...p, i === point ? 6.7 : fill ? 3 : 4.5, color, fill);
  }
  const [x, y] = model[point];
  dot(ctx, x, y, 10, rust + "90", false);
  ctx.font = "500 12px Plex,monospace";
  ctx.fillStyle = "#fff";
  ctx.fillText(points[point], x + 13, y + 4);
  const yy = h - 18;
  line(ctx, 12, yy, 12 + step, yy, "#abbcca", 1.5);
  for (const x of [12, 12 + step]) line(ctx, x, yy - 3, x, yy + 3, "#abbcca");
  ctx.font = "500 10px Plex,monospace";
  ctx.fillStyle = "#abbcca";
  ctx.fillText("25 mm", 12, yy - 7);
  return model.concat(source);
}

export function curves(canvas, series, index, times) {
  const { ctx, width: w, height: h } = fitCanvas(canvas);
  const { a, b } = series;
  const small = w < 500;
  const l = 42,
    r = w - 16,
    bottom = h - 31,
    top = 15;
  const first = times[0],
    duration = times.at(-1) - first;
  const x = (i) => l + ((times[i] - first) / duration) * (r - l);
  const lo = Math.min(0, ...a, ...b),
    hi = Math.max(0, ...a, ...b);
  const raw = Math.max(1e-5, hi - lo) / (small ? 4 : 5);
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = base * [1, 2, 2.5, 5, 10].find((v) => base * v >= raw);
  const min = Math.floor(lo / step) * step,
    max = Math.max(min + step, Math.ceil(hi / step) * step);
  const y = (v) => top + ((max - v) / (max - min)) * (bottom - top);
  ctx.font = "500 11px Plex,monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = "#aab5c2";
  for (let i = 0; i <= Math.round((max - min) / step); i++) {
    const v = min + i * step,
      pos = y(v);
    line(ctx, l, pos, r, pos, Math.abs(v) < 1e-6 ? "#586875" : grid);
    ctx.fillText(String(Number(v.toFixed(3))), l - 9, pos + 4);
  }
  const divisions = small ? 3 : 5;
  for (let j = 0; j <= divisions; j++) {
    const u = j / divisions,
      xx = l + (r - l) * u;
    line(ctx, xx, top, xx, bottom, grid + "88");
    ctx.textAlign = j === divisions ? "right" : j === 0 ? "left" : "center";
    ctx.fillText((first + duration * u).toFixed(2) + " s", xx, bottom + 21);
  }
  for (const [data, color] of [
    [b, fem],
    [a, rust],
  ]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.15;
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) ctx.lineTo(x(i), y(data[i]));
    ctx.stroke();
  }
  const xx = x(index);
  line(ctx, xx, top, xx, bottom, "#fff9");
  for (const [data, color] of [
    [b, fem],
    [a, rust],
  ]) {
    dot(ctx, xx, y(data[index]), 5.5, "#171c22");
    dot(ctx, xx, y(data[index]), 3.8, color);
  }
  return { left: l, right: r };
}

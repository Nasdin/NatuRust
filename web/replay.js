// Use the same input and scoring window as examples/validate.rs. All
// displacement arrays are flat, time-major and measured in millimetres.
import { unzipSync, strFromU8 } from "fflate";
import { points } from "./engine.js";

const columns = points.length * 3;
function table(bytes, width) {
  if (!bytes) throw new Error("Missing reference data.");
  return strFromU8(bytes)
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const row = line.split(",").map(Number);
      if (row.length !== width || !row.every(Number.isFinite))
        throw new Error("Invalid reference data.");
      return row;
    });
}

export function references(bytes) {
  const data = unzipSync(bytes);
  const cases = JSON.parse(strFromU8(data["cases.json"]));
  const inputs = {};
  for (const key of ["run_unseen", "run_fitted", "dance"]) inputs[key] = table(data[key + ".csv"], 11);
  return { cases, inputs, data };
}
function observation(data, key, id) {
  if (key !== "dance") return Float64Array.from(table(data[id + "_" + key + ".csv"], columns).flat());
  const bytes = data[id + ".f32"];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Float64Array.from({ length: view.byteLength / 4 }, (_, i) => view.getFloat32(i * 4, true));
}
function score(rust, reference) {
  if (rust.length !== reference.length || !rust.length) throw new Error("Mismatched reference length.");
  let sum = 0;
  for (let k = 0; k < rust.length; k++) sum += (rust[k] - reference[k]) ** 2;
  if (!Number.isFinite(sum)) throw new Error("Invalid displacement.");
  return Math.sqrt(sum / rust.length);
}
export function compare(engine, refs, record) {
  const { volume, condition, key } = record;
  const dance = key === "dance";
  const drive = refs.inputs[key],
    n = drive.length;
  const dt = dance ? 0.74 / 123 : (key === "run_unseen" ? 2 / 3 : 0.74) / n;
  const reference = observation(refs.data, key, volume + "_" + condition);
  // This dedicated engine has no grips, drape, or Motion Lab tuning.
  engine.configure({ volume, condition, softness: 1, damping: 1 });
  const out = [],
    times = [];
  for (let i = 0; i < (dance ? n : 4 * n); i++) {
    const row = drive[i % n];
    const t = dance ? 1 : Math.min(1, (2 * i) / n);
    const gain = t * t * (3 - 2 * t);
    const args = row.slice(1);
    if (!dance) {
      for (let k = 0; k < args.length; k++) {
        const rest = k === 1 ? -9.80665 : 0;
        args[k] = rest + (args[k] - rest) * gain;
      }
    }
    if (!engine.wasm.step(dt, ...args)) throw new Error("Unable to step the replay.");
    if (dance ? row[0] < 0.12 : i < 3 * n) continue;
    for (const value of engine.moved[0]) out.push(1000 * value);
    times.push(row[0]);
  }
  const rust = Float64Array.from(out);
  const rest = engine.rest[0].map((x) => 1000 * x);
  return { record, dt, reference, rust, rest, times, rmse: score(rust, reference) };
}
export function trace(replay, point = 14, axis = 1) {
  const { rust, reference, times } = replay;
  const coord = point * 3 + axis;
  const line = (data) => times.map((_, i) => data[columns * i + coord]);
  const a = line(rust),
    b = line(reference);
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  const range = (x) => Math.max(...x) - Math.min(...x);
  const m = mean(a),
    n = mean(b);
  let xx = 0,
    xy = 0,
    yy = 0;
  for (let i = 0; i < a.length; i++) {
    xx += (a[i] - m) ** 2;
    yy += (b[i] - n) ** 2;
    xy += (a[i] - m) * (b[i] - n);
  }
  const r = xx > 0 && yy > 0 ? Math.min(1, Math.max(-1, xy / Math.sqrt(xx * yy))) : null;
  return { a, b, r, rangeRust: range(a), rangeFEM: range(b) };
}
export function tableCSV(replay) {
  const header = [
    "source_time_s",
    ...points.flatMap((name) =>
      ["x", "y", "z"].flatMap((axis) =>
        ["rust", "fem"].map((source) => name + "_" + axis + "_" + source + "_mm"),
      ),
    ),
  ];
  const lines = [header.join(",")];
  for (let i = 0; i < replay.times.length; i++) {
    const row = [replay.times[i]];
    for (let k = i * columns; k < (i + 1) * columns; k++) row.push(replay.rust[k], replay.reference[k]);
    lines.push(row.join(","));
  }
  return lines.join("\n") + "\n";
}

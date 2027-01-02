import { asset } from "./assets.js";
import { points } from "./engine.js";
import { cloud, curves, project } from "./plots.js";
import { references, compare, trace, tableCSV } from "./replay.js";

const $ = (id) => document.getElementById(id);
const mm = (value) => value.toFixed(2) + " mm";
const roles = { unseen: "Unseen", development: "Development", fitted: "Fitted" };
export async function attachValidation(lab) {
  const response = await fetch(asset("./replay.zip"));
  if (!response.ok) throw new Error("Reference data unavailable (" + response.status + ").");
  const refs = references(new Uint8Array(await response.arrayBuffer()));
  const engine = lab.fork();
  const input = $("refMotion"),
    volume = $("refVolume"),
    condition = $("refSupport");
  const point = $("refPoint"),
    axis = $("refAxis"),
    projection = $("projection");
  const play = $("refPlay"),
    cursor = $("refCursor"),
    plot = $("refPlot"),
    surface = $("refPoints");
  const section = $("validation");
  let data,
    series,
    space,
    hits = [],
    bounds,
    active = false,
    scheduled = 0;
  let playhead = 0,
    previous = 0,
    playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;

  function render() {
    if (!active || !data || section.hidden) return;
    const index = Math.floor(playhead);
    cursor.value = index;
    cursor.style.setProperty("--progress", (index / (data.times.length - 1)) * 100 + "%");
    const stamp = data.times[index].toFixed(3) + " s";
    cursor.setAttribute("aria-valuetext", stamp);
    $("refTime").value = stamp;
    $("rustNow").value = mm(series.a[index]);
    $("femNow").value = mm(series.b[index]);
    hits = cloud(surface, space, index, Number(point.value));
    bounds = curves(plot, series, index, data.times);
  }
  function tick(now) {
    if (!active || !playing) return;
    if (previous) {
      const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000));
      const last = Math.floor(playhead);
      playhead = (playhead + (dt * Number($("refRate").value)) / data.dt) % data.times.length;
      if (Math.floor(playhead) !== last) render();
    }
    previous = now;
    scheduled = requestAnimationFrame(tick);
  }
  function setPlaying(enabled) {
    playing = enabled;
    play.setAttribute("aria-label", enabled ? "Pause replay" : "Play replay");
    play.querySelector("use").setAttribute("href", enabled ? "#i-pause" : "#i-play");
    cancelAnimationFrame(scheduled);
    previous = 0;
    if (enabled && active) scheduled = requestAnimationFrame(tick);
  }
  function selectPoint() {
    series = trace(data, Number(point.value), Number(axis.value));
    $("refRust").textContent = mm(series.rangeRust);
    $("refFEM").textContent = mm(series.rangeFEM);
    $("refCorrelation").textContent = series.r == null ? "—" : series.r.toFixed(3);
    plot.setAttribute(
      "aria-label",
      points[Number(point.value)] +
        " " +
        "XYZ"[Number(axis.value)] +
        " displacement in mm. Rust travel " +
        mm(series.rangeRust) +
        ", FEM travel " +
        mm(series.rangeFEM) +
        ".",
    );
    render();
  }
  function chooseCase() {
    const record = refs.cases.find(
      (c) =>
        c.key === input.value && c.volume === Number(volume.value) && c.condition === condition.value,
    );
    data = compare(engine, refs, record);
    playhead = 0;
    previous = 0;
    cursor.max = data.times.length - 1;
    $("refRole").textContent = roles[record.role];
    $("refWarning").hidden = record.quality !== "doubtful";
    $("refRMSE").textContent = data.rmse.toFixed(3) + " mm";
    $("refMethod").textContent =
      record.key === "dance"
        ? "NatuPy dance · " +
          data.times.length +
          " frames after excluding the first 0.12 s. The case label records whether this fit was used during development."
        : "Run · " +
          data.times.length +
          " frames from lap four. The " +
          (record.role === "unseen"
            ? "0.667 s input was held out of fitting."
            : "0.74 s input was used during fitting.");
    space = project(data, projection.value);
    selectPoint();
  }
  function setMotion(requested = Number(volume.value)) {
    const fits = [...new Set(refs.cases.filter((c) => c.key === input.value).map((c) => c.volume))];
    volume.replaceChildren(...fits.map((v) => new Option(v + " mL", v)));
    volume.value = fits.includes(requested) ? requested : 400;
    chooseCase();
  }

  for (const [i, label] of points.entries()) point.add(new Option(label, i));
  point.value = 14;
  const query = new URLSearchParams(location.search);
  if (location.hash === "#validation") {
    if (refs.cases.some((c) => c.key === query.get("case"))) input.value = query.get("case");
    if (refs.cases.some((c) => c.condition === query.get("support")))
      condition.value = query.get("support");
  }
  setMotion(location.hash === "#validation" ? Number(query.get("volume")) : 400);
  input.onchange = () => setMotion();
  volume.onchange = condition.onchange = chooseCase;
  projection.onchange = () => {
    space = project(data, projection.value);
    render();
  };
  point.onchange = axis.onchange = selectPoint;
  play.onclick = () => setPlaying(!playing);
  cursor.oninput = () => {
    setPlaying(false);
    playhead = Number(cursor.value);
    render();
  };
  surface.onclick = (e) => {
    let nearest = 22;
    for (let i = 0; i < hits.length; i++) {
      const d = Math.hypot(e.offsetX - hits[i][0], e.offsetY - hits[i][1]);
      if (d < nearest) {
        nearest = d;
        point.value = i % points.length;
      }
    }
    selectPoint();
  };
  function seek(e) {
    const t =
      (e.clientX - plot.getBoundingClientRect().left - bounds.left) / (bounds.right - bounds.left);
    cursor.value = Math.round(Math.max(0, Math.min(1, t)) * Number(cursor.max));
    cursor.oninput();
  }
  plot.onpointerdown = (e) => {
    plot.setPointerCapture(e.pointerId);
    seek(e);
  };
  plot.onpointermove = (e) => {
    if (plot.hasPointerCapture(e.pointerId)) seek(e);
  };
  $("exportReplay").onclick = () => {
    const { key, volume, condition } = data.record;
    const url = URL.createObjectURL(new Blob([tableCSV(data)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.download = ["naturust", key, volume, condition].join("-") + ".csv";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const observer = new ResizeObserver(render);
  observer.observe(surface);
  observer.observe(plot);
  $("exportReplay").disabled = false;
  $("evidence").hidden = false;
  return {
    show() {
      active = true;
      setPlaying(playing);
      render();
    },
    hide() {
      active = false;
      cancelAnimationFrame(scheduled);
    },
  };
}

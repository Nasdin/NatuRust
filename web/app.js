import { loadEngine, points, volumes } from "./engine.js";
import { Viewer, drawPlot } from "./view.js";
import { attachStudio } from "./studio.js";
import { attachFilm } from "./film.js";

const byId = (id) => document.getElementById(id);
const defaults = {
  volume: 400,
  condition: "bra",
  softness: 1,
  damping: 1,
  motion: 0,
  speed: 1,
  mode: "mesh",
  markers: true,
  trails: true,
  point: 14,
  axis: 1,
};
const state = { ...defaults };
const history = [];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let engine, viewer, studio, film;
let playing = !reduced.matches;
let stepIndex = 0,
  elapsed = 0,
  debt = 0,
  previousTime = 0;
let previousView;

function report(error) {
  const message = byId("problem");
  message.textContent = error.message || String(error);
  message.hidden = false;
  byId("loader").hidden = true;
  console.error(error);
}

function updateButtons() {
  for (const name of ["motion", "speed", "mode", "condition"]) {
    for (const button of document.querySelectorAll("[data-" + name + "]")) {
      const value = button.dataset[name];
      button.setAttribute(
        "aria-pressed",
        String(typeof state[name] === "number" ? Number(value) === state[name] : value === state[name]),
      );
    }
  }
  for (const name of ["volume", "softness", "damping"]) {
    const input = byId(name);
    input.value = name === "volume" ? volumes.indexOf(state[name]) : state[name];
    const text = name === "volume" ? state[name] + " mL" : state[name].toFixed(2);
    byId(name + "Out").value = text;
    input.setAttribute("aria-valuetext", text);
    input.style.setProperty(
      "--progress",
      (100 * (Number(input.value) - Number(input.min))) / (Number(input.max) - Number(input.min)) + "%",
    );
  }
  for (const name of ["markers", "trails"]) byId(name).checked = state[name];
  for (const name of ["point", "axis"]) byId(name).value = state[name];
  byId("markers").disabled = state.mode === "points";
  byId("play")
    .querySelector("use")
    .setAttribute("href", playing ? "#i-pause" : "#i-play");
  byId("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  byId("liveText").textContent = playing ? "Live" : "Paused";
  byId("light").classList.toggle("paused", !playing);
  byId("frames").textContent = Number((1 / engine.wasm.interval(state.motion)).toFixed(1)) + " Hz input";
}

function advance(dt) {
  engine.advance(state.motion, stepIndex++);
  elapsed += dt;
  history.push({ t: elapsed, xyz: engine.moved.map((v) => v.slice()) });
  while (history.length && history[0].t < elapsed - 3) history.shift();
}

function restart(warmup = false) {
  previousView = null;
  engine.wasm.reset();
  stepIndex = 0;
  elapsed = 0;
  debt = 0;
  history.length = 0;
  const dt = engine.wasm.interval(state.motion);
  // Fill the graph with real pre-roll samples. Display time starts at zero.
  const pre = warmup ? Math.ceil(3.6 / dt) : 1;
  elapsed = -pre * dt;
  for (let i = 0; i < pre; i++) advance(dt);
  elapsed = 0;
  previousTime = performance.now();
}

function configure() {
  engine.configure(state);
  viewer.setModel();
  restart(true);
}

function togglePlay() {
  playing = !playing;
  previousTime = performance.now();
  updateButtons();
}

function draw(time) {
  if (byId("lab").hidden || document.hidden) {
    previousTime = time;
    requestAnimationFrame(draw);
    return;
  }
  try {
    if (playing) {
      const dt = engine.wasm.interval(state.motion);
      debt += Math.min(0.25, Math.max(0, (time - previousTime) / 1000)) * state.speed;
      while (debt >= dt) {
        advance(dt);
        debt -= dt;
      }
    }
    previousTime = time;
    // Avoid rebuilding mesh normals and redrawing a stationary chart on every
    // refresh while paused. Camera, selection and resize changes still draw.
    const signature = playing
      ? null
      : [
          JSON.stringify(state),
          viewer.yaw,
          viewer.pitch,
          viewer.zoom,
          elapsed,
          innerWidth,
          innerHeight,
          devicePixelRatio,
        ].join("/");
    if (!playing && signature === previousView) {
      requestAnimationFrame(draw);
      return;
    }
    previousView = signature;
    viewer.draw(state, history);
    drawPlot(byId("chart"), history, state.point, state.axis);
    const t = Math.floor(elapsed * 100);
    const pad = (x) => String(x).padStart(2, "0");
    byId("clock").textContent =
      pad(Math.floor(t / 6000)) + ":" + pad(Math.floor(t / 100) % 60) + "." + pad(t % 100);
  } catch (error) {
    report(error);
    return;
  }
  requestAnimationFrame(draw);
}

function exportCsv() {
  const names = ["L", "R"].flatMap((side) =>
    points.flatMap((p) => ["x", "y", "z"].map((a) => [side, p, a, "mm"].join("_"))),
  );
  const rows = ["t," + names.join(",")];
  for (const row of history) {
    const values = row.xyz.flatMap((side) => Array.from(side, (x) => (x * 1000).toFixed(6)));
    rows.push((row.t - history[0].t).toFixed(9) + "," + values.join(","));
  }
  const url = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "naturust-" + state.volume + "-" + state.condition + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function bindLab() {
  for (const name of ["motion", "speed", "mode", "condition"]) {
    for (const button of document.querySelectorAll("[data-" + name + "]")) {
      button.onclick = () => {
        const value = button.dataset[name];
        const next = typeof state[name] === "number" ? Number(value) : value;
        if (state[name] === next) return;
        state[name] = next;
        if (name === "condition") configure();
        if (name === "motion") {
          stepIndex = 0;
          debt = 0;
          if (!playing) advance(engine.wasm.interval(state.motion));
        }
        updateButtons();
      };
    }
  }
  for (const name of ["volume", "softness", "damping"]) {
    byId(name).oninput = (e) => {
      const v = Number(e.target.value);
      state[name] = name === "volume" ? volumes[v] : v;
      if (name === "volume") configure();
      else engine.tune(state);
      updateButtons();
    };
  }
  for (const name of ["markers", "trails"])
    byId(name).onchange = (e) => {
      state[name] = e.target.checked;
    };
  for (const name of ["point", "axis"])
    byId(name).onchange = (e) => {
      state[name] = Number(e.target.value);
    };
  byId("defaults").onclick = () => {
    Object.assign(state, defaults);
    if (viewer.mode === "points") state.mode = "points";
    viewer.home();
    configure();
    updateButtons();
  };
  byId("play").onclick = togglePlay;
  byId("restart").onclick = () => restart(false);
  byId("fit").onclick = () => viewer.home();
  byId("csv").onclick = exportCsv;
  document.addEventListener("keydown", (e) => {
    if (
      e.code === "Space" &&
      !e.repeat &&
      !byId("lab").hidden &&
      !byId("guide").open &&
      (e.target === document.body || e.target === byId("scene"))
    ) {
      e.preventDefault();
      togglePlay();
    }
  });
  document.addEventListener("visibilitychange", () => {
    previousTime = performance.now();
  });
}

function route() {
  previousView = null;
  const pages = { lab: "Motion Lab", film: "Live Film", studio: "Video Studio" };
  const id = Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : "lab";
  for (const name of Object.keys(pages)) {
    byId(name).hidden = id !== name;
    if (id === name) byId(name + "Tab").setAttribute("aria-current", "page");
    else byId(name + "Tab").removeAttribute("aria-current");
  }
  document.title = "NatuRust · " + pages[id];
  previousTime = performance.now();
  if (id === "studio") studio.show(state);
  else studio.hide();
  if (id === "film") film.show();
  else film.hide();
  window.scrollTo(0, 0);
}

async function start() {
  byId("help").onclick = () => byId("guide").showModal();
  byId("closeGuide").onclick = () => byId("guide").close();
  for (const [index, label] of points.entries()) byId("point").add(new Option(label, index));
  engine = await loadEngine("./naturust.wasm");
  viewer = new Viewer(engine, (index) => {
    state.point = index;
    byId("point").value = index;
  });
  if (viewer.mode === "points") state.mode = "points";
  configure();
  bindLab();
  updateButtons();
  studio = attachStudio(engine, (motion) => {
    if (state.motion !== motion) {
      state.motion = motion;
      restart(true);
      updateButtons();
    }
    studio.show(state);
  });
  film = attachFilm(engine, state, (changes) => {
    Object.assign(state, changes);
    if ("condition" in changes || "volume" in changes) configure();
    else engine.tune(state);
    updateButtons();
  });
  byId("loader").hidden = true;
  window.addEventListener("hashchange", route);
  route();
  requestAnimationFrame(draw);
}
start().catch(report);

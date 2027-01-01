import { defaultFit, loadEngine, points, volumes } from "./engine.js";
import { attachPad } from "./hands.js";
import { study, styles } from "./pattern.js";
import { Take } from "./take.js";
import { Viewer, drawPlot, gapStats } from "./view.js";
import { attachStudio } from "./studio.js";
import { attachFilm } from "./film.js";

const byId = (id) => document.getElementById(id);
const defaults = {
  ...defaultFit,
  motion: 10,
  speed: 1,
  mode: matchMedia("(max-width: 640px)").matches ? "solid" : "split",
  markers: false,
  trails: false,
  graph: "gap",
  frame: "beauty",
  tab: "motion",
  outfit: "dress",
  fabric: "#95afcd",
  arms: 24,
  lightDirection: -36,
  elevation: 42,
  follow: true,
  pressure: 24,
  sensitivity: 1,
  lean: 0,
  turn: 0,
  tilt: 0,
  tool: "touch",
  weightless: false,
  slack: 1,
  point: 14,
  axis: 1,
};
const state = { ...defaults };
const history = [];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let engine, viewer, studio, film, validation, validationLoad;
async function openValidation() {
  if (validation) {
    validation.show();
    return;
  }
  byId("replayLoad").hidden = false;
  byId("retryReplay").hidden = true;
  byId("replayLoad").textContent = "Loading the reference trajectories…";
  try {
    validationLoad ??= import("./validation.js").then((mod) => mod.attachValidation(engine));
    validation = await validationLoad;
    byId("replayLoad").hidden = true;
    if (!byId("validation").hidden) validation.show();
  } catch (err) {
    validationLoad = null;
    byId("replayLoad").textContent = "Couldn’t load the replay. Check your connection and retry.";
    byId("retryReplay").hidden = false;
    console.error(err);
  }
}
let playing = !reduced.matches;
let stepIndex = 0,
  elapsed = 0,
  playbackTime = 0,
  debt = 0,
  previousTime = 0;
let previousView, releasePad, take;
const groups = ["motion", "speed", "mode", "condition", "outfit", "tab", "tool", "fabric"];
const sliders = [
  "volume",
  "softness",
  "damping",
  "arms",
  "lightDirection",
  "elevation",
  "lean",
  "turn",
  "tilt",
  "pressure",
  "sensitivity",
  "slack",
];
const toggles = ["markers", "trails", "follow"];
const angles = ["lean", "turn", "tilt", "arms", "lightDirection", "elevation"];
const poses = [
  [0, 0, 0],
  [42, 0, 0],
  [0, 0, 90],
  [-90, 0, 0],
  [90, 0, 0],
  [0, 0, 0],
];
const exercise = (motion) => [0, 7, 8, 9].includes(motion);
function setOutfit(outfit) {
  state.outfit = outfit;
  state.slack = outfit === "dress" ? 1 : outfit === "top" ? 0.45 : 0.08;
  state.graph = study(outfit) || exercise(state.motion) ? "motion" : "gap";
}
const query = new URLSearchParams(location.search);
if (location.hash === "#lab" || !location.hash) {
  const motion = [
    "run",
    "bounce",
    "dance",
    "rest",
    "lean",
    "turn",
    "wipe",
    "walk",
    "jump",
    "pushup",
    "satin",
  ].indexOf(query.get("motion"));
  if (motion >= 0) state.motion = motion;
  const volume = Number(query.get("volume"));
  if (volumes.includes(volume)) state.volume = volume;
  if (exercise(motion)) {
    state.frame = "full";
    setOutfit("sports");
  }
  const support = query.get("support");
  if (["none", "bra", "sports", "bikini"].includes(support)) state.condition = support;
  const outfit = query.get("outfit");
  if (!(exercise(motion) && outfit === "dress") && (styles.includes(outfit) || study(outfit)))
    setOutfit(outfit);
  const frame = query.get("frame");
  if (
    ["beauty", "portrait", "close", "full"].includes(frame) ||
    (frame === "table" && [6, 10].includes(state.motion))
  )
    state.frame = frame;
  const mode = query.get("view");
  if (["solid", "mesh", "split", "points"].includes(mode)) state.mode = mode;
}
function showGraph() {
  const gaps = state.graph === "gap";
  byId("gapHelp").hidden = !gaps;
  byId("legendL").textContent = gaps ? "Centre" : "Left";
  byId("legendR").textContent = gaps ? "Sides" : "Right";
  byId("point").hidden = byId("axis").hidden = gaps;
  byId("chart").setAttribute(
    "aria-label",
    gaps
      ? "Median simulated neckline gaps at 15 centre and 60 side points, mm"
      : "Last three seconds of left and right point displacement in mm",
  );
}

function report(error) {
  const message = byId("problem");
  message.textContent = error.message || String(error);
  message.hidden = false;
  byId("loader").hidden = true;
  console.error(error);
}

function updateButtons() {
  for (const name of groups) {
    for (const button of document.querySelectorAll("[data-" + name + "]")) {
      const value = button.dataset[name];
      button.setAttribute(
        "aria-pressed",
        String(typeof state[name] === "number" ? Number(value) === state[name] : value === state[name]),
      );
    }
  }
  for (const name of sliders) {
    const input = byId(name);
    input.value = name === "volume" ? volumes.indexOf(state[name]) : state[name];
    const value = state[name];
    const text =
      name === "volume"
        ? value + " mL"
        : name === "pressure"
          ? value + " mm"
          : angles.includes(name)
            ? value + "°"
            : name === "slack"
              ? Math.round(value * 100) + "%"
              : value.toFixed(2) + (name === "sensitivity" ? "×" : "");
    byId(name + "Out").value = text;
    input.setAttribute("aria-valuetext", text);
    input.style.setProperty(
      "--progress",
      (100 * (Number(input.value) - Number(input.min))) / (Number(input.max) - Number(input.min)) + "%",
    );
  }
  for (const name of toggles) byId(name).checked = state[name];
  for (const name of ["point", "axis"]) byId(name).value = state[name];
  const table = [6, 10].includes(state.motion) && state.follow;
  byId("satinTime").disabled = state.motion !== 10;
  byId("stage").classList.toggle(
    "satin-camera",
    state.motion === 10 && state.frame === "beauty" && state.follow && state.mode !== "points",
  );
  if (state.motion !== 10) showTime(0);
  byId("frame").querySelector('[value="table"]').disabled = !table;
  if (!table && state.frame === "table") state.frame = "portrait";
  for (const name of ["frame", "outfit", "graph"]) byId(name).value = state[name];
  for (const node of document.querySelectorAll(".control-panel"))
    node.hidden = node.id !== state.tab + "Panel";
  for (const b of document.querySelectorAll("[data-pose]")) {
    const i = Number(b.dataset.pose);
    b.setAttribute(
      "aria-pressed",
      String(
        state.motion === 3 &&
          state.weightless === (i === 5) &&
          poses[i].every((x, k) => x === state[angles[k]]),
      ),
    );
  }
  const form = Boolean(study(state.outfit));
  byId("formInfo").hidden = !form;
  byId("formInfo").textContent =
    state.outfit === "form"
      ? "Bare clay study. Choose an outfit to record a video guide."
      : "Garment removed. Tape adds no support.";
  byId("slack").disabled = byId("graph").disabled = form;
  byId("captureTake").disabled =
    !take &&
    (state.outfit === "form" || viewer.mode === "points" || state.mode === "points" || !viewer.athlete);
  // A skirt cannot follow a running stride with this waist-length fit.
  // Keep exercise poses in the fitted options that move with the legs.
  const training = exercise(state.motion) && state.follow;
  byId("outfit").querySelector('[value="dress"]').disabled = training;
  showGraph();
  byId("markers").disabled = state.mode === "points";
  byId("play")
    .querySelector("use")
    .setAttribute("href", playing ? "#i-pause" : "#i-play");
  byId("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  byId("liveText").textContent = playing ? "Live" : "Paused";
  byId("light").classList.toggle("paused", !playing);
  byId("frames").textContent = Number((1 / engine.wasm.interval(state.motion)).toFixed(1)) + " Hz input";
}

function advance(dt, hold = false) {
  if (hold) engine.hold(dt, state.follow ? viewer.paths.at(state.motion, stepIndex).path : undefined);
  else {
    engine.advance(state.motion, stepIndex++);
    playbackTime += dt;
  }
  elapsed += dt;
  history.push({ t: elapsed, gap: gapStats(engine.gaps), xyz: engine.moved.map((v) => v.slice()) });
  while (history.length && history[0].t < elapsed - 3) history.shift();
}

function restart(warmup = false, index = 0) {
  previousView = null;
  viewer.cancelHands();
  releasePad?.();
  engine.wasm.reset();
  stepIndex = 0;
  elapsed = 0;
  debt = 0;
  history.length = 0;
  const dt = engine.wasm.interval(state.motion);
  // Fill the graph with real pre-roll samples. Display time starts at zero.
  const n = engine.wasm.clip_len(state.motion);
  const pre = warmup ? Math.ceil(3.6 / dt / n) * n + 1 : 1;
  elapsed = -pre * dt;
  // Only the last three seconds are plotted. Advance older warmup samples
  // without copying two displacement buffers per step.
  const skip = Math.max(0, pre + index - Math.ceil(3 / dt) - 1);
  for (; stepIndex < skip; stepIndex++) engine.advance(state.motion, stepIndex);
  elapsed += skip * dt;
  for (let i = skip; i < pre + index; i++) advance(dt);
  playbackTime = elapsed = index * dt;
  previousTime = performance.now();
}

function showTime(frame) {
  const slider = byId("satinTime");
  slider.value = frame;
  const stamp = (frame / 24).toFixed(1);
  slider.setAttribute("aria-valuetext", stamp + " seconds");
  slider.style.setProperty("--progress", (100 * frame) / 383 + "%");
  byId("satinClock").value = slider.disabled ? "16 s" : stamp + " / 16 s";
}

function configure(preserve = false) {
  const i = preserve ? Math.max(0, stepIndex - 1) % engine.wasm.clip_len(state.motion) : 0;
  engine.configure(state);
  viewer.setModel(state.volume);
  restart(true, i);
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
    const active = playing || engine.wasm.interacting();
    if (active) {
      const dt = engine.wasm.interval(playing ? state.motion : 3);
      debt += Math.min(0.25, Math.max(0, (time - previousTime) / 1000)) * state.speed;
      while (debt >= dt) {
        advance(dt, !playing);
        debt -= dt;
      }
    }
    previousTime = time;
    // Avoid rebuilding mesh normals and redrawing a stationary chart on every
    // refresh while paused. Camera, selection and resize changes still draw.
    const signature =
      active || take
        ? null
        : [
            JSON.stringify(state),
            viewer.yaw,
            viewer.pitch,
            viewer.zoom,
            viewer.panX,
            viewer.panY,
            viewer.revision,
            elapsed,
            innerWidth,
            innerHeight,
            devicePixelRatio,
          ].join("/");
    if (!active && !take && signature === previousView) {
      requestAnimationFrame(draw);
      return;
    }
    previousView = signature;
    viewer.draw(state, history, stepIndex);
    if (state.motion === 10) showTime(Math.floor(((stepIndex - 1) % 1920) / 5));
    if (take && viewer.athlete) {
      const remaining = take.capture(time, state, viewer);
      byId("recordTimer").textContent = "● REC  " + remaining.toFixed(1) + " s";
      if (remaining <= 0) {
        const finished = take;
        stopTake();
        studio.setTake(finished);
        location.hash = "studio";
      }
    }
    drawPlot(byId("chart"), history, state.point, state.axis, state.graph === "gap");
    const t = Math.floor(playbackTime * 100 + 1e-6);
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
  const rows = ["t," + names.join(",") + ",neckline_centre_mm,neckline_sides_mm"];
  for (const row of history) {
    const values = row.xyz.flatMap((side) => Array.from(side, (x) => (x * 1000).toFixed(6)));
    rows.push(
      (row.t - history[0].t).toFixed(9) +
        "," +
        values.concat(row.gap.map((v) => v.toFixed(6))).join(","),
    );
  }
  const url = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "naturust-" + state.volume + "-" + state.condition + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function stopTake() {
  take = null;
  byId("recordTimer").hidden = true;
  if (viewer) updateButtons();
  delete byId("captureTake").dataset.busy;
  byId("captureTake").querySelector("span").textContent = "Record 5 s for MiniMax";
}
function setMotion(motion) {
  state.motion = motion;
  state.follow = true;
  state.lean = state.turn = state.tilt = 0;
  state.weightless = false;
  engine.pose(state);
  if (motion === 10) {
    state.frame = "beauty";
    setOutfit("dress");
    engine.setDrape(state.slack);
  } else if (exercise(motion)) {
    state.frame = "full";
    state.graph = "motion";
  } else if (state.frame === "full") state.frame = "portrait";
  viewer.home();
  if (fitForExercise()) return;
  // Rest leaves the current displacement in place so it can decay.
  if (motion === 3) stepIndex = 0;
  else restart(true);
}

function fitForExercise() {
  if (!state.follow || !exercise(state.motion) || state.outfit !== "dress") return false;
  setOutfit("sports");
  configure();
  return true;
}

function expandViewer(expand) {
  const parent = byId("stage").closest(".viewer");
  parent.classList.toggle("expanded", expand);
  document.body.classList.toggle("expanded", expand);
  for (const other of document.querySelectorAll("header,.lab .settings,.lab .chart,footer"))
    other.inert = expand;
  const button = byId("expand");
  button.setAttribute("aria-pressed", String(expand));
  button.title = expand ? "Restore viewer" : "Expand viewer";
  button.setAttribute("aria-label", button.title);
  button.querySelector("use").setAttribute("href", expand ? "#i-collapse" : "#i-expand");
  const scrub = byId("satinTime").parentElement;
  if (expand && state.motion === 10) parent.querySelector(".transport").before(scrub);
  else byId("motionPanel").prepend(scrub);
  previousView = null;
  viewer.cancelHands();
  if (expand) byId("scene").focus({ preventScroll: true });
  else button.focus({ preventScroll: true });
}

function bindLab() {
  byId("expand").onclick = () => expandViewer(!document.body.classList.contains("expanded"));
  const scrub = byId("satinTime");
  let seek;
  scrub.oninput = () => {
    const frame = Number(scrub.value);
    playing = false;
    cancelAnimationFrame(seek);
    seek = requestAnimationFrame(() => {
      if (state.motion !== 10) return;
      restart(true, frame * 5);
      updateButtons();
    });
  };
  releasePad = attachPad(engine.wasm, byId("shakePad"), state);
  for (const [id, index] of [
    ["shake", 0],
    ["squeeze", 1],
  ])
    byId(id).onclick = () => engine.wasm.impulse(index);
  byId("zoomIn").onclick = () => (viewer.zoom *= 1.18);
  byId("zoomOut").onclick = () => (viewer.zoom /= 1.18);
  byId("captureTake").onclick = async () => {
    if (take) {
      stopTake();
      return;
    }
    if (!viewer.athlete) return;
    if (byId("lab").hidden || take) return;
    take = new Take(performance.now(), state);
    byId("recordTimer").hidden = false;
    byId("captureTake").dataset.busy = "true";
    byId("captureTake").querySelector("span").textContent = "Cancel recording";
    byId("stage").scrollIntoView({ block: "nearest" });
  };
  for (const key of ["frame", "graph", "outfit"])
    byId(key).onchange = (e) => {
      if (key === "outfit") {
        if (take && e.target.value === "form") stopTake();
        if (study(e.target.value) && ["points", "mesh"].includes(state.mode)) state.mode = "solid";
        setOutfit(e.target.value);
        configure(true);
      } else {
        state[key] = e.target.value;
        if (key === "frame") viewer.home();
      }
      updateButtons();
    };
  for (const b of document.querySelectorAll("[data-pose]"))
    b.onclick = () => {
      const i = Number(b.dataset.pose);
      if (state.motion !== 3) setMotion(3);
      [state.lean, state.turn, state.tilt] = poses[i];
      state.weightless = i === 5;
      if (i > 1 && i < 5) state.frame = "close";
      engine.pose(state);
      updateButtons();
    };
  for (const name of groups) {
    for (const button of document.querySelectorAll("[data-" + name + "]")) {
      button.onclick = () => {
        const value = button.dataset[name];
        const next = typeof state[name] === "number" ? Number(value) : value;
        if (state[name] === next && !(name === "motion" && next === 10 && state.outfit !== "dress"))
          return;
        state[name] = next;
        if (name === "tool" || name === "mode") viewer.cancelHands();
        if (take && state.mode === "points") stopTake();
        if (name === "condition") {
          if (next !== "none" && !study(state.outfit)) setOutfit(next);
          configure(true);
        }
        if (name === "motion") {
          setMotion(next);
          if (!playing && !reduced.matches) playing = true;
        }
        updateButtons();
      };
    }
  }
  for (const name of sliders) {
    byId(name).oninput = (e) => {
      const v = Number(e.target.value);
      state[name] = name === "volume" ? volumes[v] : v;
      if (name === "volume") configure(true);
      else if (name === "slack") engine.setDrape(v);
      else if (name === "damping" || name === "softness") engine.tune(state);
      else if (["lean", "tilt"].includes(name)) engine.pose(state);
      updateButtons();
    };
  }
  for (const name of toggles)
    byId(name).onchange = (e) => {
      state[name] = e.target.checked;
      if (name === "markers" && state.markers) state.graph = "motion";
      if (name === "follow") fitForExercise();
      updateButtons();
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
  byId("restart").onclick = () => restart(state.motion === 10);
  byId("fit").onclick = () => viewer.home();
  byId("csv").onclick = exportCsv;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("expanded")) expandViewer(false);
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
    if (document.hidden) {
      releasePad();
      stopTake();
    }
    previousTime = performance.now();
  });
}

function route() {
  if (document.body.classList.contains("expanded")) expandViewer(false);
  previousView = null;
  const pages = {
    lab: "Motion Lab",
    film: "Live Film",
    studio: "Video Studio",
    validation: "Validation",
  };
  const id = Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : "lab";
  for (const name of Object.keys(pages)) {
    byId(name).hidden = id !== name;
    if (id === name) byId(name + "Tab").setAttribute("aria-current", "page");
    else byId(name + "Tab").removeAttribute("aria-current");
  }
  document.title = "NatuRust · " + pages[id];
  previousTime = performance.now();
  if (id === "lab" && viewer.renderer && state.mode !== "points") viewer.loadFigure();
  if (id !== "lab") {
    viewer.cancelHands();
    releasePad();
    stopTake();
  }
  if (id === "studio") studio.show(state);
  else studio.hide();
  if (id === "validation") openValidation();
  else validation?.hide();
  if (id === "film") film.show();
  else film.hide();
  window.scrollTo(0, 0);
}

async function start() {
  byId("retryReplay").onclick = openValidation;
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
      setMotion(motion);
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
  byId("tryLabMotion").onclick = () => film.usePreset();
  byId("tryStudioMotion").onclick = () => film.usePreset(studio.sample());
  if (
    viewer.mode === "points" ||
    state.mode === "points" ||
    location.hash === "#film" ||
    location.hash === "#validation" ||
    location.hash === "#studio"
  )
    byId("loader").hidden = true;
  viewer.onReady = updateButtons;
  window.addEventListener("hashchange", route);
  route();
  requestAnimationFrame(draw);
}
start().catch(report);

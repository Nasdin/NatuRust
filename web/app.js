import { loadEngine, points, animationVolumes } from "./engine.js";
import { attachPad, zoomAt } from "./hands.js";
import { study } from "./pattern.js";
import { dress, exercise, initialShot, labSettings } from "./lab-settings.js";
import { Take } from "./take.js";
import { Viewer, drawPlot } from "./view.js";
import { Timeline, appendSample } from "./timeline.js";
import { attachStudio } from "./studio.js";
import { attachFilm } from "./film.js";

const byId = (id) => document.getElementById(id);
const compact = matchMedia("(max-width: 640px)");
const state = labSettings(location, compact.matches);
const history = [];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let engine, timeline, viewer, studio, film, validation, validationLoad;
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
const groups = ["motion", "speed", "mode", "condition", "outfit", "tab", "tool", "fabric", "metric"];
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
const toggles = ["markers", "trails", "follow", "nedo", "motionMap"];
const angles = ["lean", "turn", "tilt", "arms", "lightDirection", "elevation"];
const poses = [
  [0, 0, 0],
  [42, 0, 0],
  [0, 0, 90],
  [-90, 0, 0],
  [90, 0, 0],
  [0, 0, 0],
];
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
    input.value = name === "volume" ? animationVolumes.indexOf(state[name]) : state[name];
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
  byId("motionMap").disabled = state.mode === "points" || viewer?.mode === "points";
  const mapOn = state.motionMap && !byId("motionMap").disabled;
  byId("mapMetric").hidden = !mapOn;
  byId("mapHelp").textContent = !mapOn
    ? "Pause and switch NeDO off to compare the same frame. Turn on Motion map to inspect the skin."
    : state.metric === "area"
      ? "Blue shows compression and orange shows stretch. The scale compares local surface area with the fitted pose."
      : "Travel shows how far each point moves from the fitted pose before the skeleton rotates.";
  for (const name of ["point", "axis"]) byId(name).value = state[name];
  const table = [6, 10].includes(state.motion) && state.follow;
  const slider = byId("motionTime");
  const label = document.querySelector(`[data-motion="${state.motion}"]`).textContent.trim();
  byId("motionLabel").textContent = label;
  slider.setAttribute("aria-label", label + " motion frame");
  slider.disabled = engine.wasm.clip_len(state.motion) < 2;
  slider.max = Math.max(1, Math.ceil(engine.wasm.clip_len(state.motion) / frameStride()) - 1);
  showTime();
  byId("stage").dataset.surface = state.mode;
  byId("stage").classList.toggle(
    "satin-camera",
    state.motion === 10 && state.frame === "beauty" && state.follow && state.mode !== "points",
  );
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
  appendSample(engine, history, elapsed);
}

function restart(index = 0) {
  previousView = null;
  viewer.cancelHands();
  releasePad?.();
  debt = 0;
  const frame = timeline.seek(state, index, history);
  stepIndex = frame.step;
  playbackTime = elapsed = frame.time;
  previousTime = performance.now();
}

// The 24 fps Satin study has five solver steps per authored frame.
// The other clips expose their native samples, including the short run.
function frameStride() {
  return state.motion === 10 ? 5 : 1;
}
function showTime() {
  const slider = byId("motionTime");
  const n = engine.wasm.clip_len(state.motion);
  const dt = engine.wasm.interval(state.motion);
  const frame = Math.floor((Math.max(0, stepIndex - 1) % n) / frameStride());
  slider.value = frame;
  const stamp = (frame * frameStride() * dt).toFixed(2);
  const duration = Number((n * dt).toFixed(2));
  slider.setAttribute("aria-valuetext", slider.disabled ? "Held pose" : stamp + " seconds");
  slider.style.setProperty("--progress", (100 * frame) / Number(slider.max) + "%");
  byId("motionClock").value = slider.disabled ? "Held pose" : stamp + " / " + duration + " s";
}

function configure(preserve = false) {
  const i = preserve ? Math.max(0, stepIndex - 1) % engine.wasm.clip_len(state.motion) : 0;
  engine.configure(state);
  viewer.setModel(state.volume);
  restart(i);
}

function togglePlay() {
  playing = !playing;
  previousTime = performance.now();
  updateButtons();
}

function draw(time) {
  if (byId("lab").hidden || document.hidden || (byId("guide").open && !take)) {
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
    viewer.draw(state, history, stepIndex, playbackTime);
    showTime();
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
    const t = Math.round(playbackTime * 100);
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
  const face = state.frame === "face";
  state.motion = motion;
  state.follow = true;
  engine.armPose(state);
  state.lean = state.turn = state.tilt = 0;
  state.weightless = false;
  engine.pose(state);
  if (motion === 10) {
    state.frame = "beauty";
    dress(state, "dress");
    engine.setDrape(state.slack);
  } else if (exercise(motion)) {
    state.frame = "full";
    state.graph = "motion";
  } else if (state.frame === "full") state.frame = "portrait";
  if (face) state.frame = "face";
  viewer.home();
  // Rest leaves the current displacement in place so it can decay.
  if (motion === 3) {
    stepIndex = 0;
    advance(engine.wasm.interval(motion));
    playbackTime = 0;
  } else restart();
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
  previousView = null;
  viewer.cancelHands();
  if (expand) byId("scene").focus({ preventScroll: true });
  else button.focus({ preventScroll: true });
}

function bindLab() {
  byId("expand").onclick = () => expandViewer(!document.body.classList.contains("expanded"));
  const scrub = byId("motionTime");
  let seek;
  scrub.oninput = () => {
    const frame = Number(scrub.value);
    const motion = state.motion;
    playing = false;
    cancelAnimationFrame(seek);
    seek = requestAnimationFrame(() => {
      if (state.motion !== motion || scrub.disabled) return;
      restart(frame * frameStride());
      updateButtons();
    });
  };
  releasePad = attachPad(engine.wasm, byId("shakePad"), state);
  for (const [id, index] of [
    ["shake", 0],
    ["squeeze", 1],
  ])
    byId(id).onclick = () => engine.wasm.impulse(index);
  byId("zoomIn").onclick = () => zoomAt(viewer, 1.18);
  byId("zoomOut").onclick = () => zoomAt(viewer, 1 / 1.18);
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
        dress(state, e.target.value);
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
      if (i > 1 && i < 5 && state.frame !== "face") state.frame = "close";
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
          if (next !== "none" && !study(state.outfit)) dress(state, next);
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
      state[name] = name === "volume" ? animationVolumes[v] : v;
      if (name === "volume") configure(true);
      else if (name === "arms") engine.armPose(state);
      else if (name === "slack") engine.setDrape(v);
      else if (name === "damping" || name === "softness") engine.tune(state);
      else if (["lean", "tilt"].includes(name)) engine.pose(state);
      updateButtons();
    };
  }
  for (const name of toggles)
    byId(name).onchange = (e) => {
      state[name] = e.target.checked;
      if (name === "follow") engine.armPose(state);
      if (name === "markers" && state.markers) state.graph = "motion";
      updateButtons();
    };
  for (const name of ["point", "axis"])
    byId(name).onchange = (e) => {
      state[name] = Number(e.target.value);
    };
  byId("defaults").onclick = () => {
    Object.assign(state, labSettings({}, compact.matches));
    if (viewer.mode === "points") state.mode = "points";
    viewer.home();
    configure();
    updateButtons();
  };
  byId("play").onclick = togglePlay;
  byId("restart").onclick = () => restart();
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
  document.title = "NatuRust – NeDO · " + pages[id];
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
  const guide = byId("guide");
  const walkthrough = byId("walkthrough");
  byId("help").onclick = () => {
    // Keep the walkthrough out of the initial simulation download.
    if (!walkthrough.src) {
      walkthrough.poster = walkthrough.dataset.posterSrc;
      walkthrough.src = byId("downloadGuide").href;
    }
    guide.showModal();
    guide.scrollTop = 0;
  };
  byId("closeGuide").onclick = () => guide.close();
  guide.onclose = () => walkthrough.pause();
  for (const [index, label] of points.entries()) byId("point").add(new Option(label, index));
  engine = await loadEngine("./naturust.wasm");
  timeline = new Timeline(engine);
  viewer = new Viewer(engine, (index) => {
    state.point = index;
    byId("point").value = index;
  });
  const shot = initialShot(location, document.querySelectorAll("[data-fabric]"));
  viewer.yaw = shot.yaw;
  if (shot.fabric) state.fabric = shot.fabric;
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

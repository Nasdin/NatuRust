import { bindGuide } from "./guide-player.js";
import { loadEngine, points, animationVolumes } from "./engine.js";
import { attachPad, zoomAt } from "./hands.js";
import { study } from "./pattern.js";
import { dress, initialShot, labSettings, selectMotion } from "./lab-settings.js";
import { tableMotion } from "./path.js";
import { lightingAt, lightingDefaults } from "./lighting.js";
import { Take } from "./take.js";
import { Viewer, drawPlot } from "./view.js";
import { Timeline, appendSample } from "./timeline.js";
import { attachStudio } from "./studio.js";
import { attachFilm } from "./film.js";
import { bindPhotos } from "./photos.js";
import { bindGlass } from "./glass-controls.js";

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
if (reduced.matches) {
  state.sweep = false;
  if (state.glass?.loop) state.glass = { ...state.glass, loop: false };
}
let lightTime = 0;
let stepIndex = 0,
  elapsed = 0,
  playbackTime = 0,
  debt = 0,
  previousTime = 0;
let previousView, releasePad, take, photos;
const photoStill = () => viewer.photo && (state.tab === "align" || state.mode === "original");
const groups = [
  "motion",
  "speed",
  "mode",
  "condition",
  "outfit",
  "tab",
  "tool",
  "fabric",
  "metric",
  "lightRig",
];
const buttons = (name) =>
  document.querySelectorAll(name === "lightRig" ? "[data-light-rig]" : "[data-" + name + "]");
const sliders = [
  "volume",
  "softness",
  "damping",
  "arms",
  "lightDirection",
  "elevation",
  "scatter",
  "detail",
  "exposure",
  "lean",
  "turn",
  "tilt",
  "pressure",
  "sensitivity",
  "slack",
];
const toggles = ["markers", "trails", "follow", "nedo", "feedback", "motionMap", "lens", "sweep"];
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
  const gaps = state.graph === "gap",
    force = state.graph === "force";
  byId("graphUnit").textContent = force ? "N" : "mm";
  byId("gapHelp").hidden = !gaps;
  byId("legendL").textContent = gaps ? "Centre" : "Left";
  byId("legendR").textContent = gaps ? "Sides" : "Right";
  byId("point").hidden = byId("axis").hidden = gaps || force;
  byId("chart").setAttribute(
    "aria-label",
    gaps
      ? "Median simulated neckline gaps at 15 centre and 60 side points, mm"
      : force
        ? "Simulated cloth reaction on the left and right sides, in newtons"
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

function usesLighting() {
  return (
    !viewer.photo &&
    viewer.mode !== "points" &&
    (state.mode === "split" || (state.mode === "solid" && !state.motionMap))
  );
}

function sliderLabel(name, value) {
  if (name === "volume") return value + " mL";
  if (name === "pressure") return value + " mm";
  if (angles.includes(name)) return value + "°";
  if (name === "exposure") return (value > 0 ? "+" : "") + value.toFixed(2) + " EV";
  if (["slack", "detail", "scatter"].includes(name)) return Math.round(value * 100) + "%";
  return value.toFixed(2) + (name === "sensitivity" ? "×" : "");
}

function showSlider(name, value) {
  const input = byId(name);
  input.value = name === "volume" ? animationVolumes.indexOf(value) : value;
  const text = sliderLabel(name, value);
  byId(name + "Out").value = text;
  input.setAttribute("aria-valuetext", text);
  input.style.setProperty(
    "--progress",
    (100 * (Number(input.value) - Number(input.min))) / (Number(input.max) - Number(input.min)) + "%",
  );
}

function updateButtons() {
  for (const name of groups) {
    for (const button of buttons(name)) {
      const value = button.dataset[name];
      button.setAttribute(
        "aria-pressed",
        String(typeof state[name] === "number" ? Number(value) === state[name] : value === state[name]),
      );
    }
  }
  for (const name of sliders) {
    const value =
      name === "lightDirection" ? Math.round(lightingAt(state, lightTime).lightDirection) : state[name];
    showSlider(name, value);
  }
  for (const name of toggles) byId(name).checked = state[name];
  byId("motionMap").disabled = state.mode === "points" || viewer?.mode === "points";
  const mapOn = state.motionMap && !byId("motionMap").disabled;
  byId("mapMetric").hidden = !mapOn;
  byId("mapHelp").textContent = !mapOn
    ? study(state.outfit)
      ? "Pause to compare NeDO on and off. Choose a garment to measure cloth force."
      : "Toggle Cloth feedback to compare the same pose. NeDO refines the surface after the force measurement."
    : state.metric === "area"
      ? "Blue shows compression and orange shows stretch. The scale compares local surface area with the fitted pose."
      : "Travel shows how far each point moves from the fitted pose before the skeleton rotates.";
  for (const name of ["point", "axis"]) byId(name).value = state[name];
  const table = tableMotion(state.motion) && state.follow;
  const slider = byId("motionTime");
  const label = document.querySelector(`[data-motion="${state.motion}"]`).textContent.trim();
  byId("motionLabel").textContent = label;
  slider.setAttribute("aria-label", label + " motion frame");
  slider.disabled = engine.wasm.clip_len(state.motion) < 2;
  slider.max = Math.max(1, Math.ceil(engine.wasm.clip_len(state.motion) / frameStride()) - 1);
  showTime();
  byId("stage").dataset.surface = state.mode;
  byId("stage").classList.toggle(
    "closeup-camera",
    !viewer.photo && state.frame === "beauty" && state.mode !== "points",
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
  const pointsOnly = viewer.mode === "points";
  const lit = usesLighting();
  for (const group of document.querySelectorAll("#lightPanel > div")) group.hidden = !lit;
  byId("lightHelp").hidden = lit;
  byId("lightHelp").textContent = pointsOnly
    ? "Lighting requires WebGL 2. The motion points and measurements still work here."
    : state.motionMap && state.mode !== "points"
      ? "Choose Split to light the figure beside the motion map."
      : "Choose Solid or Split above the viewer to adjust the light.";
  byId("formInfo").hidden = !form;
  byId("formInfo").textContent =
    state.outfit === "form" ? "Neutral covers. Support is set separately." : "Tape adds no support.";
  byId("slack").disabled = byId("graph").disabled = form;
  byId("feedbackRow").hidden = form;
  byId("showLoad").textContent = state.graph === "force" ? "Plot motion" : "Plot force";
  byId("iterations").disabled = !state.nedo || pointsOnly || state.mode === "points";
  byId("iterations").value = state.iterations;
  byId("nedo").disabled = pointsOnly || state.mode === "points";
  byId("captureTake").disabled =
    !take && (viewer.mode === "points" || state.mode === "points" || !viewer.athlete);
  showGraph();
  byId("markers").disabled = state.mode === "points";
  photos?.sync();
  viewer.glass?.sync();
  const running = playing && !photoStill();
  byId("play")
    .querySelector("use")
    .setAttribute("href", running ? "#i-pause" : "#i-play");
  byId("play").setAttribute("aria-label", running ? "Pause" : "Play");
  byId("liveText").textContent = viewer.photo?.editing ? "Align" : running ? "Live" : "Paused";
  byId("light").classList.toggle("paused", !running);
  byId("frames").textContent = Number((1 / engine.wasm.interval(state.motion)).toFixed(1)) + " Hz input";
}

function advance(dt, hold = false) {
  if (hold) engine.hold(dt, state.follow ? viewer.paths.at(state.motion, stepIndex).path : undefined);
  else {
    engine.advance(state.motion, stepIndex++);
    playbackTime += dt;
  }
  viewer.glass.step(dt);
  elapsed += dt;
  appendSample(engine, history, elapsed);
}

function restart(index = 0) {
  previousView = null;
  viewer.cancelHands();
  releasePad?.();
  debt = 0;
  const frame = timeline.seek(state, index, history);
  // Checkpoints store the unpressed motion. Restore the prop only after
  // seeking so its reaction never leaks into a subsequent plain replay.
  viewer.glass.restore(!playing);
  if (state.glass && state.mode !== "points") {
    history.pop();
    appendSample(engine, history, frame.time);
  }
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
  if (!viewer.photo) viewer.setModel(state.volume);
  restart(i);
}

function restartAtPhase() {
  restart(Math.max(0, stepIndex - 1) % engine.wasm.clip_len(state.motion));
}

function togglePlay() {
  if (photoStill()) return;
  playing = !playing;
  engine.wasm.glass_pause(!playing);
  previousTime = performance.now();
  updateButtons();
}

function draw(time) {
  if (
    byId("lab").hidden ||
    document.hidden ||
    byId("photoDialog").open ||
    (byId("guide").open && !take && !photos.clips.active)
  ) {
    previousTime = time;
    requestAnimationFrame(draw);
    return;
  }
  try {
    const active = !photoStill() && (playing || engine.wasm.interacting());
    const recording = take || photos.clips.active;
    const delta = Math.min(0.25, Math.max(0, (time - previousTime) / 1000));
    if (active) {
      const dt = engine.wasm.interval(playing ? state.motion : 3);
      debt += delta * state.speed;
      while (debt >= dt) {
        advance(dt, !playing);
        debt -= dt;
      }
    }
    if (state.sweep && usesLighting()) lightTime += delta;
    const frame = lightingAt(state, lightTime);
    if (state.sweep && Math.round(frame.lightDirection) !== byId("lightDirection").valueAsNumber)
      showSlider("lightDirection", Math.round(frame.lightDirection));
    previousTime = time;
    // Avoid rebuilding mesh normals and redrawing a stationary chart on every
    // refresh while paused. Camera, selection and resize changes still draw.
    const signature =
      active || recording
        ? null
        : [
            JSON.stringify(frame),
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
    if (!active && !recording && signature === previousView) {
      requestAnimationFrame(draw);
      return;
    }
    previousView = signature;
    viewer.draw(frame, history, stepIndex, playbackTime);
    if (state.glass?.loop) viewer.glass.readout();
    photos.clips.capture(time);
    showTime();
    if (take && viewer.athlete) {
      const remaining = take.capture(time, frame, viewer);
      byId("recordTimer").textContent = "● REC  " + remaining.toFixed(1) + " s";
      if (remaining <= 0) {
        const finished = take;
        stopTake();
        studio.setTake(finished);
        location.hash = "studio";
      }
    }
    drawPlot(byId("chart"), history, state.point, state.axis, state.graph);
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
  const rows = viewer.photo
    ? ["t," + names.map((n) => "simulated_" + n).join(",")]
    : ["t," + names.join(",") + ",neckline_centre_mm,neckline_sides_mm,cloth_left_N,cloth_right_N"];
  for (const row of history) {
    const values = row.xyz.flatMap((side) => Array.from(side, (x) => (x * 1000).toFixed(6)));
    rows.push(
      (row.t - history[0].t).toFixed(9) +
        "," +
        (viewer.photo
          ? values
          : values.concat([...row.gap, ...row.force].map((v) => v.toFixed(6)))
        ).join(","),
    );
  }
  const url = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download =
    (viewer.photo ? "naturust-simulation-" : "naturust-") +
    state.volume +
    "-" +
    state.condition +
    ".csv";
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
  const previous = state.frame;
  if (viewer.photo) state.motion = motion;
  else selectMotion(state, motion);
  state.follow = true;
  engine.armPose(state);
  state.lean = state.turn = state.tilt = 0;
  state.weightless = false;
  engine.pose(state);
  if (viewer.photo) {
    if (state.mode === "original") state.mode = "solid";
  } else if (previous !== state.frame) viewer.home();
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

function photoDefaults(manual) {
  Object.assign(state, {
    motion: 1,
    mode: compact.matches ? "mesh" : "split",
    tool: "touch",
    glass: null,
    tab: manual ? "align" : "motion",
    frame: "portrait",
    graph: "motion",
    follow: true,
    weightless: false,
    arms: 24,
    lean: 0,
    tilt: 0,
    turn: 0,
    slack: 0.45,
    feedback: false,
    markers: false,
    motionMap: false,
    trails: false,
    sweep: false,
  });
}

function bindLab() {
  let saved;
  const snapshot = () => ({
    state: { ...state },
    playing,
    frame: Math.max(0, stepIndex - 1) % engine.wasm.clip_len(state.motion),
    camera: {
      yaw: viewer.yaw,
      pitch: viewer.pitch,
      zoom: viewer.zoom,
      panX: viewer.panX,
      panY: viewer.panY,
    },
  });
  function resume(previous) {
    Object.assign(state, previous.state);
    playing = previous.playing;
    viewer.home();
    configure();
    if (previous.frame) restart(previous.frame);
    updateButtons();
    Object.assign(viewer, previous.camera);
  }
  photos = bindPhotos(viewer, state, {
    activate(next) {
      viewer.cancelHands();
      const before = snapshot(),
        previous = viewer.photo;
      if (take) stopTake();
      try {
        viewer.photo = next;
        photoDefaults(next.manual);
        playing = !reduced.matches;
        viewer.home();
        configure();
        updateButtons();
        // Exercise the real GPU path before giving up the previous texture.
        next.draw(state);
        saved ??= before;
      } catch (error) {
        viewer.photo = previous;
        resume(before);
        throw error;
      }
    },
    restore() {
      resume(saved);
      saved = null;
    },
    update: updateButtons,
  });
  byId("expand").onclick = () => expandViewer(!document.body.classList.contains("expanded"));
  const scrub = byId("motionTime");
  let seek;
  scrub.oninput = () => {
    const frame = Number(scrub.value);
    const motion = state.motion;
    playing = false;
    engine.wasm.glass_pause(true);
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
    if (viewer.photo || !viewer.athlete) return;
    if (byId("lab").hidden || take) return;
    take = new Take(performance.now(), lightingAt(state, lightTime));
    byId("recordTimer").hidden = false;
    byId("captureTake").dataset.busy = "true";
    byId("captureTake").querySelector("span").textContent = "Cancel recording";
    byId("stage").scrollIntoView({ block: "nearest" });
  };
  for (const key of ["frame", "graph", "outfit"])
    byId(key).onchange = (e) => {
      if (key === "outfit") {
        dress(state, e.target.value);
        engine.setDrape(state.slack);
        engine.setFeedback(state.feedback && !study(state.outfit));
        restartAtPhase();
      } else {
        state[key] = e.target.value;
        if (key === "frame") {
          state.autoFrame = false;
          viewer.glass.frameChanged();
          viewer.home();
        }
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
    for (const button of buttons(name)) {
      button.onclick = () => {
        const value = button.dataset[name];
        const next = typeof state[name] === "number" ? Number(value) : value;
        if (state[name] === next) return;
        const pointsChanged = name === "mode" && (next === "points" || state.mode === "points");
        if (name === "tool" || name === "mode") viewer.cancelHands();
        if (name !== "motion") state[name] = next;
        if (name === "tab" && next === "align" && state.mode === "original") state.mode = "solid";
        if (take && state.mode === "points") stopTake();
        if (pointsChanged && state.glass) {
          restart(Math.max(0, stepIndex - 1) % engine.wasm.clip_len(state.motion));
        }
        // Support selects a fitted response. Keep the cut and drape fixed
        // so the user can compare supports in the same outfit.
        if (name === "condition") configure(true);
        if (name === "motion") {
          if (!playing && !reduced.matches) {
            playing = true;
            engine.wasm.glass_pause(false);
          }
          setMotion(next);
        }
        updateButtons();
      };
    }
  }
  for (const name of sliders) {
    byId(name).oninput = (e) => {
      const v = Number(e.target.value);
      if (name === "lightDirection") state.sweep = false;
      state[name] = name === "volume" ? animationVolumes[v] : v;
      if (name === "volume") configure(true);
      else if (name === "arms") engine.armPose(state);
      else if (name === "slack") engine.setDrape(v);
      else if (name === "damping" || name === "softness") engine.tune(state);
      else if (["lean", "tilt"].includes(name)) engine.pose(state);
      updateButtons();
    };
  }
  // A paused player has no next physics tick. Recompute once on commit
  // so a long warm-up never runs on every pixel of a slider drag.
  byId("slack").onchange = () => {
    if (!playing) restartAtPhase();
  };
  for (const name of toggles)
    byId(name).onchange = (e) => {
      if (name === "sweep") {
        state.lightDirection = Math.round(lightingAt(state, lightTime).lightDirection);
        lightTime = 0;
      }
      state[name] = e.target.checked;
      if (name === "follow") engine.armPose(state);
      if (name === "feedback") {
        engine.setFeedback(state.feedback && !study(state.outfit));
        restartAtPhase();
      }
      if (name === "markers" && state.markers) state.graph = "motion";
      updateButtons();
    };
  for (const name of ["point", "axis", "iterations"])
    byId(name).onchange = (e) => {
      state[name] = Number(e.target.value);
    };
  byId("showLoad").onclick = () => {
    state.graph = state.graph === "force" ? "motion" : "force";
    updateButtons();
    byId("graph").closest(".chart").scrollIntoView({ block: "nearest" });
  };
  byId("restoreLight").onclick = () => {
    Object.assign(state, lightingDefaults);
    updateButtons();
  };
  byId("defaults").onclick = () => {
    viewer.cancelHands();
    viewer.glass.frameChanged();
    Object.assign(state, labSettings({}, compact.matches));
    if (viewer.photo) {
      photos.reset();
      photoDefaults(viewer.photo.manual);
    }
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
      photos.clips.stop();
      stopTake();
    }
    previousTime = performance.now();
  });
}

// History entries whose query strings differ (e.g. photo vs film) can
// restore with popstate alone. Regular hash navigation may fire both.
let routedHash;
function route() {
  if (routedHash === location.hash) return;
  routedHash = location.hash;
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
  if (id === "lab") {
    photos.openLinked();
    if (!viewer.photo && !byId("photoDialog").open && viewer.renderer && state.mode !== "points")
      viewer.loadFigure();
  }
  if (id !== "lab") {
    photos.remove();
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
  bindGuide(byId);
  for (const [index, label] of points.entries()) byId("point").add(new Option(label, index));
  engine = await loadEngine();
  timeline = new Timeline(engine);
  viewer = new Viewer(engine, (index) => {
    state.point = index;
    byId("point").value = index;
  });
  const shot = initialShot(location, document.querySelectorAll("[data-fabric]"));
  viewer.yaw = shot.yaw;
  if (shot.fabric) state.fabric = shot.fabric;
  if (viewer.mode === "points") {
    state.mode = "points";
    state.glass = null;
  }
  viewer.glass = bindGlass(viewer, state, updateButtons, () => {
    if (!playing) togglePlay();
  });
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
  window.addEventListener("popstate", route);
  window.addEventListener("hashchange", route);
  route();
  requestAnimationFrame(draw);
}
start().catch(report);

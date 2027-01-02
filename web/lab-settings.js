import { conditions, defaultFit, animationVolumes } from "./engine.js";
import { study, styles } from "./pattern.js";
import { motionNames } from "./shots.js";
import { lightingDefaults, readLights } from "./lighting.js";
import { tableMotion } from "./path.js";

export const glassDefaults = Object.freeze({ angle: 0, depth: 0, x: 0, y: 0, loop: false });
export const exercise = (motion) => [0, 7, 8, 9].includes(motion);
export const slackFor = (outfit) =>
  study(outfit) ? 0 : outfit === "dress" ? 1 : outfit === "top" ? 0.45 : 0.08;
export const iterationOptions = [1, 3, 5, 15, 30];
const solverDefaults = { nedo: true, iterations: 5, feedback: true };
const garmentNames = {
  dress: "Satin dress",
  top: "Fitted top",
  sports: "Sports bra",
  bra: "Bra",
  bikini: "Bikini",
  tape: "Tape",
  form: "Mannequin",
};

// The studio and the downloaded SHOT.md describe the same first frame.
// A cover preserves the user's feedback preference for the next garment,
// but contributes no fabric force to the shot.
export function guideFit(settings) {
  const { outfit, slack, feedback, nedo, iterations } = { ...solverDefaults, ...settings };
  const labels = [];
  if (Object.hasOwn(garmentNames, outfit)) labels.push(garmentNames[outfit]);
  if (study(outfit)) labels.push("no garment load");
  else if (slack != null)
    labels.push(Math.round(100 * slack) + "% drape", "cloth feedback " + (feedback ? "on" : "off"));
  labels.push(nedo ? "NeDO × " + iterations : "NeDO off");
  return labels;
}

// A clip selects a performance, never a new fit, support or outfit.
// Follow a manual camera choice unless the prop it frames is absent.
export function selectMotion(state, motion) {
  state.motion = motion;
  if (state.frame === "table" && !tableMotion(motion)) state.autoFrame = true;
  if (state.autoFrame && !(state.glass && state.frame === "contact"))
    state.frame = exercise(motion) ? "full" : "beauty";
}
export function dress(state, outfit) {
  state.outfit = outfit;
  state.slack = slackFor(outfit);
  if (study(outfit)) state.graph = "motion";
}

// Apply the framing of a linked shot once. Reset and preset changes can
// still use the usual front view. Only accept colours from the live palette.
export function initialShot({ search, hash }, swatches) {
  const query = new URLSearchParams(!hash || hash === "#lab" ? search : "");
  const orbit = Number(query.get("orbit"));
  const name = query.get("fabric")?.toLowerCase();
  const swatch = Array.from(swatches).find((s) => s.title.toLowerCase() === name);
  return {
    yaw: Math.abs(orbit) <= 180 ? (orbit * Math.PI) / 180 : 0,
    fabric: swatch?.dataset.fabric,
  };
}

// First paint, Reset and incoming links use the same motion options.
// A link to another workspace must not alter the lab's starting pose.
export function labSettings({ search = "", hash = "" } = {}, compact = false) {
  const state = {
    ...defaultFit,
    motion: motionNames.indexOf("satin"),
    speed: 1,
    mode: compact ? "solid" : "split",
    markers: false,
    ...solverDefaults,
    motionMap: false,
    metric: "travel",
    trails: false,
    graph: "gap",
    frame: "beauty",
    autoFrame: true,
    tab: "motion",
    outfit: "dress",
    fabric: "#95afcd",
    arms: 24,
    ...lightingDefaults,
    follow: true,
    pressure: 24,
    sensitivity: 1,
    lean: 0,
    turn: 0,
    tilt: 0,
    tool: "touch",
    glass: null,
    weightless: false,
    slack: 1,
    point: 14,
    axis: 1,
  };

  const query = new URLSearchParams(search);
  if (hash === "#lab" || !hash) {
    Object.assign(state, readLights(query));
    const tab = query.get("tab");
    if (["light", "fit"].includes(tab)) state.tab = tab;
    const motion = motionNames.indexOf(query.get("motion"));
    if (motion >= 0) selectMotion(state, motion);
    const volume = Number(query.get("volume"));
    if (animationVolumes.includes(volume)) state.volume = volume;
    if (exercise(motion)) state.graph = "motion";
    const support = query.get("support");
    if (conditions.includes(support)) state.condition = support;
    const outfit = query.get("outfit");
    if (styles.includes(outfit) || study(outfit)) dress(state, outfit);
    const frame = query.get("frame");
    if (
      ["beauty", "portrait", "face", "close", "full", "contact"].includes(frame) ||
      (frame === "table" && tableMotion(state.motion))
    ) {
      state.frame = frame;
      state.autoFrame = false;
    }
    state.motionMap = ["1", "area"].includes(query.get("map"));
    if (query.get("map") === "area") state.metric = "area";
    state.nedo = query.get("nedo") !== "0";
    state.feedback = query.get("feedback") !== "0";
    const steps = Number(query.get("iterations"));
    if (iterationOptions.includes(steps)) state.iterations = steps;
    if (!study(state.outfit)) {
      const slack = query.get("slack");
      if (slack?.trim() && Number(slack) >= 0 && Number(slack) <= 1)
        state.slack = Math.round(Number(slack) * 100) / 100;
      const graph = query.get("graph");
      if (["motion", "force", "gap"].includes(graph)) state.graph = graph;
    }
    const mode = query.get("view");
    if (["solid", "mesh", "split", "points"].includes(mode)) state.mode = mode;
    const glass = query.get("glass");
    if (state.mode !== "points" && ["1", "press", "loop"].includes(glass)) {
      state.glass = { ...glassDefaults, depth: glass === "press" ? 94 : 0, loop: glass === "loop" };
      if (!frame) state.frame = "contact";
    }
  }

  return state;
}

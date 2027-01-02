import { defaultFrame, glassDefaults } from "./lab-settings.js";

const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
const $ = (id) => document.getElementById(id);

// Persistent sliders and momentary pointer pressure share a single
// actuator. Keep the pointer separate so releasing it restores the slider.
export function bindGlass(view, state, update, play) {
  const engine = view.engine;
  const button = $("glassToggle"),
    tools = $("glassTools"),
    hint = $("glassHint");
  const press = $("glassPress"),
    loop = $("glassLoop");
  const angle = $("glassAngle"),
    depth = $("glassDepth");
  let held;
  let previousFrame =
    state.autoFrame && state.glass && state.frame === "contact" ? defaultFrame(state.motion) : null;

  function display(slider, output, value, unit) {
    const n = Math.round(value);
    const label = n + unit;
    if (output.value === label && slider.valueAsNumber === n) return;
    slider.value = n;
    slider.setAttribute("aria-valuetext", label);
    slider.style.setProperty(
      "--progress",
      (100 * (n - Number(slider.min))) / (Number(slider.max) - Number(slider.min)) + "%",
    );
    output.value = label;
  }

  function readout() {
    if (tools.hidden || !state.glass) return;
    const pose = state.glass.loop ? engine.glass : null;
    if (pose) state.glass.seconds = pose[8];
    display(angle, $("angleReadout"), pose?.[0] ?? state.glass.angle, "°");
    display(depth, $("depthReadout"), pose?.[6] ?? held?.depth ?? state.glass.depth, "%");
  }
  function sync() {
    button.hidden = !!view.photo || !view.athlete || state.mode === "points";
    tools.hidden = button.hidden || !state.glass;
    const on = !tools.hidden;
    button.setAttribute("aria-pressed", on);
    button.title = on ? "Remove glass (G)" : "Add glass (G)";
    button.querySelector("span").textContent = on ? "×" : "+";
    hint.hidden = !on || state.tool !== "touch";
    if (!on) return;
    loop.setAttribute("aria-pressed", state.glass.loop);
    press.textContent = state.glass.depth > 0 && !state.glass.loop ? "Release" : "Press";
    press.title = press.textContent === "Release" ? "Withdraw glass" : "Hold pressure until released";
    readout();
  }
  function apply(value) {
    held = null;
    state.glass = value;
    engine.setGlass(value);
    sync();
  }
  function manual() {
    const config = state.glass;
    if (!config?.loop) return config;
    const pose = engine.glass;
    return { ...glassDefaults, angle: Math.round(pose?.[0] ?? 0), depth: Math.round(pose?.[6] ?? 0) };
  }
  function toggle() {
    if (button.hidden) return;
    view.cancelHands();
    if (!state.glass) {
      state.tool = "touch";
      previousFrame = null;
      if (state.frame === "face" || state.frame === "beauty") {
        previousFrame = state.frame;
        state.frame = "contact";
        view.home();
      }
    } else if (state.frame === "contact" && previousFrame) {
      // A different motion may have been selected while Contact tracked the torso.
      state.frame = state.autoFrame ? defaultFrame(state.motion) : previousFrame;
      view.home();
    }
    apply(state.glass ? null : glassDefaults);
    update();
  }
  button.onclick = toggle;
  $("glassReset").onclick = () => apply(glassDefaults);
  press.onclick = () => apply({ ...manual(), depth: state.glass.depth && !state.glass.loop ? 0 : 94 });
  loop.onclick = () => {
    apply(state.glass.loop ? manual() : { ...glassDefaults, loop: true });
    if (state.glass.loop) play();
  };
  angle.oninput = () => apply({ ...manual(), angle: angle.valueAsNumber });
  depth.oninput = () => apply({ ...manual(), depth: depth.valueAsNumber });

  return {
    toggle,
    sync,
    readout,
    frameChanged() {
      previousFrame = null;
    },
    restore(paused) {
      held = null;
      engine.restoreGlass(state.mode === "points" ? null : state.glass, paused);
    },
    step(dt) {
      if (!held) return;
      held.elapsed += dt;
      if (held.pending && held.elapsed >= 0.12) apply(state.glass);
    },
    nudge(dx, dy) {
      if (!state.glass || tools.hidden) return false;
      const start = manual();
      apply({ ...start, x: clamp(start.x + dx, 150), y: clamp(start.y + dy, 100) });
      return true;
    },
    hit(x, y, rect, checkOcclusion = false) {
      const pane = view.athlete?.pane;
      if (!state.glass || tools.hidden || !pane?.visible) return false;
      const panel = state.mode === "split" ? rect.width / 2 : rect.width;
      const camera = view.lenses.for(view.settings, view.athlete);
      return pane.hit(
        camera,
        (2 * (x % panel)) / panel - 1,
        1 - (2 * y) / rect.height,
        Math.min(25, 8 / view.scale),
        checkOcclusion ? view.athlete : null,
      );
    },
    begin(hand) {
      hand.original = state.glass;
      const start = manual();
      // The loop's instantaneous load isn't a latched manual setting.
      if (hand.original.loop) start.depth = 0;
      state.glass = start;
      hand.start = start;
      hand.depth = Math.max(start.depth, 94);
      hand.elapsed = 0;
      hand.project = view.athlete.pane.projectDrag(view);
      held = hand;
      engine.setGlass({ ...start, depth: hand.depth });
      sync();
    },
    drag(hand, dx, dy) {
      if (held !== hand) return;
      if (Math.hypot(dx, dy) > 5) hand.dragged = true;
      const { x, y, normal } = hand.project(dx, dy);
      const start = hand.start;
      state.glass = { ...start, x: clamp(start.x + x, 150), y: clamp(start.y + y, 100) };
      hand.depth = Math.min(100, Math.max(0, Math.max(start.depth, 94) - normal));
      engine.setGlass({ ...state.glass, depth: hand.depth });
      readout();
    },
    end(hand, released) {
      if (held !== hand) return;
      if (!released) {
        // Pinch, blur or capture loss cancels the whole glass gesture.
        apply(hand.original);
      } else if (!hand.dragged && hand.elapsed < 0.12) {
        // At slow playback a whole tap can fit between solver steps.
        held.pending = true;
      } else apply(state.glass);
    },
  };
}

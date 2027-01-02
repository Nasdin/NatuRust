import { photoInput } from "./photo-input.js";
import { examples } from "./photo-source.js";
import { PhotoView } from "./photo-view.js";

const $ = (id) => document.getElementById(id);
const keys = ["x", "y", "width", "height", "angle", "strength"];
const sliderId = (key) => "photo" + key[0].toUpperCase() + key.slice(1);
const units = (key) => (key === "angle" ? 180 / Math.PI : 100);

function display(fit, strength) {
  for (const key of keys) {
    const id = sliderId(key),
      input = $(id);
    const value = (key === "strength" ? strength : fit[key]) * units(key);
    input.value = value;
    const text = Number(value.toFixed(1)) + (key === "angle" ? "°" : "%");
    $(id + "Out").value = text;
    input.setAttribute("aria-valuetext", text);
    input.style.setProperty("--progress", ((value - input.min) / (input.max - input.min)) * 100 + "%");
  }
}

export function bindPhotos(view, state, { recorder, activate, restore, update }) {
  const lab = $("lab"),
    canvas = view.canvas;
  const sceneLabel = canvas.getAttribute("aria-label");
  const mode = lab.querySelector('[data-mode="solid"]'),
    orbit = lab.querySelector('[data-tool="orbit"]');
  const viewer = canvas.closest(".viewer");
  function reveal() {
    // Wait for the native picker/dialog to finish restoring focus and
    // for the new toolbar to settle before measuring a sticky viewer.
    requestAnimationFrame(() => {
      if (lab.hidden || viewer.classList.contains("expanded")) return;
      const rect = viewer.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) viewer.scrollIntoView({ block: "start" });
    });
  }
  function linkExample(name) {
    const url = new URL(location.href);
    if (name) url.searchParams.set("photo", name);
    else url.searchParams.delete("photo");
    if (url.href !== location.href) window.history.replaceState(null, "", url);
  }
  function showFit() {
    const photo = view.photo;
    const grid = photo.grid;
    display(grid.fit, photo.strength);
    $("photoMaskLabel").hidden = !grid.subject;
    $("photoMask").checked = grid.protect;
    $("photoCoverage").textContent =
      grid.subject && grid.protect
        ? "Place both halves over the subject or turn off background protection."
        : "Move both halves inside the photo.";
    $("photoCoverage").hidden = grid.usable;
    $("applyFit").disabled = !grid.usable;
    for (const button of lab.querySelectorAll('[data-tab]:not([data-tab="align"])'))
      button.disabled = photo.editing && !grid.usable;
  }
  const graphicsLost = () => view.renderer.getContext().isContextLost();
  const portrait = photoInput((source) => {
    if (graphicsLost()) throw new Error("Graphics unavailable");
    const photo = new PhotoView(view, source, showFit);
    const previous = view.photo;
    try {
      activate(photo);
    } catch (error) {
      photo.dispose();
      throw error;
    }
    previous?.dispose();
    recorder.clear();
    lab.dataset.photo = "";
    $("loader").hidden = true;
    $("photoChoose").querySelector("span").textContent = "Replace photo";
    mode.textContent = "Photo";
    orbit.textContent = "Pan";
    $("volumeLabel").textContent = "Simulated size · per side";
    $("restoreFit").textContent = photo.manual ? "Reset box" : "Auto fit";
    $("graph").querySelector('[value="motion"]').textContent = "Simulation";
    $("csv").title = "Download the last 3 seconds of simulated displacement";
    linkExample(source.example);
    showFit();
    reveal();
  }, graphicsLost);
  $("photoSource").hidden = !view.renderer;
  $("photoUnavailable").hidden = !!view.renderer;
  function remove() {
    portrait.close();
    if (!view.photo) return;
    recorder.clear();
    view.photo.dispose();
    view.photo = null;
    delete lab.dataset.photo;
    canvas.setAttribute("aria-label", sceneLabel);
    $("photoChoose").querySelector("span").textContent = "Upload photo";
    mode.textContent = "Solid";
    orbit.textContent = "Orbit";
    $("volumeLabel").textContent = "Breast size · per side";
    $("graph").querySelector('[value="motion"]').textContent = "Displacement";
    $("csv").title = "Download both sides for the last 3 seconds";
    for (const b of lab.querySelectorAll("[data-tab]")) b.disabled = false;
    linkExample(null);
    restore();
  }
  $("photoRemove").onclick = () => {
    remove();
    reveal();
  };
  for (const key of keys) {
    $(sliderId(key)).oninput = (e) => {
      const value = e.target.valueAsNumber / units(key),
        photo = view.photo;
      if (key === "strength") {
        photo.strength = value;
        display(photo.grid.fit, photo.strength);
        view.revision++;
      } else photo.place({ ...photo.grid.fit, [key]: value });
    };
  }
  $("photoFrame").onchange = (e) => {
    view.photo.frame = e.target.value;
    view.home();
    view.revision++;
  };
  $("photoMask").onchange = (e) => {
    const photo = view.photo;
    photo.grid.protect = e.target.checked;
    photo.place(photo.grid.fit);
  };
  $("restoreFit").onclick = () => {
    view.photo.grid.protect = !!view.photo.grid.subject;
    view.photo.place(view.photo.auto);
    view.home();
  };
  $("applyFit").onclick = () => {
    if (!view.photo?.grid.usable) return;
    state.tab = "motion";
    update();
    canvas.focus({ preventScroll: true });
    reveal();
  };
  function reset() {
    const photo = view.photo;
    photo.grid.protect = !!photo.grid.subject;
    photo.strength = 1;
    photo.frame = "portrait";
    photo.place(photo.auto);
  }
  function sync() {
    const photo = view.photo;
    const editing = !!photo && state.tab === "align";
    const still = !!photo && state.mode === "original";
    $("photoFitBar").hidden = !editing;
    lab.toggleAttribute("data-align", editing);
    for (const id of ["shake", "squeeze", "play", "restart", "shakePad"])
      $(id).disabled = editing || still;
    for (const b of lab.querySelectorAll("[data-tool]")) b.disabled = editing || still;
    for (const b of lab.querySelectorAll("[data-mode]"))
      b.disabled = editing || (b.dataset.mode === "original" && recorder.busy);
    if (!photo) return;
    if (photo.editing !== editing) {
      view.home();
      photo.editing = editing;
      showFit();
      if (editing) reveal();
      view.revision++;
    }
    if (editing || still) recorder.stop();
    $("photoFrame").value = editing ? "full" : photo.frame;
    $("photoFrame").disabled = editing;
    $("motionTime").disabled ||= editing || still;
    $("graph").disabled = true;
    canvas.setAttribute(
      "aria-label",
      editing
        ? "Position the mesh. Drag to move, resize at the corners or use arrow keys. Use Apply fit to finish."
        : still
          ? "Original still photo. Choose Photo, Mesh or Split to interact."
          : "Interactive photo. Drag the mesh to press, drag outside to pan, J to shake and K to squeeze.",
    );
  }
  return {
    remove,
    reset,
    sync,
    reveal,
    openLinked() {
      const example = new URLSearchParams(location.search).get("photo");
      if (view.renderer && !view.photo && !lab.hidden && examples.includes(example))
        portrait.open(example);
    },
  };
}

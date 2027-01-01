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

function recordings(view) {
  const record = $("recordPhoto"),
    link = $("downloadPhoto"),
    error = $("recordPhotoError"),
    timer = $("recordTimer");
  let job, write;
  // A new source, a still or an alignment pass would suspend capture.
  // Leave live views, gestures and motions available for the take.
  const locked = [
    $("photoChoose"),
    $("defaults"),
    $("lab").querySelector('[data-mode="original"]'),
    $("lab").querySelector('[data-tab="align"]'),
  ];
  function lock(busy) {
    for (const button of locked) button.disabled = busy;
  }
  function stop() {
    if (!job) return;
    job.abort();
    job = write = null;
    timer.hidden = true;
    delete record.dataset.busy;
    record.querySelector("span").textContent = "Record view · 5 s";
    lock(false);
  }
  function clear() {
    stop();
    if (link.hasAttribute("href")) URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
    link.hidden = error.hidden = true;
    error.textContent = "";
  }
  record.onclick = async () => {
    if (job) return stop();
    if (!view.photo) return;
    clear();
    lock(true);
    const request = (job = new AbortController());
    record.dataset.busy = "";
    record.querySelector("span").textContent = "Cancel recording";
    timer.hidden = false;
    error.hidden = true;
    timer.textContent = "Preparing…";
    const failed = (e) => {
      if (request !== job) return;
      stop();
      error.hidden = false;
      error.textContent = e.message;
    };
    const ready = (blob) => {
      if (request !== job) return;
      clear();
      const ext = blob.type === "video/mp4" ? "mp4" : "webm";
      link.href = URL.createObjectURL(blob);
      link.download = "naturust-photo." + ext;
      link.lastChild.textContent = "Download " + ext.toUpperCase();
      link.hidden = false;
      link.focus({ preventScroll: true });
    };
    try {
      const { localClip } = await import("./photo-clip.js");
      if (request !== job) return;
      const capture = await localClip(view.canvas, request.signal, ready, failed);
      if (request === job) write = capture;
    } catch (e) {
      failed(e);
    }
  };
  return {
    stop,
    clear,
    get busy() {
      return !!job;
    },
    get active() {
      return !!write;
    },
    capture(time) {
      if (!write) return;
      const remaining = write(time);
      timer.textContent = remaining > 0 ? "● REC  " + remaining.toFixed(1) + " s" : "Finishing…";
    },
  };
}

export function bindPhotos(view, state, { activate, restore, update }) {
  const lab = $("lab"),
    canvas = view.canvas;
  const sceneLabel = canvas.getAttribute("aria-label");
  const mode = lab.querySelector('[data-mode="solid"]'),
    orbit = lab.querySelector('[data-tool="orbit"]');
  const clips = recordings(view);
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
    $("photoCoverage").hidden = grid.usable;
    $("applyFit").disabled = !grid.usable;
    for (const button of lab.querySelectorAll('[data-tab]:not([data-tab="align"])'))
      button.disabled = photo.editing && !grid.usable;
  }
  const portrait = photoInput((source) => {
    const photo = new PhotoView(view, source, showFit);
    const previous = view.photo;
    try {
      activate(photo);
    } catch (error) {
      photo.dispose();
      throw error;
    }
    previous?.dispose();
    clips.clear();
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
    if (matchMedia("(max-width:760px)").matches && scrollY > canvas.offsetHeight)
      canvas.closest(".viewer").scrollIntoView({ block: "start" });
  });
  $("photoSource").hidden = !view.renderer;
  function remove() {
    portrait.close();
    if (!view.photo) return;
    clips.clear();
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
  $("photoRemove").onclick = remove;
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
    state.tab = "motion";
    update();
    canvas.focus({ preventScroll: true });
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
    for (const id of ["shake", "squeeze", "play", "restart", "recordPhoto", "shakePad"])
      $(id).disabled = editing || still;
    for (const b of lab.querySelectorAll("[data-tool]")) b.disabled = editing || still;
    for (const b of lab.querySelectorAll("[data-mode]"))
      b.disabled = editing || (b.dataset.mode === "original" && clips.busy);
    if (!photo) return;
    if (photo.editing !== editing) {
      view.home();
      photo.editing = editing;
      showFit();
      view.revision++;
    }
    if (editing || still) clips.stop();
    $("photoFrame").value = editing ? "full" : photo.frame;
    $("photoFrame").disabled = editing;
    $("motionTime").disabled ||= editing || still;
    $("graph").disabled = $("captureTake").disabled = true;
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
    clips,
    remove,
    reset,
    sync,
    openLinked() {
      const example = new URLSearchParams(location.search).get("photo");
      if (view.renderer && !view.photo && !lab.hidden && examples.includes(example))
        portrait.open(example);
    },
  };
}

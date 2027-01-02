import { Take, counterTake, shortFrames, longFrames, takeFps } from "./take.js";

const byId = (id) => document.getElementById(id);
const duration = (frames) => (frames === longFrames ? "9.4 s" : "5 s");

// Photos record the visible canvas. For 3D, freeze the output surface when
// recording starts and replay the measured motion without the lab controls.
export function bindRecorder(view, state) {
  const record = byId("recordClip"),
    label = record.querySelector("span"),
    files = byId("takeFiles"),
    link = byId("downloadClip"),
    bundle = byId("bundleClip"),
    bundleLabel = bundle.querySelector("span"),
    wan = byId("wanClip"),
    wanLabel = wan.querySelector("span"),
    mode = byId("takeMode"),
    fullCycle = mode.querySelector('[value="cycle"]'),
    error = byId("recordError"),
    timer = byId("recordTimer");
  const locked = [
    mode,
    byId("photoChoose"),
    byId("photoExample"),
    byId("photoRemove"),
    byId("defaults"),
    byId("lab").querySelector('[data-mode="original"]'),
    byId("lab").querySelector('[data-tab="align"]'),
  ];
  let job,
    write,
    saved,
    liveMode = "short",
    cycleAvailable = false,
    frameCount = shortFrames,
    segment = 0,
    samplingAvatar = false;
  const selectedFrames = () => (view.photo || mode.value === "short" ? shortFrames : longFrames);
  mode.onchange = () => {
    if (mode.value !== "cycle") liveMode = mode.value;
    sync();
  };
  function sync() {
    if (job) return;
    const mesh = state.mode === "mesh";
    byId("takeOptions").hidden = !!view.photo;
    const cycle = !view.photo && state.motion === 12 && !!state.follow && !state.glass;
    fullCycle.hidden = fullCycle.disabled = !cycle;
    if (cycle !== cycleAvailable || !mode.value) mode.value = cycle ? "cycle" : liveMode;
    cycleAvailable = cycle;
    byId("bundleHelp").hidden = files.hidden || !!view.photo;
    const help = byId("clipHelp");
    if (view.photo) {
      label.textContent = "Record view · 5 s";
      help.textContent = "Records the current view. Choose Photo for a clean clip.";
      return;
    }
    const automatic = mode.value === "cycle";
    label.textContent =
      (automatic ? "Export " : "Record ") +
      (mesh ? "mesh" : "avatar") +
      " · " +
      duration(selectedFrames());
    if (saved) {
      const surface = saved.kind === "mesh" ? "Mesh" : "Solid avatar";
      help.textContent = surface + " · " + saved.frames + " frames · " + takeFps + " fps";
    } else if (automatic) {
      help.textContent = "Starts at frame one at 1×. Choose Live to capture touch and camera moves.";
    } else {
      help.textContent = mesh
        ? "Record the moving mesh for ComfyUI or save a video."
        : "Choose Mesh to record the grid. Save a video or a ComfyUI ZIP.";
    }
  }
  function stop() {
    if (!job) return;
    job.abort();
    job = write = null;
    samplingAvatar = false;
    files.hidden = !saved;
    timer.hidden = true;
    delete record.dataset.busy;
    for (const button of locked) button.disabled = false;
    sync();
  }
  function clear() {
    stop();
    saved?.request.abort();
    if (saved?.url) URL.revokeObjectURL(saved.url);
    if (saved?.wanUrl) URL.revokeObjectURL(saved.wanUrl);
    saved = null;
    if (link.hasAttribute("href")) URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
    files.hidden = bundle.hidden = wan.hidden = error.hidden = true;
    bundle.disabled = wan.disabled = false;
    bundleLabel.textContent = "ComfyUI ZIP";
    wanLabel.textContent = "Wan ZIP";
    error.textContent = "";
    sync();
  }

  bundle.onclick = () => packageClip(false);
  wan.onclick = () => packageClip(true);
  async function packageClip(outline) {
    const clip = saved;
    const button = outline ? wan : bundle;
    const title = outline ? wanLabel : bundleLabel;
    const key = outline ? "wanUrl" : "url";
    if (!clip || button.disabled || button.hidden || files.hidden || job || view.photo) return;
    bundle.disabled = wan.disabled = true;
    title.textContent = "Packing…";
    error.hidden = true;
    try {
      if (!clip[key]) {
        let zip;
        if (outline) {
          const { wanBundle } = await import("./wan-bundle.js");
          zip = await wanBundle(view.engine, clip.blob, clip.motion, clip.request.signal, (percent) => {
            if (saved === clip) title.textContent = "Tracing " + percent + "%";
          });
        } else {
          const { motionBundle } = await import("./motion-bundle.js");
          zip = await motionBundle(clip.blob, clip.kind, clip.motion, clip.request.signal, clip.frames);
        }
        if (saved !== clip || job) return;
        clip[key] = URL.createObjectURL(zip);
      }
      const download = document.createElement("a");
      download.href = clip[key];
      download.download = "naturust-" + clip.kind + (outline ? "-wan.zip" : "-comfyui.zip");
      download.click();
    } catch {
      if (saved !== clip || job) return;
      error.hidden = false;
      error.textContent = outline
        ? "Couldn’t trace this video. Save the original or try the Wan example in the guide."
        : "Couldn’t package the workflow. Download your video or reconnect and try again.";
    } finally {
      if (saved === clip) {
        bundle.disabled = wan.disabled = false;
        title.textContent = outline ? "Wan ZIP" : "ComfyUI ZIP";
      }
    }
  }

  record.onclick = async () => {
    if (job) return stop();
    if (record.disabled || byId("lab").hidden) return;
    clear();
    const photo = !!view.photo;
    const kind = photo ? "photo" : state.mode === "mesh" ? "mesh" : "avatar";
    const motion = state.motion;
    const automatic = !photo && mode.value === "cycle";
    frameCount = selectedFrames();
    const request = (job = new AbortController());
    for (const button of locked) button.disabled = true;
    record.dataset.busy = "";
    label.textContent = automatic ? "Cancel export" : "Cancel recording";
    timer.hidden = false;
    timer.textContent = "Preparing…";
    error.hidden = files.hidden = byId("bundleHelp").hidden = true;
    byId("clipHelp").textContent = automatic
      ? "Rendering one complete cycle at 24 fps."
      : "Keep this tab visible. Move the camera or interact with the model.";
    byId("stage").scrollIntoView({ block: "nearest" });

    const failed = (e) => {
      if (request !== job) return;
      stop();
      error.hidden = false;
      error.textContent = e.message || "Recording failed. Please try again.";
    };
    const ready = (blob) => {
      if (request !== job) return;
      clear();
      saved = { blob, kind, motion, frames: frameCount, request: new AbortController() };
      const ext = blob.type === "video/mp4" ? "mp4" : "webm";
      link.href = URL.createObjectURL(blob);
      link.download = "naturust-" + kind + "." + ext;
      link.querySelector("span").textContent = "Download " + ext.toUpperCase();
      files.hidden = false;
      bundle.hidden = photo;
      wan.hidden = photo || frameCount !== longFrames;
      byId("bundleHint").textContent = wan.hidden
        ? "MiniMax H3 uses the recorded video."
        : "ComfyUI ZIP uses video for H3. Wan ZIP uses outlines.";
      sync();
      link.focus({ preventScroll: true });
      files.scrollIntoView({ block: "nearest" });
    };
    if (photo) {
      try {
        const { localClip } = await import("./photo-clip.js");
        if (request !== job) return;
        const capture = await localClip(view.canvas, request.signal, ready, failed);
        if (request === job) write = capture;
      } catch (e) {
        failed(e);
      }
      return;
    }
    const render = async (take) => {
      label.textContent = "Cancel export";
      const progress = (percent) => {
        if (request === job) timer.textContent = "Rendering " + percent + "%";
      };
      const { renderTake } = await import("./render-take.js");
      return renderTake(view.engine, take, kind === "mesh", progress, request.signal);
    };
    if (automatic) {
      try {
        ready(await render(counterTake(view, state)));
      } catch (e) {
        failed(e);
      }
      return;
    }
    let take;
    write = (time, settings, pose) => {
      take ??= new Take(time, settings, frameCount);
      const remaining = take.capture(time, settings, view, { ...(pose ?? view.pose), segment });
      samplingAvatar = remaining > 0;
      if (remaining <= 0) {
        write = null;
        render(take).then(ready, failed);
      }
      return remaining;
    };
  };

  return {
    stop,
    clear,
    cut() {
      if (write) segment++;
    },
    sync,
    get busy() {
      return !!job;
    },
    get active() {
      return !!write;
    },
    get samplingAvatar() {
      return samplingAvatar;
    },
    get duration() {
      return frameCount / takeFps;
    },
    capture(time, settings, pose) {
      if (!write) return;
      const remaining = write(time, settings, pose);
      timer.textContent = remaining > 0 ? "● REC  " + remaining.toFixed(1) + " s" : "Finishing…";
    },
  };
}

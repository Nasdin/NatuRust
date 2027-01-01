import { asset } from "./assets.js";
import { attachCalibration } from "./calibrate.js";
import { clips, filmOptions, filmUrl } from "./shots.js";
// A reusable Rust instance tracks and renders one film. Its only writable
// shared region is the RGBA upload buffer. Reacquire views after memory grows.
import { conditions, defaultFit, animationVolumes } from "./engine.js";

const $ = (id) => document.getElementById(id);
const format = (x) => x.toFixed(2);

export class FilmEngine {
  constructor(lab, width, height, { u, v, span, fps, satin = false }) {
    this.api = lab.fork().wasm;
    this.satin = satin;
    this.fps = fps;
    this.width = width;
    this.height = height;
    this.count = 0;
    this.size = width * height * 4;
    if (!this.api.film_start(width, height, span, u, v, true)) {
      throw new Error("Use a clip at least 64 px per side, up to 4096 × 2160 pixels.");
    }
    this.input = this.api.film_pixels(false);
    this.output = this.api.film_pixels(true);
  }
  addTrack(csv) {
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    if (head !== "u,v,scale,roll") throw new Error("Invalid motion track.");
    for (const line of lines) {
      const row = line.split(",").map(Number);
      if (row.length !== 4 || !row.every(Number.isFinite) || !this.api.film_pose(...row)) {
        throw new Error("Invalid pose data.");
      }
      this.count++;
    }
  }
  upload(ctx) {
    const { data } = ctx.getImageData(0, 0, this.width, this.height);
    new Uint8Array(this.api.memory.buffer, this.input, this.size).set(data);
  }
  observe(ctx) {
    this.upload(ctx);
    if (!this.api.film_observe()) throw new Error("Could not track this shot.");
    this.count++;
  }
  fit({ volume, condition, softness, damping, speed = 1 }, motion = -1) {
    const args = [this.fps, volume, conditions.indexOf(condition), softness, damping];
    const ok =
      motion === -1 ? this.api.film_fit(...args) : this.api.film_fit_motion(...args, motion, speed);
    if (!ok) {
      throw new Error("The track and model settings could not be fitted.");
    }
  }
  draw(ctx, index, mode) {
    if (mode === "source") return;
    this.upload(ctx);
    const draw = (overlay, left) => {
      if (!this.api.film_render(index, overlay)) throw new Error("Frame outside the motion track.");
      const data = new Uint8ClampedArray(this.api.memory.buffer, this.output, this.size);
      ctx.putImageData(new ImageData(data, this.width, this.height), left, 0);
    };
    draw(mode === "mesh" || mode === "split" ? (this.satin ? 2 : 1) : 0, 0);
    if (mode === "split") draw(0, this.width);
  }
  tip(index, side) {
    return Math.hypot(...[0, 1, 2].map((i) => 1000 * this.api.film_tip(index, side, i)));
  }
  csv() {
    const rows = ["t,L_N3_x_mm,L_N3_y_mm,L_N3_z_mm,R_N3_x_mm,R_N3_y_mm,R_N3_z_mm"];
    for (let i = 0; i < this.count; i++) {
      const xyz = [0, 1].flatMap((side) =>
        [0, 1, 2].map((axis) => this.api.film_tip(i, side, axis) * 1000),
      );
      rows.push([i / this.fps, ...xyz].map((x) => x.toFixed(8)).join(","));
    }
    return new Blob([rows.join("\n") + "\n"], { type: "text/csv" });
  }
}

// Keep the preview lightweight. The codec library loads on export or import.
async function readFrames(blob, signal, visitor) {
  const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await import("mediabunny");
  const source = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await source.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode()))
      throw new Error("This browser cannot decode the clip. Try an H.264 MP4.");
    const sink = new CanvasSink(track, { poolSize: 3 });
    let index = 0;
    for await (const frame of sink.canvases()) {
      signal.throwIfAborted();
      if (index >= 60 * 240) throw new Error("Trim this clip to at most 60 seconds at 240 fps.");
      await visitor(frame.canvas, index++, frame.timestamp);
    }
    return index;
  } finally {
    source.dispose();
  }
}

async function exportMovie(engine, blob, mode, signal, progress) {
  const { Output, BufferTarget, Mp4OutputFormat, CanvasSource, canEncodeVideo } =
    await import("mediabunny");
  const { width, height, fps, count } = engine;
  const outputWidth = mode === "split" ? width * 2 : width;
  const bitrate = mode === "split" ? 6_000_000 : 4_000_000;
  if (!(await canEncodeVideo("avc", { width: outputWidth, height, bitrate })))
    throw new Error("H.264 encoding unavailable. Use a recent Chrome, Edge or Safari.");
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const out = new Output({
    target: new BufferTarget(),
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
  });
  const src = new CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 1 });
  out.addVideoTrack(src, { frameRate: fps });
  try {
    await out.start();
    const frames = await readFrames(blob, signal, async (frame, i) => {
      ctx.drawImage(frame, 0, 0, width, height);
      engine.draw(ctx, i, mode);
      await src.add(i / fps, 1 / fps);
      if (i % 4 === 0) progress(Math.round((100 * i) / count));
    });
    if (frames !== count) throw new Error("Frame count and motion track differ. Load the clip again.");
    signal.throwIfAborted();
    await out.finalize();
    return new Blob([out.target.buffer], { type: "video/mp4" });
  } catch (e) {
    if (out.state === "started") await out.cancel();
    throw e;
  }
}

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const playVideo = (v) => v.play().catch(() => {});
function videoReady(video, src, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => finish(signal.reason);
    const finish = (err) => {
      video.onloadeddata = video.onerror = null;
      signal.removeEventListener("abort", abort);
      if (err) reject(err);
      else resolve();
    };
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
    video.onloadeddata = () => finish();
    video.onerror = () =>
      finish(new Error("Video could not load. Try an H.264 MP4 or reload this page."));
    video.src = src;
    video.load();
  });
}

export function attachFilm(lab, settings, changeSettings) {
  const canvas = $("liveFilm");
  const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
  let video = $("liveSource");
  const play = $("playFilm");
  const scrub = $("scrubFilm");
  const error = $("filmError");
  const message = $("filmMessage");
  const placement = attachCalibration({
    file: $("localClip"),
    x: $("centerX"),
    y: $("centerY"),
    span: $("sceneWidth"),
    pane: $("placement"),
    canvas: $("clipPoster"),
    report: (msg) => {
      error.textContent = msg;
      error.hidden = !msg;
    },
  });
  const prefersStill = matchMedia("(prefers-reduced-motion: reduce)");
  const selector = $("sampleShot");
  const initial = filmOptions(location.search);
  let selected = initial.shot,
    requestedShot;
  const drive = $("filmDrive");
  drive.value = initial.motion;
  for (const [key, clip] of Object.entries(clips)) selector.add(new Option(clip.label, key));
  const imported = new Option("My clip", "local");
  imported.hidden = imported.disabled = true;
  selector.add(imported);
  selector.value = selected;
  selector.onchange = () => load(null, selector.value);
  let shown = false,
    mode = initial.mode,
    callback,
    engine,
    sourceBlob,
    localUrl,
    videoUrl,
    job,
    last = -1;
  const fieldNames = ["Volume", "Softness", "Damping"];
  const controls = Array.from(document.querySelectorAll("#film button, #film input, #film select"));

  function sync() {
    if (shown && engine && location.hash === "#film") {
      const url = filmUrl(location.href, localUrl ? null : selected, +drive.value, mode);
      if (url !== location.href) history.replaceState(history.state, "", url);
    }
    $("driveHint").textContent =
      drive.value === "-1"
        ? "Follow the filmed shoulders or try a Motion Lab preset."
        : "Motion Lab at " + settings.speed + "×. The mesh stays anchored to the film.";
    for (const name of fieldNames) {
      const v = settings[name.toLowerCase()];
      const el = $("film" + name);
      el.value = name === "Volume" ? animationVolumes.indexOf(v) : v;
      const caption = name === "Volume" ? v + " mL" : format(v);
      el.style.setProperty("--progress", (100 * (+el.value - +el.min)) / (+el.max - +el.min) + "%");
      el.setAttribute("aria-valuetext", caption);
      $("film" + name + "Out").textContent = caption;
    }
    document
      .querySelectorAll("[data-support]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.support === settings.condition)));
    document
      .querySelectorAll("[data-film-mode]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filmMode === mode)));
    if (engine) {
      const width = engine.width * (mode === "split" ? 2 : 1);
      if (canvas.width !== width) canvas.width = width;
    }
    $("gridNote").hidden = !engine?.satin || !["mesh", "split"].includes(mode);
    $("exportFilm").textContent =
      mode === "source"
        ? "Download original"
        : mode === "split"
          ? "Export comparison MP4"
          : mode === "mesh"
            ? "Export MP4 with mesh"
            : "Export simulated MP4";
    $("filmOrigin").textContent = localUrl
      ? "Local clip · on device"
      : selected === "bounce"
        ? "3D motion guide"
        : "AI-generated · LTX-Video";
    $("savedFilm").href = asset(clips[selected].result);
    $("savedLabel").textContent = selected === "bounce" ? "Get mesh MP4" : "Get example MP4";
  }

  function paint(t = video.currentTime, force = false) {
    if (!shown || !engine || video.readyState < 2) return;
    const i = Math.min(engine.count - 1, Math.max(0, Math.floor(t * engine.fps + 1e-4)));
    if (!force && last === i) return;
    last = i;
    ctx.drawImage(video, 0, 0, engine.width, engine.height);
    engine.draw(ctx, i, mode);
    scrub.value = i;
    scrub.style.setProperty("--progress", (100 * i) / (engine.count - 1) + "%");
    $("filmClock").textContent =
      (i / engine.fps).toFixed(2) + " / " + (engine.count / engine.fps).toFixed(2) + " s";
    for (const [side, label] of ["Left", "Right"].entries()) {
      $("film" + label).textContent = engine.tip(i, side).toFixed(2);
    }
  }
  function animate() {
    if (!shown || video.paused || callback != null) return;
    const next = (_, metadata) => {
      callback = null;
      if (!shown) return;
      paint(metadata?.mediaTime);
      animate();
    };
    callback = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(next)
      : requestAnimationFrame(next);
  }
  function stop() {
    video.pause();
    if (callback != null) {
      if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback);
      else cancelAnimationFrame(callback);
      callback = null;
    }
  }
  function updatePlay() {
    play.querySelector("use").setAttribute("href", video.paused ? "#i-play" : "#i-pause");
    play.setAttribute("aria-label", video.paused ? "Play film" : "Pause film");
  }
  function bindPlayer() {
    video.onplay = () => {
      updatePlay();
      animate();
    };
    video.onpause = updatePlay;
    video.onseeked = () => paint(video.currentTime, true);
    updatePlay();
  }
  bindPlayer();
  play.onclick = () => (video.paused ? playVideo(video) : stop());
  scrub.oninput = () => {
    if (!engine) return;
    stop();
    video.currentTime = (+scrub.value + 0.15) / engine.fps;
  };
  canvas.onclick = play.onclick;
  for (const b of document.querySelectorAll("[data-film-mode]")) {
    b.onclick = () => {
      mode = b.dataset.filmMode;
      sync();
      paint(video.currentTime, true);
    };
  }
  function update(changes) {
    changeSettings(changes);
    sync();
    engine?.fit(settings, +drive.value);
    paint(video.currentTime, true);
  }
  for (const name of fieldNames)
    $("film" + name).oninput = (e) =>
      update({
        [name.toLowerCase()]: name === "Volume" ? animationVolumes[+e.target.value] : +e.target.value,
      });
  for (const b of document.querySelectorAll("[data-support]"))
    b.onclick = () => update({ condition: b.dataset.support });
  drive.onchange = () => {
    if (mode === "source") mode = "sim";
    update({});
  };
  $("filmReset").onclick = () => {
    drive.value = "-1";
    update(defaultFit);
  };
  $("filmCsv").onclick = () => {
    if (engine) download(engine.csv(), "naturust-tips.csv");
  };

  function progress(text) {
    message.hidden = !text;
    message.textContent = text;
  }
  function updateControls() {
    for (const el of controls) {
      if (el.id === "cancelFilm") el.hidden = !job;
      else
        el.disabled =
          !!job || (!engine && !el.closest("#clipOptions") && el.id !== "loadSample" && el !== selector);
    }
  }
  async function run(fn) {
    if (job) return;
    job = new AbortController();
    const signal = job.signal;
    error.hidden = true;
    updateControls();
    try {
      await fn(signal);
    } catch (e) {
      if (!signal.aborted) {
        error.textContent = e.message || "Video could not be processed. Try another clip.";
        error.hidden = false;
      }
    } finally {
      job = null;
      progress("");
      updateControls();
      if (!engine) $("loadSample").hidden = false;
    }
  }
  $("cancelFilm").onclick = () => job?.abort();

  async function sourceFor(clip, shot, signal) {
    let blob, preset, csv;
    if (clip) {
      if (!$("fictional").checked) throw new Error("Confirm you are using a fictional adult avatar.");
      preset = placement();
      blob = clip;
    } else {
      preset = { ...clips[shot] };
      const [movie, track] = await Promise.all([
        fetch(asset(preset.src), { signal }),
        fetch(asset(preset.track), { signal }),
      ]);
      if (!movie.ok || !track.ok) throw new Error("Film assets are unavailable. Reload to retry.");
      [blob, csv] = await Promise.all([movie.blob(), track.text()]);
    }
    return { blob, preset, csv };
  }

  async function prepare(probe, url, blob, preset, csv, signal) {
    await videoReady(probe, url, signal);
    const width = probe.videoWidth,
      height = probe.videoHeight;
    if (!Number.isFinite(probe.duration) || probe.duration > 60)
      throw new Error("Use a continuous clip up to 60 seconds long.");
    const film = new FilmEngine(lab, width, height, preset);
    if (csv) {
      film.addTrack(csv);
      if (Math.abs(probe.duration * film.fps - film.count) > 0.55)
        throw new Error("This clip and track differ. Refresh the page and try again.");
    } else {
      const scratch = document.createElement("canvas");
      scratch.width = width;
      scratch.height = height;
      const screen = scratch.getContext("2d", { willReadFrequently: true });
      const times = [];
      await readFrames(blob, signal, (frame, index, t) => {
        screen.drawImage(frame, 0, 0, width, height);
        film.observe(screen);
        times.push(t);
        if (index % 3 === 0)
          progress("Tracking on this device · " + Math.round((100 * t) / probe.duration) + "%");
      });
      if (times.length < 3) throw new Error("Use a clip with at least three frames.");
      film.fps = (times.length - 1) / (times.at(-1) - times[0]);
      if (times.some((t, i) => Math.abs((t - times[0]) * film.fps - i) > 0.55))
        throw new Error("Use a constant frame rate clip.");
    }
    film.fit(settings, +drive.value);
    signal.throwIfAborted();
    return film;
  }

  async function load(clip, shot = selected) {
    await run(async (signal) => {
      const resume = !video.paused;
      stop();
      progress(clip ? "Opening local movie…" : "Loading " + clips[shot].label + "…");
      let url;
      const probe = document.createElement("video");
      probe.muted = true;
      probe.playsInline = true;
      try {
        const { blob, preset, csv } = await sourceFor(clip, shot, signal);
        url = URL.createObjectURL(blob);
        const film = await prepare(probe, url, blob, preset, csv, signal);
        // Keep the old movie paired with its engine until the new one has
        // completely loaded and passed tracking. Cancellation is atomic.
        const previous = video;
        probe.loop = probe.hidden = true;
        probe.id = "liveSource";
        previous.replaceWith(probe);
        video = probe;
        bindPlayer();
        previous.removeAttribute("src");
        previous.load();
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        videoUrl = url;
        localUrl = clip ? url : null;
        sourceBlob = blob;
        selected = shot;
        engine = film;
        canvas.width = film.width;
        canvas.height = film.height;
        scrub.max = film.count - 1;
        last = -1;
        $("clipOptions").open = false;
        $("loadSample").hidden = !clip;
        $("savedFilm").hidden = !!clip;
        sync();
        paint(0, true);
        if (shown && !prefersStill.matches) playVideo(video);
      } catch (error) {
        if (resume && shown && engine) playVideo(video);
        throw error;
      } finally {
        if (probe !== video) {
          probe.removeAttribute("src");
          probe.load();
          if (url) URL.revokeObjectURL(url);
        }
        selector.value = localUrl ? "local" : selected;
      }
    });
  }
  $("loadSample").onclick = () => load(null);
  $("openClip").onclick = () => {
    const clip = $("localClip").files[0];
    if (clip) load(clip);
    else $("localClip").click();
  };
  $("exportFilm").onclick = () =>
    run(async (signal) => {
      if (mode === "source") {
        download(sourceBlob, localUrl ? sourceBlob.name || "source.mp4" : clips[selected].src.slice(2));
        return;
      }
      const resume = !video.paused;
      stop();
      try {
        progress("Encoding the movie…");
        const output = await exportMovie(engine, sourceBlob, mode, signal, (p) =>
          progress("Rendering on this device · " + p + "%"),
        );
        signal.throwIfAborted();
        download(output, "naturust-" + mode + ".mp4");
      } finally {
        if (resume && shown) playVideo(video);
      }
    });
  return {
    usePreset(shot) {
      drive.value = settings.motion;
      if (mode === "source") mode = "sim";
      requestedShot = Object.hasOwn(clips, shot) ? shot : undefined;
    },
    show() {
      shown = true;
      const shot = requestedShot;
      requestedShot = undefined;
      sync();
      if (!engine || (shot && (localUrl || shot !== selected))) load(null, shot);
      else {
        engine.fit(settings, +drive.value);
        paint(video.currentTime, true);
        if (!prefersStill.matches) playVideo(video);
      }
    },
    hide() {
      shown = false;
      stop();
      job?.abort();
    },
  };
}

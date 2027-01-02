import { physicalSettings } from "./stage.js";
import { exercise, slackFor } from "./lab-settings.js";
import { asset } from "./assets.js";
import { generatePortrait, submitVideo, videoRequest, getVideo, glassDirection } from "./minimax.js";

const $ = (id) => document.getElementById(id);
const motions = [
  "Run",
  "Bounce",
  "Dance",
  "Rest",
  "Lean",
  "Turn",
  "Wipe",
  "Walk",
  "Jump",
  "Push-up",
  "Satin",
];
const defaultPortrait = "./silk.png";
import { clips, defaultClip } from "./shots.js";

function asData(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read the local media."));
    r.readAsDataURL(blob);
  });
}

function delay(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function attachStudio(lab, changeMotion) {
  let settings,
    fingerprint,
    media,
    active = "portrait",
    portrait = defaultPortrait;
  let job, previewRig, resultUrl, guideUrl, portraitBlob, take, liveState;
  let generation = 0,
    takeNumber = 0;
  let previewFrame,
    previewTime = 0,
    lastTime = 0;
  const holder = $("guideHolder");
  const progress = $("guideProgress");
  const player = $("filmPlayer");
  const photo = $("portrait");
  const download = $("downloadMedia");
  const status = $("status");
  const actions = [
    "buildKit",
    "makeImage",
    "makeGuide",
    "makeFilm",
    "resumeTask",
    "original",
    "studioMotion",
  ];
  const looks = {
    silk: [
      "A close-up of Lin wearing a silver-blue satin dress",
      6,
      "She looks down and wipes a table just outside the frame. Her shoulders lean forward and sweep to the side. She looks up and smiles gently. Locked close-up from slightly above.",
    ],
    table: [
      "Mei leaning over a wooden dining table with a folded cloth",
      6,
      "She glances down, leans in and slides the cloth toward the centre and back. Her left hand stays planted on the wood. She looks up and smiles. Locked camera.",
    ],
    ruby: [
      "Aria leaning forward in a ruby evening dress",
      4,
      "She leans forward a little to share a secret across a table. A playful smile, then she straightens gently. Keep the camera still.",
    ],
    terrace: [
      "Aria turning in a green satin dress on a terrace",
      5,
      "She shifts her weight, turns toward the camera and smiles. Warm rim light, soft city lights and a light breeze.",
    ],
  };
  const selectors = document.querySelectorAll("[data-look]");
  const recordedDirection =
    "Match the pose changes, timing and camera of my recorded guide. Preserve the portrait's face, opaque outfit and lighting throughout.";

  function notify(message, error = false) {
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle("error", error);
    if (error) status.scrollIntoView({ behavior: "instant", block: "nearest" });
  }

  function showPreview(mode) {
    if (mode !== "guide" || guideUrl) stopPreview(!guideUrl);
    active = mode;
    for (const btn of document.querySelectorAll("[data-preview]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.preview === mode));
    }
    player.pause();
    const look = portraitBlob ? "custom" : portrait.slice(2, -4);
    const sample = clips[look] ?? clips[defaultClip];
    const src =
      mode === "sample"
        ? sample.result
        : mode === "guide"
          ? guideUrl
          : mode === "output"
            ? resultUrl
            : null;
    player.hidden = !src;
    photo.hidden = mode !== "portrait";
    holder.hidden = mode !== "guide" || !!guideUrl;
    if (mode === "guide" && !guideUrl) prepareRig(fingerprint);
    if (src) {
      player.src = asset(src);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) player.play().catch(() => {});
    } else {
      player.removeAttribute("src");
      player.load();
    }
    download.hidden = !src && mode !== "portrait";
    download.href = asset(src || portrait);
    download.download =
      mode === "portrait"
        ? portraitBlob
          ? "portrait.jpg"
          : portrait.slice(2)
        : "naturust-" + mode + ".mp4";
    download.target = mode === "output" ? "_blank" : "_self";
    download.rel = "noreferrer";
    $("filmLabel").textContent = {
      portrait: "AI-generated adult character",
      guide: guideUrl
        ? "Rust motion guide · 5 s · 30 fps"
        : take
          ? "Recorded in Motion Lab · 5 s"
          : "Your 3D guide · Ready to render",
      sample: sample.label + " · AI video + Rust garment",
      output: "AI-generated · MiniMax H3",
    }[mode];
  }

  for (const button of document.querySelectorAll("[data-preview]")) {
    button.onclick = () => showPreview(button.dataset.preview);
  }

  function clearKey() {
    $("key").value = "";
    if (job?.usesKey) job.abort();
  }
  $("clearKey").onclick = () => {
    clearKey();
    $("key").focus();
  };
  $("key").oninput = () => {
    if (job?.usesKey) job.abort();
  };
  window.addEventListener("pagehide", clearKey);
  function chooseProvider(name) {
    if (name === "local") clearKey();
    $("comfyPanel").hidden = name !== "local";
    $("cloudPanel").hidden = name !== "cloud";
    for (const b of document.querySelectorAll("[data-provider]"))
      b.setAttribute("aria-pressed", String(b.dataset.provider === name));
  }
  for (const b of document.querySelectorAll("[data-provider]"))
    b.onclick = () => chooseProvider(b.dataset.provider);
  $("portraitOptions").ontoggle = () => {
    if ($("portraitOptions").open) chooseProvider("cloud");
  };

  async function run(task, needsKey = false) {
    if (job) return;
    const key = needsKey ? $("key").value.trim() : null;
    if (needsKey && !key) {
      chooseProvider("cloud");
      $("key").focus();
      notify("Enter a MiniMax pay-as-you-go key. The local guide and sample film are free.", true);
      return;
    }
    job = new AbortController();
    job.usesKey = needsKey;
    const { signal } = job;
    actions.forEach((id) => {
      $(id).disabled = true;
    });
    selectors.forEach((b) => {
      b.disabled = true;
    });
    $("stop").hidden = false;
    try {
      await task(key, signal);
    } catch (error) {
      if (signal.aborted)
        notify(
          needsKey
            ? "Stopped locally. A job already submitted to MiniMax may still finish and incur charges."
            : "",
        );
      else notify(error.message || "The operation failed. Check your connection and the task ID.", true);
    } finally {
      job = null;
      progress.hidden = true;
      $("stop").hidden = true;
      actions.forEach((id) => {
        $(id).disabled = id === "studioMotion" && !!take;
      });
      selectors.forEach((b) => {
        b.disabled = false;
      });
      if (active === "guide" && !$("studio").hidden) showPreview("guide");
    }
  }
  $("stop").onclick = () => job?.abort();
  function setPortrait(newUrl, blob) {
    if (portraitBlob) URL.revokeObjectURL(portrait);
    portraitBlob = blob;
    portrait = newUrl;
    photo.src = asset(portrait);
    $("original").hidden = !blob;
    selectors.forEach((b) =>
      b.setAttribute("aria-pressed", String(portrait === "./" + b.dataset.look + ".png")),
    );
    photo.alt = blob ? "Generated portrait of an adult character" : looks[portrait.slice(2, -4)][0];
    updateSettings(liveState);
    showPreview("portrait");
  }

  function chooseLook(name) {
    const [, motion, prompt] = looks[name];
    $("direction").value = take ? recordedDirection : prompt;
    if (!take) changeMotion(motion);
    setPortrait("./" + name + ".png");
    notify("");
  }
  selectors.forEach((b) => {
    b.onclick = () => chooseLook(b.dataset.look);
  });
  $("original").onclick = () => chooseLook("silk");
  $("studioMotion").onchange = (e) => {
    take = null;
    changeMotion(Number(e.target.value));
    showPreview("guide");
  };
  $("makeImage").onclick = () =>
    run(async (key, signal) => {
      notify("Generating a portrait with MiniMax H3 Image…");
      const blob = await generatePortrait(key, $("appearance").value, signal);
      const bitmap = await createImageBitmap(blob);
      bitmap.close();
      signal.throwIfAborted();
      setPortrait(URL.createObjectURL(blob), blob);
      notify("Portrait ready. Review it before generating the video.");
    }, true);

  async function buildGuide(signal) {
    if (media) return media;
    const encoding = beginEncoding("Rendering guide");
    const id = fingerprint;
    notify("Preparing the local 3D guide…");
    const { renderGuide } = await import("./guide.js");
    const blob = await renderGuide(lab, settings, encoding, signal);
    signal.throwIfAborted();
    if (fingerprint !== id) throw new Error("Settings changed. Render the new guide.");
    progress.hidden = true;
    media = blob;
    guideUrl = URL.createObjectURL(blob);
    $("makeGuide").textContent = "View 5 s motion guide";
    $("guideInfo").textContent = "Your guide is ready. Use Download under the preview to save the MP4.";
    return blob;
  }
  $("makeGuide").onclick = () =>
    run(async (_, signal) => {
      await buildGuide(signal);
      showPreview("guide");
      notify("");
      $("previewStage").scrollIntoView({ block: "nearest" });
    });

  $("buildKit").onclick = () =>
    run(async (_, signal) => {
      const preset = settings;
      const chosen = portraitBlob ? "custom" : portrait.slice(2, -4);
      const image = portraitBlob;
      const encoding = beginEncoding("Building kit");
      notify("Preparing your local ComfyUI project…");
      const [{ customizeKit }, { h3Guide, renderGuide }, res] = await Promise.all([
        import("./kit.js"),
        import("./guide.js"),
        fetch(asset("./naturust-comfyui.zip"), { signal }),
      ]);
      if (!res.ok) throw new Error("Could not load the kit. Check the connection and try again.");
      const bytes = new Uint8Array(await res.arrayBuffer());
      const guide = await renderGuide(lab, preset, encoding, signal, h3Guide);
      const movie = new Uint8Array(await guide.arrayBuffer());
      const jpeg = image ? new Uint8Array(await image.arrayBuffer()) : null;
      signal.throwIfAborted();
      const zip = customizeKit(bytes, movie, { ...preset, look: chosen }, jpeg);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
      link.download = "naturust-" + chosen + "-" + motions[preset.motion].toLowerCase() + ".zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      notify("Unzip your project and open SHOT.md for the chosen settings.");
    });

  async function waitForTask(key, id, signal, resuming = false) {
    for (let i = 0; i < 120; i++) {
      if (i > 0 || !resuming) await delay(10000, signal);
      signal.throwIfAborted();
      const task = await getVideo(key, id, signal);
      if (task.status === "succeeded") {
        resultUrl = task.url;
        $("renderTab").hidden = false;
        showPreview("output");
        notify("Video ready. Save the result before the provider link expires.");
        $("previewStage").scrollIntoView({ block: "nearest" });
        return;
      }
      notify(
        "MiniMax task " + id + " · " + (task.status === "queued" ? "Queued" : "Generating video") + "…",
      );
    }
    notify("Still rendering. Resume task " + id + " to check again without creating another video.");
  }

  $("makeFilm").onclick = () =>
    run(async (key, signal) => {
      const scene = $("direction").value;
      const image = portrait,
        blob = portraitBlob,
        preset = settings;
      const guide = await buildGuide(signal);
      let source = blob;
      if (!source) {
        const res = await fetch(asset(image), { signal });
        if (!res.ok) throw new Error("Could not load the portrait. Reload the page and try again.");
        source = await res.blob();
      }
      const request = videoRequest(await asData(source), await asData(guide), scene, preset);
      signal.throwIfAborted();
      notify("Submitting the portrait and guide to MiniMax…");
      const id = await submitVideo(key, request, signal);
      $("taskId").value = id;
      $("resume").open = true;
      notify("MiniMax task " + id + " submitted. Save this ID to resume after leaving.");
      await waitForTask(key, id, signal);
    }, true);
  $("resumeTask").onclick = () =>
    run((key, signal) => waitForTask(key, $("taskId").value.trim(), signal, true), true);

  // Keep the last frame visible while WebGL contexts change. On export,
  // the same buffer displays the actual frames passed to the encoder.
  const still = document.createElement("canvas");
  function holdFrame(source) {
    if (!source || holder.hidden) return;
    const context = still.getContext("2d");
    if (!context) return;
    if (still.width !== source.width || still.height !== source.height) {
      still.width = source.width;
      still.height = source.height;
    }
    context.drawImage(source, 0, 0);
    if (still.parentNode !== holder) holder.replaceChildren(still);
  }

  function beginEncoding(label) {
    stopPreview(true);
    const bar = progress.querySelector("progress");
    const caption = progress.querySelector("span");
    const draw = (percent, source) => {
      holdFrame(source);
      progress.hidden = false;
      bar.value = percent;
      caption.textContent = label + " · " + percent + "%";
    };
    draw(0);
    return draw;
  }

  function stopPreview(keepFrame = false) {
    generation++;
    cancelAnimationFrame(previewFrame);
    previewTime = lastTime = 0;
    if (keepFrame) holdFrame(previewRig?.canvas);
    else holder.replaceChildren();
    previewRig?.dispose();
    previewRig = null;
  }

  function animateGuide(now) {
    if (!previewRig) return;
    if (!lastTime || now - lastTime >= 1000 / 30) {
      previewTime += lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
      previewRig.frame(previewTime);
      lastTime = now;
    }
    previewFrame = requestAnimationFrame(animateGuide);
  }
  async function prepareRig(id) {
    try {
      const seq = ++generation;
      const { createRig } = await import("./guide.js");
      if (
        seq !== generation ||
        fingerprint !== id ||
        $("studio").hidden ||
        previewRig ||
        active !== "guide" ||
        guideUrl ||
        job
      )
        return;
      const rig = await createRig(lab, settings);
      if (seq !== generation || fingerprint !== id || $("studio").hidden || active !== "guide" || job) {
        rig.dispose();
        return;
      }
      previewRig = rig;
      holder.replaceChildren(previewRig.canvas);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        previewFrame = requestAnimationFrame(animateGuide);
    } catch (error) {
      console.error(error);
      holder.textContent = "A WebGL 2 browser is needed to preview a custom guide.";
    }
  }

  function updateSettings(state) {
    const look = portraitBlob ? "custom" : portrait.slice(2, -4);
    const next = { ...(take ? take.initial : physicalSettings(state)), look };
    const bare = next.outfit === "form";
    $("guideOutfit").hidden = !bare;
    if (bare) {
      const activewear = exercise(next.motion);
      next.outfit = activewear ? "sports" : "dress";
      next.slack = slackFor(next.outfit);
      $("guideOutfit").textContent = activewear
        ? "The mannequin wears a sports bra in the video guide."
        : "The mannequin wears the satin dress in the video guide.";
    }
    const id = JSON.stringify(next) + "/" + (take ? takeNumber : 0);
    if (id !== fingerprint) {
      fingerprint = id;
      settings = { ...next, take };
      $("takeNotice").hidden = !take;
      $("studioMotion").disabled = !!take;
      $("tryStudioMotion").hidden = !!take;
      stopPreview();
      $("studioMotion").value = settings.motion;
      if (guideUrl) URL.revokeObjectURL(guideUrl);
      guideUrl = media = null;
      $("makeGuide").textContent = "Render 5 s guide locally";
      $("guideInfo").textContent = "Free. Render locally, then download your 3D guide as an MP4.";
      $("preset").textContent = [
        take ? "Recorded in Motion Lab" : motions[settings.motion],
        ...(glassDirection(settings) ? ["Glass"] : []),
        settings.speed + "×",
        settings.volume + " mL",
        settings.condition,
        "softness " + settings.softness.toFixed(2),
        "damping " + settings.damping.toFixed(2),
      ].join(" · ");
    }
  }
  $("discardTake").onclick = () => {
    if (job) return;
    take = null;
    if ($("direction").value === recordedDirection)
      $("direction").value = looks[settings.look]?.[2] ?? "One continuous shot with steady lighting.";
    updateSettings(liveState);
    showPreview("guide");
    notify("");
  };
  return {
    sample() {
      const look = portrait.slice(2, -4);
      return Object.hasOwn(clips, look) ? look : defaultClip;
    },
    setTake(recording) {
      take = recording;
      takeNumber++;
      $("direction").value = recordedDirection;
      active = "guide";
      notify("");
    },
    show(state) {
      liveState = state;
      updateSettings(state);
      showPreview(active);
    },
    hide() {
      clearKey();
      job?.abort();
      player.pause();
      stopPreview();
    },
  };
}

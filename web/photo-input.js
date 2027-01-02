import { asset } from "./assets.js";
import { examples, fitBitmap, readPortrait, releasePhoto } from "./photo-source.js";

const $ = (id) => document.getElementById(id);

// Keep the existing scene alive until a replacement has actually decoded.
// Closing, retrying or navigating cancels the worker and releases its bitmap.
export function photoInput(install, graphicsLost = () => false) {
  const dialog = $("photoDialog"),
    fields = $("photoFields"),
    notice = $("photoNotice");
  const consent = $("photoConsent"),
    chooser = $("photoInput"),
    drop = $("photoDrop");
  let job, pending;
  function clear() {
    job?.abort();
    job = null;
    if (pending) releasePhoto(pending.bitmap);
    pending = null;
    chooser.value = "";
    consent.checked = false;
    chooser.disabled = true;
    fields.hidden = false;
    $("photoFallback").hidden = true;
    delete dialog.dataset.busy;
    drop.classList.remove("hover");
    message();
  }
  function message(text = "", error = false) {
    notice.textContent = text;
    notice.hidden = !text;
    notice.toggleAttribute("data-error", error);
    if (text) dialog.scrollTop = 0;
  }
  function close() {
    clear();
    dialog.close();
  }
  function samples() {
    for (const img of dialog.querySelectorAll("[data-portrait] img")) {
      const key = img.parentElement.dataset.portrait;
      if (examples.includes(key) && !img.hasAttribute("src"))
        img.src = asset("./" + key + "-preview.webp");
    }
  }
  function show() {
    clear();
    samples();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function commit() {
    if (!pending) return;
    try {
      install(pending);
      pending = null;
      close();
    } catch {
      clear();
      samples();
      message(
        graphicsLost()
          ? "Graphics were interrupted. Wait a moment and try again, or reload this page."
          : "Couldn’t prepare this photo. Try a smaller image or return to the current view.",
        true,
      );
    }
  }
  async function open(source) {
    if (job || pending) return;
    if (typeof source !== "string" && !consent.checked) {
      message("Confirm permission before choosing your photo.", true);
      consent.focus();
      return;
    }
    return load(source, typeof source === "string" ? source : null);
  }
  async function load(source, example, retry = false) {
    if (!dialog.open) dialog.showModal();
    fields.hidden = true;
    $("photoFallback").hidden = true;
    dialog.dataset.busy = "";
    $("cancelPhoto").focus();
    message("Opening the photo…");
    const request = (job = new AbortController());
    try {
      const read = retry ? fitBitmap : readPortrait;
      const photo = await read(source, request.signal, () =>
        message("Finding the shoulders and fitting the mesh locally…"),
      );
      if (request.signal.aborted) {
        releasePhoto(photo.bitmap);
        return;
      }
      job = null;
      pending = { ...photo, example };
      if (photo.reason) {
        delete dialog.dataset.busy;
        message(photo.reason + " You can still place the mesh by hand.");
        $("retryDetection").hidden = !photo.retryable;
        $("photoFallback").hidden = false;
        $("manualFit").focus();
      } else commit();
    } catch (error) {
      if (request.signal.aborted) return;
      clear();
      samples();
      const unavailable = ["NotFoundError", "NotReadableError"].includes(error.name);
      message(
        unavailable ? "Save this photo to your phone first, then choose it again." : error.message,
        true,
      );
    }
  }
  $("photoChoose").onclick = show;
  $("photoExample").onclick = () => open("jersey");
  $("cancelPhoto").onclick = close;
  dialog.oncancel = clear;
  $("manualFit").onclick = commit;
  $("retryPhoto").onclick = show;
  $("retryDetection").onclick = () => {
    if (!pending?.retryable) return;
    const { bitmap, example } = pending;
    pending = null;
    return load(bitmap, example, true);
  };
  consent.onchange = () => {
    chooser.disabled = !consent.checked;
    message();
  };
  // Keep the native file control in the tap target. Some in-app browsers
  // discard a synthetic click or release a provider file on early reset.
  chooser.onchange = () => {
    const file = chooser.files?.[0];
    if (file) return open(file);
  };
  for (const button of dialog.querySelectorAll("[data-portrait]"))
    button.onclick = () => open(button.dataset.portrait);
  dialog.ondragover = (e) => {
    e.preventDefault();
    if (!job && !pending) drop.classList.add("hover");
  };
  dialog.ondragleave = () => drop.classList.remove("hover");
  dialog.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("hover");
    if (job || pending) return;
    if (e.dataTransfer.files.length !== 1) message("Drop a single photo.", true);
    else open(e.dataTransfer.files[0]);
  };
  return { close, open };
}

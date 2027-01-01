import { asset } from "./assets.js";
import { examples, readPortrait } from "./photo-source.js";

const $ = (id) => document.getElementById(id);

// Keep the existing scene alive until a replacement has actually decoded.
// Closing, retrying or navigating cancels the worker and releases its bitmap.
export function photoInput(install) {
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
    pending?.bitmap.close();
    pending = null;
    chooser.value = "";
    consent.checked = false;
    chooser.disabled = $("browsePhoto").disabled = true;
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
  }
  function close() {
    clear();
    dialog.close();
  }
  function samples() {
    for (const img of dialog.querySelectorAll("[data-portrait] img")) {
      const key = img.parentElement.dataset.portrait;
      if (examples.includes(key) && !img.hasAttribute("src")) img.src = asset("./" + key + ".png");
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
      message("Couldn’t prepare this photo. Try a smaller image or return to the current view.", true);
    }
  }
  async function open(source) {
    if (job) return;
    if (typeof source !== "string" && !consent.checked) {
      message("Confirm permission before choosing your photo.", true);
      consent.focus();
      return;
    }
    if (!dialog.open) dialog.showModal();
    fields.hidden = true;
    dialog.dataset.busy = "";
    $("cancelPhoto").focus();
    message("Opening the photo…");
    const request = (job = new AbortController());
    try {
      const photo = await readPortrait(source, request.signal, () =>
        message("Finding the shoulders and fitting the mesh locally…"),
      );
      if (request.signal.aborted) {
        photo.bitmap.close();
        return;
      }
      pending = { ...photo, example: typeof source === "string" ? source : null };
      if (photo.reason) {
        delete dialog.dataset.busy;
        message(photo.reason + " You can align the mesh yourself or try another photo.");
        $("photoFallback").hidden = false;
        $("manualFit").focus();
      } else commit();
    } catch (error) {
      if (request.signal.aborted) return;
      clear();
      samples();
      message(error.message, true);
    }
  }
  $("photoChoose").onclick = show;
  $("photoExample").onclick = () => open("jersey");
  $("cancelPhoto").onclick = close;
  dialog.oncancel = clear;
  $("manualFit").onclick = commit;
  $("retryPhoto").onclick = show;
  consent.onchange = () => {
    chooser.disabled = $("browsePhoto").disabled = !consent.checked;
    message();
  };
  $("browsePhoto").onclick = () => chooser.click();
  chooser.onchange = () => {
    const file = chooser.files[0];
    chooser.value = "";
    if (file) open(file);
  };
  for (const button of dialog.querySelectorAll("[data-portrait]"))
    button.onclick = () => open(button.dataset.portrait);
  dialog.ondragover = (e) => {
    e.preventDefault();
    if (!job) drop.classList.add("hover");
  };
  dialog.ondragleave = () => drop.classList.remove("hover");
  dialog.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("hover");
    if (job) return;
    if (e.dataTransfer.files.length !== 1) message("Drop a single photo.", true);
    else open(e.dataTransfer.files[0]);
  };
  return { close, open };
}

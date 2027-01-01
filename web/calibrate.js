// The poster is drawn from a local blob URL. Release the decoder and URL as
// soon as that first frame is available, including on replacement or failure.
export function attachCalibration({ file, x, y, span, pane, canvas, report }) {
  const context = canvas.getContext("2d", { alpha: false });
  let preview;
  function marker() {
    for (const [name, field] of [
      ["x", x],
      ["y", y],
    ]) {
      const position = Math.min(1, Math.max(0, field.valueAsNumber));
      pane.style.setProperty("--" + name, (Number.isFinite(position) ? position * 100 : 50) + "%");
    }
  }

  function release() {
    if (!preview) return;
    const { video, url } = preview;
    preview = null;
    video.onloadeddata = video.onerror = null;
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }

  file.onchange = () => {
    release();
    pane.hidden = true;
    const blob = file.files[0];
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    preview = { video, url };
    video.onerror = () => {
      report("Could not preview the clip. Choose a playable H.264 MP4.");
      release();
    };
    video.onloadeddata = () => {
      if (preview?.video !== video) return;
      try {
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        marker();
        pane.hidden = false;
        report("");
      } finally {
        release();
      }
    };
    video.src = url;
    video.load();
  };
  window.addEventListener("pagehide", release);
  x.oninput = y.oninput = marker;
  canvas.onclick = (event) => {
    const rect = canvas.getBoundingClientRect();
    const grid = (t) => Math.round(200 * Math.min(1, Math.max(0, t))) / 200;
    x.value = grid((event.clientX - rect.left) / rect.width);
    y.value = grid((event.clientY - rect.top) / rect.height);
    marker();
  };
  return () => {
    if (![x, y, span].every((field) => field.reportValidity()))
      throw new Error("Check the centre and scene width.");
    return { u: x.valueAsNumber, v: y.valueAsNumber, span: span.valueAsNumber };
  };
}

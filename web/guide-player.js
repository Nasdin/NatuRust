export function bindGuide(byId) {
  const guide = byId("guide");
  const tabs = guide.querySelectorAll("button[aria-controls]");
  function select(active) {
    for (const button of tabs) {
      const panel = byId(button.getAttribute("aria-controls"));
      const video = panel.querySelector("video");
      const selected = button === active;
      button.setAttribute("aria-pressed", String(selected));
      panel.hidden = !selected;
      if (!selected) video.pause();
      // Neither film nor its poster belongs in the initial simulation download.
      else if (!video.src) {
        video.poster = video.dataset.posterSrc;
        video.src = panel.querySelector("a[download]").href;
      }
    }
  }
  for (const button of tabs) button.onclick = () => select(button);
  const closeChapters = bindChapters(byId("comparisonPanel"));
  byId("help").onclick = () => {
    select(guide.querySelector("button[aria-controls][aria-pressed=true]"));
    guide.showModal();
    guide.scrollTop = 0;
  };
  byId("closeGuide").onclick = () => guide.close();
  guide.onclose = () => {
    guide.querySelectorAll("video").forEach((video) => video.pause());
    for (const panel of guide.querySelectorAll("section")) panel.hidden = true;
    closeChapters();
  };
}

// The README's python http.server returns a whole MP4 even when the player
// requests a byte range. Use a seekable local copy only if a jump needs it.
export function bindChapters(panel) {
  const video = panel.querySelector("video");
  const chapter = panel.querySelector("select");
  const notice = panel.querySelector("[role=status]");
  const link = panel.querySelector("a[download]");
  const starts = Array.from(chapter.options, (option) => Number(option.value));
  let target = null,
    download,
    local;
  function play() {
    if (!panel.hidden) video.play().catch(() => {}); // Keep native controls if playback is blocked.
  }
  function position() {
    if (target === null || !video.readyState || download) return;
    const ranges = video.seekable;
    let reachable = false;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= target && target <= ranges.end(i)) reachable = true;
    }
    if (local || !target || reachable) {
      video.currentTime = target;
      target = null;
      play();
      return;
    }
    return loadCopy();
  }
  async function loadCopy() {
    if (download || local || panel.hidden) return;
    video.pause();
    const request = new AbortController();
    download = request;
    notice.textContent = "Loading video for chapter playback…";
    notice.hidden = false;
    try {
      // A failed seek may have left only a partial object in the HTTP cache.
      const response = await fetch(link.href, {
        signal: request.signal,
        cache: video.error ? "no-store" : "default",
      });
      if (response.status !== 200) throw new Error("Complete video unavailable");
      const blob = await response.blob();
      if (request.signal.aborted) return;
      local = URL.createObjectURL(blob);
      notice.hidden = true;
      video.src = local;
      video.load();
    } catch {
      if (request.signal.aborted) return;
      target = null;
      notice.textContent = "Couldn’t jump to that chapter. Try again or download the MP4.";
    } finally {
      if (download === request) download = undefined;
    }
  }
  // Some hosts advertise range support but reject a later partial read.
  // Retry from the current chapter once. Never retry a failed blob source.
  video.onerror = () => {
    if (!video.hasAttribute("src") || panel.hidden) return;
    if (local) {
      notice.textContent = "Couldn’t play this video. Download the MP4 to watch it.";
      notice.hidden = false;
      return;
    }
    target ??= Number(chapter.value);
    return loadCopy();
  };
  chapter.onchange = () => {
    target = Number(chapter.value);
    if (video.error) return loadCopy();
    if (video.readyState) return position();
    play();
  };
  video.onloadedmetadata = position;
  video.ontimeupdate = () => {
    if (target !== null) return;
    const next = starts.findIndex((time) => time > video.currentTime);
    const current = (next === -1 ? starts.length : next) - 1;
    if (current !== chapter.selectedIndex) chapter.selectedIndex = current;
  };
  return () => {
    target = null;
    download?.abort();
    download = undefined;
    notice.hidden = true;
    if (local) {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(local);
      local = undefined;
      chapter.selectedIndex = 0;
    }
  };
}

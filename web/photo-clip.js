// Capture only the WebGL drawing in the current view. No screen or camera
// permission, toolbar, filenames or cloud provider enter this recording.
const fps = 24,
  duration = 5;
export async function localClip(source, signal, ready, failed) {
  const { Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, CanvasSource, canEncodeVideo } =
    await import("mediabunny");
  const scale = Math.min(1, 1600 / source.width, 1080 / source.height);
  const canvas = document.createElement("canvas");
  const width = (canvas.width = 2 * Math.round((source.width * scale) / 2));
  const height = (canvas.height = 2 * Math.round((source.height * scale) / 2));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx || !width || !height)
    throw new Error("Couldn’t open the recording canvas. Close other videos and retry.");
  const bitrate = 5_000_000;
  const mp4 = await canEncodeVideo("avc", { width, height, bitrate });
  if (!mp4 && !(await canEncodeVideo("vp9", { width, height, bitrate })))
    throw new Error("Recording needs an H.264 or VP9 encoder. Try a recent browser.");
  signal.throwIfAborted();
  const out = new Output({
    target: new BufferTarget(),
    format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
  });
  const track = new CanvasSource(canvas, { codec: mp4 ? "avc" : "vp9", bitrate, keyFrameInterval: 1 });
  out.addVideoTrack(track, { frameRate: fps });
  await out.start();
  const cancel = () => {
    if (out.state === "started") out.cancel().catch(() => {});
  };
  if (signal.aborted) {
    cancel();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", cancel, { once: true });
  let first,
    busy = false,
    index = 0;
  async function write(count) {
    busy = true;
    try {
      // The default WebGL buffer is only valid until the end of this frame.
      ctx.fillStyle = "#10161d";
      ctx.fillRect(0, 0, width, height);
      const f = Math.min(width / source.width, height / source.height);
      const w = source.width * f,
        h = source.height * f;
      ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
      // Submit in order. Under load repeat a frame instead of shortening time.
      while (index < count) {
        signal.throwIfAborted();
        await track.add(index / fps, 1 / fps);
        index++;
      }
      if (index === duration * fps) {
        await out.finalize();
        if (!signal.aborted)
          ready(new Blob([out.target.buffer], { type: mp4 ? "video/mp4" : "video/webm" }));
      }
    } catch {
      cancel();
      if (!signal.aborted) failed(new Error("Recording failed. Close other videos and try again."));
    } finally {
      busy = false;
    }
  }
  return (now) => {
    first ??= now;
    const elapsed = Math.max(0, (now - first) / 1000);
    const count = Math.min(duration * fps, Math.floor(elapsed * fps) + 1);
    if (!busy && count > index) void write(count);
    return Math.max(0, duration - elapsed);
  };
}

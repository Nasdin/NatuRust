// Loaded only on a recording request. Both recording modes use the same
// local codec negotiation and cancellation path.
import {
  Output,
  BufferTarget,
  Mp4OutputFormat,
  WebMOutputFormat,
  CanvasSource,
  canEncodeVideo,
} from "mediabunny";

export async function clipEncoder(canvas, fps, bitrate, signal) {
  signal.throwIfAborted();
  const options = { width: canvas.width, height: canvas.height, bitrate };
  const mp4 = await canEncodeVideo("avc", options);
  if (!mp4 && !(await canEncodeVideo("vp9", options)))
    throw new Error("Recording needs an H.264 or VP9 encoder. Try a recent browser.");
  signal.throwIfAborted();
  const out = new Output({
    target: new BufferTarget(),
    format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
  });
  const track = new CanvasSource(canvas, { codec: mp4 ? "avc" : "vp9", bitrate, keyFrameInterval: 1 });
  out.addVideoTrack(track, { frameRate: fps });
  const cancel = () => {
    signal.removeEventListener("abort", cancel);
    if (out.state === "started") out.cancel().catch(() => {});
  };
  try {
    await out.start();
    signal.throwIfAborted();
  } catch (e) {
    cancel();
    throw e;
  }
  signal.addEventListener("abort", cancel, { once: true });
  return {
    cancel,
    async add(index) {
      signal.throwIfAborted();
      await track.add(index / fps, 1 / fps);
    },
    async finish() {
      signal.throwIfAborted();
      await out.finalize();
      signal.removeEventListener("abort", cancel);
      signal.throwIfAborted();
      return new Blob([out.target.buffer], { type: mp4 ? "video/mp4" : "video/webm" });
    },
  };
}

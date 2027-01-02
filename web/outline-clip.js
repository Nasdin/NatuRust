// Decoding is on demand. Keep only a small canvas pool, the encoder's
// compressed output and one separate Rust scratch buffer for this export.
import { BlobSource, CanvasSink, Input, MP4, WEBM } from "mediabunny";
import { clipEncoder } from "./clip-encoder.js";
import { longFrames, takeFps } from "./take.js";

export async function outlineClip(engine, blob, signal, progress) {
  signal.throwIfAborted();
  const input = new Input({ formats: [MP4, WEBM], source: new BlobSource(blob) });
  const width = 480,
    height = 704;
  // Wan uses 4n+1 samples. The graph holds the final result for one frame.
  const count = longFrames - 1;
  let encoder;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("Video decoder unavailable");
    const sink = new CanvasSink(track, { width, height, fit: "fill", poolSize: 2 });
    const dst = document.createElement("canvas");
    dst.width = width;
    dst.height = height;
    const context = dst.getContext("2d", { willReadFrequently: true });
    const { wasm } = engine.fork();
    const ptr = wasm.outline_buffer();
    const data = new Uint8ClampedArray(wasm.memory.buffer, ptr, width * height * 4);
    const pixels = new ImageData(data, width, height);
    encoder = await clipEncoder(dst, takeFps, 5_000_000, signal);
    let frame = 0;
    for await (const { canvas, timestamp } of sink.canvases()) {
      signal.throwIfAborted();
      if (Math.abs(timestamp * takeFps - frame) > 0.5) throw new Error("Missing frame in recorded take");
      context.drawImage(canvas, 0, 0);
      data.set(context.getImageData(0, 0, width, height).data);
      wasm.outline_frame();
      context.putImageData(pixels, 0, 0);
      await encoder.add(frame);
      ++frame;
      if (frame % 6 === 0) progress(Math.round((100 * frame) / count));
      if (frame === count) break;
    }
    if (frame !== count) throw new Error("The outline video needs a complete take");
    return await encoder.finish();
  } catch (err) {
    encoder?.cancel();
    throw err;
  } finally {
    input.dispose();
  }
}

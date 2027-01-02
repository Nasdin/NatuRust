// Optional same-origin decoder for browsers without native HEIC support.
// Only a display-sized bitmap or pixel buffer leaves this one-shot worker.
import { checkSize } from "./photo-file.js";

// A small set of browsers exposes neither transferable bitmaps nor a
// working bitmap resize. Sample the centres of the output pixels there.
function sendPixels(image, width, height) {
  let pixels = image.data;
  if (width !== image.width || height !== image.height) {
    const source = new Uint32Array(image.data.buffer);
    const target = new Uint32Array(width * height);
    const sx = image.width / width,
      sy = image.height / height;
    for (let y = 0; y < height; y++) {
      const row = Math.floor((y + 0.5) * sy) * image.width;
      for (let x = 0; x < width; x++) target[y * width + x] = source[row + Math.floor((x + 0.5) * sx)];
    }
    pixels = new Uint8ClampedArray(target.buffer);
  }
  self.postMessage({ width, height, pixels }, [pixels.buffer]);
}

self.onmessage = async ({ data: { file, limit } }) => {
  try {
    importScripts("./libheif.js" + self.location.search);
    const library = await self.libheif();
    const decoder = new library.HeifDecoder();
    const images = decoder.decode(new Uint8Array(await file.arrayBuffer()));
    const primary = images.find((image) => image.is_primary()) ?? images[0];
    const w = primary.get_width(),
      h = primary.get_height();
    checkSize(w, h);
    // libheif.display needs two full RGBA surfaces plus codec scratch
    // space. Larger originals are reserved for native decoders.
    if (w * h > 13e6) {
      self.postMessage({ tooLarge: true });
      return;
    }
    const image = new ImageData(w, h);
    const decoded = await new Promise((resolve) => primary.display(image, resolve));
    if (!decoded) throw new Error("HEIC decode failed");
    const scale = Math.min(1, limit / Math.max(w, h));
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    let bitmap;
    try {
      bitmap = await createImageBitmap(image, {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: "high",
      });
      if (bitmap.width === width && bitmap.height === height) {
        self.postMessage(bitmap, [bitmap]);
        return;
      }
    } catch {
      // Use transferable pixels instead.
    }
    bitmap?.close();
    sendPixels(image, width, height);
  } catch {
    self.postMessage(null);
  }
};

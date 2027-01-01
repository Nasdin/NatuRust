import { asset } from "./assets.js";
import { detectorSize, fitPortrait } from "./photo-fit.js";

export const examples = Object.freeze(["jersey", "table", "silk"]);

export function checkFile(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Choose a JPEG, PNG or WebP photo.");
  if (!file.size) throw new Error("This file is empty. Choose another photo.");
  if (file.size > 16 * 1024 * 1024) throw new Error("Choose a photo up to 16 MB.");
}

const invalid = () => new Error("Couldn’t decode this photo. Try a different JPEG, PNG or WebP.");

// Bound the decoded pixel count before handing compressed data to the
// browser. Only inspect container dimensions. The decoder validates pixels.
export async function imageSize(file) {
  const jpeg = file.type === "image/jpeg";
  const bytes = new DataView(await file.slice(0, jpeg ? file.size : 32).arrayBuffer());
  const n = bytes.byteLength;
  if (n < 24) throw invalid();
  const byte = (i) => bytes.getUint8(i);
  const tag = (i) => bytes.getUint32(i);
  if (
    file.type === "image/png" &&
    tag(0) === 0x89504e47 &&
    tag(4) === 0x0d0a1a0a &&
    tag(12) === 0x49484452
  )
    return [tag(16), tag(20)];
  if (jpeg && bytes.getUint16(0) === 0xffd8) {
    // Skip variable-length APP/Exif and other segments up to the SOF.
    let i = 2;
    while (i < n && byte(i) === 0xff) {
      while (i < n && byte(i) === 0xff) i++;
      if (i + 8 > n) break;
      const marker = byte(i++);
      if (marker === 0xda || marker === 0xd9) break;
      const length = bytes.getUint16(i);
      if (length < 2 || i + length > n) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8)
        return [bytes.getUint16(i + 5), bytes.getUint16(i + 3)];
      i += length;
    }
  }
  if (file.type === "image/webp" && n >= 25 && tag(0) === 0x52494646 && tag(8) === 0x57454250) {
    const kind = tag(12);
    if (n >= 30 && kind === 0x56503858) {
      // VP8X
      const u24 = (i) => bytes.getUint16(i, true) + (byte(i + 2) << 16);
      return [u24(24) + 1, u24(27) + 1];
    }
    if (kind === 0x5650384c && byte(20) === 0x2f) {
      // VP8L
      const packed = bytes.getUint32(21, true);
      return [(packed & 16383) + 1, ((packed >>> 14) & 16383) + 1];
    }
    if (n >= 30 && kind === 0x56503820)
      return [bytes.getUint16(26, true) & 16383, bytes.getUint16(28, true) & 16383];
  }
  throw invalid();
}
function checkSize(w, h) {
  if (Math.min(w, h) < 128 || w * h > 50e6 || Math.max(w / h, h / w) > 5)
    throw new Error(
      "Choose a portrait at least 128 px on each side, up to 50 megapixels and a 5∶1 aspect ratio.",
    );
}

// Decode orientation once. Never put the file name, bytes or URL into the
// DOM, page state, a remote request or the video generation workflow.
async function decode(file, signal) {
  checkFile(file);
  checkSize(...(await imageSize(file)));
  signal.throwIfAborted();
  const image = new Image();
  const detach = () => image.removeAttribute("src");
  signal.addEventListener("abort", detach, { once: true });
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode().catch(() => {
      signal.throwIfAborted();
      throw invalid();
    });
    signal.throwIfAborted();
    const { naturalWidth: w, naturalHeight: h } = image;
    checkSize(w, h);
    const scale = Math.min(1, 2560 / Math.max(w, h));
    return await createImageBitmap(image, {
      resizeWidth: Math.round(w * scale),
      resizeHeight: Math.round(h * scale),
      resizeQuality: "high",
      imageOrientation: "from-image",
    });
  } finally {
    signal.removeEventListener("abort", detach);
    detach();
    URL.revokeObjectURL(url);
  }
}

async function locate(bitmap, signal) {
  const [resizeWidth, resizeHeight] = detectorSize(bitmap.width, bitmap.height);
  let worker, timer, abort, small;
  try {
    small = await createImageBitmap(bitmap, { resizeWidth, resizeHeight, resizeQuality: "high" });
    signal.throwIfAborted();
    worker = new Worker(asset("./photo-worker.js"));
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      const failed = () => resolve({ unavailable: true });
      worker.onerror = worker.onmessageerror = failed;
      worker.onmessage = ({ data }) => resolve(data);
      timer = setTimeout(failed, 45000);
      worker.postMessage(small, [small]);
    });
  } catch {
    signal.throwIfAborted();
    return { unavailable: true };
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    clearTimeout(timer);
    worker?.terminate();
    small?.close();
  }
}

export async function readPortrait(source, signal, onDetect) {
  let file = source;
  if (typeof source === "string") {
    if (!examples.includes(source)) throw new Error("Unknown example.");
    const response = await fetch(asset("./" + source + ".png"), { signal });
    if (!response.ok) throw new Error("Couldn’t load the example. Check your connection and retry.");
    file = await response.blob();
  }
  signal.throwIfAborted();
  const bitmap = await decode(file, signal);
  try {
    signal.throwIfAborted();
    onDetect();
    const detection = await locate(bitmap, signal);
    signal.throwIfAborted();
    if (detection.poses?.length > 1) throw new Error("Choose a photo with just one person.");
    const { width, height } = bitmap;
    try {
      if (detection.unavailable) throw new RangeError("Local detection is unavailable.");
      const fit = fitPortrait(detection, width, height);
      return { bitmap, detection, fit };
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
      // Keep the photo still until the user explicitly chooses manual placement.
      const span = 0.48 * Math.min(width, height);
      return {
        bitmap,
        detection: detection.mask?.values.some((x) => x > 0.6) ? { mask: detection.mask } : {},
        fit: {
          x: 0.5,
          y: 0.51,
          width: span / width,
          height: (0.78 * span) / height,
          angle: 0,
          pitch: 0,
          yaw: 0,
        },
        reason: err.message,
      };
    }
  } catch (err) {
    bitmap.close();
    throw err;
  }
}

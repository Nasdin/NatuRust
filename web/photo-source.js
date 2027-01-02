import { asset } from "./assets.js";
import { detectorSize, fitPortrait } from "./photo-fit.js";
import { checkSize, imageSize, invalid, photoFile } from "./photo-file.js";

export { checkFile, imageSize } from "./photo-file.js";
export const examples = Object.freeze(["jersey", "table", "silk"]);

function checkActive(signal) {
  if (signal.aborted) throw signal.reason ?? new DOMException("Cancelled", "AbortError");
}

// ImageBitmap on the fast path, an HTML canvas when a phone cannot resize
// or transfer a bitmap. Drop the backing store immediately in both cases.
export function releasePhoto(pic) {
  if (pic.close) pic.close();
  else pic.width = pic.height = 0;
}

function drawToCanvas(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Not enough space for this photo. Try a smaller image.");
  if (source.pixels) ctx.putImageData(new ImageData(source.pixels, width, height), 0, 0);
  else ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

async function resized(source, width, height, signal) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(source, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
      imageOrientation: "from-image",
    });
  } catch {
    // Some WebKit versions reject a second resize or don't implement it.
  }
  if (bitmap?.width === width && bitmap.height === height) return bitmap;
  bitmap?.close();
  checkActive(signal);
  return drawToCanvas(source, width, height);
}

// One operation per worker. Cancellation, decode errors and timeouts all
// release the worker heap, including transferred buffers.
async function runWorker(path, signal, send) {
  checkActive(signal);
  const worker = new Worker(asset(path));
  let timer, abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason ?? new DOMException("Cancelled", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      const failed = () => reject(invalid());
      worker.onerror = worker.onmessageerror = failed;
      worker.onmessage = ({ data }) => resolve(data);
      timer = setTimeout(failed, 45000);
      send(worker);
    });
  } finally {
    signal.removeEventListener("abort", abort);
    clearTimeout(timer);
    worker.terminate();
  }
}

async function heif(file, limit, signal) {
  let pic;
  try {
    pic = await runWorker("./photo-heif.js", signal, (worker) => worker.postMessage({ file, limit }));
  } catch {
    checkActive(signal);
  }
  if (pic?.tooLarge)
    throw new Error("This browser needs a smaller HEIC. Choose one up to 13 MP or save it as a JPEG.");
  if (!pic?.width || !pic?.height)
    throw new Error("Couldn’t open this HEIC photo. Try a JPEG or choose a smaller photo.");
  return pic.pixels ? drawToCanvas(pic, pic.width, pic.height) : pic;
}

async function decode(input, signal) {
  const file = await photoFile(input);
  const [w, h] = await imageSize(file);
  checkSize(w, h);
  checkActive(signal);
  const limit = globalThis.matchMedia?.("(max-width: 760px), (pointer: coarse)").matches ? 1920 : 2560;
  // Request downsampling at decode time for large camera files. A single
  // dimension keeps the EXIF-corrected aspect ratio on rotated JPEGs.
  if (Math.max(w, h) > limit && typeof createImageBitmap === "function") {
    let pic;
    try {
      pic = await createImageBitmap(file, {
        resizeWidth: Math.round((w * limit) / Math.max(w, h)),
        resizeQuality: "high",
        imageOrientation: "from-image",
      });
    } catch {
      // Continue via the platform image decoder below.
    }
    if (pic) {
      const longest = Math.max(pic.width, pic.height);
      if (longest === limit && Math.min(pic.width, pic.height) >= 128) return pic;
      try {
        checkActive(signal);
        // Some decoders ignore resizeWidth. Others apply it after EXIF
        // rotation, leaving a tiny bitmap. Retry the latter via <img>.
        if (longest > limit) {
          checkSize(pic.width, pic.height);
          const scale = limit / longest;
          return drawToCanvas(pic, Math.round(pic.width * scale), Math.round(pic.height * scale));
        }
      } finally {
        pic.close();
      }
    }
  }
  checkActive(signal);
  const image = new Image();
  const detach = () => image.removeAttribute("src");
  signal.addEventListener("abort", detach, { once: true });
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    try {
      await image.decode();
    } catch {
      checkActive(signal);
      if (file.type === "image/heic" || file.type === "image/heif") return heif(file, limit, signal);
      throw invalid();
    }
    checkActive(signal);
    const { naturalWidth: width, naturalHeight: height } = image;
    checkSize(width, height);
    const scale = Math.min(1, limit / Math.max(width, height));
    return await resized(image, Math.round(width * scale), Math.round(height * scale), signal);
  } finally {
    signal.removeEventListener("abort", detach);
    detach();
    URL.revokeObjectURL(url);
  }
}

async function locate(bitmap, signal) {
  const [width, height] = detectorSize(bitmap.width, bitmap.height);
  let small;
  try {
    small = await resized(bitmap, width, height, signal);
    return await runWorker("./photo-worker.js", signal, (worker) => {
      if (small.close) {
        try {
          worker.postMessage(small, [small]);
          return;
        } catch {
          // Some mobile browsers decode ImageBitmaps but cannot transfer them.
          small.close();
          small = drawToCanvas(bitmap, width, height);
        }
      }
      const pixels = small.getContext("2d").getImageData(0, 0, width, height).data;
      worker.postMessage({ width, height, pixels }, [pixels.buffer]);
    });
  } catch {
    checkActive(signal);
    return { unavailable: true };
  } finally {
    if (small) releasePhoto(small);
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
  checkActive(signal);
  const bitmap = await decode(file, signal);
  return fitBitmap(bitmap, signal, onDetect);
}

// Own the decoded pixels until we return them to the caller. A second
// attempt after a download failure never has to reopen a provider file.
export async function fitBitmap(bitmap, signal, onDetect) {
  try {
    checkActive(signal);
    onDetect();
    const detection = await locate(bitmap, signal);
    checkActive(signal);
    if (detection.poses?.length > 1) throw new Error("Choose a photo with just one person.");
    const { width, height } = bitmap;
    try {
      if (detection.unavailable)
        throw new RangeError(
          detection.downloadFailed
            ? "Couldn’t download the pose detector. Check your connection."
            : "Couldn’t start the pose detector on this device.",
        );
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
        retryable: !!detection.unavailable,
      };
    }
  } catch (err) {
    releasePhoto(bitmap);
    throw err;
  }
}

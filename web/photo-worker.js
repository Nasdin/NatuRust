// One local inference per worker. Terminating it also frees the detector's
// separate WebAssembly heap, including image scratch space.
import { PoseLandmarker } from "@mediapipe/tasks-vision";

const local = (name) => new URL("./" + name + self.location.search, self.location.href).href;
const wasmLoaderPath = local("vision_wasm_internal.js");
const wasmBinaryPath = local("vision_wasm_internal.wasm");
const modelAssetPath = local("pose-lite.task");

// Only fetch the two static inputs with a fixed, credential-free GET. In
// particular, do not forward request bodies or headers produced by the runtime.
// Disable Emscripten's synchronous network fallback in this worker.
// A failed local WASM fetch should go to manual placement.
self.XMLHttpRequest = undefined;
const download = self.fetch.bind(self);
let downloadFailed = false;
self.fetch = async (input, options) => {
  const url = new URL(input.url || input, self.location.href).href;
  if (
    ![wasmBinaryPath, modelAssetPath].includes(url) ||
    (options?.method ?? input.method ?? "GET") !== "GET"
  )
    throw new Error("Unexpected network request in local detector");
  try {
    const response = await download(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error("Missing detector asset");
    return response;
  } catch (error) {
    downloadFailed = true;
    throw error;
  }
};

self.onmessage = async ({ data }) => {
  let detector, out;
  try {
    // A worker has no document. The library's automatic canvas selection
    // can try document.createElement on iOS browsers without a Version token.
    const canvas = new OffscreenCanvas(1, 1);
    const pic = data.pixels ? new ImageData(data.pixels, data.width, data.height) : data;
    detector = await PoseLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      {
        canvas,
        baseOptions: { modelAssetPath, delegate: "CPU" },
        runningMode: "IMAGE",
        numPoses: 3,
        outputSegmentationMasks: true,
        minPoseDetectionConfidence: 0.39,
        minPosePresenceConfidence: 0.42,
      },
    );
    out = detector.detect(pic);
    const m = out.landmarks.length === 1 && out.segmentationMasks?.[0];
    const mask = m ? { width: m.width, height: m.height, values: m.getAsFloat32Array().slice() } : null;
    // No facial landmarks are needed. Return only joints used by the fit.
    const joints = (rows) =>
      rows.map((p) =>
        p.map(({ x, y, z, visibility }, i) => (i >= 11 && i <= 24 ? { x, y, z, visibility } : null)),
      );
    self.postMessage(
      { poses: joints(out.landmarks), world: joints(out.worldLandmarks), mask },
      mask ? [mask.values.buffer] : [],
    );
  } catch {
    self.postMessage({ unavailable: true, downloadFailed });
  } finally {
    data.close?.();
    out?.close();
    detector?.close();
  }
};

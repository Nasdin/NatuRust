// Loaded only when a visitor asks for a local workflow.
import { strToU8, zipSync } from "fflate";
import { asset } from "./assets.js";
import { tableMotion } from "./path.js";

export const localRunner = typeof __MOTION_RUNNER__ === "string" ? __MOTION_RUNNER__ : null;
export const json = (value) => strToU8(JSON.stringify(value, null, 2));
export const modelInfo = (m) =>
  "  models/" + m.directory + "/" + m.name + "\n  " + m.url + "\n  SHA-256 " + m.hash;

// Don't reuse the legacy knit file when ComfyUI already has it in input/.
export function pictureName(sample) {
  return "naturust-" + (sample === "counter" ? "counter-satin" : sample) + ".png";
}

export async function examplePortrait(motion, signal) {
  signal.throwIfAborted();
  const sample = motion === 12 ? "counter" : tableMotion(motion) ? "table" : "jersey";
  const response = await fetch(asset("./" + sample + ".png"), { signal });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png"))
    throw new Error("Sample portrait unavailable");
  const portrait = new Uint8Array(await response.arrayBuffer());
  return { sample, portrait };
}

export function archive(files) {
  const bytes = zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) });
  return new Blob([bytes], { type: "application/zip" });
}

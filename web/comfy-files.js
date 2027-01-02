// Loaded only when a visitor asks for a local workflow.
import { strToU8, zipSync } from "fflate";
import { asset } from "./assets.js";
import { tableMotion } from "./path.js";

export const localScripts =
  typeof __MOTION_SCRIPTS_JSON__ === "string" ? JSON.parse(__MOTION_SCRIPTS_JSON__) : {};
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

export function archive(files, instructions, { models, runner, review, preview }, original, frames) {
  if (models) {
    files["get_models.py"] = strToU8(models);
    const hd = files["refine/motion-h3-refine.json"];
    instructions += `
Optional model setup (Python 3.10+ and curl). Review the model terms first.
Replace MODELS with the path to your existing ComfyUI/models folder.
  python get_models.py "MODELS"             Check files and disk space offline.
  python get_models.py "MODELS" --download  Fetch and verify missing weights.
${hd ? "Add --hd to both commands for the second pass.\n" : ""}Repeat an interrupted download to resume. Refresh the model list in ComfyUI.
`;
  }
  if (review) {
    files["review/compare.py"] = strToU8(review.compare);
    files["review/counter-report.html"] = strToU8(review.template);
    files["review/icon.svg"] = strToU8(review.icon);
    instructions += `
Save the MP4 and a side-by-side comparison in one run
  python run.py --run --review take-01
Use a new folder name. This queues one render. For an existing run.py job,
use --resume JOB_ID instead of --run. Open take-01/index.html offline.
This option requires ffmpeg with libx264 and ffprobe on PATH.

Compare your result with the original 226-frame recording
  python review/compare.py "RESULT.mp4" --visual --report check.html
Replace RESULT.mp4 with the path to the finished 24 fps clip. Run this from
the extracted folder with Python 3.10+, ffmpeg (libx264) and ffprobe.
For the default fixed-camera Counter shot in blue satin, replace --visual
with --satin to estimate the hand and neckline paths by colour.
Open check.html in your browser. It works offline and embeds both videos.
Keep the report subject to the same sharing restrictions as the result.
`;
  }
  if (preview) {
    if (!Object.hasOwn(files, original) || !/^(?:input|review)\/[\w-]+\.(?:mp4|webm)$/.test(original))
      throw new Error("Missing recording for comparison");
    files["compare.html"] = strToU8(
      preview.replace("ORIGINAL_FILE", original).replace("FRAME_COUNT", String(frames)),
    );
    instructions += `
Quick comparison without a terminal
  Open compare.html from the extracted folder and choose the ComfyUI MP4.
  The original is ${original}. Choose it manually if your browser
  blocks local files. Pause to step through the two clips at 24 fps.
  The browser checks length only. Both files stay on your device.
`;
  }
  files["README.txt"] = strToU8(instructions);
  if (runner) files["run.py"] = strToU8(runner);
  const bytes = zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) });
  return new Blob([bytes], { type: "application/zip" });
}

// Loaded only for an explicit ComfyUI export. No photos supplied by the
// visitor, project paths or credentials are needed to run this workflow.
import { strToU8, zipSync } from "fflate";
import workflow from "../comfyui/motion-h3.json" with { type: "json" };
import extended from "../comfyui/counter-h3.json" with { type: "json" };
import extendedApi from "../comfyui/counter-h3.api.json" with { type: "json" };
import { asset } from "./assets.js";
import { tableMotion } from "./path.js";
import { longFrames, shortFrames, takeSize } from "./take.js";

const localRunner = typeof __MOTION_RUNNER__ === "string" ? __MOTION_RUNNER__ : null;

export function packTake(video, portrait, filename, sample, frames = shortFrames, runner = localRunner) {
  const [width, height] = takeSize(frames);
  const long = frames === longFrames;
  const graph = structuredClone(long ? extended : workflow);
  const node = (type) => graph.nodes.find((n) => n.type === type);
  const reference = "MiniMaxH3ReferenceToVideo";
  if (long && sample !== "counter") {
    node(reference).widgets_values[0] = workflow.nodes.find(
      (n) => n.type === reference,
    ).widgets_values[0];
  }
  node("LoadVideo").widgets_values[0] = filename;
  const picture = "naturust-" + sample + ".png";
  node("LoadImage").widgets_values[0] = picture;
  const apiFiles = {};
  if (long) {
    const api = structuredClone(extendedApi);
    for (const type of ["LoadVideo", "LoadImage", reference]) {
      const { id, widgets_values } = node(type);
      const field = type === reference ? "prompt" : type === "LoadVideo" ? "file" : "image";
      api[id].inputs[field] = widgets_values[0];
    }
    apiFiles["api/motion-h3.api.json"] = strToU8(JSON.stringify(api, null, 2));
    if (runner) apiFiles["run.py"] = strToU8(runner);
  }
  const weights = graph.nodes.flatMap((n) => n.properties.models ?? []);
  const models = weights
    .map((m) => "  models/" + m.directory + "/" + m.name + "\n  " + m.url)
    .join("\n");
  const instructions = `NatuRust – NeDO | Motion Lab → ComfyUI

1. Copy the two files in input/ into ComfyUI/input/.
2. Update ComfyUI and put the ${weights.length} files listed below in ComfyUI/models/.
3. Refresh ComfyUI. Drag motion-h3.json onto the canvas.
4. Check the inputs. Video 1 is ${filename}.
   It has ${frames} frames at 24 fps, ${width} x ${height}.
   Picture 1 is a sample portrait of a fictional adult. Replace it in
   Load Image with your own fictional adult character in opaque clothing.
5. Edit the prompt as needed and select Run. Look in output/NatuRust/.

This workflow uses MiniMax H3 on your hardware. It contains no weights
or keys. The video model interprets the pose, timing and camera movement.
If it copies the grid, record the same movement in Solid mode.
${long ? "All 226 frames go straight to H3. No hold or trim is needed.\nThe API graph in api/ is optional. Use the top-level JSON in the editor.\nThe first pass also saves a video latent in output/NatuRust/latents/." : "The graph adds four hold frames for H3 and trims the result to 5 s."}
The filename identifies AI-generated output. Disclose this when sharing.
Check the MiniMax H3 license before use. Section V.4 also restricts where
outputs may be displayed. https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE
The portrait was created with OpenAI ImageGen.
${
  runner
    ? `
Optional local command (Python 3.10 or later, ComfyUI already running)
  python run.py           Check this starter and list any missing models.
  python run.py --run     Send both files to 127.0.0.1 and queue one local render.
  python run.py --help    Use a different port, guide, portrait or prompt.
No API key or custom node is needed. The script does not download models.
`
    : ""
}

Setup and licenses
https://github.com/Nasdin/NatuRust-Nedo/blob/main/comfyui/README.md

${models}
`;
  const bytes = zipSync(
    {
      "README.txt": strToU8(instructions),
      "motion-h3.json": strToU8(JSON.stringify(graph, null, 2)),
      ...apiFiles,
      ["input/" + filename]: video,
      ["input/" + picture]: portrait,
    },
    { level: 0, mtime: new Date(2000, 0, 1) },
  );
  return new Blob([bytes], { type: "application/zip" });
}

export async function motionBundle(blob, kind, motion, signal, frames = shortFrames) {
  signal.throwIfAborted();
  const sample = motion === 12 ? "counter" : tableMotion(motion) ? "table" : "jersey";
  const response = await fetch(asset("./" + sample + ".png"), { signal });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png"))
    throw new Error("Sample portrait unavailable");
  const portrait = new Uint8Array(await response.arrayBuffer());
  const video = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const ext = blob.type === "video/mp4" ? "mp4" : "webm";
  return packTake(video, portrait, "naturust-" + kind + "-" + Date.now() + "." + ext, sample, frames);
}

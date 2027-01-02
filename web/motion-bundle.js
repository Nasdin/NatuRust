// Loaded only for an explicit ComfyUI export. No photos supplied by the
// visitor, project paths or credentials are needed to run this workflow.
import workflow from "../comfyui/motion-h3.json" with { type: "json" };
import extended from "../comfyui/counter-h3.json" with { type: "json" };
import extendedApi from "../comfyui/counter-h3.api.json" with { type: "json" };
import refinement from "../comfyui/counter-h3-refine.json" with { type: "json" };
import refinementApi from "../comfyui/counter-h3-refine.api.json" with { type: "json" };
import { archive, examplePortrait, json, localScripts, modelInfo, pictureName } from "./comfy-files.js";
import { longFrames, shortFrames, takeSize } from "./take.js";

const upscaler = refinement.nodes.find((n) => n.type === "LatentUpscaleModelLoader").properties
  .models[0];

export function packTake(
  video,
  portrait,
  filename,
  sample,
  frames = shortFrames,
  scripts = localScripts,
) {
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
  const picture = pictureName(sample);
  node("LoadImage").widgets_values[0] = picture;
  const apiFiles = {};
  if (long) {
    const api = structuredClone(extendedApi);
    const hd = structuredClone(refinement);
    const hdApi = structuredClone(refinementApi);
    for (const [type, field] of [
      ["LoadVideo", "file"],
      ["LoadImage", "image"],
      [reference, "prompt"],
    ]) {
      const { id, widgets_values } = node(type);
      const same = hd.nodes.find((n) => n.type === type);
      const value = widgets_values[0];
      api[id].inputs[field] = value;
      same.widgets_values[0] = value;
      hdApi[same.id].inputs[field] = value;
    }
    apiFiles["api/motion-h3.api.json"] = json(api);
    apiFiles["api/motion-h3-refine.api.json"] = json(hdApi);
    apiFiles["refine/motion-h3-refine.json"] = json(hd);
  }
  const weights = graph.nodes.flatMap((n) => n.properties.models ?? []);
  const models = weights.map(modelInfo).join("\n");
  const hdSteps = `All 226 frames go straight to H3. The first pass saves a video latent.

Optional 992 × 1472 pass in the editor
  Install the extra model at the end of this file. Copy the .latent file for
  this take from output/NatuRust/latents/ to ComfyUI/input/ and name the copy
  naturust-satin-226.latent. Refresh ComfyUI. Open refine/motion-h3-refine.json.
  Check the three inputs. Keep the same portrait, video and prompt as the first
  pass. Run to save a separate, higher-resolution MP4. Use api/ only for scripts.`;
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
${long ? hdSteps : "The graph adds four hold frames for H3 and trims the result to 5 s."}
The filename identifies AI-generated output. Disclose this when sharing.
Check the MiniMax H3 license before use. Section V.4 also restricts where
outputs may be displayed. https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE
The portrait was created with OpenAI ImageGen.
${
  long && scripts.runner
    ? `
Optional local command (Python 3.10 or later, ComfyUI already running)
  python run.py           Check this starter and list any missing models.
  python run.py --run     Queue the first pass on 127.0.0.1.
  python run.py --hd      Check the requirements for both passes.
  python run.py --hd --run         Run both in order. No file copying needed.
  python run.py --refine ID --run  Use an existing first-pass job ID for HD.
  python run.py --help    Use a different port, guide, portrait or prompt.
No API key or custom node is needed. The script does not download models.
`
    : ""
}

Setup and licenses
https://github.com/Nasdin/NatuRust-Nedo/blob/main/comfyui/README.md

${models}
${long ? "\nOnly for the optional HD pass\n" + modelInfo(upscaler) : ""}
`;
  return archive(
    {
      "motion-h3.json": json(graph),
      ...apiFiles,
      ["input/" + filename]: video,
      ["input/" + picture]: portrait,
    },
    instructions,
    long ? scripts : { models: scripts.models, preview: scripts.preview },
    "input/" + filename,
    frames,
  );
}

export async function motionBundle(blob, kind, motion, signal, frames = shortFrames) {
  const { sample, portrait } = await examplePortrait(motion, signal);
  const video = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const ext = blob.type === "video/mp4" ? "mp4" : "webm";
  return packTake(video, portrait, "naturust-" + kind + "-" + Date.now() + "." + ext, sample, frames);
}

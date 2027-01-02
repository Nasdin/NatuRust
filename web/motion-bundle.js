// Loaded only for an explicit ComfyUI export. No photos supplied by the
// visitor, project paths or credentials are needed to run this workflow.
import { strToU8, zipSync } from "fflate";
import workflow from "../comfyui/motion-h3.json" with { type: "json" };
import { asset } from "./assets.js";
import { tableMotion } from "./path.js";

export function packTake(video, portrait, filename, sample) {
  const graph = structuredClone(workflow);
  const node = (type) => graph.nodes.find((n) => n.type === type);
  node("LoadVideo").widgets_values[0] = filename;
  const picture = "naturust-" + sample + ".png";
  node("LoadImage").widgets_values[0] = picture;
  const models = graph.nodes
    .flatMap((n) => n.properties.models ?? [])
    .map((m) => "  models/" + m.directory + "/" + m.name + "\n  " + m.url)
    .join("\n");
  const instructions = `NatuRust – NeDO | Motion Lab → ComfyUI

1. Copy the two files in input/ into ComfyUI/input/.
2. Update ComfyUI and put the five files listed below in ComfyUI/models/.
3. Refresh ComfyUI. Drag motion-h3.json onto the canvas.
4. Check the inputs. Video 1 is ${filename}, your 5 s motion reference.
   Picture 1 is a sample portrait of a fictional adult. Replace it in
   Load Image with your own fictional adult character in opaque clothing.
5. Edit the prompt as needed and select Run. Look in output/NatuRust/.

This workflow uses MiniMax H3 on your hardware. It contains no weights
or keys. The video model interprets the pose, timing and camera movement.
If it copies the grid, record the same movement in Solid mode.
The graph adds four hold frames for H3 and trims the result to 5 s.
The filename identifies AI-generated output. Disclose this when sharing.
Review model terms before use. The portrait was created with OpenAI ImageGen.

Setup and licenses
https://github.com/Nasdin/NatuRust-Nedo/blob/main/comfyui/README.md

${models}
`;
  const bytes = zipSync(
    {
      "README.txt": strToU8(instructions),
      "motion-h3.json": strToU8(JSON.stringify(graph, null, 2)),
      ["input/" + filename]: video,
      ["input/" + picture]: portrait,
    },
    { level: 0, mtime: new Date(2000, 0, 1) },
  );
  return new Blob([bytes], { type: "application/zip" });
}

export async function motionBundle(blob, kind, motion, signal) {
  signal.throwIfAborted();
  const sample = tableMotion(motion) ? "table" : "jersey";
  const response = await fetch(asset("./" + sample + ".png"), { signal });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png"))
    throw new Error("Sample portrait unavailable");
  const portrait = new Uint8Array(await response.arrayBuffer());
  const video = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const ext = blob.type === "video/mp4" ? "mp4" : "webm";
  return packTake(video, portrait, "naturust-" + kind + "-" + Date.now() + "." + ext, sample);
}

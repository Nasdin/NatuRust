import workflow from "../comfyui/counter-wan.json" with { type: "json" };
import template from "../comfyui/counter-wan.api.json" with { type: "json" };
import { archive, examplePortrait, json, localScripts, modelInfo, pictureName } from "./comfy-files.js";
import { longFrames } from "./take.js";

// Derive the name from the recording so a second take in ComfyUI's input
// folder cannot silently reuse the first. The site ships a real browser take.
export async function packWan(control, portrait, ext, sample, original, scripts = localScripts) {
  if (ext !== "mp4" && ext !== "webm") throw new Error("Unsupported outline video");
  if (!original?.bytes?.byteLength || !["mp4", "webm"].includes(original.ext))
    throw new Error("Missing original recording");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", control));
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const filename = "naturust-outline-" + hash.slice(0, 20) + "." + ext;
  const graph = structuredClone(workflow);
  const api = structuredClone(template);
  const set = (id, key, value) => {
    graph.nodes.find((n) => n.id === id).widgets_values[0] = value;
    api[id].inputs[key] = value;
  };
  const picture = pictureName(sample);
  set(7, "image", picture);
  set(8, "file", filename);
  if (sample !== "counter")
    set(
      5,
      "text",
      "A continuous live-action shot of the fictional adult in the reference portrait. Follow the body pose, camera, gestures and timing of the moving outlines. Preserve the face, hair, opaque clothing and setting in the picture throughout. Natural skin texture, soft directional light, physically plausible folds and contact shadows.",
    );
  const weights = graph.nodes.flatMap((n) => n.properties.models ?? []);
  const instructions = `NatuRust – NeDO | Motion Lab → Wan 2.1 VACE 1.3B

Use a current ComfyUI installation with native Wan VACE nodes.
This local workflow contains no weights, credentials or custom nodes.

1. Put the three weights listed below in their ComfyUI model directories.
2. Copy the two files in input/ into ComfyUI/input/ and refresh ComfyUI.
3. Open motion-wan.json in the editor. The JSON under api/ is for scripts.
4. Check the character in 02 and the outlines in 03. To change the character,
   select a portrait of a fictional adult in opaque clothing at a similar
   camera angle. Edit the positive prompt in 01 to match the action and set.
5. Run. Look for the AI-generated MP4 under output/NatuRust/. Check faces,
   hand contact, timing and fabric before sharing. Label generated footage.

The outline video is ${filename}. It contains the first 225 frames of a
226-frame take, at 480 × 704 and 24 fps. The 226th output frame holds the
last generated frame. The sample portrait was created with OpenAI ImageGen.

Terminal option with Python 3.10+ and ComfyUI already running
  python run.py             Check local inputs, nodes and model names.
  python run.py --run       Queue one render on 127.0.0.1.
  python run.py --help      Use another port, prompt or portrait.
Outline SHA-256
${hash}

Workflow, model terms and timing checks
https://github.com/Nasdin/NatuRust-Nedo/blob/main/comfyui/wan.md

${weights.map(modelInfo).join("\n")}
`;
  const source = "review/original." + original.ext;
  const files = {
    "motion-wan.json": json(graph),
    "api/motion-wan.api.json": json(api),
    ["input/" + filename]: control,
    ["input/" + picture]: portrait,
    // Preserve the exact recording for review. Only the two files in input/
    // go to ComfyUI. The outline encoder may use a different container.
    [source]: original.bytes,
  };
  return archive(files, instructions, scripts, source, longFrames);
}

export async function wanBundle(engine, blob, motion, signal, progress) {
  signal.throwIfAborted();
  const { sample, portrait } = await examplePortrait(motion, signal);
  const { outlineClip } = await import("./outline-clip.js");
  const control = await outlineClip(engine, blob, signal, progress);
  const video = new Uint8Array(await control.arrayBuffer());
  const bytes = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const ext = control.type === "video/mp4" ? "mp4" : "webm";
  return packWan(video, portrait, ext, sample, {
    bytes,
    ext: blob.type === "video/mp4" ? "mp4" : "webm",
  });
}

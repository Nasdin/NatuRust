// Pure, local customization. The package never needs any cloud credentials.
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { action } from "./minimax.js";

import { framing, references } from "./shots.js";
const outfits = {
  aria: "a pale ice-blue satin dinner dress and white drop earrings at a warm reception",
  ruby: "an opaque ruby-red satin evening gown at a candlelit dinner",
  terrace: "a draped emerald satin dress on a terrace at dusk",
  custom: "the same outfit as the portrait, in the original setting",
};

export function customizeKit(
  bytes,
  guide,
  { look, motion, volume, condition, softness, damping, speed },
  jpeg,
) {
  if (!Object.hasOwn(framing, look) || !Number.isInteger(motion) || !action[motion])
    throw new Error("Choose a portrait and motion first.");
  const outfit = outfits[look];
  const { u: x, v: y, span } = framing[look];
  const kit = unzipSync(bytes);
  let image = look + ".png";
  if (look === "custom") {
    if (!jpeg?.length) throw new Error("Missing the generated portrait.");
    image = "portrait.jpg";
    kit["input/" + image] = jpeg;
  }
  if (!kit["input/" + image] || !guide?.length)
    throw new Error("The guide or portrait is missing. Download the starter kit and try again.");
  const movie = "motion-24.mp4";
  kit["input/" + movie] = guide;
  const subject = "The fictional 35-year-old woman in " + outfit + " is " + action[motion] + ".";
  const framingPrompt =
    "Realistic fabric and gentle expression. One continuous waist-up shot. The camera stays still. Her outfit remains fully opaque and in place.";
  const ltx = subject + " " + framingPrompt;
  const recorded = motion === 4 && speed === 1 ? references[look] : null;
  const reference =
    recorded?.prompt ??
    "Use <Picture 1> for the woman, her clothes and the setting. Follow <Video 1> for movement and timing only. " +
      ltx;
  for (const path of ["02-portrait-to-video", "03-minimax-h3-reference"]) {
    const uiPath = "workflows/" + path + ".json";
    const apiPath = "workflows/api/" + path + ".json";
    const graph = JSON.parse(strFromU8(kit[uiPath]));
    const api = JSON.parse(strFromU8(kit[apiPath]));
    for (const node of graph.nodes) {
      const inputs = api[node.id].inputs;
      const edit = (name, index, value) => {
        if (!(name in inputs) || node.widgets_values[index] !== inputs[name])
          throw new Error("This kit has changed. Refresh the site and try again.");
        inputs[name] = node.widgets_values[index] = value;
      };
      switch (node.type) {
        case "LoadImage":
          edit("image", 0, image);
          break;
        case "LoadVideo":
          edit("file", 0, movie);
          break;
        case "CLIPTextEncode":
          edit("text", 0, ltx);
          break;
        case "MiniMaxH3ReferenceToVideo":
          edit("prompt", 0, reference);
          break;
        case "RandomNoise":
          if (recorded) edit("noise_seed", 0, recorded.seed);
          break;
        case "NatuRustFilm":
          edit("volume_ml", 2, String(volume));
          edit("support", 3, condition);
          edit("softness", 4, softness);
          edit("damping", 5, damping);
          edit("center_x", 6, x);
          edit("center_y", 7, y);
          edit("view_width_mm", 8, span);
          break;
      }
    }
    kit[uiPath] = strToU8(JSON.stringify(graph, null, 2) + "\n");
    kit[apiPath] = strToU8(JSON.stringify(api, null, 2) + "\n");
  }
  kit["SHOT.md"] = strToU8(
    [
      "# Your NatuRust shot",
      "",
      "AI-generated portrait · fictional adult · local ComfyUI project",
      "",
      "Start with README.md for installation and model terms. Workflow 03 pairs " +
        image +
        " with " +
        movie +
        " at 24 fps. Workflow 02 uses the portrait and text, then applies the Rust simulation.",
      "",
      "The H3 guide has 120 motion frames plus four repeated frames. A video model can change the movement. Inspect its result before adding extra motion in workflow 01.",
      "",
      "## Settings",
      "",
      subject,
      "",
      "Playback " +
        speed +
        "×, volume " +
        volume +
        " mL per side, support " +
        condition +
        ", softness " +
        softness +
        ", damping " +
        damping +
        ".",
      "Initial bodice centre (" +
        x +
        ", " +
        y +
        "), view width " +
        span +
        " mm. Check alignment with the mesh enabled.",
      "",
    ].join("\n"),
  );
  return zipSync(kit, { level: 0 });
}

// Pure, local customization. The package never needs any cloud credentials.
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { action, glassDirection } from "./minimax.js";
import { shotLighting } from "./lighting.js";

import { framing, references, directions } from "./shots.js";
const outfits = {
  silk: "an opaque silver-blue satin dress with a low draped neckline in a blue studio, in a close waist-up view from slightly above",
  table:
    "a fitted opaque burgundy satin dress in a warm kitchen, one hand on a folded ivory cloth on a wooden table",
  ruby: "an opaque ruby-red satin evening gown at a candlelit reception",
  terrace: "a draped emerald satin dress on a terrace at dusk",
  custom: "the same outfit as the portrait, in the original setting",
};

export function customizeKit(
  bytes,
  guide,
  {
    look,
    motion,
    volume,
    condition,
    softness,
    damping,
    speed,
    take,
    nedo = true,
    slack,
    outfit: cut,
    ...settings
  },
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
  const subject = take
    ? "The fully clothed fictional 35-year-old woman follows the movements of the clothed 3D figure in the recorded video."
    : "The fictional 35-year-old woman in " + outfit + " is " + action[motion] + ".";
  const framingPrompt =
    "Realistic fabric and gentle expression. One continuous waist-up shot. The camera stays still. Her outfit remains fully opaque and in place.";
  const exact = motion === directions[look]?.motion ? directions[look] : null;
  const ltx = exact?.prompt ?? subject + " " + framingPrompt;
  // Close-ups and the wider kitchen portrait use the tested frame-zero
  // reference at 576 x 864, also for a recorded take. Ruby's frame-47
  // anchor is only valid with the timing of the original lean.
  const anchored = ["silk", "table"].includes(look);
  const recorded =
    !take && speed === 1 && ((motion === 4 && look === "ruby") || (anchored && motion === 6))
      ? references[look]
      : null;
  const pane = glassDirection({ take, glass: settings.glass });
  const reference = take
    ? "Recreate the fully clothed woman and setting from <Picture 1>. Follow the exact timing, changing pose and camera motion of the 3D character in <Video 1>. Keep her original opaque outfit and features consistent. One continuous live-action shot."
    : (recorded?.prompt ??
      "Use <Picture 1> for the woman, her clothes and the setting. Follow <Video 1> for movement and timing only. " +
        ltx);
  for (const path of ["02-portrait-to-video", "03-minimax-h3-reference"]) {
    const uiPath = "workflows/" + path + ".json";
    const apiPath = "workflows/api/" + path + ".json";
    let base = path;
    if (path.startsWith("02-") && exact) base = look === "silk" ? "02c-ltx-silk" : "02b-ltx-table";
    if (path.startsWith("03-") && (anchored || recorded?.anchor != null)) {
      base =
        look === "table"
          ? "03c-minimax-h3-table"
          : look === "silk"
            ? "03d-minimax-h3-silk"
            : "03b-minimax-h3-ruby";
    }
    const graph = JSON.parse(strFromU8(kit["workflows/" + base + ".json"]));
    const api = JSON.parse(strFromU8(kit["workflows/api/" + base + ".json"]));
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
          edit("prompt", 0, pane ? reference + " " + pane : reference);
          break;
        case "SolidMask":
          if (node.id === 16 && exact) {
            edit("width", 1, exact.mask[2]);
            edit("height", 2, exact.mask[3]);
          }
          break;
        case "MaskComposite":
          if (exact) {
            edit("x", 0, exact.mask[0]);
            edit("y", 1, exact.mask[1]);
          }
          break;
        case "SamplerCustom":
          if (exact) edit("noise_seed", 1, exact.seed);
          break;
        case "RandomNoise":
          if (recorded) edit("noise_seed", 0, recorded.seed);
          break;
        case "SaveVideo":
          if (path.startsWith("03-")) edit("filename_prefix", 0, "NatuRust/AI-generated-H3-" + look);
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
      "# Your NatuRust – NeDO shot",
      "",
      (look === "custom" ? "Your portrait" : "AI-generated portrait · fictional adult") +
        " · local ComfyUI project",
      "",
      "Start with README.md for installation and model terms. Workflow 03 pairs " +
        image +
        " with " +
        movie +
        " at 24 fps. Workflow 02 uses the portrait and text, then applies the Rust simulation.",
      "",
      "In ComfyUI open workflows/03-minimax-h3-reference.json for this guide. Numbered variants such as 03d are fixed examples. Workflow 02 is an independent image-to-video option and does not take motion from the MP4.",
      "",
      "The H3 guide has 120 motion frames plus four repeated frames. A video model can change the movement. Inspect its result before adding extra motion in workflow 01.",
      "",
      "## Initial guide settings",
      "",
      shotLighting(settings),
      ...(pane
        ? [
            "",
            "A transparent glass pane is part of this recorded guide. Workflow 03 includes its motion in the prompt.",
          ]
        : []),
      "",
      "NeDO refinement " +
        (nedo ? "on" : "off") +
        (cut ? ", outfit " + cut : "") +
        (slack != null ? ", drape " + Math.round(100 * slack) + "%" : "") +
        ".",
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

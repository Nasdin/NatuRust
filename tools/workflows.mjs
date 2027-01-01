// Regenerate both the editable ComfyUI workflows and the headless API
// examples from one set of values and links. Run with node tools/workflows.mjs.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import { framing, directions } from "../web/shots.js";
import { h3Video, h3Portrait, modelFiles } from "./minimax-workflows.mjs";

const dir = fileURLToPath(new URL("../comfyui/workflows/", import.meta.url));
await mkdir(join(dir, "api"), { recursive: true });
const model = "ltxv-2b-0.9.8-distilled.safetensors";
const encoder = "t5xxl_fp16.safetensors";
const fps = 24;
const direction =
  "A waist-up shot of a smiling woman in her mid thirties at an evening reception. She wears an opaque pale ice-blue satin dress and white earrings. She sways gently from side to side, leans forward with a little laugh, then returns to standing. She blinks and smiles warmly. Her shoulders and earrings move naturally. Soft golden lamps in the background, realistic fabric. A locked camera, one continuous shot, normal speed.";

function workflow(variant) {
  const generative = variant !== "track";
  const look = variant.startsWith("ltx-") ? variant.slice(4) : "aria";
  const shot = variant.startsWith("ltx-") ? directions[look] : null;
  const subject = look + ".png";
  const seed = shot?.seed ?? 42;
  const [x, y, w, h] = shot?.mask ?? [];
  const nodes = [],
    links = [],
    api = {};
  function node(
    id,
    type,
    title,
    pos,
    size,
    ports,
    outputs,
    values = {},
    widgets = Object.values(values),
  ) {
    const inputs = ports.map(([name, kind, upstream, slot = 0, widget = false], port) => {
      const input = { name, type: kind, link: null };
      if (widget) input.widget = { name };
      if (name.includes(".")) {
        input.label = name.split(".")[1];
        input.shape = 7;
      }
      if (upstream != null) {
        const source = nodes.find((n) => n.id === upstream);
        if (source.outputs[slot].type !== kind) throw Error("Bad link for " + name);
        input.link = links.length + 1;
        source.outputs[slot].links.push(input.link);
        links.push([input.link, upstream, slot, id, port, kind]);
        values[name] = [String(upstream), slot];
      }
      return input;
    });
    const info = {
      id,
      type,
      title,
      pos,
      size,
      flags: {},
      order: nodes.length,
      mode: 0,
      inputs,
      outputs: outputs.map(([name, kind], slot_index) => ({
        name,
        type: kind || name,
        links: [],
        slot_index,
      })),
      properties: { "Node name for S&R": type },
      widgets_values: widgets,
    };
    if (type === "NatuRustFilm") {
      info.color = "#493227";
      info.bgcolor = "#34241e";
    }
    const models = modelFiles(type, values);
    if (models.length) info.properties.models = models;
    nodes.push(info);
    api[id] = { class_type: type, inputs: values, _meta: { title } };
  }
  function film(source, x, y, clock) {
    const { u, v, span } = generative ? framing[look] : { u: 0.5, v: 0.58, span: 565 };
    const opts = {
      fps,
      adult_avatar: true,
      volume_ml: "400",
      support: "bra",
      softness: 1,
      damping: 1,
      center_x: u,
      center_y: v,
      view_width_mm: span,
      show_mesh: !generative,
      motion: "tracked",
    };
    node(
      20,
      "NatuRustFilm",
      "NatuRust · Garment Motion",
      [x, y],
      [315, 390],
      [
        ["images", "IMAGE", source],
        ["fps", "FLOAT", clock, 2, true],
      ],
      [
        ["images", "IMAGE"],
        ["tip_motion_csv", "STRING"],
      ],
      opts,
    );
  }
  function save(start, source, x, y, stem, clock) {
    node(
      start,
      "CreateVideo",
      "Assemble frames",
      [x, y],
      [282, 218],
      [
        ["images", "IMAGE", source],
        ["audio", "AUDIO", clock, 1],
        ["fps", "FLOAT", clock, 2, true],
      ],
      [["VIDEO"]],
      { fps },
    );
    node(
      start + 1,
      "SaveVideo",
      "Save " + stem + " · MP4",
      [x + 332, y],
      [322, 475],
      [["video", "VIDEO", start]],
      [["VIDEO"]],
      { filename_prefix: "NatuRust/" + stem, format: "mp4", "format.codec": "auto" },
    );
  }
  if (variant === "h3-video") h3Video(node, save);
  else if (variant === "h3-ruby") h3Video(node, save, "ruby");
  else if (variant === "h3-table") h3Video(node, save, "table");
  else if (variant === "h3-silk") h3Video(node, save, "silk");
  else if (variant === "h3-portrait") h3Portrait(node);
  else if (!generative) {
    node(1, "LoadVideo", "01 · Load the motion guide", [0, 0], [290, 480], [], [["VIDEO"]], {
      file: "bounce.mp4",
    });
    node(
      2,
      "GetVideoComponents",
      "02 · Frames and timing",
      [345, 0],
      [232, 140],
      [["video", "VIDEO", 1]],
      [
        ["images", "IMAGE"],
        ["audio", "AUDIO"],
        ["fps", "FLOAT"],
        ["bit_depth", "COMBO"],
        ["color_space", "COMBO"],
      ],
    );
    film(2, 640, 0, 2);
    save(21, 20, 1020, 0, "simulated", 2);
  } else {
    node(
      1,
      "LoadImage",
      "01 · Choose an adult AI portrait",
      [0, 550],
      [316, 448],
      [],
      [["IMAGE"], ["MASK"]],
      { image: subject },
      [subject, "image"],
    );
    node(
      2,
      "CheckpointLoaderSimple",
      "LTX-Video · Distilled",
      [0, 0],
      [354, 122],
      [],
      [["MODEL"], ["CLIP"], ["VAE"]],
      { ckpt_name: model },
    );
    node(3, "CLIPLoader", "T5 text encoder", [0, 228], [354, 130], [], [["CLIP"]], {
      clip_name: encoder,
      type: "ltxv",
      device: shot ? "default" : "cpu",
    });
    node(
      4,
      "CLIPTextEncode",
      "02 · Scene and motion",
      [403, 186],
      [376, 236],
      [["clip", "CLIP", 3]],
      [["CONDITIONING"]],
      { text: shot?.prompt ?? direction },
    );
    node(
      5,
      "ConditioningZeroOut",
      "Neutral conditioning",
      [432, 478],
      [272, 66],
      [["conditioning", "CONDITIONING", 4]],
      [["CONDITIONING"]],
    );
    node(
      6,
      "LTXVImgToVideo",
      "03 · Portrait to video",
      [840, 211],
      [294, 278],
      [
        ["positive", "CONDITIONING", 4],
        ["negative", "CONDITIONING", 5],
        ["vae", "VAE", 2, 2],
        ["image", "IMAGE", 1],
      ],
      [
        ["positive", "CONDITIONING"],
        ["negative", "CONDITIONING"],
        ["latent", "LATENT"],
      ],
      { width: shot ? 512 : 320, height: shot ? 768 : 480, length: 121, batch_size: 1, strength: 1 },
    );
    node(
      7,
      "LTXVConditioning",
      "Frame rate",
      [1190, 176],
      [260, 115],
      [
        ["positive", "CONDITIONING", 6],
        ["negative", "CONDITIONING", 6, 1],
      ],
      [
        ["positive", "CONDITIONING"],
        ["negative", "CONDITIONING"],
      ],
      { frame_rate: fps },
    );
    node(8, "KSamplerSelect", "Euler", [1180, 410], [265, 66], [], [["SAMPLER"]], {
      sampler_name: "euler",
    });
    node(9, "ManualSigmas", "8 distilled steps", [1060, 573], [395, 65], [], [["SIGMAS"]], {
      sigmas: "1.0, 0.9937, 0.9875, 0.9812, 0.975, 0.9094, 0.725, 0.4219, 0",
    });
    const conditioning = [
      ["positive", "CONDITIONING"],
      ["negative", "CONDITIONING"],
      ["latent", "LATENT"],
    ];
    const offset = shot ? 740 : 0;
    if (shot) {
      // Reference the same still at the end of the shot. Leave the lower
      // moving area free so the hands and fabric can follow the wipe.
      node(15, "SolidMask", "Keep the background", [410, 735], [224, 120], [], [["MASK"]], {
        value: 1,
        width: 512,
        height: 768,
      });
      node(16, "SolidMask", "Allow the moving subject", [410, 925], [224, 120], [], [["MASK"]], {
        value: 1,
        width: w,
        height: h,
      });
      node(
        17,
        "MaskComposite",
        "Guide only the fixed area",
        [765, 817],
        [246, 165],
        [
          ["destination", "MASK", 15],
          ["source", "MASK", 16],
        ],
        [["MASK"]],
        { x, y, operation: "subtract" },
      );
      node(
        13,
        "LTXVAddGuide",
        "Return to the same portrait",
        [1510, 200],
        [288, 244],
        [
          ["positive", "CONDITIONING", 7],
          ["negative", "CONDITIONING", 7, 1],
          ["vae", "VAE", 2, 2],
          ["latent", "LATENT", 6, 2],
          ["image", "IMAGE", 1],
          ["attention_mask", "MASK", 17],
        ],
        conditioning,
        { frame_idx: 120, strength: 1 },
      );
    }
    const controls = shot ? 13 : 7;
    node(
      10,
      "SamplerCustom",
      "04 · Sample the clip",
      [shot ? 1880 : 1515, 0],
      [300, 322],
      [
        ["model", "MODEL", 2],
        ["positive", "CONDITIONING", controls],
        ["negative", "CONDITIONING", controls, 1],
        ["sampler", "SAMPLER", 8],
        ["sigmas", "SIGMAS", 9],
        ["latent_image", "LATENT", shot ? 13 : 6, 2],
      ],
      [
        ["output", "LATENT"],
        ["denoised_output", "LATENT"],
      ],
      { add_noise: true, noise_seed: seed, cfg: 1 },
      [true, seed, "fixed", 1],
    );
    if (shot) {
      node(
        14,
        "LTXVCropGuides",
        "Remove guide before decoding",
        [2250, 0],
        [269, 111],
        [
          ["positive", "CONDITIONING", 13],
          ["negative", "CONDITIONING", 13, 1],
          ["latent", "LATENT", 10],
        ],
        conditioning,
      );
    }
    node(
      11,
      "VAEDecodeTiled",
      "Decode in tiles",
      [1880 + offset, 0],
      [250, 196],
      [
        ["samples", "LATENT", shot ? 14 : 10, shot ? 2 : 0],
        ["vae", "VAE", 2, 2],
      ],
      [["IMAGE"]],
      { tile_size: 256, overlap: 64, temporal_size: 32, temporal_overlap: 8 },
    );
    node(
      12,
      "ImageFromBatch",
      "Trim to five seconds",
      [2190 + offset, 0],
      [252, 106],
      [["image", "IMAGE", 11]],
      [["IMAGE"]],
      { batch_index: 0, length: 120 },
    );
    film(12, 2520 + offset, 0, null);
    save(21, 20, 2900 + offset, 0, "AI-generated-simulated", null);
    save(23, 12, 2900 + offset, 580, "AI-generated-source", null);
  }
  const data = {
    last_node_id: Math.max(...nodes.map((n) => n.id)),
    last_link_id: links.length,
    nodes,
    links,
    groups: [],
    config: {},
    extra: {
      ds: {
        scale: variant === "h3-portrait" ? 0.53 : generative ? 0.32 : 0.67,
        offset: [56, variant.startsWith("h3-") && variant !== "h3-portrait" ? 380 : 104],
      },
    },
    version: 0.4,
  };
  return [data, api];
}

for (const [file, flag] of [
  ["01-apply-to-video", "track"],
  ["02-portrait-to-video", "ltx"],
  ["02b-ltx-table", "ltx-table"],
  ["02c-ltx-silk", "ltx-silk"],
  ["03-minimax-h3-reference", "h3-video"],
  ["03b-minimax-h3-ruby", "h3-ruby"],
  ["03c-minimax-h3-table", "h3-table"],
  ["03d-minimax-h3-silk", "h3-silk"],
  ["04-minimax-h3-portrait", "h3-portrait"],
]) {
  const [ui, api] = workflow(flag);
  for (const [folder, body] of [
    ["", ui],
    ["api", api],
  ]) {
    await writeFile(join(dir, folder, file + ".json"), JSON.stringify(body, null, 2) + "\n");
  }
}

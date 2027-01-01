import { references } from "../web/shots.js";
// Native ComfyUI H3 graph definitions. No model code or weights are bundled.
const videoRepo = "Comfy-Org/MiniMax-H3";
const imageRepo = "Comfy-Org/MiniMax-H3-Image";
const portrait =
  "A tight waist-up fashion portrait of one fictional 35-year-old East Asian woman in an opaque, silver-blue satin evening dress, hair pinned up and pearl earrings. Leaning slightly forward, looking down with a gentle smile. Front view from slightly above, soft light on a blue studio backdrop. Entire face visible, shoulders and arms in frame.";

export function modelFiles(type, values) {
  let [directory, name, repo] =
    {
      UNETLoader: ["diffusion_models", values.unet_name],
      CLIPLoader: ["text_encoders", values.clip_name],
      VAELoader: ["vae", values.vae_name],
      LoraLoaderModelOnly: ["loras", values.lora_name],
      CheckpointLoaderSimple: ["checkpoints", values.ckpt_name, "Lightricks/LTX-Video"],
    }[type] ?? [];
  if (!name) return [];
  const subfolder = name === "t5xxl_fp16.safetensors" ? "" : repo ? "" : directory + "/";
  repo ??=
    name === "t5xxl_fp16.safetensors"
      ? "comfyanonymous/flux_text_encoders"
      : name.startsWith("minimax_h3_image_")
        ? imageRepo
        : videoRepo;
  return [
    { name, directory, url: "https://huggingface.co/" + repo + "/resolve/main/" + subfolder + name },
  ];
}

function autoInputs(group, prefix, type, source) {
  const ports = [
    [group, "COMFY_AUTOGROW_V3"],
    [group + "." + prefix + "0", type, source],
  ];
  if (source != null) ports.push([group + "." + prefix + "1", type]);
  return ports;
}

export function h3Video(node, save, look, useAnchor = true) {
  const reference = references[look];
  const portrait = look + ".png";
  const anchored = useAnchor && reference.anchor != null;
  const offset = anchored ? 360 : 0;
  node(
    1,
    "LoadImage",
    "01 · Fictional adult portrait",
    [0, 0],
    [340, 520],
    [],
    [["IMAGE"], ["MASK"]],
    { image: portrait },
    [portrait, "image"],
  );
  node(2, "LoadVideo", "02 · NatuRust motion reference", [0, 605], [340, 510], [], [["VIDEO"]], {
    file: look === "silk" ? "silk-guide-24.mp4" : "lean-guide-24.mp4",
  });
  node(
    3,
    "GetVideoComponents",
    "Reference · 24 fps",
    [395, 670],
    [230, 146],
    [["video", "VIDEO", 2]],
    [
      ["images", "IMAGE"],
      ["audio", "AUDIO"],
      ["fps", "FLOAT"],
      ["bit_depth", "COMBO"],
      ["color_space", "COMBO"],
    ],
  );
  node(4, "CLIPLoader", "Qwen3-VL · MiniMax H3", [420, -260], [438, 132], [], [["CLIP"]], {
    clip_name: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
    type: "minimax",
    device: "default",
  });
  node(5, "VAELoader", "H3 · Video VAE", [420, -55], [438, 65], [], [["VAE"]], {
    vae_name: "minimax_h3_video_vae_int8_convrot.safetensors",
  });
  node(6, "VAELoader", "H3 · Audio VAE", [420, 85], [438, 65], [], [["VAE"]], {
    vae_name: "minimax_h3_audio_vae_fp32.safetensors",
  });
  node(
    7,
    "MiniMaxH3ReferenceToVideo",
    "03 · MiniMax H3 · Portrait + movement",
    [945, 140],
    [465, 610],
    [
      ["clip", "CLIP", 4],
      ["vae", "VAE", 5],
      ["audio_vae", "VAE", 6],
      ...autoInputs("ref_images", "ref_image_", "IMAGE", 1),
      ...autoInputs("ref_videos", "ref_video_", "IMAGE", 3),
      ...autoInputs("ref_video_audios", "ref_video_audio_", "AUDIO"),
      ...autoInputs("ref_audios", "ref_audio_", "AUDIO"),
    ],
    [["positive", "CONDITIONING"], ["LATENT"]],
    {
      prompt: reference.prompt,
      width: reference.width ?? 448,
      height: reference.height ?? 672,
      length: 124,
      ref_image_size: "match",
    },
  );
  node(8, "UNETLoader", "H3 · Reference to video", [940, -260], [455, 96], [], [["MODEL"]], {
    unet_name: "minimax_h3_ref2va_pruned_w6a8.safetensors",
    weight_dtype: "default",
  });
  node(
    9,
    "LoraLoaderModelOnly",
    "H3 · Turbo",
    [940, -90],
    [455, 96],
    [["model", "MODEL", 8]],
    [["MODEL"]],
    { lora_name: "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors", strength_model: 1 },
  );
  if (anchored) {
    node(
      17,
      "MiniMaxH3AddGuide",
      reference.anchor === 0 ? "Use portrait on the first frame" : "Hold portrait at the lean",
      [1490, 145],
      [284, 222],
      [
        ["positive", "CONDITIONING", 7],
        ["latent", "LATENT", 7, 1],
        ["vae", "VAE", 5],
        ["audio_vae", "VAE"],
        ["image", "IMAGE", 1],
        ["audio", "AUDIO"],
      ],
      [["positive", "CONDITIONING"]],
      { frame_idx: reference.anchor },
    );
  }
  node(
    10,
    "BasicGuider",
    "Conditioning",
    [1490 + offset, 140],
    [240, 80],
    [
      ["model", "MODEL", 9],
      ["conditioning", "CONDITIONING", anchored ? 17 : 7],
    ],
    [["GUIDER"]],
  );
  node(
    11,
    "BasicScheduler",
    "Turbo · 4 steps",
    [1490 + offset, 426],
    [240, 134],
    [["model", "MODEL", 9]],
    [["SIGMAS"]],
    { scheduler: "simple", steps: 4, denoise: 1 },
  );
  node(12, "KSamplerSelect", "Sampler", [1490 + offset, 292], [240, 60], [], [["SAMPLER"]], {
    sampler_name: "res_multistep",
  });
  node(
    13,
    "RandomNoise",
    "Fixed seed",
    [1490 + offset, -36],
    [240, 88],
    [],
    [["NOISE"]],
    { noise_seed: reference.seed },
    [reference.seed, "fixed"],
  );
  node(
    14,
    "SamplerCustomAdvanced",
    "04 · Motion synthesis",
    [1820 + offset, 160],
    [278, 245],
    [
      ["noise", "NOISE", 13],
      ["guider", "GUIDER", 10],
      ["sampler", "SAMPLER", 12],
      ["sigmas", "SIGMAS", 11],
      ["latent_image", "LATENT", 7, 1],
    ],
    [
      ["output", "LATENT"],
      ["denoised_output", "LATENT"],
    ],
  );
  node(
    15,
    "VAEDecode",
    "Decode H3 video",
    [2185 + offset, 127],
    [225, 76],
    [
      ["samples", "LATENT", 14],
      ["vae", "VAE", 5],
    ],
    [["IMAGE"]],
  );
  node(
    16,
    "ImageFromBatch",
    "Trim to 5 seconds",
    [2185 + offset, 310],
    [244, 108],
    [["image", "IMAGE", 15]],
    [["IMAGE"]],
    { batch_index: 0, length: 120 },
  );
  save(21, 16, 2500 + offset, 110, "AI-generated-H3-" + look, null);
}

export function h3Portrait(node) {
  node(1, "UNETLoader", "H3 Image · Model", [0, 0], [420, 94], [], [["MODEL"]], {
    unet_name: "minimax_h3_image_pruned_int8_convrot.safetensors",
    weight_dtype: "default",
  });
  node(2, "CLIPLoader", "H3 Image · Text encoder", [0, 192], [420, 130], [], [["CLIP"]], {
    clip_name: "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
    type: "minimax",
    device: "default",
  });
  node(3, "VAELoader", "H3 Image · VAE", [0, 420], [420, 64], [], [["VAE"]], {
    vae_name: "minimax_h3_image_vae_fp16.safetensors",
  });
  node(
    4,
    "MiniMaxH3ImageConditioning",
    "01 · Direct a portrait",
    [506, 48],
    [432, 427],
    [["clip", "CLIP", 2], ["vae", "VAE", 3], ...autoInputs("images", "image_", "IMAGE")],
    [["positive", "CONDITIONING"], ["LATENT"]],
    { prompt: portrait, width: 1024, height: 1536 },
  );
  node(
    5,
    "ConditioningZeroOut",
    "Neutral conditioning",
    [997, 465],
    [270, 70],
    [["conditioning", "CONDITIONING", 4]],
    [["CONDITIONING"]],
  );
  node(
    6,
    "KSampler",
    "02 · Sample",
    [1060, 5],
    [306, 350],
    [
      ["model", "MODEL", 1],
      ["positive", "CONDITIONING", 4],
      ["negative", "CONDITIONING", 5],
      ["latent_image", "LATENT", 4, 1],
    ],
    [["LATENT"]],
    { seed: 42, steps: 6, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1 },
    [42, "fixed", 6, 1, "euler", "simple", 1],
  );
  node(
    7,
    "VAEDecode",
    "Decode portrait",
    [1440, 50],
    [221, 74],
    [
      ["samples", "LATENT", 6],
      ["vae", "VAE", 3],
    ],
    [["IMAGE"]],
  );
  node(
    8,
    "SaveImage",
    "03 · AI-generated portrait",
    [1730, 40],
    [338, 527],
    [["images", "IMAGE", 7]],
    [],
    { filename_prefix: "NatuRust/AI-generated-portrait" },
  );
}

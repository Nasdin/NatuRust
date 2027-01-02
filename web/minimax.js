// Only the MiniMax API receives the user's key. Do not add analytics, storage,
// a proxy, or automatic submission retries here. POST requests can cost money.
const origin = "https://api.minimax.io";

async function request(path, key, body, signal) {
  signal?.throwIfAborted();
  if (!key?.trim()) throw new Error("Enter a MiniMax pay-as-you-go key to use this step.");
  const headers = { Authorization: "Bearer " + key.trim() };
  if (body) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(
      "MiniMax could not be reached. Check your connection and your task history before submitting again.",
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || (data?.error && data?.status !== "failed") || !data) {
    // Raw upstream messages can echo inputs. Never write them into the DOM.
    const messages = {
      400: "MiniMax rejected the input. Check the prompt and media.",
      401: "MiniMax did not accept that key. Check that it is a pay-as-you-go API key.",
      402: "The MiniMax account has insufficient balance.",
      403: "This key does not have access to that MiniMax model.",
      422: "MiniMax declined the request. Review the scene and portrait description.",
      429: "MiniMax is rate limiting requests. Wait before trying again.",
    };
    throw new Error(
      messages[response.status] ||
        "MiniMax returned an unexpected response. Check your task history before submitting again.",
    );
  }
  return data;
}

export function portraitRequest(appearance) {
  const payload = {
    model: "MiniMax-H3-Image",
    n: 1,
    size: "1024x1536",
    response_format: "b64_json",
    output_format: "jpeg",
    prompt: [
      "Cinematic, photorealistic waist-up portrait of one original fictional adult woman aged 35.",
      "A refined eveningwear look. The outfit is opaque, fully lined and stays in place throughout the pose.",
      "Natural expressive face, credible anatomy, soft fabric texture, professional cinematography.",
      "Setting and styling: " + appearance.trim(),
      "One fully clothed adult only. No text, no public figures, no impersonation.",
    ].join(" "),
  };
  if (Array.from(payload.prompt).length > 32000) throw new Error("Shorten the portrait description.");
  return payload;
}

export async function generatePortrait(key, appearance, signal) {
  const result = await request("/v1/images/generations", key, portraitRequest(appearance), signal);
  const encoded = result.data?.[0]?.b64_json;
  if (typeof encoded !== "string" || !encoded.length)
    throw new Error("MiniMax returned no image. Check the request in your account.");
  const bytes = Uint8Array.from(atob(encoded), (s) => s.charCodeAt(0));
  return new Blob([bytes], { type: "image/jpeg" });
}

export const action = [
  "jogging in place at a steady rhythm",
  "lightly bouncing in place with a small torso twist",
  "swaying gently in place to music",
  "standing quietly with relaxed shoulders",
  "leaning forward slightly, smiling at the camera, then easing upright again",
  "turning gracefully toward the camera and shifting her weight onto one hip",
  "leaning over a wooden table, wiping it with a folded cloth under her right hand, then looking up and smiling",
  "walking at an even pace",
  "bending her knees, making a small vertical jump and landing gently",
  "doing a controlled push-up on an exercise mat with both hands planted",
  "leaning over a table, reaching in a smooth arc with her right hand and shifting her weight back as the loose satin neckline swings and falls into folds",
];

function dataSize(url) {
  const start = url.indexOf(",") + 1;
  return (url.length - start) * 0.75 - (url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0);
}

// A pane can be added or removed partway through a recorded shot.
export function glassDirection({ take, glass }) {
  const visible = take?.frames ? take.frames.some((frame) => frame.contact?.glass) : glass;
  return visible
    ? "Keep the clear glass pane in the shot whenever it appears in the guide. Match its angle and travel, the contact with the fabric and the rebound on release."
    : "";
}

export function videoRequest(image, video, direction, settings) {
  if (!/^data:image\/(png|jpeg);base64,/.test(image) || !video.startsWith("data:video/mp4;base64,")) {
    throw new TypeError("A portrait and an MP4 guide are required.");
  }
  if (
    dataSize(image) > 30_000_000 ||
    dataSize(video) > 50_000_000 ||
    image.length + video.length > 63_900_000
  ) {
    throw new Error("The reference files exceed the upload limit.");
  }
  if (!Number.isInteger(settings.motion) || !action[settings.motion])
    throw new Error("Choose a motion in the lab.");
  const pane = glassDirection(settings);
  const text = [
    settings.take
      ? "Film the same fictional adult woman as in the image, following the movement of the recorded 3D reference."
      : "Film the same original adult woman as in the reference image, " + action[settings.motion] + ".",
    "Use the image for face, clothing, body proportions, background and lighting.",
    "Match the reference video's timing, body orientation, vertical movement and natural secondary motion of the garment.",
    "The guide is for motion only. Replace the guide mannequin with the fully clothed woman in the portrait.",
    "Photorealistic single continuous shot, match the framing of the motion guide, believable anatomy, realistic fabric and skin texture.",
    ...(pane ? [pane] : []),
    direction.trim(),
    "Keep the original opaque outfit securely in place. One fully clothed fictional adult only, no graphics or text.",
  ].join(" ");
  if (Array.from(text).length > 7000) throw new Error("Shorten the scene direction.");
  return {
    model: "MiniMax-H3",
    resolution: "768P",
    ratio: "3:4",
    duration: 5,
    generate_audio: false,
    response_format: "task",
    content: [
      { type: "text", text },
      { type: "image_url", role: "reference_image", image_url: { url: image } },
      { type: "video_url", role: "reference_video", video_url: { url: video } },
    ],
  };
}

function taskId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new Error("Enter the video task ID from MiniMax.");
  }
  return value;
}

export async function submitVideo(key, body, signal) {
  const data = await request("/v2/video_generation", key, body, signal);
  return taskId(data.task_id);
}

export async function getVideo(key, id, signal) {
  const data = await request("/v2/query/video_generation/" + taskId(id), key, null, signal);
  const task = data.task || data;
  if (["queued", "running"].includes(task.status)) return { status: task.status };
  if (task.status === "cancelled") throw new Error("The video task was cancelled.");
  if (task.status === "failed")
    throw new Error("MiniMax could not generate this video. Check the task in your account.");
  if (task.status !== "succeeded" || !task.content?.url)
    throw new Error("Unexpected task response. Check the ID and resume this task.");
  const url = new URL(task.content.url);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("MiniMax returned an invalid video link.");
  return { status: "succeeded", url: url.href };
}

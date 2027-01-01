// The same reference descriptions and fixed seeds are used by the
// downloadable graphs and the browser's per-shot ZIP builder.
export const references = {
  aria: {
    seed: 27182818,
    prompt:
      "A single uninterrupted live-action portrait at a softly lit evening reception. Show only the 35-year-old woman in <Picture 1>, with her own face, loosely pinned dark hair, ivory drop earrings and fully opaque, pale blue satin evening dress with a high round neckline and short sleeves. Keep the same warm room, golden lamps, flowers, table setting and shallow focus as <Picture 1>. Use <Video 1> solely for the timing of her upper body movement. All visible details come from <Picture 1>.\nAt first she stands comfortably upright. From 0.5 to 1.7 seconds she inclines her head and shoulders forward a little, making friendly eye contact. At 2 seconds she tilts her head, raises one eyebrow and breaks into a small playful smile. From 2.6 to 3.8 seconds she gently straightens, her earrings sway and settle, and the satin relaxes into soft folds. She holds the smile until the end. Realistic adult face and skin texture, a natural blink, subtle breathing. Stable eye-level camera, fixed waist-up framing with her entire head in view, constant light, one take, quiet scene.",
  },
  ruby: {
    seed: 31415926,
    prompt:
      "A single uninterrupted cinematic portrait at a candlelit evening reception. Only the 35-year-old woman from <Picture 1> is visible. Keep her exact face, dark updo, ivory earrings and fully opaque ruby red satin evening dress with secure broad straps and a fitted waist. The softly lit flowers and golden lamps of <Picture 1> stay still behind her. Use <Video 1> solely for the timing of the shoulder movement. All visible details come from <Picture 1>.\nShe starts upright facing the camera. Around 0.6 seconds she glances down and leans forward slightly as if about to share a secret. She pauses, then lifts her eyes to meet ours at 2 seconds with a knowing, playful closed-lip smile. From 2.6 seconds she gently straightens, her head tilts a few degrees and the smile grows. Her earrings swing once and come to rest. Soft satin highlights travel over natural fabric folds as she moves. One natural blink. Photorealistic skin, constant warm light, locked eye-level camera, the same waist-up frame with her whole head in view throughout, one quiet take.",
  },
};
export const framing = {
  aria: { u: 0.525, v: 0.595, span: 590 },
  ruby: { u: 0.52, v: 0.555, span: 610 },
  terrace: { u: 0.59, v: 0.505, span: 725 },
  custom: { u: 0.5, v: 0.59, span: 590 },
};
export const clips = {
  aria: {
    label: "Dinner",
    src: "./aria-base.mp4",
    track: "./aria-track.csv",
    result: "./aria-motion.mp4",
    fps: 24,
    ...framing.aria,
  },
  bounce: {
    label: "Bounce",
    src: "./bounce.mp4",
    track: "./bounce.csv",
    result: "./bounce-mesh.mp4",
    fps: 24,
    u: 0.5,
    v: 0.58,
    span: 565,
  },
};
export const defaultClip = "aria";

export function selectClip(search) {
  const id = new URLSearchParams(search).get("shot");
  return Object.hasOwn(clips, id) ? id : defaultClip;
}

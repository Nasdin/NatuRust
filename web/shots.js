// The same reference descriptions and fixed seeds are used by the
// downloadable graphs and the browser's per-shot ZIP builder.
export const references = {
  silk: {
    seed: 27182818,
    anchor: 0,
    width: 576,
    height: 864,
    prompt:
      "A single continuous photorealistic fashion film in a softly lit blue studio. Use <Picture 1> for the same fictional 35-year-old East Asian woman with a dark updo, tiny pearl earrings, opaque silver-blue satin dress with a low draped neckline and fine straps. The dress stays securely in place throughout. Retain the tight face-and-torso framing of the picture, in a steady front view from slightly above. Use <Video 1> for the timing of her shoulders, torso and right arm reaching forward, leaning more, then coming back. The entire appearance and background come from <Picture 1>.\nHer right arm on screen left wipes a table with a cloth just below the bottom of the frame. For the first two seconds she looks down and leans forward as she reaches across to the middle, her shoulders shifting naturally. The satin neckline hangs in soft loose folds and shimmers as she moves. Then she draws her arm back and straightens a little. She raises her eyes to the camera with a playful smile and blinks. Subtle breathing. No camera movement, one subject, stable lighting and framing throughout.",
  },
  table: {
    seed: 27182818,
    anchor: 0,
    width: 576,
    height: 864,
    prompt:
      "A single five-second, photorealistic shot from a locked tripod in a warm kitchen at night. Match <Picture 1> exactly for the same 35-year-old East Asian woman, pinned dark hair, pearl earrings, opaque burgundy satin evening dress with wide straps, folded ivory cleaning cloth and polished wooden table. Her fitted dress remains securely in place throughout. The full head, both shoulders, her hands and the tabletop remain visible. The pendant lamp and city lights are absolutely stationary. Use <Video 1> only for the timing of her shoulders leaning and settling. All visible details come from <Picture 1>.\nThe woman is already leaning over the table. She looks down at the cloth under her right palm at screen left. From 0.5 to 2.2 seconds she leans a little farther forward and wipes the wood in one slow, broad stroke from screen left to the centre. Her fingers and palm stay in contact with the folded cloth, which slides flat along the tabletop. Her left hand remains planted at screen right. From 2.2 to 3.8 seconds she draws the same cloth back and eases upright slightly. She looks up into the camera with a warm, playful smile. Realistic fabric folds, quiet natural breathing, one gentle blink. The camera, lighting and background stay perfectly still.",
  },
  aria: {
    seed: 27182818,
    prompt:
      "A single uninterrupted live-action portrait at a softly lit evening reception. Show only the 35-year-old woman in <Picture 1>, with her own face, loosely pinned dark hair, ivory drop earrings and fully opaque, pale blue satin evening dress with a high round neckline and short sleeves. Keep the same warm room, golden lamps, flowers, table setting and shallow focus as <Picture 1>. Use <Video 1> solely for the timing of her upper body movement. All visible details come from <Picture 1>.\nAt first she stands comfortably upright. From 0.5 to 1.7 seconds she inclines her head and shoulders forward a little, making friendly eye contact. At 2 seconds she tilts her head, raises one eyebrow and breaks into a small playful smile. From 2.6 to 3.8 seconds she gently straightens, her earrings sway and settle, and the satin relaxes into soft folds. She holds the smile until the end. Realistic adult face and skin texture, a natural blink, subtle breathing. Stable eye-level camera, fixed waist-up framing with her entire head in view, constant light, one take, quiet scene.",
  },
  ruby: {
    seed: 27182818,
    anchor: 47,
    prompt:
      "A single locked tripod shot. The camera is stationary for the whole five seconds and every lamp and flower in the background remains perfectly still. Stable eye-level medium portrait from the hips upward with clear headroom above her hair. Use <Picture 1> for the identity, outfit and warm evening reception. Only the same 35-year-old woman is visible in the same opaque ruby-red satin evening gown with wide straps, ivory earrings and dark hair pinned up. Use <Video 1> exclusively to time the movement of her shoulders as she leans and returns.\nShe starts standing upright, quietly smiling. From 0.5 to 1.7 seconds she leans in slightly with a gentle sideways tilt as if to share a secret. She glances down, then looks up into the camera at two seconds with an amused, closed-mouth smile. From 2.6 to 3.8 seconds she smoothly straightens and relaxes, her smile lingering. Her lips remain closed. Subtle motion of the earrings and satin as they settle. Natural skin texture and realistic light, the entire head always visible in frame.",
  },
};
export const tableDirection =
  "A woman slowly cleans a wooden kitchen table with an ivory cloth. The 35-year-old East Asian woman leans forward and looks down at the cloth. Her right palm presses the cloth flat to the wood, and she wipes the tabletop with one long, slow, deliberate sweep from left to centre, then draws the cloth gently back. Her left hand rests at the right edge of the table. She lifts her eyes, straightens slightly and smiles warmly into the camera. Her burgundy satin dress remains opaque and secure. Soft light, natural movement, tripod camera. One continuous take.";

// Subtraction rectangle in the full-size end-frame attention mask.
// The original portrait guides the background outside this region.
export const directions = {
  table: { seed: 42, mask: [0, 256, 420, 512], motion: 6, prompt: tableDirection },
  silk: {
    seed: 873,
    mask: [0, 96, 420, 672],
    motion: 6,
    prompt:
      "Her right forearm sweeps across the bottom of the frame from left to right and back again. The 35-year-old woman wipes a table with a cloth just below the frame. She is leaning over the table and looking down as she reaches across it, her right shoulder dipping with the movement. As she draws her arm back she looks up into the camera with a gentle smile. Her opaque silver-blue satin evening dress stays in place. Close overhead shot, steady camera, soft studio light.",
  },
  ruby: {
    seed: 37149,
    mask: [77, 0, 353, 614],
    motion: 4,
    prompt:
      "A 35-year-old woman in an opaque ruby-red satin evening dress slowly bows her head and shoulders over the table in a playful laugh. Looking down, she leans in a little farther. Then she looks up with a warm, knowing smile, straightens her back and relaxes, both hands still on the table. Her dark hair is pinned up, her ivory earrings sway gently. The room has warm golden light. The tripod camera stays completely still, showing the top of her head at all times.",
  },
  terrace: {
    seed: 37149,
    mask: [0, 96, 420, 672],
    motion: 5,
    prompt:
      "She turns her shoulders toward the camera, tilts her head slightly and smiles as she shifts her weight onto her other hip. A 35-year-old woman wearing the same opaque emerald satin gown on a rooftop terrace at dusk. Her arms rest by her sides. A light breeze ruffles a few strands of hair. Warm city lights, fixed camera, one continuous shot.",
  },
  aria: {
    seed: 42,
    mask: [0, 96, 420, 672],
    motion: 2,
    prompt:
      "With her arms relaxed by her sides, she sways her shoulders gently to the left and right, tilts her head and smiles warmly. A 35-year-old woman with ivory earrings and dark hair in a bun, in a high-necked blue satin evening dress. Static camera and a soft amber reception background. One continuous shot.",
  },
};
export const framing = {
  silk: { u: 0.51, v: 0.73, span: 465 },
  table: { u: 0.53, v: 0.565, span: 660 },
  aria: { u: 0.525, v: 0.595, span: 590 },
  ruby: { u: 0.52, v: 0.58, span: 610 },
  terrace: { u: 0.57, v: 0.505, span: 725 },
  custom: { u: 0.5, v: 0.59, span: 590 },
};
function filmClip(id, label) {
  return {
    label,
    src: "./" + id + "-base.mp4",
    track: "./" + id + "-track.csv",
    result: "./" + id + "-motion.mp4",
    fps: 24,
    ...framing[id],
  };
}
export const clips = {
  silk: { ...filmClip("silk", "Satin close-up"), satin: true },
  table: filmClip("table", "Table wipe"),
  ruby: filmClip("ruby", "Lean in"),
  aria: filmClip("aria", "Dinner"),
  terrace: filmClip("terrace", "Terrace"),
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
export const defaultClip = "silk";

export function selectClip(search) {
  const id = new URLSearchParams(search).get("shot");
  return Object.hasOwn(clips, id) ? id : defaultClip;
}

// Same order as Preset::ALL in Rust. Unknown values use tracked motion.
const motionNames = ["run", "bounce", "dance", "rest", "lean", "turn", "wipe", "walk", "jump", "pushup"];
export function filmOptions(search) {
  const params = new URLSearchParams(search);
  const view = params.get("view");
  return {
    shot: selectClip(search),
    motion: motionNames.indexOf(params.get("motion")),
    mode:
      view === "mesh" || view === "split"
        ? view
        : view === "original"
          ? "source"
          : view == null && selectClip(search) === "silk"
            ? "split"
            : "sim",
  };
}

// Only share known example IDs. Never put local media or file names in a URL.
export function filmUrl(url, shot, motion, mode) {
  const next = new URL(url);
  for (const key of ["shot", "motion", "view"]) next.searchParams.delete(key);
  if (Object.hasOwn(clips, shot)) {
    next.searchParams.set("shot", shot);
    if (motionNames[motion]) next.searchParams.set("motion", motionNames[motion]);
    if (mode === "mesh" || mode === "source" || mode === "split" || shot === "silk")
      next.searchParams.set("view", mode === "source" ? "original" : mode);
  }
  return next.href;
}

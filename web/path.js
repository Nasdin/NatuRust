// Recover a periodic display path. The source gives force and angular rates,
// not global poses. Remove DC terms at each integration to avoid drift.
function integrate(values, dt) {
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const dc = mean(values);
  let sum = 0;
  const out = values.map((x) => (sum += (x - dc) * dt));
  const offset = mean(out);
  return out.map((x) => x - offset);
}

export const tableMotion = (clip) => clip === 6 || clip === 10 || clip === 12;

// Keep these scalar channels flat. The live player and the recorder can
// then interpolate the very same shoulder, wrist, head and foot targets.
const danceKeys = [
  "spin",
  "headPitch",
  "headYaw",
  "headRoll",
  "hipYaw",
  "hipRoll",
  "pivot",
  "trail",
  ...["left", "right"].flatMap((side) =>
    ["Turn", "Rise", "X", "Y", "Z", "WristX", "WristY", "WristZ", "Pitch", "Yaw", "Bank"].map(
      (axis) => side + axis,
    ),
  ),
];

function dancePath(api, index) {
  return Object.fromEntries(danceKeys.map((key, axis) => [key, api.dance_pose(index, axis)]));
}

// The table motions share one retargeted skeleton. Read the base pose
// from Rust, independent of temporary manual overrides or glass contact.
function tablePath(api, clip, i) {
  const at = (axis) => api.table_pose(clip, i, axis);
  return {
    hands: [0, 3].map((start) => [0, 1, 2].map((d) => 1000 * at(start + d))),
    headPitch: at(6),
    headYaw: at(7),
    headRoll: at(8),
    eyelid: at(9),
    jaw: at(10),
    smile: at(11),
    leftTurn: at(12),
    leftRise: at(13),
    leftX: at(14),
    leftY: at(15),
    leftZ: at(16),
    rightTurn: at(17),
    rightRise: at(18),
    rightX: at(19),
    rightY: at(20),
    rightZ: at(21),
  };
}

export function rigPath(api, clip) {
  const n = api.clip_len(clip),
    dt = api.interval(clip);
  if (clip === 2 || clip >= 4) {
    return Array.from({ length: n }, (_, i) => ({
      x: api.pose(clip, i, 0) * 1000,
      y: api.pose(clip, i, 1) * 1000,
      z: api.pose(clip, i, 2) * 1000,
      pitch: api.pose(clip, i, 3),
      yaw: api.pose(clip, i, 4),
      roll: api.pose(clip, i, 5),
      arm: api.channel(clip, i, 9),
      lift: api.pose(clip, i, 6) * 1000,
      squat: api.pose(clip, i, 7),
      ...(clip === 2 && dancePath(api, i)),
      ...(tableMotion(clip) && tablePath(api, clip, i)),
    }));
  }
  const column = (k) => Array.from({ length: n }, (_, i) => api.channel(clip, i, k));
  const positions = [0, 1, 2].map((k) => integrate(integrate(column(k), dt), dt).map((x) => -1000 * x));
  const rotations = [3, 4, 5].map((k) => integrate(column(k), dt));
  const arms = column(9);
  // Only the display path is stabilized. Local surface displacements
  // are untouched.
  const follow = Math.min(1, 38 / Math.max(1, ...positions[0].map(Math.abs)));
  return Array.from({ length: n }, (_, i) => ({
    x: positions[0][i] * follow,
    y: positions[1][i],
    z: positions[2][i],
    pitch: rotations[0][i],
    yaw: rotations[1][i],
    roll: rotations[2][i],
    arm: arms[i],
  }));
}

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

export function rigPath(api, clip) {
  const n = api.clip_len(clip),
    dt = api.interval(clip);
  if (clip >= 4) {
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
      hands:
        clip === 6 || clip === 10
          ? [0, 1].map((arm) =>
              [0, 1, 2].map(
                (d) =>
                  1000 * (clip === 6 ? api.wipe_joint(i, arm, 2, d) : api.sweep_pose(i, 3 * arm + d)),
              ),
            )
          : undefined,
      ...(clip === 10 && {
        headPitch: api.sweep_pose(i, 6),
        headYaw: api.sweep_pose(i, 7),
        headRoll: api.sweep_pose(i, 8),
        eyelid: api.sweep_pose(i, 9),
        jaw: api.sweep_pose(i, 10),
        smile: api.sweep_pose(i, 11),
        leftTurn: api.sweep_pose(i, 12),
        leftRise: api.sweep_pose(i, 13),
        leftX: api.sweep_pose(i, 14),
        leftY: api.sweep_pose(i, 15),
        leftZ: api.sweep_pose(i, 16),
        rightTurn: api.sweep_pose(i, 17),
        rightRise: api.sweep_pose(i, 18),
        rightX: api.sweep_pose(i, 19),
        rightY: api.sweep_pose(i, 20),
        rightZ: api.sweep_pose(i, 21),
      }),
    }));
  }
  const column = (k) => Array.from({ length: n }, (_, i) => api.channel(clip, i, k));
  const positions = [0, 1, 2].map((k) => integrate(integrate(column(k), dt), dt).map((x) => -1000 * x));
  const rotations = [3, 4, 5].map((k) => integrate(column(k), dt));
  const arms = column(9);
  // The camera follows the lateral travel of the dancing rig. Only the
  // display path is stabilized. Local surface displacements are untouched.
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

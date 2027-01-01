// Local facial controls on the CC0 head. Distances use the same bind-frame
// millimetres as the torso. Eyelids, the mouth and cheeks move with the
// skull, so the expression survives an orbit and a recorded camera change.
const bell = (x) => Math.exp(-x * x);
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

export class Portrait {
  constructor(position) {
    this.controls = [];
    for (let k = 0; k < position.length; k += 3) {
      const x = position[k] * 1000,
        y = position[k + 1] * 1000,
        z = position[k + 2] * 1000;
      if (y < 1410 || Math.abs(x) > 144) continue;
      const front = smooth((z - 23) / 45),
        u = x - 3,
        a = Math.abs(u);
      const cheek = bell((y - 1502) / 35) * bell((a - 42) / 26) * front;
      const jaw = bell((y - 1457) / 26) * smooth((a - 14) / 31) * front;
      const forehead = smooth((y - 1563) / 87);
      const brow = bell((y - 1552) / 11) * bell((a - 32) / 23) * front;
      const nose = bell((y - 1505) / 29) * bell(a / 15) * front;
      const mouth = bell((y - 1467) / 13) * bell(a / 24) * front;
      const noseBridge = bell((y - 1528) / 32) * bell(a / 24) * front;
      const lid = bell((a - 31) / 18) * bell((y - 1536) / 10) * front;
      const chin = bell((y - 1439) / 24) * bell(a / 34) * front;
      // Soften the jaw angle, reduce the brow ridge and lift the cheeks.
      position[k] =
        (x + Math.sign(u) * (5.3 * cheek + 6.55 * jaw - 0.75 * nose) + forehead * (3 - x) * 0.026) /
        1000;
      position[k + 1] = (y + 1.6 * brow - 3.6 * chin - 7 * forehead + 3.31 * mouth + 2.2 * cheek) / 1000;
      position[k + 2] =
        (z +
          6.6 * cheek -
          4.7 * brow -
          5.9 * nose -
          3.2 * noseBridge +
          3.35 * mouth +
          2.9 * lid -
          5 * forehead) /
        1000;
      if (front > 0 && y > 1430 && y < 1565) {
        const corner = bell((a - 20) / 10) * bell((y - 1467) / 12) * front;
        const lip =
          (0.58 * bell((y - 1461) / 10) * bell(a / 16) + 0.6 * bell((y - 1447) / 21) * bell(a / 34)) *
          front;
        const upper = smooth((y - 1533) / 7);
        this.controls.push([k, corner, lip, lid * (0.23 - upper), cheek, brow]);
      }
    }
  }

  pose(out, base, uniforms, motion, path, phase) {
    const satin = motion === 10;
    const beat = (at, width) => bell((phase * 5 - at) / width);
    const blink = [4, 5, 6].includes(motion) ? Math.max(beat(1.27, 0.091), beat(4.36, 0.091)) : 0;
    const close = satin ? path.eyelid : Math.max(blink, motion === 6 ? 0.59 * beat(2.3, 1.9) : 0);
    const smile = satin ? path.smile : 0.36;
    const open = satin ? path.jaw : 0;
    uniforms.nrLid.value = close;
    uniforms.nrMouth.value = open;
    uniforms.nrSmile.value = smile;
    // The upper lid rises with the gaze. Track the working hand in
    // world space, independent of the orbit camera and light direction.
    uniforms.nrLookDown.value = satin
      ? 0.62 + 0.38 * smooth(path.headPitch / 0.42)
      : motion === 6
        ? 1
        : 0;
    const hand = path.hands?.[0];
    uniforms.nrLookSide.value = hand
      ? Math.max(-0.24, Math.min(0.24, 0.00136 * (hand[0] - path.x) - 0.28 * (path.headYaw || 0)))
      : 0;
    for (const [k, corner, lip, lid, cheek, brow] of this.controls) {
      out[k + 1] =
        base[k + 1] +
        (0.0037 * smile * corner -
          0.0077 * open * lip +
          0.0021 * close * lid +
          0.0016 * smile * cheek +
          0.00085 * (1 - close) * brow);
      out[k + 2] = base[k + 2] + 0.0016 * close * Math.abs(lid) + 0.0009 * smile * cheek;
    }
  }
}

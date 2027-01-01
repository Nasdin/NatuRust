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
      // The source head has a flat recess between the lid margins.
      // Round the centre of the globe and carry its profile up under
      // the fold. Lash roots sample this same surface after each blink.
      const eyeY = y - 1536.4 - 0.088 * (a - 32) - 0.21 * Math.sign(u);
      const eyeX = a - 32;
      const eye =
        (1 - smooth((Math.abs(eyeX) - 8) / 9)) * (1 - smooth((Math.abs(eyeY) - 3) / 8)) * front;
      const globe = 96.58 - 0.157 * eyeX - 0.019 * eyeX * eyeX - 0.034 * eyeY * eyeY;
      const pad = bell((a - 33) / 15.3) * bell((eyeY + 8.2) / 3.6) * front;
      const chin = bell((y - 1439) / 24) * bell(a / 34) * front;
      // Soften the jaw angle, reduce the brow ridge and lift the cheeks.
      position[k] =
        (x + Math.sign(u) * (5.3 * cheek + 6.55 * jaw - 0.75 * nose) + forehead * (3 - x) * 0.026) /
        1000;
      position[k + 1] = (y + 1.6 * brow - 3.6 * chin - 7 * forehead + 3.31 * mouth + 2.2 * cheek) / 1000;
      const surface =
        z +
        6.6 * cheek -
        5.5 * brow -
        5.9 * nose -
        3.2 * noseBridge +
        3.35 * mouth +
        2.9 * lid +
        1.05 * pad -
        5 * forehead;
      position[k + 2] = (surface + (globe - surface) * eye) / 1000;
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

  pose(out, base, uniforms, path) {
    const { eyelid: close = 0, jaw: open = 0, smile = 0.36, lookDown = 0, lookSide = 0 } = path;
    uniforms.nrLid.value = close;
    uniforms.nrMouth.value = open;
    uniforms.nrSmile.value = smile;
    uniforms.nrLookDown.value = lookDown;
    // Follow the working hand on the two table gestures. Gaze stays in
    // the head frame through camera changes, pauses and recorded takes.
    const hand = path.hands?.[0];
    const target = hand ? 0.00136 * (hand[0] - path.x) - 0.28 * (path.headYaw || 0) : lookSide;
    uniforms.nrLookSide.value = Math.max(-0.24, Math.min(0.24, target));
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

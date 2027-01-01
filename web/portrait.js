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
        (x + Math.sign(u) * (2.3 * cheek - 3.4 * jaw - 1.4 * nose) + forehead * (3 - x) * 0.026) / 1000;
      position[k + 1] = (y + 2.3 * brow + 4.7 * chin - 6 * forehead + 1.7 * mouth + 1.9 * cheek) / 1000;
      position[k + 2] =
        (z +
          4.6 * cheek -
          4 * brow -
          3.3 * nose -
          3.2 * noseBridge +
          2.2 * mouth +
          1.3 * lid -
          5 * forehead) /
        1000;
      if (front > 0 && y > 1430 && y < 1565) {
        const corner = bell((a - 20) / 10) * bell((y - 1467) / 12) * front;
        const lip = bell((y - 1464) / 6) * bell(a / 11) * front;
        const upper = smooth((y - 1533) / 7);
        this.controls.push([k, corner, lip, lid * (0.23 - upper), cheek, brow]);
      }
    }
  }

  pose(out, base, uniforms, motion, path, phase) {
    const satin = motion === 10;
    const t = phase * (satin ? 16 : 5);
    const beat = (at, width) => bell((t - at) / width);
    let blink = 0;
    const winks = satin ? [0.14, 2.51, 5.26, 7.16, 9.63, 11.78, 14.48, 15.97] : [1.27, 4.36];
    if ([4, 5, 6, 10].includes(motion)) for (const at of winks) blink = Math.max(blink, beat(at, 0.091));
    const glance = satin
      ? smooth((path.headPitch + 0.018) / 0.31)
      : motion === 6
        ? 0.82 * beat(2.3, 1.9)
        : 0;
    const close = Math.max(blink, glance * 0.72);
    const smile = satin ? 0.19 + 0.75 * beat(7.78, 0.69) + 0.37 * beat(2.19, 0.79) : 0.36;
    const open = satin ? 0.65 * beat(2, 1.32) + 0.44 * beat(4.6, 1.38) + 0.36 * beat(14.4, 1.8) : 0;
    uniforms.nrLid.value = close;
    uniforms.nrSmile.value = smile;
    for (const [k, corner, lip, lid, cheek, brow] of this.controls) {
      out[k + 1] =
        base[k + 1] +
        (0.0037 * smile * corner -
          0.0018 * open * lip +
          0.0029 * close * lid +
          0.0016 * smile * cheek +
          0.00085 * (1 - close) * brow);
      out[k + 2] = base[k + 2] + 0.0016 * close * Math.abs(lid) + 0.0009 * smile * cheek;
    }
  }
}

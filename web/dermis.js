// A small tile of material data, generated once on the client. Each texel
// represents 0.09 mm at the finest scale. There's no lighting, photograph
// or body UV layout in this field. Colour and reflectance use separate bands.
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  Uint8BufferAttribute,
} from "three";

const size = 512,
  mask = size - 1;
let pixels, slopes;
function microstructure() {
  const bytes = new Uint8ClampedArray(size * size * 4);
  let state = 40131;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }
  for (let k = 0; k < bytes.length; k += 4) {
    bytes[k] = 145 + 22 * (random() - 0.5);
    bytes[k + 1] = 78 + 32 * (random() - 0.5);
    bytes[k + 2] = 64;
    bytes[k + 3] = 141 + 80 * (random() - 0.5);
  }
  // Soft ellipses wrap onto the opposite edge, including their falloff.
  function mark(x, y, rx, ry, channel, amount) {
    const lo = Math.ceil(x - rx),
      hi = Math.floor(x + rx);
    for (let j = Math.ceil(y - ry); j <= y + ry; j++) {
      const row = (j & mask) * size;
      const dy = (j - y) / ry;
      for (let i = lo; i <= hi; i++) {
        const dx = (i - x) / rx;
        const w = 1 - dy * dy - dx * dx;
        if (w > 0) bytes[((row + (i & mask)) << 2) + channel] += amount * w * w;
      }
    }
  }
  // Fine intersecting furrows in loose families, with interrupted branches.
  for (let i = 0; i < 1750; i++) {
    let x = size * random(),
      y = size * random();
    let angle = (i % 3) * 1.047 + random() * 0.85;
    const length = 6 + random() * 39;
    for (let j = 1; j < length; j++) {
      angle += (random() - 0.5) * 0.26;
      x += Math.cos(angle);
      y += Math.sin(angle);
      mark(x, y, 1.55, 1.55, 0, -14 * Math.sin((Math.PI * j) / length));
    }
  }
  // An opening and a low raised lip give opposing gradients around a pore.
  for (let i = 0; i < 6900; i++) {
    const x = size * random(),
      y = size * random(),
      r = 0.76 + random() ** 2 * 1.42;
    mark(x, y, r * 1.85, r * 2.23, 0, 24);
    mark(x, y, r, r * 1.35, 0, -116);
    mark(x, y, r * 1.36, r * 1.56, 1, 64);
    mark(x, y, r * 1.74, r * 2.03, 3, -51);
  }
  for (let i = 0; i < 540; i++) {
    const x = size * random(),
      y = size * random(),
      r = random() ** 2;
    mark(x, y, 2 + r * 7, 2 + r * 9, 1, random() ** 2 * 128);
    mark(x, y, 7 + r * 22, 6 + r * 14, 3, random() * 99 - 56);
  }
  // Shallow colour variations are broader and softer than the pore field.
  for (let i = 0; i < 72; i++) {
    let x = size * random(),
      y = size * random(),
      angle = random() * Math.PI * 2;
    for (let j = 0; j < 42; j++) {
      angle += random() * 0.92 - 0.46;
      x += Math.cos(angle) * 2.2;
      y += Math.sin(angle) * 2.2;
      mark(x, y, 6, 6, 2, 15 * Math.sin(j * 0.075));
    }
    mark(x, y, 16 + random() * 28, 13 + random() * 25, 2, 58);
  }
  return new Uint8Array(bytes.buffer);
}

function tile(bytes) {
  const texture = new DataTexture(bytes, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
  return texture;
}

export function skinField() {
  pixels ??= microstructure();
  return tile(pixels);
}

// Bake the two signed derivatives of the height tile before mipmapping.
// A distant pore has no resolvable direction, but it still broadens a
// highlight. Store E[dx² + dy²] so the shader can recover that variance.
// The last channel represents small islands of oil on the raised surface.
export function skinSlopes() {
  if (!slopes) {
    pixels ??= microstructure();
    const out = new Uint8ClampedArray(pixels.length);
    for (let y = 0; y < size; ++y) {
      const row = y * size;
      const below = ((y - 1) & mask) * size;
      const above = ((y + 1) & mask) * size;
      for (let x = 0; x < size; ++x) {
        const k = 4 * (row + x);
        const dx = pixels[4 * (row + ((x + 1) & mask))] - pixels[4 * (row + ((x - 1) & mask))];
        const dy = pixels[4 * (above + x)] - pixels[4 * (below + x)];
        out[k] = 128 + dx;
        out[k + 1] = 128 + dy;
        out[k + 2] = (dx * dx + dy * dy) / 64;
        out[k + 3] = 120 + 0.67 * (pixels[k] - 128) + 1.25 * (pixels[k + 3] - 140);
      }
    }
    slopes = new Uint8Array(out.buffer);
  }
  return tile(slopes);
}

const bell = (x) => Math.exp(-x * x);
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// Continuous masks anchored in mm on the unposed rig. Interpolation keeps
// their widths fixed across cameras, outfits, clips and the fitted torso.
export function skinZones(bind) {
  const zones = new Uint8BufferAttribute(bind.count * 4, 4, true);
  for (let i = 0; i < bind.count; i++) {
    const x = Math.abs(bind.getX(i)),
      h = bind.getY(i),
      z = bind.getZ(i);
    const arm = 1 - smooth(bind.getW(i));
    const face = smooth((h - 1405) / 67);
    const front = smooth((z - 15) / 55);
    const ear = face * bell((x - 81) / 16) * bell((h - 1516) / 32);
    const elbow = arm * bell((h - 1098) / 39);
    const shoulder = bell((x - 175) / 53) * bell((h - 1306) / 47);
    const hand = arm * smooth((944 - h) / 73);
    const wrist = arm * bell((h - 918) / 27);
    const knee = bell((h - 494) / 52);
    const ankle = bell((h - 108) / 32);
    const foot = smooth((104 - h) / 56);
    const joint = elbow + knee + 0.54 * wrist + 0.73 * ankle;
    // Pigment, warmth, surface dryness and thin peripheral tissue.
    const exposed =
      0.2 +
      arm * 0.3 +
      shoulder * 0.31 +
      joint * 0.31 +
      face * 0.13 +
      hand * 0.09 +
      0.14 * smooth((720 - h) / 130);
    const warm =
      0.11 +
      0.62 * joint +
      0.38 * hand +
      0.22 * shoulder +
      0.29 * foot +
      0.68 * ear +
      0.14 * front * bell((h - 1282) / 78);
    const dry =
      0.42 +
      0.34 * joint +
      0.19 * arm +
      0.23 * smooth((770 - h) / 140) -
      0.25 * face * front -
      0.12 * front * bell((h - 1230) / 110);
    const thin = 0.08 + 0.82 * ear + 0.61 * hand + 0.48 * foot + 0.26 * face * front;
    zones.setXYZW(i, Math.min(exposed, 1), Math.min(warm, 1), Math.min(dry, 1), Math.min(thin, 1));
  }
  return zones;
}

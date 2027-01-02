const types = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"];

function checkBytes(file) {
  if (!file.size) throw new Error("This file is empty. Choose another photo.");
  if (file.size > 16 * 1024 * 1024) throw new Error("Choose a photo up to 16 MB.");
}

export function checkFile(file) {
  checkBytes(file);
  if (!types.includes(file.type)) throw new Error("Choose a JPEG, PNG, WebP, HEIC, HEIF or AVIF photo.");
}

export const invalid = () => new Error("Couldn’t decode this photo. Try saving it as a JPEG or PNG.");

function fourCC(view, i) {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + i, 4));
}

// Some mobile file providers return no MIME type. Use the actual container,
// never the file name. An explicit type must still pass its own header checks.
export async function photoFile(file) {
  checkBytes(file);
  let type = file.type;
  if (type === "image/jpg" || type === "image/pjpeg") type = "image/jpeg";
  if (!type || type === "application/octet-stream") {
    const head = new DataView(await file.slice(0, 16).arrayBuffer());
    if (head.byteLength < 16) throw invalid();
    if (head.getUint16(0) === 0xffd8) type = "image/jpeg";
    if (head.getUint32(0) === 0x89504e47) type = "image/png";
    if (fourCC(head, 8) === "WEBP") type = "image/webp";
    if (fourCC(head, 4) === "ftyp") {
      const brand = fourCC(head, 8);
      if (brand === "avif") type = "image/avif";
      if (["heic", "heix", "mif1"].includes(brand)) type = "image/heic";
    }
  }
  checkFile({ type, size: file.size });
  return type === file.type ? file : file.slice(0, file.size, type);
}

// A phone photo can contain a grid of tiles, thumbnails and auxiliary
// images. Inspect the largest declared extent, not just the first tile.
function heifSize(bytes, avif) {
  const word = (i) => bytes.getUint32(i);
  const length = word(0);
  if (length < 16 || length > bytes.byteLength || fourCC(bytes, 4) !== "ftyp") throw invalid();
  const brands = avif ? ["avif"] : ["heic", "heix", "mif1"];
  let found = false;
  for (let i = 8; i + 4 <= length; i += 4) {
    if (i !== 12 && brands.includes(fourCC(bytes, i))) {
      found = true;
      break;
    }
  }
  if (!found) throw invalid();
  let w = 0,
    h = 0;
  function scan(start, end, level) {
    for (let i = start; i + 8 <= end;) {
      // Apple uses the 64-bit box form even for small mdat payloads.
      let size = word(i) || end - i;
      const header = size === 1 ? 16 : 8;
      if (header === 16) {
        if (i + 16 > end || word(i + 8) !== 0) throw invalid();
        size = word(i + 12);
      }
      if (size < header || size > end - i) throw invalid();
      const kind = fourCC(bytes, i + 4);
      if (kind === ["meta", "iprp", "ipco"][level]) {
        scan(i + header + (level === 0 ? 4 : 0), i + size, level + 1);
      } else if (level === 3 && kind === "ispe" && size >= header + 12) {
        const x = word(i + header + 4),
          y = word(i + header + 8);
        if (x * y > w * h) {
          w = x;
          h = y;
        }
      }
      i += size;
    }
  }
  scan(length, bytes.byteLength, 0);
  if (!w || !h) throw invalid();
  return [w, h];
}

// Bound the decoded pixel count before handing compressed data to the
// browser. Only inspect container dimensions. The decoder validates pixels.
export async function imageSize(file) {
  const jpeg = file.type === "image/jpeg";
  const heif = ["image/heic", "image/heif", "image/avif"].includes(file.type);
  const bytes = new DataView(await file.slice(0, jpeg || heif ? file.size : 32).arrayBuffer());
  const n = bytes.byteLength;
  if (n < 24) throw invalid();
  if (heif) return heifSize(bytes, file.type === "image/avif");
  const byte = (i) => bytes.getUint8(i);
  const tag = (i) => bytes.getUint32(i);
  if (
    file.type === "image/png" &&
    tag(0) === 0x89504e47 &&
    tag(4) === 0x0d0a1a0a &&
    tag(12) === 0x49484452
  )
    return [tag(16), tag(20)];
  if (jpeg && bytes.getUint16(0) === 0xffd8) {
    // Skip variable-length APP/Exif and other segments up to the SOF.
    let i = 2;
    while (i < n && byte(i) === 0xff) {
      while (i < n && byte(i) === 0xff) i++;
      if (i + 8 > n) break;
      const marker = byte(i++);
      if (marker === 0xda || marker === 0xd9) break;
      const length = bytes.getUint16(i);
      if (length < 2 || i + length > n) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8)
        return [bytes.getUint16(i + 5), bytes.getUint16(i + 3)];
      i += length;
    }
  }
  if (file.type === "image/webp" && n >= 25 && tag(0) === 0x52494646 && tag(8) === 0x57454250) {
    const kind = tag(12);
    if (n >= 30 && kind === 0x56503858) {
      // VP8X
      const u24 = (i) => bytes.getUint16(i, true) + (byte(i + 2) << 16);
      return [u24(24) + 1, u24(27) + 1];
    }
    if (kind === 0x5650384c && byte(20) === 0x2f) {
      // VP8L
      const packed = bytes.getUint32(21, true);
      return [(packed & 16383) + 1, ((packed >>> 14) & 16383) + 1];
    }
    if (n >= 30 && kind === 0x56503820)
      return [bytes.getUint16(26, true) & 16383, bytes.getUint16(28, true) & 16383];
  }
  throw invalid();
}
export function checkSize(w, h) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    Math.min(w, h) < 128 ||
    w * h > 50e6 ||
    Math.max(w / h, h / w) > 5
  )
    throw new Error(
      "Choose a portrait at least 128 px on each side, up to 50 megapixels and a 5∶1 aspect ratio.",
    );
}

// Normalized image coordinates with y down. Do all lengths and rotations in
// source pixels first. A square in a portrait image is not a square in UVs.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

const visible = (p, threshold = 0.55) =>
  p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.visibility >= threshold;
const spatial = (p) => p && [p.x, p.y, p.z].every(Number.isFinite);

export function fitPortrait(detection, width, height) {
  const { poses, world } = detection;
  if (poses.length > 1) throw new RangeError("Choose a photo with one person.");
  const [p] = poses;
  const inside = (q) => visible(q) && q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;
  if (!inside(p?.[11]) || !inside(p[12])) throw new RangeError("Couldn’t locate both shoulders.");
  const left = p[11],
    right = p[12];
  const dx = (left.x - right.x) * width,
    dy = (left.y - right.y) * height;
  const span = Math.hypot(dx, dy);
  if (dx <= 0 || Math.abs(dy) > dx * 1.55 || span < 0.115 * Math.min(width, height))
    throw new RangeError("Try a closer, front-facing photo.");
  const angle = Math.atan2(dy, dx),
    c = dx / span,
    s = dy / span;
  const origin = midpoint(left, right);
  const hasHips = visible(p[23], 0.48) && visible(p[24], 0.48);
  const hips = hasHips ? midpoint(p[23], p[24]) : origin;
  const body = world?.[0];
  let pitch = 0,
    yaw = 0;
  if (spatial(body?.[11]) && spatial(body[12])) {
    yaw = Math.atan2(
      body[11].z - body[12].z,
      Math.hypot(body[11].x - body[12].x, body[11].y - body[12].y),
    );
    if (Math.abs(yaw) > 0.64) throw new RangeError("This angle hides one side of the torso.");
    if (hasHips && spatial(body[23]) && spatial(body[24])) {
      const shoulders = midpoint(body[11], body[12]),
        pelvis = midpoint(body[23], body[24]);
      pitch = clamp(
        Math.atan2(pelvis.z - shoulders.z, Math.hypot(pelvis.x - shoulders.x, pelvis.y - shoulders.y)),
        -0.52,
        1,
      );
    }
  }
  // Approximate distances in shoulder spans. Pitch projects part of the
  // forward offset down the image when the subject leans toward the camera.
  const along = (hips.x - origin.x) * width * c + (hips.y - origin.y) * height * s;
  // Yaw shortens the shoulder line, without shortening vertical lengths.
  const frontal = span / Math.cos(yaw);
  const across = 0.28 * Math.sin(yaw) * frontal + 0.24 * clamp(along, -0.42 * span, 0.42 * span);
  const down = (0.397 * Math.cos(pitch) + 0.28 * Math.sin(pitch)) * frontal;
  const x = origin.x + (across * c - down * s) / width;
  const y = origin.y + (across * s + down * c) / height;
  const fit = {
    x,
    y,
    width: (span * (1.02 - 0.1 * Math.abs(Math.sin(pitch)))) / width,
    height: (frontal * 0.78) / height,
    angle,
    pitch,
    yaw,
  };
  if (Math.min(fit.width, fit.height) < 0.04 || Math.max(fit.width, fit.height) > 1.4)
    throw new RangeError("Try a closer, front-facing photo.");
  const { source } = panelTransform(fit, width, height);
  // Check the rotated patch, including the lower edge of a tight crop.
  for (const u of [0.12, 0.88])
    for (const v of [0.12, 0.88]) {
      const q = source(u, v);
      if (q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1)
        throw new RangeError("Part of the torso is outside the frame.");
    }
  const weight = protection(detection, width, height);
  if (!usableFit(source, weight)) throw new RangeError("The mesh is partly obscured.");
  return fit;
}

// Sample the part of each half with sizeable solver weights. A confident
// pose can still have an empty mask, a cropped side or an occluding arm.
export function usableFit(source, weight) {
  for (const side of [-1, 1]) {
    let clear = 0;
    for (const offset of [0.08, 0.16, 0.24, 0.32])
      for (const v of [0.28, 0.39, 0.5, 0.61, 0.72]) {
        const p = source(0.5 + side * offset, v);
        if (weight(p.x, p.y) > 0.45) clear++;
      }
    if (clear < 7) return false;
  }
  return true;
}

// The segmentation runtime requires aligned image rows. Keep this small
// disposable bitmap separate from the high-resolution display texture.
export function detectorSize(width, height) {
  const scale = 768 / Math.max(width, height);
  return [width, height].map((n) => 8 * Math.max(1, Math.round((n * scale) / 8)));
}

export function panelTransform(fit, width, height) {
  const c = Math.cos(fit.angle),
    s = Math.sin(fit.angle);
  const w = fit.width * width,
    h = fit.height * height;
  return {
    source(u, v) {
      const a = (u - 0.5) * w,
        b = (v - 0.5) * h;
      return { x: fit.x + (c * a - s * b) / width, y: fit.y + (s * a + c * b) / height };
    },
    panel(x, y) {
      const a = (x - fit.x) * width,
        b = (y - fit.y) * height;
      return { u: 0.5 + (a * c + b * s) / w, v: 0.5 + (b * c - a * s) / h };
    },
  };
}

function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// Estimate a visibility weight once per vertex when the placement changes.
// Preserve sleeves and forearms when they cross in front of the garment.
export function protection({ poses, mask }, width, height) {
  const p = poses?.[0];
  const arms = [];
  if (visible(p?.[11]) && visible(p[12])) {
    const span = Math.hypot((p[11].x - p[12].x) * width, (p[11].y - p[12].y) * height);
    const protectSegment = (start, end, r) => {
      if (!visible(start) || !visible(end) || span <= 0) return;
      const x = start.x * width,
        y = start.y * height,
        dx = end.x * width - x,
        dy = end.y * height - y;
      const len2 = Math.max(1, dx * dx + dy * dy);
      arms.push((a, b) => {
        const t = clamp(((a - x) * dx + (b - y) * dy) / len2, 0, 1);
        return smooth(r * 0.8, r * 1.42, Math.hypot(a - x - t * dx, b - y - t * dy) / span);
      });
    };
    for (const side of [0, 1]) {
      const elbow = p[13 + side],
        wrist = p[15 + side];
      // A bent or covered wrist can be less reliable than the fingers.
      const hand = [p[19 + side], p[17 + side], p[21 + side]].find((q) => visible(q));
      protectSegment(p[11 + side], elbow, 0.115);
      protectSegment(elbow, visible(wrist) ? wrist : hand, 0.088);
      protectSegment(wrist, hand, 0.1);
    }
  }
  const inset = 0.025 * Math.min(width, height);
  return (x, y) => {
    const edge = Math.min(x * width, y * height, (1 - x) * width, (1 - y) * height);
    let weight = smooth(0.12 * inset, inset, edge);
    if (weight <= 0) return 0;
    if (mask) {
      const i = Math.floor(y * mask.height) * mask.width + Math.floor(x * mask.width);
      weight *= smooth(0.48, 0.94, mask.values[i] ?? 0);
    }
    for (const arm of arms) weight = Math.min(weight, arm(x * width, y * height));
    return weight;
  };
}

// In CSS pixels relative to one viewport. Zoom is always about the same
// panel centre as zoomAt(), even for a landscape or off-centre portrait.
export function photoRect(fit, width, height, pw, ph, frame, view) {
  const full = Math.min(pw / width, ph / height);
  const close = frame === "close";
  const field = Math.min(
    pw / (fit.width * width * (close ? 1.4 : 2)),
    ph / (fit.height * height * (close ? 1.8 : 3.25)),
  );
  const scale = frame === "full" ? full : Math.max(full, field);
  const w = width * scale,
    h = height * scale;
  const aim = (center, size, bound) =>
    size <= bound ? 0 : clamp((0.5 - center) * size, (bound - size) / 2, (size - bound) / 2);
  const dx = aim(fit.x, w, pw),
    dy = aim(fit.y - (close ? 0 : 0.4 * fit.height), h, ph);
  const { zoom } = view;
  // Keep a strip of the photo within reach after a fling or a resize.
  // Clamp the camera itself so the next drag can immediately move it back.
  const constrain = (pan, origin, size, bound) => {
    const inset = Math.min(bound * 0.2, size * 0.4);
    return clamp(pan, inset - size - origin, bound - inset - origin);
  };
  const x = pw / 2 + (dx - w / 2) * zoom,
    y = ph / 2 + (dy - h / 2) * zoom;
  view.panX = constrain(view.panX, x, w * zoom, pw);
  view.panY = constrain(view.panY, y, h * zoom, ph);
  return {
    x: x + view.panX,
    y: y + view.panY,
    w: w * zoom,
    h: h * zoom,
  };
}

export const ringOffset = 26;
// Drag in the local frame of the rotated box. The display rectangle stays
// fixed until the edit is applied, so the camera never chases its own handle.
export function placementDrag(fit, r, x, y) {
  const { panel } = panelTransform(fit, r.w, r.h);
  const at = (x, y) => panel((x - r.x) / r.w, (y - r.y) / r.h);
  const { u, v } = at(x, y),
    w = r.w * fit.width,
    h = r.h * fit.height;
  const corner =
    Math.hypot(Math.min(Math.abs(u), Math.abs(1 - u)) * w, Math.min(Math.abs(v), Math.abs(1 - v)) * h) <
    Math.min(16, 0.36 * w, 0.36 * h);
  const ring = Math.hypot((u - 0.5) * w, v * h + ringOffset) < 15;
  const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
  return (px, py) => {
    const a = (px - r.x) / r.w,
      b = (py - r.y) / r.h;
    if (ring)
      return {
        ...fit,
        angle: clamp(Math.atan2((a - fit.x) * r.w, (fit.y - b) * r.h), -Math.PI / 2, Math.PI / 2),
      };
    if (corner) {
      const p = at(px, py);
      return {
        ...fit,
        width: clamp(Math.abs(p.u - 0.5) * 2 * fit.width, 0.04, 1.4),
        height: clamp(Math.abs(p.v - 0.5) * 2 * fit.height, 0.04, 1.4),
      };
    }
    return {
      ...fit,
      x: clamp(inside ? fit.x + (px - x) / r.w : a, 0, 1),
      y: clamp(inside ? fit.y + (py - y) / r.h : b, 0, 1),
    };
  };
}

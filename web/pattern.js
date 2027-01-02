// Single set of cut lines for the garment mesh and its inside facing.
// Coordinates are measured around the rib cage and upwards in millimetres.
export const styles = ["sports", "top", "dress", "bra", "bikini", "blouse"];
// Body studies share the same geometry as the garment views.
export function study(outfit) {
  return outfit === "tape" ? 2 : outfit === "form" ? 1 : 0;
}
export const arc = 1.23;
const lerp = (a, b, f) => a + (b - a) * f;
function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export function cut(style, angle) {
  const a = Math.acos(Math.cos(angle));
  let front, arm, back, bottom, peak;
  switch (style) {
    case "blouse":
      peak = 0.99;
      arm = 1163;
      bottom = 987;
      front = 1290 + 14 * smooth(0.04, 0.87, a);
      back = 1281 - 21 * smooth(2.48, 3.14, a);
      break;
    case "dress":
      peak = 0.82;
      arm = 1192;
      bottom = 987;
      front = 1240 + 47 * smooth(0.04, 0.74, a);
      back = 1272 - 43 * smooth(2.42, 3.14, a);
      break;
    case "bikini":
      peak = 0.73;
      arm = 1161;
      bottom = 1140 - 24 * smooth(0.07, 0.47, a) * (1 - smooth(0.8, 1.46, a));
      front = 1151 + 128 * Math.max(0, Math.min(1, (a - 0.11) / 0.59));
      back = 1161;
      break;
    case "bra":
      peak = 0.84;
      arm = 1184;
      bottom = 1123 - 12 * smooth(0.05, 0.49, a) * (1 - smooth(0.75, 1.38, a));
      front = 1167 + 114 * smooth(0.05, 0.78, a);
      back = 1192;
      break;
    case "sports":
      peak = 0.77;
      arm = 1194;
      bottom = 1101;
      front = 1191 + 96 * smooth(0.035, 0.805, a);
      back = 1250 - 39 * smooth(2.4, 3.1, a);
      break;
    case "top":
      peak = 0.81;
      arm = 1198;
      bottom = 995;
      front = 1295 + 22 * smooth(0, 0.84, a);
      back = 1288 - 39 * smooth(2.42, 3.14, a);
      break;
    default:
      throw new RangeError("Unknown garment");
  }
  const top =
    a < 1.6 ? lerp(front, arm, smooth(peak, peak + 0.54, a)) : lerp(arm, back, smooth(1.79, 2.41, a));
  return { top, bottom };
}

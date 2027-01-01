// Bind the display surface to NatuPy's standing coordinates in the thorax
// frame. All lengths below are millimetres. This is a registration of an
// independent rig, not a reconstruction of the original FEM topology.
const arcRadius = 150;
const origin = -43;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const xyz = (a, i) => [1000 * a[3 * i], 1000 * a[3 * i + 1], 1000 * a[3 * i + 2]];
const arc = (x, z) => arcRadius * Math.atan2(x, z - origin);

// Small dense systems built only when the fit changes. Use partial pivoting
// since the polynomial constraints have zeros on the diagonal.
function solve(matrix, rhs) {
  const n = matrix.length;
  const rows = matrix.map((row, i) => Float64Array.from([...row, ...rhs[i]]));
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(rows[i][k]) > Math.abs(rows[p][k])) p = i;
    [rows[p], rows[k]] = [rows[k], rows[p]];
    const lead = rows[k],
      pivot = lead[k];
    if (Math.abs(pivot) < 1e-12) throw new Error("Coincident surface landmarks");
    for (let j = k; j < lead.length; j++) lead[j] /= pivot;
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const row = rows[i],
        f = row[k];
      for (let j = k; j < row.length; j++) row[j] -= f * lead[j];
    }
  }
  return rows.map((row) => row.slice(n));
}

function thinPlate(x, y) {
  const r2 = (x * x + y * y) / 10000;
  return r2 === 0 ? 0 : r2 * Math.log(r2);
}

// A thin plate interpolates the radius as a function of angle and height.
// This handles the steep outside flank, where z(x,y) would fold back on
// itself. Boundary rows only shape the transition into the host character.
// Only the 19 interior landmarks per side have values from the source model.
function contour(anchors) {
  const front = anchors.map(([x, y, z]) => [arc(x, z), y, Math.hypot(x, z - origin)]);
  const floor = Math.min(front[17][1], front[18][1]) - 22;
  const pins = [...front];
  function row(y, values) {
    values.forEach((r, i) => pins.push([35 * (i + 1), y, r]));
  }
  row(123, [78, 86, 105, 128, 149]);
  row(floor, [136, 145, 149, 145, 140]);
  row(-104, [131, 134, 138, 137, 131]);
  for (const [y, r] of [
    [-75, 131],
    [-23, 143],
    [15, 146],
    [57, 151],
    [98, 151],
  ])
    pins.push([215, y, r]);
  const mirror = pins.map(([u, y, r]) => [-u, y, r]);
  // Leave room for the sternum between the two inner attachment lines.
  // The closest sports fits have only six arc mm to the first landmark.
  const bridge = (i) => Math.max(119, front[i][2] - 1.55 * front[i][0]);
  const sternum = (bridge(7) + bridge(12)) * 0.5;
  const all = [
    ...pins,
    ...mirror,
    [0, 123, 77],
    [0, 82, 112],
    [0, 55, 118],
    [0, 35, bridge(7)],
    [0, 16, sternum],
    [0, 0, bridge(12)],
    [0, -15, (bridge(12) * 3 + 122) / 4],
    [0, -28, (bridge(12) + 120) / 2],
    [0, floor, 126],
    [0, -104, 129],
  ];
  const n = all.length;
  const kernel = (u, y) => [...all.map(([v, t]) => thinPlate(u - v, y - t)), 1, u / 100, y / 100];
  const mat = all.map(([u, y]) => kernel(u, y));
  for (let k = n; k < n + 3; k++) mat.push([...mat.slice(0, n).map((row) => row[k]), 0, 0, 0]);
  const c = solve(mat, [...all.map((p) => [p[2]]), [0], [0], [0]]).map((row) => row[0]);
  // The published samples stop at B2/B3. Below them, return each lower
  // pole to the rib cage along a curved fold. The arc and the rib profile
  // are art direction. Keep them clear of the actual data on every fit.
  const center = (front[17][0] + front[18][0]) * 0.5;
  const depth = 0.42 + 0.58 * smooth((front[18][2] - 153) / 38);
  return (u, y) => {
    let radius = c[n] + (c[n + 1] * u) / 100 + (c[n + 2] * y) / 100;
    for (let i = 0; i < n; i++) radius += c[i] * thinPlate(u - all[i][0], y - all[i][1]);
    const a = Math.abs(u);
    const t = (a - center) / (a < center ? center : 177 - center);
    const edge = floor + (-13 - floor) * Math.min(1, t * t);
    const height = y - edge;
    const end = smooth(a / 32) * smooth((182 - a) / 43);
    const w = end * smooth((height + 49) / 37) * smooth((17 - height) / 18);
    if (w > 0) {
      const ribs = 126 + 13 * smooth(a / 127);
      const root = ribs - 5 * depth * Math.exp(-((height / 6) ** 2));
      radius += w * (root - radius);
    }
    return radius;
  };
}

// A linear radial basis with a constant term reproduces the displacement
// at each landmark and any common translation. Precompute vertex weights so
// the frame loop only gathers and blends the 19 displacement vectors.
function influence(anchors) {
  const n = anchors.length;
  const kernel = (x, y, z) =>
    anchors.map(([a, b, c]) => Math.sqrt((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2));
  const system = anchors.map((p) => [...kernel(...p), 1]);
  system.push([...anchors.map(() => 1), 0]);
  const inv = solve(
    system,
    system.map((_, i) => anchors.map((_, j) => Number(i === j))),
  );
  const seam = Math.min(25, ...anchors.map((p) => p[0]));
  return (x, y, z, trunk) => {
    const u = Math.abs(x);
    const dist = kernel(u, y, z);
    const nearest = Math.min(...dist);
    if (nearest >= 155) return null;
    // Use a soft minimum (7 mm) so crossing the bisector of two anchors
    // doesn't leave a line on the skin. Keep the rigid thorax attachment
    // local. Tangential displacement needs room to decay around the ribs
    // when the outer ring travels back during a running stride.
    const d = nearest - 7 * Math.log(dist.reduce((s, v) => s + Math.exp((nearest - v) / 7), 0));
    const flank = smooth((u - 81) / 55);
    const fade =
      smooth((82 + 51 * flank - d) / (63 + 57 * flank)) *
      smooth(trunk / 0.93) *
      smooth((210 - u) / 45) *
      smooth((171 - y) / 75) *
      smooth((y + 147) / 77);
    if (fade < 1e-6) return null;
    const blend = 0.5 * (1 - smooth(u / seam));
    const result = [];
    for (let k = 0; k < n; k++) {
      let w = inv[n][k];
      for (let j = 0; j < n; j++) w += dist[j] * inv[j][k];
      const near = x < 0 ? k + n : k;
      if (Math.abs(w * fade) > 1e-8) {
        result.push([near, fade * w * (1 - blend)]);
        if (blend > 0) result.push([(near + n) % (2 * n), fade * w * blend]);
      }
    }
    return { weights: result, alpha: smooth((41 - d) / 35) };
  };
}

// Redistribute the existing rings locally, with a vertex exactly at N3.
// A small relief returns to the fitted surface before the next sample.
// Only its apex is measured by the source simulation. The surrounding
// profile is a stylised modelling choice, in mm, shared by every outfit.
function apex(grid, angle, height) {
  let u0 = angle,
    h0 = height,
    best = Infinity;
  for (let i = 0; i < grid.length; i += 3) {
    const y = grid[i + 1] * 1000 - 1193;
    if (Math.abs(y - height) > 12 || grid[i + 2] < 0.055 || grid[i] < 0.02) continue;
    const u = arc(grid[i] * 1000, grid[i + 2] * 1000 - 35);
    const d = (u - angle) ** 2 + (y - height) ** 2;
    if (d < best) {
      u0 = u;
      h0 = y;
      best = d;
    }
  }
  return (u, y) => {
    const du = Math.abs(u) - u0,
      dh = y - h0;
    const weight = 1 - smooth(Math.hypot(du, dh) / 17);
    const v = Math.abs(u) + (angle - u0 - 0.52 * du) * weight;
    return [Math.sign(u) * v, y + (height - h0 - 0.52 * dh) * weight];
  };
}

// The fitted landmark patch ends below the collar. Give the upper chest
// its own shallow profile on the neutral skin, so a change in lighting,
// the shoulder wrap and the motion of the neck see the same contour.
// Keep the reference points and arm sockets outside this edit.
export function shapeCollar(position, bind) {
  const bell = (x) => Math.exp(-x * x);
  for (let i = 0; i < position.count; i++) {
    const h = bind.getY(i);
    if (h <= 1293 || h >= 1444) continue;
    const x = bind.getX(i),
      a = Math.abs(x - 2.5),
      z = bind.getZ(i);
    if (a >= 156 || z <= -19) continue;
    const front = smooth((z + 19) / 45) * smooth((h - 1293) / 16) * smooth((1444 - h) / 24);
    const rim = 1319 + 0.153 * a - 3.65 * Math.sin(0.045 * a);
    const along = smooth((a - 5) / 18) * smooth((156 - a) / 42);
    const clavicle = along * (2.95 * bell((h - rim) / 7.12) - 2.15 * bell((h - rim - 10.6) / 10.8));
    const notch = bell(a / 16.7) * bell((h - 1322.5) / 11.4);
    const line = a - 13 - 0.312 * (h - 1320);
    const neck = (1.96 * bell(line / 9.7) - 0.91 * bell((line - 14.8) / 12)) * bell((h - 1379) / 57);
    const depth = front * (clavicle - 2.25 * notch);
    position.setY(i, position.getY(i) + 0.00061 * depth);
    position.setZ(i, position.getZ(i) + 0.00079 * depth + 0.001 * front * neck);
  }
}

export function surfaceFit(rest, grid) {
  const anchors = Array.from({ length: 19 }, (_, i) => xyz(rest[0], i));
  const radius = contour(anchors);
  const [x, y, z] = anchors[14];
  const peak = arc(x, z);
  const tipRadius = Math.hypot(x, z - origin);
  const align = apex(grid, peak, y);
  return {
    tip: [peak / arcRadius, y, tipRadius],
    bind: influence(anchors),
    position(x, h, z, trunk = 1) {
      const u = arc(x, z);
      const blend =
        smooth((235 - Math.abs(u)) / 55) *
        smooth((h + 131) / 49) *
        smooth((151 - h) / 56) *
        smooth((trunk - 0.16) / 0.52);
      if (!blend) return [x, h, z];
      const r = Math.hypot(x, z - origin);
      if (r < 1) return [x, h, z];
      if (Math.abs(Math.abs(u) - peak) < 22 && Math.abs(h - y) < 22 && blend === 1) {
        const [v, level] = align(u, h);
        const d = Math.hypot(((Math.abs(v) - peak) * tipRadius) / arcRadius, level - y);
        const relief = 0.86 * smooth((d - 0.9) / 5.6) * (1 - smooth((d - 7) / 11));
        const radial = radius(v, level) - relief;
        return [radial * Math.sin(v / arcRadius), level, origin + radial * Math.cos(v / arcRadius)];
      }
      const scale = 1 + blend * (radius(u, h) / r - 1);
      return [x * scale, h, origin + (z - origin) * scale];
    },
  };
}

// Each slot contains the contribution of one of the 38 moving points.
// Compact typed arrays keep object allocation out of the frame loop.
export class SkinMotion {
  constructor(bindings) {
    this.vertices = Uint32Array.from(bindings, ([k]) => k);
    this.weights = new Float32Array(bindings.length * 38);
    this.delta = new Float64Array(114);
    for (let i = 0; i < bindings.length; i++)
      for (const [j, w] of bindings[i][1]) this.weights[38 * i + j] = w;
  }
  apply(pos, base, moved, contact = false, plane = 0) {
    const { vertices, weights, delta } = this;
    delta.set(moved[0]);
    delta.set(moved[1], 57);
    // N2 lies on the medial ring. Use its relative approach to avoid
    // triggering contact when both sides move in the same direction.
    const n2 = 13 * 3;
    const compression = smooth((0.5 * (delta[57 + n2] - delta[n2]) - 0.008) / 0.03);
    for (let i = 0; i < vertices.length; i++) {
      const k = vertices[i];
      let x = 0,
        y = 0,
        z = 0;
      for (let j = 0; j < 38; j++) {
        const w = weights[38 * i + j];
        x += w * delta[3 * j];
        y += w * delta[3 * j + 1];
        z += w * delta[3 * j + 2];
      }
      pos.array[k + 1] = base[k + 1] + y;
      pos.array[k + 2] = base[k + 2] + z;
      if (!contact) {
        pos.array[k] = base[k] + x;
        continue;
      }
      // The radial basis can overshoot between two constrained landmarks.
      // Move the central seam with the shared contact plane. Preserve a
      // positive width for the innermost triangles under a two-hand grip.
      const sign = Math.sign(base[k]);
      const width = Math.min(0.0016, Math.abs(base[k]) * 0.62);
      const mid =
        plane *
        smooth((base[k + 2] - 0.085) / 0.045) *
        smooth((1.288 - base[k + 1]) / 0.055) *
        smooth((base[k + 1] - 1.067) / 0.075);
      let next = sign * (base[k] + x - mid);
      if (compression > 0) {
        const d = Math.abs(base[k]),
          h = base[k + 1] - 1.193;
        const contact =
          compression *
          smooth((base[k + 2] - 0.082) / 0.06) *
          smooth((0.088 - h) / 0.055) *
          smooth((h + 0.06) / 0.032);
        // A cubic roll-off keeps the innermost rings ordered while the
        // two surfaces flatten together. Return smoothly to the solver
        // away from the contact band. The pressure pass pays for the
        // displaced volume over the remainder of the free surface.
        const join = contact * smooth((0.075 - d) / 0.041);
        const profile = 0.024 * d + (d * d * d) / 0.0136;
        next += join * (profile - next);
        const spread = contact * smooth((d - 0.014) / 0.044) * smooth((0.149 - d) / 0.052);
        const pole = (d - 0.077) / 0.059;
        pos.array[k + 2] += 0.006 * spread * (1 - pole * pole);
        pos.array[k + 1] -= 0.003 * spread * smooth((0.037 - h) / 0.061);
      }
      if (width && next < width) {
        const wall = Math.min(width * 0.25, Math.abs(base[k]) * 0.008);
        pos.array[k] = mid + sign * (wall + (width - wall) * Math.exp((next - width) / (width - wall)));
      } else pos.array[k] = mid + sign * next;
    }
    pos.needsUpdate = true;
  }
}

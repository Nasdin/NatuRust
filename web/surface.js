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
  return (x, y, z) => {
    const dist = kernel(Math.abs(x), y, z);
    const nearest = Math.min(...dist);
    if (nearest >= 82) return [];
    const fade = smooth((82 - nearest) / 56);
    const blend = 0.5 * (1 - smooth(Math.abs(x) / seam));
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
    return result;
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
        const relief = 4.1 * smooth((d - 0.9) / 5.6) * (1 - smooth((d - 7) / 11));
        const radial = radius(v, level) - relief;
        return [radial * Math.sin(v / arcRadius), level, origin + radial * Math.cos(v / arcRadius)];
      }
      const scale = 1 + blend * (radius(u, h) / r - 1);
      return [x * scale, h, origin + (z - origin) * scale];
    },
  };
}

// Calculate the normals of the deforming area only. Vertices duplicated
// at a texture seam share a normal. The face, fingers and other static
// regions retain the normals baked into the GLB.
export function torsoNormals(geometry) {
  const { position, normal } = geometry.attributes;
  const p = position.array;
  const index = geometry.index.array;
  const weld = new Map(),
    map = new Uint32Array(position.count);
  const slots = [];
  for (let i = 0; i < position.count; i++) {
    const k = i * 3;
    if (p[k + 1] < 0.99 || p[k + 1] > 1.416 || Math.abs(p[k]) > 0.234) continue;
    const key =
      Math.round(p[k] * 1e6) + "/" + Math.round(p[k + 1] * 1e6) + "/" + Math.round(p[k + 2] * 1e6);
    if (!weld.has(key)) weld.set(key, 3 * (weld.size + 1));
    map[i] = weld.get(key);
    slots.push(k, map[i]);
  }
  const faces = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    if (map[a] || map[b] || map[c]) faces.push(3 * a, 3 * b, 3 * c, map[a], map[b], map[c]);
  }
  const v = Uint32Array.from(slots),
    f = Uint32Array.from(faces);
  // Slot zero absorbs the unused corners on the outside of the patch.
  const n = new Float32Array(3 * (weld.size + 1)),
    averaged = new Float32Array(n.length);
  return () => {
    n.fill(0);
    for (let i = 0; i < f.length; i += 6) {
      const a = f[i],
        b = f[i + 1],
        c = f[i + 2];
      const ux = p[b] - p[a],
        uy = p[b + 1] - p[a + 1],
        uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a],
        vy = p[c + 1] - p[a + 1],
        vz = p[c + 2] - p[a + 2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      for (let j = i + 3; j < i + 6; j++) {
        const t = f[j];
        n[t] += x;
        n[t + 1] += y;
        n[t + 2] += z;
      }
    }
    n[0] = n[1] = n[2] = 0;
    averaged.fill(0);
    // One shared triangle stencil softens the transition across the joins.
    for (let i = 3; i < f.length; i += 6) {
      const a = f[i],
        b = f[i + 1],
        c = f[i + 2];
      for (let j = 0; j < 3; j++) {
        const sum = n[a + j] + n[b + j] + n[c + j];
        averaged[a + j] += sum;
        averaged[b + j] += sum;
        averaged[c + j] += sum;
      }
    }
    for (let i = 0; i < v.length; i += 2) {
      const t = v[i + 1],
        x = averaged[t],
        y = averaged[t + 1],
        z = averaged[t + 2];
      const inv = 1 / Math.max(1e-14, Math.sqrt(x * x + y * y + z * z));
      const k = v[i];
      normal.array[k] = x * inv;
      normal.array[k + 1] = y * inv;
      normal.array[k + 2] = z * inv;
    }
    normal.needsUpdate = true;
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
  apply(pos, base, moved) {
    const { vertices, weights, delta } = this;
    delta.set(moved[0]);
    delta.set(moved[1], 57);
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
      pos.array[k] = base[k] + x;
      pos.array[k + 1] = base[k + 1] + y;
      pos.array[k + 2] = base[k + 2] + z;
    }
    pos.needsUpdate = true;
  }
}

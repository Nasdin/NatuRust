// Preserve the swept volume of the dense surface between the sparse
// control points. The NatuPy model has no surface or enclosed elements.
// All coordinates are in metres in the thorax bind frame.
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
export class Pressure {
  constructor(mesh, base, vertices) {
    const index = mesh.geometry.index.array;
    const active = new Float32Array(base.length / 3);
    const sides = [[], []];
    for (const k of vertices) {
      const x = Math.abs(base[k]),
        y = base[k + 1],
        z = base[k + 2];
      active[k / 3] =
        smooth((z - 0.053) / 0.079) *
        smooth((y - 1.065) / 0.065) *
        smooth((1.31 - y) / 0.049) *
        smooth((0.164 - x) / 0.048) *
        smooth(x / 0.031);
      // Spread the pressure over the flanks of the free surface and
      // preferentially preserve the travel of the leading edge.
      active[k / 3] *= 1 - 0.21 * smooth((z - 0.131) / 0.039);
    }
    const valid = new Set(vertices);
    for (let i = 0; i < index.length; i += 3) {
      const a = 3 * index[i],
        b = 3 * index[i + 1],
        c = 3 * index[i + 2];
      if (!valid.has(a) && !valid.has(b) && !valid.has(c)) continue;
      const side = base[a] + base[b] + base[c] < 0 ? 1 : 0;
      sides[side].push(a, b, c);
    }
    this.active = active;
    this.sides = sides.map((arr) => Uint32Array.from(arr));
    this.base = base;
    this.rims = this.sides.map((tri) => {
      // Only the unpaired edges sweep an extra curtain of volume when
      // the two sides shear past the midline.
      const edges = new Map(),
        stride = base.length;
      for (let i = 0; i < tri.length; i += 3) {
        for (let t = 0; t < 3; t++) {
          const a = tri[i + t],
            b = tri[i + ((t + 1) % 3)];
          if (!edges.delete(b * stride + a)) edges.set(a * stride + b, [a, b]);
        }
      }
      const rim = Uint32Array.from([...edges.values()].flat());
      for (const k of rim) active[k / 3] = 0;
      return rim;
    });
    this.rest = this.sides.map((tri) => this.measure(tri, base).volume);
    this.vertices = vertices;
  }

  // Integrate z dA using the oriented projection of each triangle onto XY.
  // Along the depth coordinate the volume is affine. Its derivative gives
  // the exact size of a pressure correction, without a nonlinear search.
  measure(tri, p) {
    const w = this.active;
    let volume = 0,
      slope = 0;
    for (let i = 0; i < tri.length; i += 3) {
      const a = tri[i],
        b = tri[i + 1],
        c = tri[i + 2];
      const area = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
      volume += area * (p[a + 2] + p[b + 2] + p[c + 2] - 0.315);
      slope += area * (w[a / 3] + w[b / 3] + w[c / 3]);
    }
    return { volume: volume / 6, slope: slope / 6 };
  }
  // Integral of z(vx dy - vy dx) around a moving open boundary.
  // The edge interpolation is linear. Simpson's rule in time is exact.
  curtain(rim, p) {
    const q = this.base;
    let sum = 0;
    for (let i = 0; i < rim.length; i += 2) {
      const a = rim[i],
        b = rim[i + 1];
      const ax = p[a] - q[a],
        ay = p[a + 1] - q[a + 1],
        az = p[a + 2] - q[a + 2];
      const bx = p[b] - q[b],
        by = p[b + 1] - q[b + 1],
        bz = p[b + 2] - q[b + 2];
      const sx = q[b] - q[a],
        sy = q[b + 1] - q[a + 1];
      for (let j = 0; j <= 2; j++) {
        const t = j * 0.5;
        const u = sx + t * (bx - ax),
          v = sy + t * (by - ay);
        const l = q[a + 2] - 0.105 + t * az,
          r = q[b + 2] - 0.105 + t * bz;
        sum += (j === 1 ? 4 : 1) * ((2 * l + r) * (ax * v - ay * u) + (l + 2 * r) * (bx * v - by * u));
      }
    }
    return sum / 36;
  }
  // A normal pressure correction would push a flat patch back through the
  // glass. Expand in its two tangent directions instead. With the boundary
  // fixed and all increments coplanar, swept volume is quadratic in the
  // expansion factor. Two trials determine its linear and quadratic terms.
  spread(p, { sin, cos }, plane, used) {
    const free = this.base;
    const trial = (this.trial ??= new Float64Array(p.length));
    const delta = (this.delta ??= new Float32Array(p.length));
    const current = this.sides.map((tri) => this.measure(tri, p).volume);
    const need = current.map((volume, i) => this.rest[i] - volume + this.curtain(this.rims[i], p));
    if (need.every((v) => v < 1e-6)) return;
    trial.set(p);
    for (const k of this.vertices) {
      const w = 0.032 * this.active[k / 3];
      const x = free[k],
        side = Math.sign(x);
      const across = Math.tanh((Math.abs(x) - 0.077) / 0.046) * side;
      let t = w * (across * cos - sin);
      // Close both sides against the middle without crossing it.
      if (t * side < 0) t *= smooth((side * (p[k] - plane) - 0.002) / 0.042);
      delta[k] = t * cos;
      delta[k + 1] = w * Math.tanh((free[k + 1] - 1.193) / 0.04);
      delta[k + 2] = -t * sin;
      for (let j = k; j <= k + 2; j++) trial[j] += delta[j];
    }
    const high = this.sides.map((tri) => this.measure(tri, trial).volume);
    for (const k of this.vertices) for (let j = k; j <= k + 2; j++) trial[j] = p[j] - delta[j];
    const gains = this.sides.map((tri, i) => {
      if (need[i] < 1e-9) return 0;
      const low = this.measure(tri, trial).volume;
      const b = (high[i] - low) / 2;
      const a = (high[i] + low) / 2 - current[i];
      if (b <= 0) return 0;
      const root = (2 * need[i]) / (b + Math.sqrt(Math.max(0, b * b + 4 * a * need[i])));
      // Leave residual error on an extreme pose rather than fold the mesh.
      return Math.min(1 - (used?.[i] ?? 0), root);
    });
    for (const k of this.vertices) {
      const gain = gains[free[k] < 0 ? 1 : 0];
      for (let j = k; j <= k + 2; j++) p[j] += gain * delta[j];
    }
    return gains;
  }

  solve(p) {
    // Bound the projection under extreme pointer loads. The production
    // fits need up to 31 mm of relief during the unforced reach.
    const limit = 0.032;
    const gain = this.sides.map((tri, i) => {
      const { volume, slope } = this.measure(tri, p);
      return slope > 0.001
        ? Math.max(
            -limit,
            Math.min(limit, (this.rest[i] - volume + this.curtain(this.rims[i], p)) / slope),
          )
        : 0;
    });
    for (const k of this.vertices) p[k + 2] += gain[this.base[k] < 0 ? 1 : 0] * this.active[k / 3];
    return gain;
  }
}

export function triangleChart(index, p, include) {
  // Bin by projected horizontal coordinate. Return barycentric anchors
  // on the outermost triangle, even across overlapping charts.
  const bins = new Map();
  for (let j = 0; j < index.count; j += 3) {
    const a = index.getX(j),
      b = index.getX(j + 1),
      c = index.getX(j + 2);
    if (!include(a, b, c)) continue;
    const x = p.getX(a),
      y = p.getY(a);
    const u = p.getX(b) - x,
      v = p.getY(b) - y,
      r = p.getX(c) - x,
      s = p.getY(c) - y;
    const det = u * s - v * r;
    if (Math.abs(det) < 1e-7) continue;
    const f = { x, y, u, v, r, s, det, a, b, c };
    const end = Math.floor(Math.max(x, x + u, x + r));
    for (let i = Math.floor(Math.min(x, x + u, x + r)); i <= end; i++) {
      if (!bins.has(i)) bins.set(i, []);
      bins.get(i).push(f);
    }
  }
  return (x, y) => {
    let z = -Infinity,
      hit = null;
    for (const f of bins.get(Math.floor(x)) || []) {
      const i = ((x - f.x) * f.s - (y - f.y) * f.r) / f.det;
      const j = ((y - f.y) * f.u - (x - f.x) * f.v) / f.det;
      if (Math.min(i, j, 1 - i - j) < -1e-6) continue;
      const depth = p.getZ(f.a) * (1 - i - j) + p.getZ(f.b) * i + p.getZ(f.c) * j;
      if (depth > z) {
        hit = { a: f.a, b: f.b, c: f.c, i, j };
        z = depth;
      }
    }
    return hit;
  };
}

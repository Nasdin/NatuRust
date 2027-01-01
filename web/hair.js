// Fine swept strands anchored to the hairstyle in the CC0 mesh. Parameterize
// in two angles about an axis across the skull so paths can cross the crown.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  DoubleSide,
  Vector3,
} from "three";
import { triangleChart } from "./triangle-chart.js";

// Front hairline from centre part to temples in the angular chart. Columns
// give distance from the part, then pitch on each side in hundredths of rad.
const hairlinePoints = [
  [0, 64, 64],
  [7, 62, 62],
  [14, 61, 61],
  [22, 62, 61],
  [29, 62, 60],
  [38, 58, 57],
  [47, 56, 54],
  [56, 53, 50],
  [66, 46, 43],
  [76, 39, 36],
  [86, 29, 31],
  [96, 15, 20],
  [104, -8, 3],
];
// Reuse the same piecewise-linear curve for the scalp shader. The UV
// boundary runs straight across the forehead in the original atlas.
export const rootProfile = `
float nrHairline(float x, float h, float z, float atlas) {
  if(h<1520. || z<8.) return atlas;
  float u=100.*atan(abs(x),length(vec2(h-1540.,z)));
  float v=100.*atan(h-1540.,z);
  vec2 line=vec2(${hairlinePoints[0][1]}.,${hairlinePoints[0][2]}.);
  ${hairlinePoints
    .slice(1)
    .map(([edge, l, r], i) => {
      const [start, a, b] = hairlinePoints[i];
      return `line+=vec2(${l - a}.,${r - b}.)*clamp((u-${start}.)/${edge - start}.,0.,1.);`;
    })
    .join("\n")}
  float d=v-(x<0.?line.x:line.y)-.46*sin(.79*u+sign(x)*smoothstep(0.,5.,u));
  float t=u-.194*d;
  float strands=nrNoise(vec3(t*1.07,d*.121,sign(x)*11.));
  float flecks=nrNoise(vec3(t*3.26,d*.215,sign(x)*23.));
  float edge=d+1.87*strands+1.64*flecks+.41*sin(.45*u);
  float taper=1.-smoothstep(72.,95.,u);
  return mix(atlas,smoothstep(-4.1,4.3,edge),taper*smoothstep(1520.,1545.,h));
}
`;
function rootAt(u, side) {
  const i = hairlinePoints.findIndex((r) => r[0] >= u);
  const a = hairlinePoints[i - 1],
    b = hairlinePoints[i],
    k = side < 0 ? 1 : 2;
  return a[k] + ((b[k] - a[k]) * (u - a[0])) / (b[0] - a[0]);
}

function scalp({ index, attributes: { nrBind: p, position } }) {
  const polar = new Float32BufferAttribute(p.count * 3, 3);
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 1470) continue;
    const x = p.getX(i) - 3,
      y = p.getY(i) - 1540,
      z = p.getZ(i);
    const v = Math.atan2(y, z);
    polar.setXYZ(i, 100 * Math.atan2(x, Math.hypot(y, z)), 100 * v, Math.hypot(x, y, z));
  }
  const hit = triangleChart(
    index,
    polar,
    (a, b, c) =>
      polar.getZ(a) > 0 &&
      polar.getZ(b) > 0 &&
      polar.getZ(c) > 0 &&
      Math.abs(polar.getY(a) - polar.getY(b)) < 80 &&
      Math.abs(polar.getY(a) - polar.getY(c)) < 80,
  );
  const vertex = new Vector3();
  return (u, v, point) => {
    const f = hit(u, v);
    if (!f) return false;
    point
      .fromBufferAttribute(position, f.a)
      .multiplyScalar(1 - f.i - f.j)
      .addScaledVector(vertex.fromBufferAttribute(position, f.b), f.i)
      .addScaledVector(vertex.fromBufferAttribute(position, f.c), f.j);
    return true;
  };
}

export function hairline(geometry) {
  const sample = scalp(geometry);
  const vertices = [],
    indices = [],
    tint = [],
    normals = [];
  const point = new Vector3(),
    normal = new Vector3(),
    axis = new Vector3(),
    centre = new Vector3(0.003, 1.54, 0);
  let seed = 7150182;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const sign of [-1, 1])
    for (let i = 0; i < 1060; i++) {
      // Below the temple the part turns nearly vertical. Sweep these
      // strands towards the crown from the lock in front of each ear.
      const temple = i >= 940;
      const u = temple ? 102 + random() * 13 : ((i + 0.1 + random() * 0.8) * 103) / 940;
      const fly = i % 9 === 0 || (temple && i % 5 === 0),
        short = i % 3 === 1;
      const v = temple
        ? -(15 + random() * (sign < 0 ? 101 : 82))
        : rootAt(u, sign) -
          (fly ? 7.1 : short ? 3.9 : 1.61) * random() +
          Math.sin(0.79 * u + sign) * 0.57;
      const length = temple ? 44 + random() * 65 : short ? 10 + random() * 18 : 35 + random() * 142;
      const curl = (random() - 0.36) * (fly ? 14 : 4.2);
      const drift = temple
        ? 0.082
        : (0.14 + 0.08 * Math.sin(u * 0.31) + 0.085 * random()) * (1 - u / 111);
      const height = 0.33 + (fly ? 8.6 : 1.79) * random() ** 2;
      const width = (fly ? 0.081 : 0.096) + 0.099 * random();
      const tone = 0.0038 + 0.011 * random() ** 3;
      const alpha = fly ? 0.33 : 0.48 + random() * 0.24;
      const steps = Math.ceil(length / (temple ? 6 : 9)) + 3;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          lift = Math.sin(Math.PI * t),
          yy = v + length * t;
        const xx = sign * (u + drift * length * t + curl * lift + 0.57 * Math.sin(u + 8 * t));
        if (!sample(xx, yy, point)) break;
        normal.copy(point).sub(centre).normalize();
        axis.set(
          Math.cos(xx * 0.01),
          -Math.sin(xx * 0.01) * Math.sin(yy * 0.01),
          -Math.sin(xx * 0.01) * Math.cos(yy * 0.01),
        );
        point.addScaledVector(normal, 0.00008 + height * lift * 0.001);
        const n = vertices.length / 3;
        for (const s of [-1, 1]) {
          const w = s * 0.001 * width * (0.34 + 0.66 * Math.sin(Math.PI * t)) * (1 - 0.84 * t * t);
          vertices.push(point.x + axis.x * w, point.y + axis.y * w, point.z + axis.z * w);
          tint.push(
            tone * 1.13,
            tone * 0.81,
            tone * 0.75,
            alpha * (1 - 0.78 * t ** 6) * (0.45 + 0.55 * Math.min(1, t * 12)),
          );
          normals.push(normal.x, normal.y, normal.z);
        }
        if (k) indices.push(n - 2, n - 1, n, n, n - 1, n + 1);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new Float32BufferAttribute(tint, 4));
  g.setIndex(indices);
  const material = new MeshStandardMaterial({
    side: DoubleSide,
    vertexColors: true,
    roughness: 0.635,
    transparent: true,
    depthWrite: false,
  });
  material.forceSinglePass = true;
  const hair = new Mesh(g, material);
  hair.frustumCulled = false;
  return hair;
}

// A clothed display mesh, in millimetres. Horizontal cross-sections describe
// the outer layer of a short-sleeved training top in the thorax frame.
// Rows are [height, half-width, front, back].
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  ShaderMaterial,
  Vector3,
  DoubleSide,
} from "three";

const body = [
  [-204, 122, 66, -112],
  [-184, 117, 65, -110],
  [-154, 115, 62, -110],
  [-115, 121, 61, -113],
  [-77, 133, 65, -117],
  [-44, 140, 70, -122],
  [-8, 145, 71, -128],
  [35, 147, 72, -130],
  [70, 146, 69, -130],
  [98, 152, 66, -125],
  [117, 158, 58, -119],
  [131, 155, 50, -115],
  [142, 142, 42, -108],
  [154, 99, 32, -98],
  [167, 67, 20, -87],
  [178, 55, 16, -82],
  [197, 50, 15, -79],
  [207, 50, 15, -80],
];
const sleeve = [
  [12, 49, 12, -81],
  [21, 50, 13, -82],
  [52, 53, 17, -86],
  [85, 57, 21, -87],
  [110, 55, 20, -87],
  [128, 44, 14, -80],
  [139, 29, 1, -74],
  [144, 4, -35, -44],
];
const forearm = [
  [-244, 31, -14, -73],
  [-182, 36, -10, -77],
  [-132, 38, -12, -80],
  [-91, 35, -13, -86],
  [-47, 41, -2, -85],
  [16, 45, 7, -80],
  [44, 45, 12, -82],
];
const head = [
  [186, 42, 8, -76],
  [218, 44, 5, -79],
  [227, 46, 8, -82],
  [232, 47, 27, -87],
  [240, 47, 54, -97],
  [254, 53, 64, -105],
  [274, 61, 68, -112],
  [302, 69, 72, -117],
  [330, 72, 67, -119],
  [365, 73, 63, -113],
  [391, 65, 50, -102],
  [410, 48, 32, -83],
  [423, 24, 5, -56],
  [427, 1, -24, -26],
];

function profileAt(profile, y) {
  let j = 0;
  while (j < profile.length - 2 && profile[j + 1][0] < y) j++;
  const a = profile[Math.max(0, j - 1)],
    b = profile[j];
  const c = profile[j + 1],
    d = profile[Math.min(j + 2, profile.length - 1)];
  const span = c[0] - b[0],
    t = (y - b[0]) / span;
  return [1, 2, 3].map(
    (k) =>
      b[k] +
      (c[k] - b[k]) * t * t * (3 - 2 * t) +
      t *
        (1 - t) *
        span *
        (((1 - t) * (c[k] - a[k])) / (c[0] - a[0]) - (t * (d[k] - b[k])) / (d[0] - b[0])),
  );
}

// Each point value is a displacement from rest. The garment follows a
// normalized, distance-weighted blend, fading to zero at the boundary.
export function bind(x, y, z, rest) {
  const weights = [];
  const side = x < 0 ? 1 : 0;
  let nearest = Infinity;
  for (let j = 0; j < 19; j++) {
    const dx = x - 1000 * rest[side][j * 3];
    const dy = y - 1000 * rest[side][j * 3 + 1];
    const dz = z - 1000 * rest[side][j * 3 + 2];
    const distance = dx * dx + dy * dy + dz * dz;
    nearest = Math.min(nearest, distance);
    if (distance < 90 * 90) weights.push([j + side * 19, Math.exp(-distance / (2 * 29 * 29))]);
  }
  if (nearest >= 85 * 85) return [];
  const q = Math.min(1, (85 - Math.sqrt(nearest)) / 62);
  const blend = q * q * (3 - 2 * q);
  const sum = weights.reduce((s, [, w]) => s + w, 0);
  // Fade over the centre seam, where the two sets of samples meet.
  const opposite = Math.max(0, 1 - Math.abs(x) / 26) * 0.5;
  const result = [];
  for (const [j, w] of weights) {
    const weight = (blend * w) / sum;
    result.push([j, weight * (1 - opposite)]);
    if (opposite > 0) result.push([(j + 19) % 38, weight * opposite]);
  }
  return result;
}

// Both the lab mannequin and the fitted film garment use the same mapping.
// Values from the solver are in metres, mesh coordinates in millimetres.
export function deform(geometry, base, bindings, moved) {
  const position = geometry.attributes.position;
  const dest = position.array;
  for (const [k, influences] of bindings) {
    let x = 0,
      y = 0,
      z = 0;
    for (const [j, w] of influences) {
      const offset = moved[j >= 19 ? 1 : 0],
        p = 3 * (j % 19);
      x += offset[p] * w;
      y += offset[p + 1] * w;
      z += offset[p + 2] * w;
    }
    dest[k] = base[k] + 1000 * x;
    dest[k + 1] = base[k + 1] + 1000 * y;
    dest[k + 2] = base[k + 2] + 1000 * z;
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function surface(profile, columns, rows, position, rest) {
  const xyz = [],
    uv = [],
    faces = [],
    bindings = [];
  for (let j = 0; j <= rows; j++) {
    const y = profile[0][0] + ((profile.at(-1)[0] - profile[0][0]) * j) / rows;
    const [width, front, back] = profileAt(profile, y);
    for (let i = 0; i <= columns; i++) {
      const angle = (i / columns - 0.5) * Math.PI * 2;
      const point = position(angle, y, width, front, back);
      const k = xyz.length / 3;
      if (rest && point[2] > -55 && y < 165 && y > -154) {
        const weights = bind(...point, rest);
        if (weights.length) bindings.push([k * 3, weights]);
      }
      xyz.push(...point);
      uv.push(i / columns, j / rows);
      if (i < columns && j < rows) {
        const next = k + columns + 1;
        faces.push(k, k + 1, next, next, k + 1, next + 1);
      }
    }
  }
  // Close the cut ends, using separate vertices for crisp edge normals.
  for (const row of [0, rows]) {
    const start = xyz.length / 3;
    for (let i = 0; i < columns; i++) {
      const k = 3 * (row * (columns + 1) + i);
      xyz.push(xyz[k], xyz[k + 1], xyz[k + 2]);
      uv.push(i / columns, row / rows);
    }
    for (let i = 1; i < columns - 1; i++) {
      if (row) faces.push(start, start + i + 1, start + i);
      else faces.push(start, start + i, start + i + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return { geo, bindings };
}

const vertexShader = [
  "varying vec3 n; varying vec2 st; varying vec3 local;",
  "void main(){",
  "  n=normalMatrix*normal; st=uv; local=position;",
  "  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);",
  "}",
].join("\n");

const fragmentShader = [
  "varying vec3 n; varying vec2 st; varying vec3 local;",
  "uniform float wire; uniform float piece;",
  "float stripe(float x, float w){return 1.-smoothstep(w,w+fwidth(x)*1.1,abs(x));}",
  "void main(){",
  " vec3 N=normalize(n); if(!gl_FrontFacing) N=-N;",
  " vec3 key=normalize(vec3(-.42,.78,.64));",
  " float diffuse=pow(max(0.,dot(N,key)*.66+.34),1.2);",
  " float gloss=pow(max(0.,dot(N,normalize(key+vec3(.2,.0,1.)))),30.);",
  " float rim=pow(1.-abs(N.z),2.6);",
  " float back=pow(max(0.,dot(N,normalize(vec3(1.,.43,-.32)))),2.);",
  " float a=abs(st.x-.5); float b=st.y;",
  " float seam=0.; float band=0.;",
  " if(piece<.5){",
  "   float arc=.167+.025*cos((b-.4)*8.)-.067*smoothstep(.75,.94,b);",
  "   seam=stripe(a-arc,.0013)+stripe(a-arc-.006,.00045);",
  "   band=1.-smoothstep(.052,.055,b)+smoothstep(.935,.94,b);",
  "   seam+=stripe(b-.047,.0017)+stripe(b-.926,.0015);",
  " }else if(piece<1.5){band=1.-smoothstep(.117,.12,b);seam=stripe(b-.135,.004);}",
  " vec3 dark=vec3(.065,.155,.21); vec3 light=vec3(.49,.72,.79);",
  " if(piece>1.5){dark=vec3(.135,.172,.204); light=vec3(.58,.645,.705);}",
  " vec3 color=mix(dark,light,diffuse)+vec3(.16,.20,.23)*gloss;",
  " color*=1.-.46*band; color+=seam*vec3(.15,.22,.23);",
  " color+=vec3(.24,.50,.63)*back+rim*vec3(.30,.55,.62);",
  " vec2 cells=st*(piece<.5?vec2(64.,32.):vec2(24.,12.));",
  " vec2 lines=abs(fract(cells-.5)-.5)/max(fwidth(cells),vec2(.0001));",
  " float grid=1.-smoothstep(.15,1.,min(lines.x,lines.y));",
  " color=mix(color,color*.44+vec3(.012,.035,.055)+grid*vec3(.25,.52,.58),wire);",
  " gl_FragColor=vec4(color,1.);",
  "}",
].join("\n");

export class Mannequin {
  constructor(rest, full = false) {
    this.group = new Group();
    this.arms = [];
    const add = (result, kind) => {
      const material = new ShaderMaterial({
        uniforms: { wire: { value: 0 }, piece: { value: kind } },
        vertexShader,
        fragmentShader,
        side: DoubleSide,
      });
      const part = new Mesh(result.geo, material);
      this.group.add(part);
      return part;
    };
    // Calibrate the front surface to the selected fit's standing N3 radius.
    const reach = Math.hypot(rest[0][42] * 1000, rest[0][44] * 1000 + 28);
    const extra = Math.max(12, reach - 115);
    const middle = rest[0][43] * 1000;
    const profile = full ? [[-358, 173, 85, -138], [-282, 150, 70, -128], ...body] : body;
    const torso = surface(
      profile,
      112,
      92,
      (a, y, w, f, b) => {
        const sn = Math.sin(a),
          cs = Math.cos(a);
        const base = 1 / Math.hypot(sn / w, cs / ((f - b) * 0.5));
        const lobe = (x) => Math.exp(-0.5 * (((a - x) / 0.393) ** 2 + ((y - middle) / 53) ** 2));
        const shell = extra * (lobe(0.6) + lobe(-0.6));
        const radius = base + shell;
        return [radius * sn, y, (f + b) * 0.5 + radius * cs];
      },
      rest,
    );
    this.torso = add(torso, 0);
    this.bindings = torso.bindings;
    this.base = this.torso.geometry.attributes.position.array.slice();
    for (const sign of [-1, 1]) {
      add(
        surface(sleeve, 48, 35, (a, y, w, f, b) => {
          const ax = Math.sin(a) * w;
          return [
            sign * (178 - 0.22 * y) + ax,
            y + sign * ax * 0.18,
            (f + b + (f - b) * Math.cos(a)) * 0.5,
          ];
        }),
        1,
      );
      if (full) {
        const arm = add(
          surface([[-368, 27, 2, -54], ...forearm], 36, 32, (a, y, w, f, b) => [
            sign * (179 - 0.14 * y) + Math.sin(a) * w,
            y,
            (f + b + (f - b) * Math.cos(a)) * 0.5,
          ]),
          2,
        );
        const pivot = new Group();
        pivot.position.set(sign * 171, 22, -35);
        arm.position.copy(pivot.position).multiplyScalar(-1);
        pivot.add(arm);
        this.group.add(pivot);
        this.arms.push([pivot, sign]);
      }
    }
    if (full)
      add(
        surface(head, 64, 52, (a, y, w, f, b) => [
          w * Math.sin(a),
          y,
          (f + b + (f - b) * Math.cos(a)) * 0.5,
        ]),
        2,
      );
  }

  update(moved) {
    deform(this.torso.geometry, this.base, this.bindings, moved);
  }

  wire(enabled) {
    this.group.traverse((mesh) => {
      if (mesh.material) mesh.material.uniforms.wire.value = enabled ? 1 : 0;
    });
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((mesh) => {
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    });
  }
}

export function positionAt(engine, side, index) {
  const a = engine.rest[side],
    b = engine.moved[side],
    j = 3 * index;
  return new Vector3((a[j] + b[j]) * 1000, (a[j + 1] + b[j + 1]) * 1000, (a[j + 2] + b[j + 2]) * 1000);
}

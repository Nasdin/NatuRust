// Sample the dressed figure in its bind pose. Every cloth vertex remembers
// a triangle and three barycentric weights, so changes in fit, secondary
// motion and skeletal animation all act on the same surface.
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Vector3,
  SkinnedMesh,
  Uint16BufferAttribute,
} from "three";

const N = 75,
  columns = 148,
  rows = 32;
const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

function sections(mesh, trunk, rest) {
  const { position } = mesh.geometry.attributes,
    indices = mesh.geometry.index.array;
  const xyz = new Float32Array(position.count * 3);
  const bins = Array.from({ length: 48 }, () => []);
  const bin = (y) => Math.max(0, Math.min(47, Math.floor((y - 960) / 10)));
  // Disregard sleeves and the arms. The radial origin is inside the torso.
  for (let i = 0; i < position.count; ++i) {
    xyz[i * 3] = 1000 * rest[i * 3];
    xyz[i * 3 + 1] = 1000 * rest[i * 3 + 1];
    xyz[i * 3 + 2] = 1000 * rest[i * 3 + 2] + 8;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    const ya = xyz[3 * a + 1],
      yb = xyz[3 * b + 1],
      yc = xyz[3 * c + 1];
    const lo = Math.min(ya, yb, yc),
      hi = Math.max(ya, yb, yc);
    if (hi < 975 || lo > 1360 || Math.min(trunk[a], trunk[b], trunk[c]) < 0.975) continue;
    for (let j = bin(lo); j <= bin(hi); ++j) bins[j].push(i);
  }
  return function intersect(s, c, y, x = 0) {
    let far = 0,
      best;
    for (const index of bins[bin(y)]) {
      const a = indices[index] * 3,
        b = indices[index + 1] * 3,
        d = indices[index + 2] * 3;
      const ua = xyz[a] * c - xyz[a + 2] * s - x,
        ub = xyz[b] * c - xyz[b + 2] * s - x,
        ud = xyz[d] * c - xyz[d + 2] * s - x;
      if ((ua < 0 && ub < 0 && ud < 0) || (ua > 0 && ub > 0 && ud > 0)) continue;
      const va = xyz[a + 1] - y,
        vb = xyz[b + 1] - y,
        vd = xyz[d + 1] - y;
      const area = (ub - ua) * (vd - va) - (ud - ua) * (vb - va);
      if (Math.abs(area) < 1e-7) continue;
      const l = (ub * vd - ud * vb) / area,
        m = (ud * va - ua * vd) / area,
        n = 1 - l - m;
      if (Math.min(l, m, n) < -1e-5) continue;
      const r =
        s * (l * xyz[a] + m * xyz[b] + n * xyz[d]) +
        c * (l * xyz[a + 2] + m * xyz[b + 2] + n * xyz[d + 2]);
      if (r > far && r < 270) {
        far = r;
        best = [a, b, d, l, m, n];
      }
    }
    return best;
  };
}

function transferSkin(attributes, hit, ids, values) {
  const { skinIndex, skinWeight } = attributes;
  const weights = new Map();
  for (let j = 0; j < 3; j++) {
    const i = hit[j] / 3;
    for (let k = 0; k < 4; k++) {
      const joint = skinIndex.getComponent(i, k);
      weights.set(joint, (weights.get(joint) || 0) + hit[j + 3] * skinWeight.getComponent(i, k));
    }
  }
  const top = Array.from(weights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const sum = top.reduce((x, v) => x + v[1], 0);
  for (let i = 0; i < 4; i++) {
    ids.push(top[i]?.[0] || 0);
    values.push((top[i]?.[1] || 0) / sum);
  }
}

function weave(tint, grid, style) {
  const satin = style === "dress";
  const material = new MeshStandardMaterial({
    color: tint,
    side: DoubleSide,
    roughness: satin ? 0.39 : 0.69,
    metalness: satin ? 0.1 : 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.nrGrid = grid;
    shader.vertexShader =
      "varying vec2 nrUV;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nnrUV=uv;");
    shader.fragmentShader =
      "uniform float nrGrid; varying vec2 nrUV;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      float edge = 1.0-smoothstep(.009,.015,nrUV.y);
      float stitch=1.0-smoothstep(.001,.004,abs(nrUV.y-.02));
      outgoingLight*=1.+.25*edge-.20*stitch;
      if(nrGrid>.5){
        vec2 cells=nrUV*vec2(74.,32.);
        vec2 wire=abs(fract(cells-.5)-.5)/max(fwidth(cells),vec2(.00001));
        float line=1.-smoothstep(.12,.91,min(wire.x,wire.y));
        float middle=(1.-smoothstep(7.3,7.55,abs(nrUV.x*148.-37.)))*(1.-smoothstep(.025,.09,nrUV.y));
        vec3 dye=mix(vec3(.04,.83,.84),vec3(1.,.39,.08),middle);
        float diffuse=clamp(dot(normal,normalize(vec3(-.5,.55,1.))),0.,1.);
        outgoingLight=(vec3(.002,.030,.045)+dye*(.055+.12*diffuse+max(.62*line,edge)))*(.72+.35*diffuse);
      }
      #include <opaque_fragment>
      `,
      );
  };
  return material;
}

// A fabric normal spans several stitches. Sampling through the UV seam
// avoids the dark vertical line made by one-sided triangle normals.
function fabricNormals(geometry) {
  const { position, normal } = geometry.attributes;
  const across = new Vector3(),
    down = new Vector3(),
    edge = new Vector3();
  const stride = rows + 1;
  for (let col = 0; col <= columns; col++) {
    const left = ((col + columns - 2) % columns) * stride,
      right = ((col + 2) % columns) * stride;
    const at = col * stride;
    for (let row = 0; row <= rows; row++) {
      across
        .fromBufferAttribute(position, right + row)
        .sub(edge.fromBufferAttribute(position, left + row));
      down
        .fromBufferAttribute(position, at + Math.min(rows, row + 2))
        .sub(edge.fromBufferAttribute(position, at + Math.max(0, row - 2)));
      down.cross(across).normalize();
      normal.setXYZ(at + row, down.x, down.y, down.z);
    }
  }
  normal.needsUpdate = true;
}

export class Garment {
  constructor(body, trunk, style, tint, rest = body.geometry.attributes.position.array) {
    const intersect = sections(body, trunk, rest);
    const geom = new BufferGeometry();
    const xyz = [],
      uv = [],
      indices = [],
      ids = [],
      weights = [];
    this.bindings = [];
    this.grid = { value: 0 };
    this.style = style;
    const endpoints = [[], []];
    const pointAt = (hit, axis) =>
      hit.slice(0, 3).reduce((u, k, j) => u + hit[j + 3] * rest[k + axis] * 1000, 0);
    // The front uses equally spaced x coordinates. A radial projection
    // alone can double back on itself near the steep side of the bust.
    for (let col = 0; col <= columns; col++) {
      const front = col < N;
      const a = front ? (col / 74 - 0.5) * 1.86 : 0.93 + ((col - 74) / 74) * (2 * Math.PI - 1.86);

      const edge = Math.abs(a);
      const shoulder = style === "dress" ? 59 : style === "sports" ? 32 : 22;
      const rise = front ? (edge / 0.93) ** 2.25 : 1 - smooth((Math.acos(Math.cos(a)) - 0.93) / 0.53);
      const high =
        (style === "top" ? 1295 : 1249) +
        rise * shoulder -
        (front ? 0 : (1 - rise) * (style === "top" ? 47 : 33));
      const polar = Math.acos(Math.cos(a));
      const underarm = smooth((polar - 0.97) / 0.4) * (1 - smooth((polar - 1.84) / 0.5));
      const top = high + (1198 - high) * underarm;
      const bottom = style === "sports" ? 1138 : 995;
      let previous;
      for (let row = 0; row <= rows; row++) {
        const v = row / rows,
          y = top + (bottom - top) * v;
        const x = front ? 94 * (col / 37 - 1) : 0;
        const arc = (col - 74) / 74;
        const angle = front
          ? 0
          : endpoints[1][row] + arc * (2 * Math.PI + endpoints[0][row] - endpoints[1][row]);
        let s = Math.sin(angle),
          c = Math.cos(angle);
        let hit = col === columns ? this.bindings[row].hit : intersect(s, c, y, x);
        if (!hit) {
          for (let j = 1; !hit && j <= 158; j++) hit = intersect(s, c, y - j, x);
        }
        hit ??= previous;
        if (!hit) throw new Error("Could not fit the garment to the model.");
        if (front) {
          const normal = Math.atan2(x, pointAt(hit, 2) + 8);
          s = Math.sin(normal);
          c = Math.cos(normal);
          if (col === 0 || col === 74) endpoints[col === 0 ? 0 : 1][row] = normal;
        }
        previous = hit;
        const k = xyz.length / 3;
        xyz.push(0, 0, 0);
        uv.push(col / columns, v);
        transferSkin(body.geometry.attributes, hit, ids, weights);
        this.bindings.push({ hit, s, c, col, v });
        if (row && col) {
          const prev = k - rows - 1;
          indices.push(prev - 1, prev, k - 1, prev, k, k - 1);
        }
      }
    }
    geom.setAttribute("position", new Float32BufferAttribute(xyz, 3));
    geom.setAttribute("normal", new Float32BufferAttribute(new Float32Array(xyz.length), 3));
    geom.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geom.setAttribute("skinIndex", new Uint16BufferAttribute(ids, 4));
    geom.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geom.setIndex(indices);
    this.mesh = new SkinnedMesh(geom, weave(tint, this.grid, style));
    this.mesh.frustumCulled = false;
    this.body = body;
    this.mesh.bind(body.skeleton, body.bindMatrix);
    body.add(this.mesh);
  }

  update(tint, gaps) {
    this.mesh.material.color.copy(tint);
    const { geometry } = this.mesh;
    const out = geometry.attributes.position;
    const base = this.body.geometry.attributes.position.array;
    for (let k = 0; k < this.bindings.length; ++k) {
      const { s, c, hit, col, v } = this.bindings[k];
      const [a, b, d, l, m, n] = hit;
      const offset = k * 3;
      for (let i = 0; i < 3; i++)
        out.array[offset + i] = base[a + i] * l + base[b + i] * m + base[d + i] * n;
      // The 75 front samples measure separation in local Z at the trim.
      // The free fold gradually fades into the fitted waist seam.
      const gap = col < N && gaps ? gaps[col] : 2;
      const loose = this.style === "dress" ? 1 : 0.18;
      const ripple = (0.5 + 0.5 * Math.sin(38 * v + 4 * c + 1.3 * s)) * Math.sin(Math.PI * v);
      const depth = 3.8 + loose * 7 * ripple;
      const drape = smooth(1 - v / 0.72);
      const front = col < N ? smooth((37 - Math.abs(col - 37)) / 4) : 0;
      out.array[offset] += (s * depth * (1 - front * drape)) / 1000;
      out.array[offset + 2] += (c * depth * (1 - front * drape) + gap * front * drape) / 1000;
    }
    out.needsUpdate = true;
    fabricNormals(geometry);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

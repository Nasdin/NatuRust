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
import { Straps } from "./straps.js";
import { Cowl, sample } from "./satin.js";
import { cut, arc } from "./pattern.js";

const N = 75;
export const columns = 148,
  rows = 32;
export function angleAt(col) {
  return col < N ? (arc * (col - 37)) / 37 : arc + ((2 * Math.PI - 2 * arc) * (col - 74)) / 74;
}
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
  return function intersect(s, c, y) {
    let far = 0,
      best;
    for (const index of bins[bin(y)]) {
      const a = indices[index] * 3,
        b = indices[index + 1] * 3,
        d = indices[index + 2] * 3;
      const ua = xyz[a] * c - xyz[a + 2] * s,
        ub = xyz[b] * c - xyz[b + 2] * s,
        ud = xyz[d] * c - xyz[d + 2] * s;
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

function transferSkin(attributes, hit, ids, values, arm) {
  const { skinIndex, skinWeight } = attributes;
  const weights = new Map();
  for (let j = 0; j < 3; j++) {
    const i = hit[j] / 3;
    for (let k = 0; k < 4; k++) {
      const joint = skinIndex.getComponent(i, k);
      if (arm[joint]) continue;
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

export function weave(tint, grid, style) {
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
      float stitch=1.0-smoothstep(.001,.005,abs(nrUV.y-.02));
      outgoingLight*=1.+.25*edge-.20*stitch;
      #ifdef NR_SATIN
        // Reconstruct the local thread directions from the posed cloth.
        // The long, narrow lobe follows the weave when a fold turns.
        vec3 view=normalize(vViewPosition);
        vec3 ex=dFdx(-vViewPosition), ey=dFdy(-vViewPosition);
        vec2 tx=dFdx(nrUV),ty=dFdy(nrUV);
        vec3 strand=ex*ty.y-ey*tx.y;
        vec3 tangent=normalize(strand+vec3(1.e-10));
        vec3 bitangent=normalize(cross(normal,tangent)+vec3(1.e-10));
        tangent=normalize(cross(bitangent,normal));
        // Soft lightbox across the room and a narrow strip behind camera.
        vec3 refl=reflect(-view,normal);
        float window=refl.y+.29*refl.x;
        float soft=exp(-53.*pow(abs(window-.32),2.));
        float strip=exp(-210.*pow(abs(refl.x-.38*refl.y+.56),2.));
        float rim=pow(1.-clamp(abs(dot(normal,view)),0.,1.),3.);
        vec3 sheen=mix(vec3(.41,.6,.88),vec3(1.,.956,.92),smoothstep(-.6,.96,refl.y));
        float warp=0.;
        #if NUM_DIR_LIGHTS > 0
          vec3 toKey=directionalLights[0].direction;
          vec3 halfDir=normalize(view+toKey);
          vec2 axis=vec2(dot(halfDir,tangent),dot(halfDir,bitangent));
          float nh=clamp(dot(normal,halfDir),0.,1.);
          warp=exp(-dot(axis*axis,vec2(11.,102.))/max(.04,nh*nh))*smoothstep(-.24,.45,dot(toKey,normal));
        #endif
        float light=.4+.6*smoothstep(-.95,.56,normal.y+.56*normal.z);
        float ceiling=exp(-82.*pow(abs(refl.y+.24*refl.x+.58),2.));
        float studio=exp(-105.*pow(abs(refl.y-.16*refl.x+.92),2.));
        vec3 detail=normalize(cross(ex,ey)+vec3(1.e-10));
        float cavity=clamp((dot(detail,normal)-.73)*3.8,.27,1.);
        float curl=1.-smoothstep(.0,.056,abs(nrUV.y-.059));
        // The skirt receives the same lightboxes at a shallower angle.
        // Keep the weave colour under bright overhead reflections.
        float skirt=smoothstep(.81,1.1,nrUV.y);
        float high=mix(1.,.48,skirt);
        outgoingLight*=.43+.09*normal.y;
        outgoingLight+=high*sheen*(1.01*soft+.51*strip+.87*rim+.57*edge+1.2*warp+.38*ceiling+.21*studio)*light;
        outgoingLight*=(1.-.55*curl)*(.76+.24*cavity);
        outgoingLight/=1.+.31*max(outgoingLight-.57,0.);
        if(!gl_FrontFacing) outgoingLight*=.16;
      #else
        float hem=1.-smoothstep(.033,.044,1.-nrUV.y);
        float seam=smoothstep(.047,.06,1.-nrUV.y)*(1.-smoothstep(.06,.072,1.-nrUV.y));
        outgoingLight*=1.-.27*hem-.16*seam;
        outgoingLight+=vec3(.092,.08,.069)*(edge+.48*seam);
      #endif
      if(nrGrid>.5){
        vec2 cells=nrUV*vec2(74.,32.);
        vec2 wire=abs(fract(cells-.5)-.5)/max(fwidth(cells),vec2(.00001));
        float line=1.-smoothstep(.12,.91,min(wire.x,wire.y));
        float middle=(1.-smoothstep(7.3,7.55,abs(nrUV.x*148.-37.)))*(1.-smoothstep(.025,.09,nrUV.y));
        vec3 dye=mix(vec3(.04,.83,.84),vec3(1.,.39,.08),middle);
        float diffuse=clamp(dot(normal,normalize(vec3(-.5,.55,1.))),0.,1.);
        outgoingLight=(vec3(.002,.030,.045)+dye*(.055+.12*diffuse+max(.62*line,edge)))*(.72+.35*diffuse);
        if(nrGrid>1.5){
          // Leave openings in the cloth grid for the displacement map.
          vec2 squares=nrUV*vec2(37.,16.);
          vec2 bands=abs(fract(squares-.5)-.5)/max(fwidth(squares),vec2(.00001));
          if(min(bands.x,bands.y)>.36 && edge<.48)discard;
          outgoingLight=mix(vec3(.085,.152,.205),vec3(.46,.89,.91),edge);
        }
      }
      #include <opaque_fragment>
      `,
      );
  };
  if (satin) material.defines = { ...material.defines, NR_SATIN: 1 };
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
        .fromBufferAttribute(position, at + Math.min(rows, row + 1))
        .sub(edge.fromBufferAttribute(position, at + Math.max(0, row - 1)));
      down.cross(across).normalize();
      normal.setXYZ(at + row, down.x, down.y, down.z);
    }
  }
  normal.needsUpdate = true;
}

export class Garment {
  constructor(body, trunk, style, tint, rest = body.geometry.attributes.position.array) {
    const intersect = sections(body, trunk, rest);
    const arm = body.skeleton.bones.map((b) => /Arm|Hand/.test(b.name));
    const satin = style === "dress";
    const geom = new BufferGeometry();
    const xyz = [],
      uv = [],
      indices = [],
      ids = [],
      weights = [];
    this.bindings = [];
    this.grid = { value: 0 };
    this.style = style;
    for (let col = 0; col <= columns; col++) {
      // The front is sampled twice as densely as the back. Both meet
      // along the side seams and the final column duplicates the first.
      const angle = angleAt(col);
      const { top, bottom } = cut(style, angle);
      const s = Math.sin(angle),
        c = Math.cos(angle);
      let previous;
      for (let row = 0; row <= rows; row++) {
        const v = row / rows;
        const y = top + (bottom - top) * v;
        let hit = col === columns ? this.bindings[row].hit : intersect(s, c, y);
        if (!hit) {
          for (let j = 1; !hit && j <= 158; j++) hit = intersect(s, c, y - j);
        }
        hit ??= previous;
        if (!hit) throw new Error("Could not fit the garment to the model.");
        previous = hit;
        const k = xyz.length / 3;
        xyz.push(0, 0, 0);
        uv.push(col / columns, v);
        transferSkin(body.geometry.attributes, hit, ids, weights, arm);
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
    const { nrLining, nrBind } = body.geometry.attributes;
    for (let index = 0; index < nrBind.count; index++) {
      const h = nrBind.getY(index);
      if (h < 820 || h > 1430) continue;
      const theta = Math.atan2(nrBind.getX(index), nrBind.getZ(index) + 8);
      if (satin) {
        nrLining.setXY(index, 0, 0);
        continue;
      }
      const { top, bottom } = cut(style, theta);
      nrLining.setXY(index, top, bottom);
    }
    nrLining.needsUpdate = true;
    if (satin) this.cowl = new Cowl(this.bindings, rest, trunk, rows);
    this.mesh.bind(body.skeleton, body.bindMatrix);
    body.add(this.mesh);
    this.straps = new Straps(body, this.mesh, style, tint, rows);
  }

  update(tint, gaps, panel, slack, chest, contact) {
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
      const gap = !this.cowl && col < N && gaps ? gaps[col] : 2;
      const loose = this.style === "dress" ? 1 : 0.18;
      const ripple = (0.5 + 0.5 * Math.sin(38 * v + 4 * c + 1.3 * s)) * Math.sin(Math.PI * v);
      const depth = 3.8 + loose * 7 * ripple;
      const drape = smooth(1 - v / 0.72);
      const front = !this.cowl && col < N ? smooth((37 - Math.abs(col - 37)) / 4) : 0;
      out.array[offset] += (s * depth * (1 - front * drape)) / 1000;
      out.array[offset + 2] += (c * depth * (1 - front * drape) + gap * front * drape) / 1000;
      // The fitted cuts share the elastic panel. Allow tangential slip
      // between the trim and the fixed lower band, preserving the seam
      // and holding the outward offset above the underlying surface.
      if (front && panel && slack > 0 && v > 0 && v < 1) {
        const x = (col * 14) / (N - 1),
          y = v * 6;
        const i = Math.min(13, Math.floor(x)),
          j = Math.min(5, Math.floor(y));
        const ease = front * slack * Math.sin(Math.PI * v);
        const dx = sample(panel, i, j, x - i, y - j, 0);
        const dy = sample(panel, i, j, x - i, y - j, 1);
        const dz = sample(panel, i, j, x - i, y - j, 2);
        const slide = Math.max(-3, Math.min(3, 0.31 * dx));
        const outward = Math.min(11, Math.max(0, dz * 0.49));
        out.array[offset] += ease * (slide * c + outward * s) * 0.001;
        out.array[offset + 1] += ease * Math.max(-3, Math.min(3, 0.35 * dy)) * 0.001;
        out.array[offset + 2] += ease * (outward * c - slide * s) * 0.001;
      }
    }
    this.cowl?.project(out.array, base, panel, gaps, slack);
    if (contact) {
      for (let i = 0; i < N * (rows + 1); i++) contact.constrain(geometry.attributes, i, 3.5);
    }
    out.needsUpdate = true;
    fabricNormals(geometry);
    this.straps.update(tint, chest);
  }

  dispose() {
    this.straps.dispose();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

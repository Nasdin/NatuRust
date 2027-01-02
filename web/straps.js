import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { garmentNormals } from "./normals.js";

// A tensioned ribbon wraps the posed shoulder. Its centreline is a convex
// section around the collarbone in the thorax frame. The end stitches
// land on the *deformed* garment, including when the trim swings forward.
const length = 36,
  width = 4;
const widths = { sports: 33, top: 44, dress: 8, bra: 11, bikini: 6, blouse: 17 };
const origin = new Vector3(0, 1193, 35);
// The rear stitching sits further inboard than the top of the strap.
// Use a family of cross-sections, so the band also clears the shoulder
// blade on its way down the back. Values are thorax-frame millimetres.
const pitch = 8,
  sections = 26;
const directions = Array.from({ length: 29 }, (_, i) => {
  const a = (Math.PI * (i - 4)) / 20;
  return [Math.sin(a), Math.cos(a)];
});
const sin = Float64Array.from(directions, (d) => d[0]);
const cos = Float64Array.from(directions, (d) => d[1]);
const angle = (p) => Math.atan2(p.y - 1300, p.z);
const smooth = (t) => t * t * (3 - 2 * t);

function section(body, x) {
  const { nrBind } = body.geometry.attributes;
  const candidates = [];
  for (let i = 0; i < nrBind.count; i++) {
    const y = nrBind.getY(i);
    if (y > 1228 && y < 1412 && nrBind.getX(i) * Math.sign(x) > 29 && nrBind.getW(i) > 0.28)
      candidates.push(i);
  }
  // Some collar triangles span five sections. Sampling only their corners
  // leaves holes in the wrap as the dancer pulls the elbows back. Include
  // points along long edges, evaluated on the posed shoulder each frame.
  const selected = new Set(candidates);
  const { index } = body.geometry;
  const edges = [];
  for (let k = 0; k < index.count; k += 3) {
    for (let j = 0; j < 3; j++) {
      const a = index.getX(k + j),
        b = index.getX(k + ((j + 1) % 3));
      if (a >= b || !selected.has(a) || !selected.has(b)) continue;
      const steps = Math.ceil(Math.abs(nrBind.getX(a) - nrBind.getX(b)) / (2 * pitch));
      if (steps > 1) edges.push([a, b, steps]);
    }
  }
  return { candidates: Uint32Array.from(candidates), edges };
}

// A contact in the lower chest should not hold the whole ribbon above
// the collar. Keep full clearance in front and behind, and let the ribbon
// sit closer over the top where its support normal is mostly vertical.
function wrap(ribbon, body, local) {
  const { limits, candidates, x } = ribbon;
  const size = sin.length;
  limits.fill(0);
  function include(p) {
    if (p.y < 1235 || p.x * x < 0) return;
    const cx = Math.abs(p.x) / pitch;
    const lo = Math.max(0, Math.ceil(cx - 2.5));
    const hi = Math.min(sections - 1, Math.floor(cx + 2.5));
    const dy = p.y - 1300,
      z = p.z;
    const seat = 1.61 + 0.88 * Math.max(0, -4 - dy);
    for (let bin = lo; bin <= hi; bin++) {
      const d = (cx - bin) * pitch;
      const clearance = 3.66 - 0.041 * d * d;
      const offset = bin * size;
      for (let k = 0; k < size; k++) {
        const q = sin[k] * dy + cos[k] * z + clearance - Math.max(0, sin[k]) * seat;
        if (q > limits[offset + k]) limits[offset + k] = q;
      }
    }
  }
  for (const j of candidates) include(local(body, j));
  const start = new Vector3(),
    sample = new Vector3();
  for (const [a, b, steps] of ribbon.edges) {
    start.copy(local(body, a));
    const end = local(body, b);
    for (let j = 1; j < steps; j++) include(sample.lerpVectors(start, end, j / steps));
  }
}

function radiusAt(limits, x, s, c) {
  const at = Math.min(sections - 1, Math.abs(x) / pitch),
    i = Math.min(sections - 2, Math.floor(at));
  const base = i * directions.length,
    t = at - i;
  let radius = 180;
  for (let k = 0; k < directions.length; k++) {
    const dot = s * sin[k] + c * cos[k];
    if (dot <= 0.03) continue;
    const r = limits[base + k] * (1 - t) + limits[base + k + directions.length] * t;
    radius = Math.min(radius, r / dot);
  }
  return radius;
}

export class Straps {
  constructor(body, mesh, style, tint, rows) {
    const positions = [],
      index = [],
      joints = [],
      weights = [],
      uv = [];
    const spine = body.skeleton.bones.findIndex((b) => b.name === "Spine01");
    const geometry = new BufferGeometry();
    this.ribbons = [];
    this.stride = rows + 1;
    this.body = body;
    for (const sign of [-1, 1]) {
      const u = style === "top" ? 28 : style === "bikini" ? 21 : style === "sports" ? 22 : 23;
      const front = (37 + sign * u) * (rows + 1),
        back = (111 - sign * 15) * (rows + 1);
      const x = sign * (style === "bikini" ? 79 : style === "dress" ? 125 : 107);
      const base = positions.length / 3;
      this.ribbons.push({
        front,
        back,
        base,
        x,
        ...section(body, x),
        limits: new Float32Array(directions.length * sections),
      });
      for (let i = 0; i <= length; i++) {
        for (let j = 0; j <= width; j++) {
          const i0 = positions.length / 3;
          // Points have already been solved relative to the chest bone.
          joints.push(spine, 0, 0, 0);
          weights.push(1, 0, 0, 0);
          positions.push(0, 0, 0);
          uv.push(j / width, i / length);
          if (i && j) {
            const n = i0 - width - 1;
            index.push(n - 1, n, i0 - 1, n, i0, i0 - 1);
          }
        }
      }
    }
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.width = widths[style];
    this.structured = style === "blouse";
    this.parent = mesh;
    this.material = new MeshStandardMaterial({
      color: tint,
      side: DoubleSide,
      roughness: style === "dress" ? 0.3 : 0.57,
    });
    // A folded binding catches the light at each edge. Filter the
    // stitching in screen space so it fades smoothly in a full shot.
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.nrBandWidth = { value: this.width };
      shader.vertexShader =
        "varying vec2 nrBandUV;\n" +
        shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nnrBandUV=uv;");
      shader.fragmentShader =
        "uniform float nrBandWidth; varying vec2 nrBandUV;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        float edgeMM = nrBandWidth*min(nrBandUV.x,1.-nrBandUV.x);
        float pixel=max(.2,fwidth(edgeMM)*.55);
        float piping=min(nrBandWidth*.19,3.2);
        float edge=1.-smoothstep(.1,.93+pixel,edgeMM);
        float along=nrBandUV.y*112.;
        float thread=sin(6.2831853*along)*(1.-smoothstep(.16,.5,fwidth(along)));
        float seam=1.-smoothstep(.13,.39+pixel,abs(edgeMM-piping));
        float widthRatio=clamp(.74/pixel,0.,1.);
        float binding=1.-smoothstep(piping-.33-pixel,piping+.24+pixel,edgeMM);
        outgoingLight*=1.-.155*binding+(.28*edge+(.119*thread-.234)*seam)*widthRatio;
        #include <opaque_fragment>`,
        );
    };
    this.wire = this.material.clone();
    this.wire.color.set(0x42e3df);
    this.wire.wireframe = true;
    this.mesh = new SkinnedMesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.bind(body.skeleton, body.bindMatrix);
    mesh.add(this.mesh);
  }
  surface(net) {
    this.mesh.material = net ? this.wire : this.material;
  }
  update(tint, chest, pane) {
    this.material.color.copy(tint);
    const geo = this.mesh.geometry,
      pos = geo.attributes.position;
    const inverse = chest.clone().invert(),
      point = new Vector3();
    const local = (mesh, i) => {
      point.fromBufferAttribute(mesh.geometry.attributes.position, i);
      mesh.applyBoneTransform(i, point);
      return point.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse).add(origin);
    };
    // Follow equal arc lengths along the moving neckline, including both
    // corners of a wide strap. A straight horizontal line would float at
    // the outer edge and cut into the back when the arm rises.
    const edge = (anchor, distance, stride) => {
      const position = local(this.parent, anchor).clone();
      const step = Math.sign(distance) * stride;
      const period = this.parent.geometry.attributes.position.count - this.stride;
      let remaining = Math.abs(distance);
      for (let j = 1; j <= 10 && remaining > 0; j++) {
        const next = local(this.parent, (anchor + j * step + period) % period);
        const span = next.distanceTo(position);
        if (span >= remaining) return position.lerp(next, remaining / span);
        position.copy(next);
        remaining -= span;
      }
      return position;
    };
    for (const ribbon of this.ribbons) {
      const { front, back, base, x, limits } = ribbon;
      wrap(ribbon, this.body, local);
      for (let j = 0; j <= width; j++) {
        const u = j / width - 0.5;
        const a = edge(front, u * this.width, this.stride);
        const b = edge(back, u * this.width, -this.stride);
        const start = angle(a),
          end = angle(b) + (angle(b) < 0 ? Math.PI * 2 : 0);
        for (let i = 0; i <= length; i++) {
          const t = i / length,
            e = t <= 0.5 ? a : b;
          const near = Math.min(t, 1 - t);
          const theta = start + (end - start) * t,
            s = Math.sin(theta),
            c = Math.cos(theta);
          const blend = smooth(Math.min(1, near * 12));
          const lateral = smooth(Math.min(1, near * 2.55));
          const across = e.x + (x + this.width * u - e.x) * lateral;
          const r = radiusAt(limits, across, s, c);
          const seat = Math.hypot(e.z, e.y - 1300);
          let radius = r * blend + seat * (1 - blend);
          // A raised binding sits well above the skin. Stretch to the
          // first tangent on the shoulder instead of diving straight
          // from the lip to the collarbone over the first few stitches.
          if (this.structured && near > 0 && near < 0.33) {
            const from = t <= 0.5 ? start : end,
              sign = t <= 0.5 ? 1 : -1;
            for (let l = 1; l <= 10; l++) {
              const span = (end - start) * (near + l / 36);
              if (span >= 1.6) break;
              const stop = from + sign * span;
              const reach = radiusAt(limits, across, Math.sin(stop), Math.cos(stop));
              const part = (end - start) * near;
              const chord =
                (seat * reach * Math.sin(span)) /
                (reach * Math.sin(span - part) + seat * Math.sin(part));
              radius = Math.max(radius, chord);
            }
          }
          const inset = 2.5 * (1 - Math.min(1, near * length));
          const bevel = (1 - 4 * u * u) * 0.57 * blend;
          pos.setXYZ(
            base + i * (width + 1) + j,
            across * 0.001,
            (1300 + (radius + bevel) * s - inset) * 0.001,
            (radius + bevel) * c * 0.001,
          );
        }
      }
    }
    pane?.constrain(geo.attributes, 0.45);
    garmentNormals(geo);
    pos.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.wire.dispose();
  }
}

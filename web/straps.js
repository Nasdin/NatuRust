import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";

// A tensioned ribbon wraps the posed shoulder. Its centreline is a convex
// section around the collarbone in the thorax frame. The end stitches
// land on the *deformed* garment, including when the trim swings forward.
const length = 36,
  width = 4;
const widths = { sports: 33, top: 44, dress: 8, bra: 11, bikini: 6 };
const origin = new Vector3(0, 1193, 35);
const directions = Array.from({ length: 21 }, (_, i) => {
  const a = (Math.PI * i) / 20;
  return [Math.sin(a), Math.cos(a)];
});
const angle = (p) => Math.atan2(p.y - 1300, p.z);
const smooth = (t) => t * t * (3 - 2 * t);

function section(body, x) {
  const { nrBind } = body.geometry.attributes;
  const candidates = [];
  for (let i = 0; i < nrBind.count; i++) {
    const y = nrBind.getY(i);
    if (y > 1245 && y < 1412 && Math.abs(nrBind.getX(i) - x) < 58 && nrBind.getW(i) > 0.28)
      candidates.push(i);
  }
  return Uint32Array.from(candidates);
}

function wrap(ribbon, body, local) {
  const { limits, candidates, x } = ribbon;
  limits.fill(0);
  for (const j of candidates) {
    const p = local(body, j);
    const lateral = p.x - x;
    if (Math.abs(lateral) > 22 || p.y < 1276) continue;
    // A continuous penalty avoids popping as vertices cross the section.
    const clearance = 4.8 - 0.083 * lateral * lateral;
    for (let k = 0; k < directions.length; k++) {
      const [s, c] = directions[k];
      limits[k] = Math.max(limits[k], s * (p.y - 1300) + c * p.z + clearance);
    }
  }
}

function radiusAt(limits, s, c) {
  let radius = 180;
  for (let i = 0; i < directions.length; i++) {
    const [sy, cz] = directions[i];
    const dot = s * sy + c * cz;
    if (dot > 0.03) radius = Math.min(radius, limits[i] / dot);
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
    this.body = body;
    for (const sign of [-1, 1]) {
      const u = style === "bikini" ? 21 : style === "sports" ? 22 : 23;
      const front = (37 + sign * u) * (rows + 1),
        back = (111 - sign * 15) * (rows + 1);
      const x = sign * (style === "bikini" ? 79 : style === "dress" ? 125 : 107);
      const base = positions.length / 3;
      this.ribbons.push({
        front,
        back,
        base,
        x,
        candidates: section(body, x),
        limits: new Float32Array(directions.length),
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
    this.parent = mesh;
    this.material = new MeshStandardMaterial({
      color: tint,
      side: DoubleSide,
      roughness: style === "dress" ? 0.3 : 0.57,
    });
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
  update(tint, chest) {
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
    for (const ribbon of this.ribbons) {
      const { front, back, base, x, limits } = ribbon;
      wrap(ribbon, this.body, local);
      const a = local(this.parent, front).clone(),
        b = local(this.parent, back).clone();
      const start = angle(a),
        end = angle(b) + (angle(b) < 0 ? Math.PI * 2 : 0);
      for (let i = 0; i <= length; i++) {
        const t = i / length,
          e = t <= 0.5 ? a : b;
        const near = Math.min(t, 1 - t);
        const theta = start + (end - start) * t,
          s = Math.sin(theta),
          c = Math.cos(theta);
        const r = radiusAt(limits, s, c);
        const blend = smooth(Math.min(1, near * 8));
        const radius = r * blend + Math.hypot(e.z, e.y - 1300) * (1 - blend);
        const lateral = smooth(Math.min(1, near * 2.55));
        const center = e.x + (x - e.x) * lateral;
        for (let j = 0; j <= width; j++) {
          const u = j / width - 0.5;
          const inset = 2.5 * (1 - Math.min(1, near * length));
          const bevel = (1 - 4 * u * u) * 1.12 * blend;
          pos.setXYZ(
            base + i * (width + 1) + j,
            (center + this.width * u) * 0.001,
            (1300 + (radius + bevel) * s - inset - 0.28 * Math.sign(x) * u * this.width * blend) * 0.001,
            (radius + bevel) * c * 0.001,
          );
        }
      }
    }
    geo.computeVertexNormals();
    pos.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.wire.dispose();
  }
}

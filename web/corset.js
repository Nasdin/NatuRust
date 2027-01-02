// A fitted outer shell over the blouse lining. Stays, binding, eyelets
// and laces sit on the *posed* shell. They are physical trim geometry,
// not extra masses in the cloth graph or another support preset.
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { garmentNormals } from "./normals.js";
import { join, stays } from "./blouse.js";

const tau = 2 * Math.PI;
const centre = new Vector3(0, 1193, 35);
const sideCount = 6;
const piping = new Color(0x4f4650),
  gold = new Color(0xdaac6c),
  cord = new Color(0xd4bc9c),
  cotton = new Color(0xe7e0ce);
const ring = Array.from({ length: sideCount }, (_, k) => [
  Math.cos((k * tau) / sideCount),
  Math.sin((k * tau) / sideCount),
]);

// Batch the small sweeps. Allocate topology once, then transport each
// ring along the current fitted curve. All paths are in thorax mm.
class Trim {
  constructor(body, parent) {
    const spine = body.skeleton.bones.findIndex((b) => b.name === "Spine01");
    const geometry = new BufferGeometry();
    this.paths = [];
    this.points = [];
    this.mesh = new SkinnedMesh(
      geometry,
      new MeshStandardMaterial({
        vertexColors: true,
        side: DoubleSide,
        roughness: 0.47,
        metalness: 0.15,
      }),
    );
    this.mesh.name = "Piping and lacing";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.bind(body.skeleton, body.bindMatrix);
    parent.add(this.mesh);
    this.spine = spine;
  }
  path(count, radius, color, place) {
    this.paths.push({ count, radius, color, place });
  }
  build() {
    const ids = [],
      weights = [],
      index = [],
      colors = [];
    for (const { count, color } of this.paths) {
      for (let j = 0; j < count; j++) {
        this.points.push(new Vector3());
        for (let k = 0; k < sideCount; k++) {
          const p = ids.length / 4,
            q = k === sideCount - 1 ? p + 1 - sideCount : p + 1;
          ids.push(this.spine, 0, 0, 0);
          weights.push(1, 0, 0, 0);
          colors.push(color.r, color.g, color.b);
          if (j) index.push(p - sideCount, q - sideCount, p, p, q - sideCount, q);
        }
      }
    }
    const geo = this.mesh.geometry;
    geo.setAttribute("position", new Float32BufferAttribute(colors.length, 3));
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geo.setAttribute("skinIndex", new Uint16BufferAttribute(ids, 4));
    geo.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geo.setIndex(index);
  }
  update(pane) {
    const { geometry } = this.mesh;
    const out = geometry.attributes.position;
    const tangent = new Vector3(),
      across = new Vector3(),
      normal = new Vector3();
    let start = 0,
      vertex = 0;
    for (const { count, radius, place } of this.paths) {
      for (let j = 0; j < count; j++) place(this.points[start + j], j / (count - 1));
      for (let j = 0; j < count; j++) {
        const p = this.points[start + j];
        tangent
          .subVectors(
            this.points[start + Math.min(j + 1, count - 1)],
            this.points[start + Math.max(0, j - 1)],
          )
          .normalize();
        if (!j) {
          if (Math.abs(tangent.y) < 0.86) across.set(0, 1, 0);
          else across.set(0, 0, 1);
        }
        normal.crossVectors(tangent, across).normalize();
        across.crossVectors(normal, tangent).normalize();
        for (const [c, s] of ring) {
          out.setXYZ(
            vertex++,
            (p.x + radius * (across.x * c + normal.x * s)) * 0.001,
            (p.y + radius * (across.y * c + normal.y * s)) * 0.001,
            (p.z + radius * (across.z * c + normal.z * s)) * 0.001,
          );
        }
      }
      start += count;
    }
    pane?.constrain(geometry.attributes, 0.28);
    out.needsUpdate = true;
    garmentNormals(geometry);
  }
}

export class Corset {
  constructor(body, blouse, bindings, stride, material) {
    const upper = blouse.geometry.attributes;
    const width = bindings.length / stride - 1;
    const height = stride - join;
    this.stride = stride;
    this.height = height;
    this.bindings = bindings;
    this.source = upper;
    const index = [],
      ids = [],
      weights = [],
      uv = [],
      mm = [];
    const geo = new BufferGeometry();
    for (let col = 0; col <= width; col++) {
      for (let j = 0; j < height; j++) {
        const p = col * stride + join + j,
          i = col * height + j;
        for (let k = 0; k < 4; k++) {
          ids.push(upper.skinIndex.getComponent(p, k));
          weights.push(upper.skinWeight.getComponent(p, k));
        }
        uv.push(col / width, j / (height - 1));
        mm.push(
          upper.nrPattern.getX(p),
          upper.nrPattern.getY(p) - upper.nrPattern.getY(col * stride + join),
        );
        if (col && j) index.push(i - height - 1, i - height, i - 1, i - height, i, i - 1);
      }
    }
    geo.setIndex(index);
    geo.setAttribute("position", new Float32BufferAttribute((ids.length / 4) * 3, 3));
    geo.setAttribute("skinIndex", new Uint16BufferAttribute(ids, 4));
    geo.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geo.setAttribute("nrPattern", new Float32BufferAttribute(mm, 2));
    this.mesh = new SkinnedMesh(geo, material);
    this.mesh.name = "Boned waist";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.bind(body.skeleton, body.bindMatrix);
    blouse.add(this.mesh);
    const trim = (this.trim = new Trim(body, blouse));
    this.cage = Array.from({ length: uv.length / 2 }, () => new Vector3());
    this.neck = Array.from({ length: width + 1 }, () => new Vector3());
    const fit = (out, u, v, offset = 0) => {
      if (u < 0) u += width;
      const x = Math.min(width - 1, Math.floor(u)),
        y = Math.min(height - 2, Math.floor(v));
      const i = x * height + y,
        nu = u - x,
        nv = v - y;
      out
        .set(0, 0, 0)
        .addScaledVector(this.cage[i], (1 - nu) * (1 - nv))
        .addScaledVector(this.cage[i + 1], (1 - nu) * nv)
        .addScaledVector(this.cage[i + height], nu * (1 - nv))
        .addScaledVector(this.cage[i + height + 1], nu * nv);
      const { s, c } = bindings[x * stride];
      out.x += offset * s;
      out.z += offset * c;
    };
    for (const row of [0, height - 1]) {
      trim.path(width + 1, 2.25, piping, (p, t) => fit(p, t * width, row, 0.9));
      trim.path(width + 1, 0.68, gold, (p, t) => fit(p, t * width, row ? row - 0.39 : 0.39, 1));
    }
    for (const sign of [-1, 1]) {
      for (const [start, end] of [
        [5, 4.5],
        [16, 14],
        [29, 27],
        [41, 42],
        [56, 60],
        [65, 67],
      ]) {
        trim.path(height, 1.83, piping, (p, t) =>
          fit(p, 37 + sign * (start + (end - start) * t), t * (height - 1), 0.93),
        );
      }
      for (let j = 0; j < 6; j++) {
        const u = 37 + 3.1 * sign,
          v = 1.15 + j * 1.74;
        trim.path(17, 1.18, gold, (p, t) => {
          fit(p, u, v, 1.8);
          p.x += 3.35 * Math.sin(tau * t);
          p.y += 3.35 * Math.cos(tau * t);
        });
        if (j < 5) {
          // The over and under runs have different heights at each X.
          trim.path(11, 1.27, cord, (p, t) =>
            fit(
              p,
              u - 6.2 * sign * t,
              v + 1.74 * t,
              1.9 + (sign > 0 ? 4.7 : 1.9) * Math.sin(Math.PI * t),
            ),
          );
        }
      }
    }
    trim.path(width + 1, 1.16, cotton, (p, t) => p.copy(this.neck[Math.round(width * t)]));
    trim.build();
  }
  update(tint, contact, pane) {
    const { geometry, material } = this.mesh;
    const { height, stride, bindings, source, neck, cage } = this;
    const pos = geometry.attributes.position;
    material.color.copy(stays).lerp(tint, 0.014);
    const point = (p, attributes, i) => {
      contact.skin(attributes, i);
      p.fromBufferAttribute(attributes.position, i).applyMatrix4(contact.matrix).add(centre);
    };
    for (let col = 0; col < neck.length; col++) {
      point(neck[col], source, col * stride);
      const { s, c, angle } = bindings[col * stride];
      for (let j = 0; j < height; j++) {
        const v = j / (height - 1),
          p = col * stride + join + j;
        // The folded turn at each edge is thicker than the panels.
        const depth =
          3.4 +
          1.5 * Math.cos(angle * 12 + Math.sin(angle * 2) * v) * Math.sin(Math.PI * v) +
          (j === 0 || j === height - 1 ? 1.2 : 0);
        pos.setXYZ(
          col * height + j,
          source.position.getX(p) + s * depth * 0.001,
          source.position.getY(p),
          source.position.getZ(p) + c * depth * 0.001,
        );
      }
    }
    pane?.constrain(geometry.attributes, 0.48);
    pos.needsUpdate = true;
    garmentNormals(geometry);
    for (let i = 0; i < cage.length; i++) point(cage[i], geometry.attributes, i);
    this.trim.update(pane);
  }
  dispose() {
    for (const mesh of [this.mesh, this.trim.mesh]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

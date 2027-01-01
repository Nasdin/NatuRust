import {
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";

// A physical ribbon runs from each cup over the shoulder to the back.
// Curves use the rig's bind pose. The two ends share the weights of the
// corresponding trim vertices, including when the dress swings forward.
const length = 36,
  width = 4;
const widths = { sports: 33, top: 44, dress: 8, bra: 11, bikini: 6 };
export class Straps {
  constructor(body, mesh, style, tint, rows) {
    const positions = [],
      index = [],
      joints = [],
      weights = [],
      uv = [];
    const spine = body.skeleton.bones.findIndex((b) => b.name === "Spine");
    const { skinWeight, skinIndex } = mesh.geometry.attributes;
    const geometry = new BufferGeometry();
    this.ribbons = [];
    for (const sign of [-1, 1]) {
      const u = style === "bikini" ? 21 : style === "sports" ? 22 : 23;
      const front = (37 + sign * u) * (rows + 1),
        back = (111 - sign * 15) * (rows + 1);
      const x = sign * (style === "bikini" ? 70 : 100);
      const curve = new CatmullRomCurve3([
        new Vector3(),
        new Vector3(x, 1310, 81),
        new Vector3(x, 1354, 29),
        new Vector3(x, 1374, -8),
        new Vector3(x, 1387 + sign * 1.2, -39),
        new Vector3(x, 1365, -82),
        new Vector3(x, 1332, -108),
        new Vector3(),
      ]);
      if (style === "bikini") {
        curve.points[1].set(84 * sign, 1314, 87);
        curve.points[2].set(x, 1354, 40);
        curve.points[3].set(x, 1383, 11);
        curve.points[4].y += 16;
        curve.points[5].set(x, 1383, -87);
        curve.points[6].set(79 * sign, 1302, -119);
      }
      const base = positions.length / 3;
      this.ribbons.push({ curve, front, back, base });
      for (let i = 0; i <= length; i++) {
        const t = i / length;
        const end = t < 0.5 ? front : back;
        const fade = Math.min(1, Math.min(t, 1 - t) * 5);
        const byBone = new Map([[spine, fade]]);
        for (let k = 0; k < 4; k++) {
          const b = skinIndex.getComponent(end, k);
          byBone.set(b, (byBone.get(b) || 0) + (1 - fade) * skinWeight.getComponent(end, k));
        }
        const slots = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const total = slots.reduce((s, p) => s + p[1], 0);
        for (let j = 0; j <= width; j++) {
          const i0 = positions.length / 3;
          for (let k = 0; k < 4; k++) {
            joints.push(slots[k]?.[0] || 0);
            weights.push((slots[k]?.[1] || 0) / total);
          }
          positions.push(0, 0, 0);
          uv.push(j / width, t);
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
  update(tint) {
    this.material.color.copy(tint);
    const body = this.parent.geometry.attributes.position;
    const geo = this.mesh.geometry,
      pos = geo.attributes.position;
    const point = new Vector3();
    for (const { curve, front, back, base } of this.ribbons) {
      curve.points[0].fromBufferAttribute(body, front).multiplyScalar(1000);
      curve.points.at(-1).fromBufferAttribute(body, back).multiplyScalar(1000);
      for (let i = 0; i <= length; i++) {
        const t = i / length;
        curve.getPoint(t, point);
        for (let j = 0; j <= width; j++) {
          const u = j / width - 0.5;
          const inset = 4.5 * (1 - Math.min(1, t * 24, (1 - t) * 24));
          const bevel = (1 - 4 * u * u) * 1.2;
          pos.setXYZ(
            base + i * (width + 1) + j,
            (point.x + this.width * u) / 1000,
            (point.y -
              inset +
              (bevel - 0.35 * Math.sign(point.x) * u * this.width) * Math.sin(Math.PI * t)) /
              1000,
            (point.z + bevel * Math.cos(Math.PI * t)) / 1000,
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

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  RepeatWrapping,
  LinearMipmapLinearFilter,
} from "three";
import { skinField, skinSlopes, skinZones } from "../dermis.js";
import { diffusionProfile } from "../diffusion.js";
import { posedNormals } from "../normals.js";

test("relief, pigment, colour and roughness share a reproducible mipmapped rest tile", () => {
  const a = skinField(),
    b = skinField();
  assert.notEqual(a, b);
  assert.deepEqual(a.image.data, b.image.data);
  assert.equal(a.image.data.length, a.image.width * a.image.height * 4);
  assert.equal(a.wrapS, RepeatWrapping);
  assert.equal(a.wrapT, RepeatWrapping);
  assert.equal(a.minFilter, LinearMipmapLinearFilter);
  assert.ok(a.generateMipmaps);
  const levels = Array.from({ length: 4 }, () => new Set());
  a.image.data.forEach((v, i) => levels[i % 4].add(v));
  for (const channel of levels) assert.ok(channel.size > 100);
  a.dispose();
  assert.equal(b.image.data.byteLength, 512 * 512 * 4);
  b.dispose();
});

test("pore derivatives wrap at the tile edges and preserve unresolved highlight variance", () => {
  const tile = skinField(),
    slopes = skinSlopes();
  const { width: w, height: h, data: p } = tile.image;
  const s = slopes.image.data;
  assert.equal(slopes.minFilter, LinearMipmapLinearFilter);
  assert.equal(slopes.wrapS, RepeatWrapping);
  assert.equal(slopes.wrapT, RepeatWrapping);
  assert.ok(slopes.generateMipmaps);
  const at = (x, y) => p[4 * (((y + h) % h) * w + ((x + w) % w))];
  const byte = (x) => Math.max(0, Math.min(255, x));
  let meanX = 0,
    meanY = 0,
    energy = 0;
  const oil = new Set();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const dx = at(x + 1, y) - at(x - 1, y),
        dy = at(x, y + 1) - at(x, y - 1);
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1 || i % 277 === 0) {
        assert.equal(s[i], byte(128 + dx));
        assert.equal(s[i + 1], byte(128 + dy));
        assert.ok(Math.abs(s[i + 2] - byte((dx * dx + dy * dy) / 64)) <= 0.5);
      }
      meanX += s[i] - 128;
      meanY += s[i + 1] - 128;
      energy += s[i + 2] * 64;
      oil.add(s[i + 3]);
    }
  const count = w * h;
  // At the final mip, a flat mean slope must still scatter a highlight.
  assert.ok(Math.hypot(meanX, meanY) / count < 0.04);
  assert.ok(energy / count > 100 && oil.size > 160);
  slopes.dispose();
  tile.dispose();
});

test("diffusion preserves uniform irradiance and carries red furthest", () => {
  const profiles = [1.32, 0.56, 0.28].map(diffusionProfile);
  for (const weights of profiles) {
    assert.equal(weights.length, 4);
    assert.ok(weights.every((x) => x > 0 && x < 1));
    assert.ok(Math.abs(weights.reduce((x, y) => x + y) - 1) < 1e-12);
  }
  for (let i = 1; i <= 3; i++) {
    const [red, green, blue] = profiles.map((w) => w.slice(i).reduce((a, b) => a + b));
    assert.ok(red > green && green > blue);
  }
});

test("the same body material distinguishes the face, ear, shoulder, elbow, wrist, hand, knee and foot", () => {
  const attrs = skinZones(
    new Float32BufferAttribute(
      [
        0, 1520, 96, 1, 81, 1516, -4, 1, 175, 1306, 0, 0.5, 249, 1098, 4, 0, 380, 918, 4, 0, 440, 826, 3,
        0, 111, 494, 1, 1, 102, 40, -2, 1, 0, 1160, 95, 1,
      ],
      4,
    ),
  );
  assert.ok(attrs.normalized);
  assert.ok(attrs.getZ(0) < attrs.getZ(8)); // face vs torso
  assert.ok(attrs.getW(1) > attrs.getW(0)); // ear
  assert.ok(attrs.getX(2) > attrs.getX(8)); // shoulder
  for (const joint of [3, 4, 6]) assert.ok(attrs.getY(joint) > attrs.getY(8));
  for (const tip of [5, 7]) assert.ok(attrs.getW(tip) > attrs.getW(8));
});

test("posed triangle area measures compression and tension across a UV seam without sliding the pores", () => {
  const geometry = new BufferGeometry();
  const attr = (name, items, width) =>
    geometry.setAttribute(name, new Float32BufferAttribute(items, width));
  // Two charts. Vertices 0/3 and 2/4 coincide and must share their normals.
  attr("position", [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0], 3);
  attr("normal", 18, 3);
  attr("skinIndex", 24, 4);
  attr("skinWeight", Array(6).fill([1, 0, 0, 0]).flat(), 4);
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  const bone = new Matrix4();
  const pose = posedNormals({
    geometry,
    matrixWorld: new Matrix4(),
    bindMatrix: new Matrix4(),
    bindMatrixInverse: new Matrix4(),
    skeleton: { bones: [{ matrixWorld: bone }], boneInverses: [new Matrix4().makeScale(100, 100, 100)] },
  });
  pose(true);
  const { nrAxis, nrDiffuse, position } = geometry.attributes;
  const rest = nrAxis.array.slice();
  const check = (ratio) => {
    for (let i = 0; i < 6; i++) assert.ok(Math.abs(nrDiffuse.getW(i) - ratio) < 2e-6);
    assert.deepEqual(nrAxis.array, rest);
  };
  check(0);
  bone.makeRotationY(0.81).setPosition(0.3, -0.4, 0.5);
  pose();
  check(0);
  assert.ok(nrDiffuse.getX(0) > 0.7);
  bone.makeScale(2, 1, 1);
  pose();
  check(1 / 3);
  bone.makeScale(0.5, 1, 1);
  pose();
  check(-1 / 3);
  bone.identity();
  position.setZ(5, 1);
  pose();
  assert.equal(nrDiffuse.getW(0), nrDiffuse.getW(3));
  assert.equal(nrDiffuse.getY(0), nrDiffuse.getY(3));
  assert.ok(nrDiffuse.getW(0) > 0);
  assert.equal(nrDiffuse.getW(1), 0);
  pose(true);
  assert.notDeepEqual(nrAxis.array, rest);
  assert.equal(nrDiffuse.getW(0), 0);
  geometry.dispose();
});

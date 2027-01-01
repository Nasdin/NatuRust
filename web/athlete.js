// The registered torso shares the Grab3D rig with the head and limbs.
// Positions and rig joints are metres. The rest of the lab works in mm.
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  DoubleSide,
  Matrix4,
  DynamicDrawUsage,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clothing } from "./material.js";
import { Garment } from "./garment.js";
import { Exercise } from "./exercise.js";
import { asset } from "./assets.js";
import { surfaceFit, SkinMotion, torsoNormals } from "./surface.js";

const y0 = 1193,
  z0 = 35;
const clamp = (x) => Math.max(0, Math.min(1, x));
const axisZ = new Vector3(0, 0, 1);
const axisX = new Vector3(1, 0, 0);
const toRad = Math.PI / 180;

export function lightStage(scene) {
  const key = new DirectionalLight(0xfff3e5, 2.05);
  const rim = new DirectionalLight(0xb9deff, 3.25);
  rim.position.set(465, 370, -390);
  const fill = new DirectionalLight(0xd8e7ff, 0.55);
  fill.position.set(230, 56, 195);
  scene.add(new HemisphereLight(0xfff8ef, 0xaba6bb, 1.65), key, rim, fill);
  return (azimuth, elevation) => {
    const az = azimuth * toRad,
      el = elevation * toRad;
    key.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  };
}

// Closed, lightly pleated skirt around the hips, with its top under the
// waist seam. Ring values are [height, radius X, front edge, back edge].
function skirt(tint) {
  const rows = [
    [1017, 141, 109, -68],
    [1002, 151, 121, -78],
    [973, 162, 124, -104],
    [926, 179, 127, -129],
    [862, 202, 123, -148],
    [805, 216, 135, -153],
    [738, 222, 143, -143],
    [681, 227, 143, -143],
    [592, 235, 147, -149],
    [581, 237, 148, -150],
    [578, 236, 147, -149],
  ];
  const positions = [],
    indices = [];
  for (const [row, [y, r, front, back]] of rows.entries()) {
    const flare = clamp((955 - y) / 330);
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const fold = flare * (Math.sin(11 * a) * 4.6 + 2.5 * Math.cos(17 * a));
      positions.push(
        Math.sin(a) * (r + fold),
        y - y0,
        (front + back) * 0.5 + Math.cos(a) * ((front - back) * 0.5 + fold) - z0,
      );
      if (row) {
        const j = row * 96 + i,
          k = row * 96 + ((i + 1) % 96);
        indices.push(j, k, j - 96, k, k - 96, j - 96);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new Mesh(geo, new MeshStandardMaterial({ color: tint, roughness: 0.35, side: DoubleSide }));
}

export class Athlete {
  static async load() {
    const { scene, animations } = await new GLTFLoader().loadAsync(asset("./athlete.glb"));
    return new Athlete(scene, animations);
  }

  constructor(figure, clips) {
    this.group = new Group();
    figure.scale.setScalar(1000);
    figure.position.set(0, -y0, -z0);
    this.group.add(figure);
    let mesh;
    figure.traverse((part) => {
      if (part.isSkinnedMesh) mesh = part;
    });
    if (!mesh) throw new Error("The figure is missing its skeleton.");
    this.mesh = mesh;
    this.exercise = new Exercise(figure, mesh.skeleton, clips);
    mesh.frustumCulled = false;
    const geometry = mesh.geometry;
    // Separate the interleaved GLB attributes that change with the fit.
    for (const key of ["position", "normal", "skinIndex", "skinWeight"]) {
      const src = geometry.attributes[key];
      const Attribute = key === "skinIndex" ? Uint16BufferAttribute : Float32BufferAttribute;
      const attr = new Attribute(src.count * src.itemSize, src.itemSize);
      for (let i = 0; i < src.count; i++)
        for (let j = 0; j < src.itemSize; j++) attr.setComponent(i, j, src.getComponent(i, j));
      geometry.setAttribute(key, attr.setUsage(DynamicDrawUsage));
    }
    // The GLB has its own bind-frame offset. Compute the same transform
    // for screen-space marker picking that skinning uses for the surface.
    this.spine = mesh.skeleton.getBoneByName("Spine01");
    this.chestBone = mesh.skeleton.bones.indexOf(this.spine);
    this.spineInverse = mesh.skeleton.boneInverses[this.chestBone]
      .clone()
      .multiply(mesh.bindMatrix)
      .multiply(new Matrix4().makeScale(0.001, 0.001, 0.001).setPosition(0, y0 / 1000, z0 / 1000));
    this.chest = new Matrix4();
    const { position, skinWeight, skinIndex } = geometry.attributes;
    this.joints = skinIndex.array.slice();
    this.weights = skinWeight.array.slice();
    const names = mesh.skeleton.bones.map((b) => b.name);
    this.trunk = new Float32Array(position.count);
    const coordinates = [];
    for (let i = 0; i < position.count; i++) {
      let w = 1;
      for (let j = 0; j < 4; j++) {
        if (/Arm|Hand/.test(names[skinIndex.getComponent(i, j)])) w -= skinWeight.getComponent(i, j);
      }
      this.trunk[i] = w;
      coordinates.push(1000 * position.getX(i), 1000 * position.getY(i), 1000 * position.getZ(i), w);
    }
    geometry.setAttribute("nrBind", new Float32BufferAttribute(coordinates, 4));
    this.original = position.array.slice();
    this.refreshNormals = torsoNormals(geometry);
    this.tint = new Color("#167f86");
    this.uniforms = clothing(mesh.material, this.tint);
    this.skirt = skirt(this.tint);
    this.group.add(this.skirt);
    this.armBones = [];
    for (const [name, sign] of [
      ["LeftArm", 1],
      ["RightArm", -1],
    ]) {
      const bone = mesh.skeleton.getBoneByName(name);
      if (!bone) continue;
      const parent = bone.parent.getWorldQuaternion(new Quaternion()).invert();
      this.armBones.push({
        bone,
        sign,
        initial: bone.quaternion.clone(),
        z: axisZ.clone().applyQuaternion(parent),
        x: axisX.clone().applyQuaternion(parent),
      });
    }
  }

  fit(rest, volume) {
    const { position: pos, skinWeight, skinIndex } = this.mesh.geometry.attributes;
    pos.array.set(this.original);
    skinWeight.array.set(this.weights);
    skinIndex.array.set(this.joints);
    const fit = surfaceFit(rest);
    this.uniforms.nrTip.value.set(fit.tip[0], fit.tip[1] + y0, fit.tip[2]);
    const bindings = [];
    this.volume = volume;
    this.rest = rest;
    this.garment?.dispose();
    this.garment = null;
    for (let i = 0; i < pos.count; i++) {
      const k = 3 * i;
      const x = this.original[k] * 1000,
        y = this.original[k + 1] * 1000 - y0,
        z = this.original[k + 2] * 1000 - z0;
      if (y < -147 || y > 171 || Math.abs(x) > 210 || z < -60 || this.trunk[i] < 0.08) continue;
      const [xx, yy, zz] = fit.position(x, y, z, this.trunk[i]);
      pos.setXYZ(i, xx / 1000, (yy + y0) / 1000, (zz + z0) / 1000);
      const weights = fit.bind(xx, yy, zz);
      if (!weights.length) continue;
      bindings.push([k, weights]);
      // Landmarks move in a single rigid thorax frame. Fade back into the
      // host's shoulder and waist joints outside the measured region.
      const alpha = clamp(weights.reduce((sum, pair) => sum + pair[1], 0));
      const offset = 4 * i;
      let slot = offset;
      for (let j = offset; j < offset + 4; j++) {
        if (this.joints[j] === this.chestBone) {
          slot = j;
          break;
        }
        if (this.weights[j] < this.weights[slot]) slot = j;
      }
      skinIndex.array[slot] = this.chestBone;
      for (let j = offset; j < offset + 4; j++) skinWeight.array[j] *= 1 - alpha;
      skinWeight.array[slot] += alpha;
    }
    this.base = pos.array.slice();
    this.motion = new SkinMotion(bindings);
    this.refreshNormals();
    skinWeight.needsUpdate = skinIndex.needsUpdate = true;
    pos.needsUpdate = true;
  }

  surface(net) {
    this.uniforms.nrNet.value = net ? 1 : 0;
    if (this.garment) this.garment.grid.value = net ? 1 : 0;
    this.skirt.material.wireframe = net;
    this.skirt.material.color.set(net ? 0x3de3e2 : this.tint);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((obj) => {
      obj.geometry?.dispose();
      const m = obj.material;
      if (m) {
        for (const attr of Object.values(m)) if (attr?.isTexture) attr.dispose();
        m.dispose();
      }
      obj.skeleton?.dispose();
    });
  }

  update(moved, { outfit, fabric, arms, motion, follow }, pose, phase, gaps) {
    this.motion.apply(this.mesh.geometry.attributes.position, this.base, moved);
    this.refreshNormals();
    this.tint.set(fabric);
    this.uniforms.nrStyle.value = outfit === "dress" ? 2 : outfit === "top" ? 1 : 0;
    this.uniforms.nrForm.value = outfit === "tape" ? 2 : outfit === "form" ? 1 : 0;
    this.mesh.material.normalScale.setScalar(this.uniforms.nrForm.value ? 0 : 1);
    const clothed = !this.uniforms.nrForm.value;
    if (clothed && this.garment?.style !== outfit) {
      this.garment?.dispose();
      // Build the triangle lookup from the neutral fit. Otherwise
      // switching outfits mid-run could bake a transient into the trim.
      this.garment = new Garment(this.mesh, this.trunk, outfit, this.tint, this.base);
    }
    if (this.garment) {
      this.garment.mesh.visible = clothed;
      if (clothed) this.garment.update(this.tint, gaps);
    }
    this.skirt.visible = outfit === "dress";
    this.skirt.material.color.copy(this.tint);
    const isAuthored = this.exercise.apply(follow ? motion : -1, phase, pose);
    this.spine.updateWorldMatrix(true, false);
    this.chest.multiplyMatrices(this.spine.matrixWorld, this.spineInverse);
    if (isAuthored) return;
    const swing = follow ? pose.arm : 0;
    const jump = follow && motion === 8 ? pose.squat * 0.68 - pose.lift * 0.0065 : 0;
    for (const { bone, sign, initial, z, x } of this.armBones) {
      bone.quaternion
        .copy(initial)
        .premultiply(new Quaternion().setFromAxisAngle(z, sign * (arms - 27) * toRad));
      bone.quaternion.premultiply(new Quaternion().setFromAxisAngle(x, jump - sign * swing * 0.39));
    }
  }
}

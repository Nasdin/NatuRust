// The registered torso shares the Grab3D rig with the head and limbs.
// Positions and rig joints are metres. The rest of the lab works in mm.
import {
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Group,
  HemisphereLight,
  PCFShadowMap,
  Quaternion,
  Vector3,
  Matrix4,
  DynamicDrawUsage,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { skinZones } from "./dermis.js";
import { keyDepthRange } from "./skin.js";
import { lightingDefaults, lightFor } from "./lighting.js";
import { Diffusion } from "./diffusion.js";
import { StudioCamera } from "./optics.js";
import { SkyVisibility } from "./occlusion.js";
import { clothing } from "./material.js";
import { palmFrame } from "./palm.js";
import { fingers } from "./fingers.js";
import { contactShadows } from "./contact-shadows.js";
import { Fringe } from "./fringe.js";
import { Portrait } from "./portrait.js";
import { styles, study } from "./pattern.js";
import { Skirt } from "./skirt.js";
import { Garment } from "./garment.js";
import { Pressure } from "./pressure.js";
import { ArmContact } from "./contact.js";
import { GlassPane } from "./glass.js";
import { exercise } from "./lab-settings.js";
import { jointShape } from "./joints.js";
import { BodyMotion } from "./body.js";
import { Exercise } from "./exercise.js";
import { asset } from "./assets.js";
import { posedNormals } from "./normals.js";
import { shapeCollar, surfaceFit, SkinMotion } from "./surface.js";

const y0 = 1193,
  z0 = 35;
const axisZ = new Vector3(0, 0, 1);
const axisX = new Vector3(1, 0, 0);
const toRad = Math.PI / 180;

export function lightStage(scene, renderer, ground, actor) {
  const contacts = contactShadows(ground, actor.mesh);
  // Do not save a video or display an apparently working viewer if the
  // GPU rejected the skin shader and only drew the clothing.
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    console.error(
      gl.getProgramInfoLog(program),
      gl.getShaderInfoLog(vertex),
      gl.getShaderInfoLog(fragment),
    );
    throw new Error("The 3D material could not load. Reload the page or try a browser with WebGL 2.");
  };
  const key = new DirectionalLight();
  // Keep shadow detail in close-ups. The full shot must include the feet.
  // Split view shares a single depth pass across both viewports.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  key.castShadow = true;
  Object.assign(key.shadow.camera, {
    left: -660,
    right: 660,
    top: 660,
    bottom: -660,
    near: 250,
    far: 250 + keyDepthRange,
  });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6;
  key.shadow.normalBias = 1.35;
  key.shadow.bias = -0.00025;
  key.shadow.intensity = 0.79;
  scene.add(key.target);
  const rim = new DirectionalLight();
  const fill = new DirectionalLight();
  const sky = new HemisphereLight();
  scene.add(sky, key, rim, fill);
  const focus = new Vector3();
  const setLight = (light, [tint, power]) => {
    light.color.setHex(tint);
    light.intensity = power;
  };
  return (
    {
      lightRig,
      lightDirection = lightingDefaults.lightDirection,
      elevation = lightingDefaults.elevation,
    },
    chest,
  ) => {
    contacts();
    const rig = lightFor(lightRig);
    setLight(key, rig.key);
    setLight(fill, rig.fill);
    setLight(rim, rig.rim);
    sky.color.setHex(rig.sky);
    sky.groundColor.setHex(rig.floor);
    sky.intensity = rig.ambient;
    const { nrCeiling, nrFloor, nrSourceSize } = actor.uniforms;
    nrCeiling.value.copy(sky.color).multiplyScalar(rig.ambient * 0.136);
    nrFloor.value.copy(sky.groundColor).multiplyScalar(rig.ambient * 0.102);
    nrSourceSize.value = rig.sourceSize;
    const full = ground.group.visible && ground.side.visible;
    const zoom = full ? 0.555 : 1;
    if (key.shadow.camera.zoom !== zoom) {
      key.shadow.camera.zoom = zoom;
      key.shadow.camera.updateProjectionMatrix();
    }
    if (full) focus.set(0, -457, 0).applyQuaternion(ground.group.quaternion).add(ground.group.position);
    else focus.copy(chest);
    const az = lightDirection * toRad,
      el = elevation * toRad;
    // Wall bounce comes from across the room. Moving the key to the
    // right brings the return light and rim around to the other side.
    const opposite = -Math.sin(az) * Math.cos(el);
    fill.position.set(1.1 * opposite, 0.18 - 0.21 * Math.sin(el), 0.68);
    rim.position.set(1.57 * opposite, 0.52 + 0.26 * Math.sin(el), -0.92);
    key.shadow.radius = (3.7 + 185 * rig.sourceSize) * zoom;
    key.target.position.copy(focus);
    key.position
      .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
      .multiplyScalar(2200)
      .add(focus);
    actor.optics.direction(key.position, focus);
    renderer.shadowMap.needsUpdate = true;
  };
}

function disposeFigure(group) {
  group.traverse((obj) => {
    obj.geometry?.dispose();
    const m = obj.material;
    if (m) {
      for (const attr of Object.values(m)) {
        if (!attr?.isTexture) continue;
        attr.dispose();
        attr.image?.close?.();
      }
      m.dispose();
    }
    obj.skeleton?.dispose();
  });
}

// The viewer and each recording mutate their own skeleton and mesh. Share
// only the bytes of the self-contained GLB after a successful first load.
let figureBytes;

export class Athlete {
  static async load(api, signal) {
    signal?.throwIfAborted();
    let bytes = figureBytes;
    if (!bytes) {
      const response = await fetch(asset("./athlete.glb"), { signal });
      if (!response.ok) throw new Error(`Couldn’t load the figure (HTTP ${response.status}).`);
      bytes = await response.arrayBuffer();
      signal?.throwIfAborted();
    }
    // Aborting GLTFLoader mid-decode leaves its embedded JPEG URL alive
    // and silently drops the skin texture. Let the local decode finish.
    const { scene, animations } = await new GLTFLoader().parseAsync(bytes, "");
    try {
      signal?.throwIfAborted();
      if (!scene.getObjectByProperty("isSkinnedMesh", true)?.material.map) {
        throw new Error("Couldn’t decode the figure texture. Reload to try again.");
      }
      const figure = new Athlete(scene, animations, api);
      figureBytes = bytes;
      return figure;
    } catch (error) {
      disposeFigure(scene);
      throw error;
    }
  }

  constructor(figure, clips, api) {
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
    mesh.castShadow = mesh.receiveShadow = true;
    this.exercise = new Exercise(figure, mesh, clips);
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
    this.head = mesh.skeleton.getBoneByName("Head");
    this.headBind = mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(this.head)]
      .clone()
      .multiply(mesh.bindMatrix);
    this.headPose = new Matrix4();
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
    geometry.setAttribute("nrZones", skinZones(geometry.attributes.nrBind));
    geometry.setAttribute("nrLining", new Float32BufferAttribute(position.count * 2, 2));
    this.portrait = new Portrait(position.array);
    this.fringe = new Fringe(mesh);
    this.armSurface = new ArmContact(mesh, this.trunk);
    this.original = position.array.slice();
    // The facial sculpt changes positions after the texture coordinates
    // have been recorded. Keep its actual neutral pose for the motion map.
    geometry.setAttribute("nrRest", new Float32BufferAttribute(this.original, 3));
    this.refreshNormals = posedNormals(mesh);
    this.tint = new Color("#167f86");
    this.diffusion = new Diffusion();
    this.optics = new StudioCamera();
    this.sky = new SkyVisibility(mesh);
    this.uniforms = clothing(mesh.material, this.tint, {
      nrBlocker: this.sky.uniform,
      nrPane: { value: new Matrix4().multiplyScalar(0) },
      ...this.diffusion.uniforms,
      ...palmFrame(mesh),
    });
    this.skirt = new Skirt(this.mesh, this.trunk, this.tint);
    this.skirt.castShadow = this.skirt.receiveShadow = true;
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
    if (api) this.attachSolver(api);
  }

  attachSolver(api) {
    this.fingers = fingers(this.mesh, this.uniforms, api);
    this.body = new BodyMotion(this, api);
  }

  fit(rest, volume) {
    // Refresh the fitted NeDO graph before borrowing frame views. The
    // change of fit can grow WebAssembly memory.
    this.body?.api.refine_buffer();
    const { position: pos, skinWeight, skinIndex } = this.mesh.geometry.attributes;
    pos.array.set(this.original);
    skinWeight.array.set(this.weights);
    skinIndex.array.set(this.joints);
    const fit = surfaceFit(rest, this.original);
    this.uniforms.nrTip.value.set(fit.tip[0], fit.tip[1] + y0, fit.tip[2]);
    const bindings = [];
    const { nrBind } = this.mesh.geometry.attributes;
    this.volume = volume;
    this.rest = rest;
    this.garment?.dispose();
    this.garment = null;
    for (let i = 0; i < pos.count; i++) {
      const k = 3 * i;
      const x = this.original[k] * 1000,
        y = this.original[k + 1] * 1000 - y0,
        z = this.original[k + 2] * 1000 - z0;
      if (y < -147 || y > 171 || Math.abs(x) > 210 || z < -150 || this.trunk[i] < 0.0001) continue;
      const [xx, yy, zz] = fit.position(x, y, z, this.trunk[i]);
      pos.setXYZ(i, xx / 1000, (yy + y0) / 1000, (zz + z0) / 1000);
      nrBind.setXYZ(i, xx, yy + y0, zz + z0);
      const binding = fit.bind(xx, yy, zz, this.trunk[i]);
      if (!binding) continue;
      const { weights, alpha } = binding;
      bindings.push([k, weights]);
      // Landmarks move in a single rigid thorax frame. Fade back into the
      // host's shoulder and waist joints outside the measured region.
      if (!alpha) continue;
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
    shapeCollar(pos, nrBind);
    this.base = pos.array.slice();
    this.refreshNormals(true);
    this.shapeJoints = jointShape(this.mesh);
    const neutral = this.mesh.geometry.attributes.nrRest;
    neutral.array.set(this.base);
    neutral.needsUpdate = true;
    this.motion = new SkinMotion(bindings);
    this.pressure = new Pressure(this.mesh, this.base, this.motion.vertices);
    nrBind.needsUpdate = true;
    skinWeight.needsUpdate = skinIndex.needsUpdate = true;
    pos.needsUpdate = true;
  }

  surface(net, map = false, metric = "travel") {
    const layer = map ? (metric === "area" ? 3 : 2) : net ? 1 : 0;
    this.uniforms.nrNet.value = layer;
    this.fringe.visible = !layer;
    if (this.garment) {
      this.garment.grid.value = layer;
      this.garment.straps.surface(!!layer);
      if (this.garment.corset) this.garment.corset.trim.mesh.visible = !layer;
    }
    this.skirt.grid.value = layer;
  }

  render(renderer, scene, camera, settings) {
    const { nrNet, nrPane } = this.uniforms;
    if (this.pane?.visible) {
      this.pane.updateWorldMatrix(true, false);
      nrPane.value.copy(this.pane.matrixWorld).invert().multiply(camera.matrixWorld);
    } else nrPane.value.elements[15] = 0;
    if (nrNet.value) {
      renderer.render(scene, camera);
      return;
    }
    this.sky.update(camera);
    this.optics.render(renderer, scene, camera, this, settings);
  }

  dispose() {
    this.optics.dispose();
    this.diffusion.dispose();
    this.uniforms.nrField.value.dispose();
    this.uniforms.nrSlopes.value.dispose();
    this.garment?.dispose();
    this.group.removeFromParent();
    disposeFigure(this.group);
  }

  update(
    moved,
    settings,
    pose,
    phase,
    gaps,
    panel,
    { pressing = false, plane = 0, response, swing, glass, turns } = {},
  ) {
    const { outfit, fabric, arms, motion, follow, slack = 1 } = settings;
    this.uniforms.nrDetail.value = settings.detail ?? 1;
    this.uniforms.nrScatter.value = settings.scatter ?? 1;
    const positions = this.mesh.geometry.attributes.position.array;
    positions.set(this.base);
    let row;
    if (this.body)
      ({ row, moved, panel } = this.body.refine(settings, phase, moved, panel, response, swing));
    this.motion.apply(
      this.mesh.geometry.attributes.position,
      this.base,
      moved,
      pressing || !!this.body,
      plane,
    );
    this.uniforms.nrPlane.value = 1000 * plane;
    this.portrait.pose(
      this.mesh.geometry.attributes.position.array,
      this.base,
      this.uniforms,
      follow ? pose : {},
    );
    if (row) this.body.apply(positions, row);
    this.tint.set(fabric);
    this.uniforms.nrStyle.value = Math.max(0, styles.indexOf(outfit));
    this.uniforms.nrForm.value = study(outfit);
    const clothed = !this.uniforms.nrForm.value;
    if (clothed && this.garment?.style !== outfit) {
      this.garment?.dispose();
      // Build the triangle lookup from the neutral fit. Otherwise
      // switching outfits mid-run could bake a transient into the trim.
      this.garment = new Garment(
        this.mesh,
        this.trunk,
        outfit,
        this.tint,
        this.base,
        this.uniforms.nrPane,
      );
      for (const fabric of [this.garment.mesh, this.garment.straps.mesh])
        fabric.castShadow = fabric.receiveShadow = true;
    }
    const isAuthored = this.exercise.apply(follow ? motion : -1, phase, pose);
    if (!isAuthored) this.placeArms(follow ? pose.arm : 0, arms);
    if (turns?.some(Boolean)) {
      this.spine.updateWorldMatrix(true, false);
      this.chest.multiplyMatrices(this.spine.matrixWorld, this.spineInverse);
      this.exercise.makeRoom(turns, this.chest);
    }
    this.fingers?.(positions, follow ? motion : 3, phase);
    this.shapeJoints(positions);
    // Both the shoulder wrap and the waist seam need this frame's bones.
    this.group.updateMatrixWorld(true);
    this.chest.multiplyMatrices(this.spine.matrixWorld, this.spineInverse);
    this.headPose.multiplyMatrices(this.head.matrixWorld, this.headBind);
    this.fringe.update(
      this.mesh,
      this.headPose,
      this.uniforms.nrLid.value,
      this.uniforms.nrLookDown.value,
    );
    this.uniforms.nrSkull.value.setFromMatrix4(this.headPose.extractRotation(this.headPose));
    const contact =
      this.body || glass || outfit === "blouse"
        ? this.armSurface.update(this.chest, follow && pose.hands ? pose : null, this.group)
        : null;
    if (glass && !this.pane) {
      this.pane = new GlassPane(this.diffusion.uniforms.nrPass);
      this.group.add(this.pane);
    }
    this.pane?.place(this.chest, glass, contact);
    const pane = glass ? this.pane : null;
    if (this.body) {
      const attrs = this.mesh.geometry.attributes;
      for (const k of this.motion.vertices)
        if (this.trunk[k / 3] > 0.6) contact.constrain(attrs, k / 3, 7);
    }
    if (this.body) this.pressure.solve(positions);
    if (pane) {
      const attrs = this.mesh.geometry.attributes;
      // Keep the same solver clearance when the clothing is hidden.
      const lining = 4;
      // Finish the transition to the flat patch inside the lining
      // allowance, including when the cloth has already compressed it.
      if (pane.constrain(attrs, lining, this.trunk, 3) && this.body) {
        const used = this.pressure.spread(positions, pane, plane);
        // A free edge can move back over a corner of the sheet. Recover
        // its lost volume once, within the original displacement budget.
        if (
          used &&
          pane.constrain(attrs, lining, this.trunk, 0) &&
          this.pressure.spread(positions, pane, plane, used)
        ) {
          pane.constrain(attrs, lining, this.trunk, 0);
        }
      }
    }
    this.refreshNormals();
    if (this.garment) {
      this.garment.mesh.visible = clothed;
      if (clothed) {
        const sleeves = this.garment.sleeves;
        sleeves?.prepare(contact, slack);
        const field = sleeves && this.body?.sleeves(sleeves, settings);
        this.garment.update(
          this.tint,
          gaps,
          panel,
          slack,
          this.chest,
          this.body || sleeves ? contact : null,
          pane,
          field,
        );
      }
    }
    this.skirt.visible = outfit === "dress" || outfit === "blouse";
    if (this.skirt.visible)
      this.skirt.update(
        this.garment.mesh,
        this.exercise.bend,
        panel,
        follow && (exercise(motion) || motion === 2),
        pane,
        this.garment.corset?.mesh.material.color,
      );
  }

  placeArms(swing, arms) {
    for (const { bone, sign, initial, z, x } of this.armBones) {
      bone.quaternion
        .copy(initial)
        .premultiply(new Quaternion().setFromAxisAngle(z, sign * (arms - 27) * toRad));
      bone.quaternion.premultiply(new Quaternion().setFromAxisAngle(x, -sign * swing * 0.39));
    }
  }
}

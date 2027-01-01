// The CC0 Grab3D figure is already dressed in a sports top and shorts.
// Positions and rig joints are metres. The rest of the lab works in mm.
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  DoubleSide,
  Matrix4,
  MeshBasicMaterial,
  SkinnedMesh,
  DynamicDrawUsage,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Garment } from "./garment.js";
import { Exercise } from "./exercise.js";
import { asset } from "./assets.js";
import { bind } from "./mannequin.js";

const y0 = 1193,
  z0 = 35;
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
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

// The source sports top stays opaque. An opaque fabric layer covers more
// of the midriff in the other outfits. Texture coordinates are tied to the
// resting surface so the weave follows changes in volume and displacement.
function clothing(material, tint) {
  const uniforms = {
    nrFabric: { value: tint },
    nrStyle: { value: 0 },
    nrForm: { value: 0 },
    nrNet: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "attribute vec4 nrBind; varying vec4 nrBody;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nnrBody=nrBind;");
    shader.fragmentShader =
      "varying vec4 nrBody; uniform vec3 nrFabric; uniform float nrStyle; uniform float nrForm; uniform float nrNet;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        float a = abs(nrBody.x);
        float h = nrBody.y;
        float f = nrBody.z;
        float trunk = smoothstep(.34,.68,nrBody.w);
        float band = smoothstep(1108.,1128.,h)*(1.-smoothstep(1372.,1390.,h));
        // The original top is neutral grey and the surroundings are warm.
        float garment = band*(1.-smoothstep(.125,.224,diffuseColor.r-diffuseColor.b));
        float cover = 0.;
        float seam = 0.;
        if(nrStyle>.5) {
          float collar = nrStyle<1.5 ? 1295.+min(46.,a*.5) : 1216.+min(30.,a*.32);
          float top = mix(nrStyle<1.5 ? 1312. : 1224.,collar,smoothstep(-35.,35.,f));
          cover = smoothstep(984.,988.,h)*(1.-smoothstep(top-2.,top,h))*trunk;
          seam = smoothstep(0.,.88,1.-min(1.,abs(h-1000.)/4.));
          if(nrStyle<1.5) seam += 1.-smoothstep(0.,4.,abs(top-h-5.));
        }
        float coverage = max(garment,cover);
        float shade = clamp(dot(diffuseColor.rgb,vec3(.21,.72,.07))/.245,.50,1.35);
        shade=mix(shade,1.,cover*(1.-garment));
        float rib = 1.+.024*sin(h*2.)*.5+.025*cos((nrBody.x+f)*1.7);
        float binding = 1.-smoothstep(0.,4.,abs(h-1144.));
        vec3 cloth = nrFabric*shade*rib*(1.-seam*.45);
        if (nrStyle<.5) cloth *= mix(1.,.52,1.-smoothstep(1143.,1148.,h));
        if(nrStyle<.5) cloth+=.04*binding;
        float tape = 0.;
        vec3 dye = nrFabric;
        if(nrForm>1.5) {
          // A fired-clay study surface, with a simplified painted head
          // and graphite leggings. Only the ribbons use the fabric dye.
          vec3 clay=vec3(.59,.295,.19);
          // Quantise the head texture into a small painted palette. Keep
          // highlights in the eyes and the contrast of brows and hair.
          float tone=dot(diffuseColor.rgb,vec3(.23,.67,.10));
          vec3 painted=mix(vec3(.037,.018,.023),vec3(.135,.063,.046),smoothstep(.02,.10,tone));
          painted=mix(painted,vec3(.42,.172,.108),smoothstep(.098,.18,tone));
          painted=mix(painted,clay,smoothstep(.19,.28,tone));
          painted=mix(painted,vec3(.78,.49,.36),smoothstep(.44,.59,tone));
          float neutral=1.-smoothstep(.08,.18,abs(diffuseColor.r-diffuseColor.b));
          painted=mix(painted,vec3(.86,.77,.68),neutral*smoothstep(.20,.47,tone));
          vec3 base=mix(clay,painted,smoothstep(1390.,1440.,h));
          float waist=984.+.0012*min(a*a,26000.);
          vec3 leggings=vec3(.028,.038,.064)*(1.+.45*smoothstep(waist-26.,waist-24.,h));
          diffuseColor.rgb=mix(base,leggings,trunk*(1.-smoothstep(waist-1.,waist+1.,h)));
          if(f>72. && trunk>.5) {
            // Rest-space coordinates keep the strips attached as the mesh bends.
            vec2 uv=vec2(a-77.,h-1205.);
            vec2 p=abs(vec2(uv.x+uv.y,uv.x-uv.y))*.7071;
            float ribbon=max(max(p.x,p.y)-33.,min(p.x,p.y)-11.);
            float aa=max(fwidth(ribbon)*.6,.45);
            tape=1.-smoothstep(-aa,aa,ribbon);
            float edge=smoothstep(-2.1,-.6,ribbon);
            float overlap=1.-smoothstep(.2,1.4,abs(p.x-11.));
            dye=nrFabric*(1.12-.21*overlap-.31*edge)*rib;
            diffuseColor.rgb=mix(diffuseColor.rgb,dye,tape);
            // Pick out the narrow selvage of the darkest dye on the navy mesh.
            float dark=1.-smoothstep(.055,.12,max(max(nrFabric.r,nrFabric.g),nrFabric.b));
            dye+=dark*vec3(.14,.20,.31)*smoothstep(-3.,-1.,ribbon);
          }
        } else if(nrForm>.5) {
          diffuseColor.rgb=vec3(.115,.215,.285);
        } else {
          diffuseColor.rgb=mix(diffuseColor.rgb, cloth,coverage);
        }
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        if(nrNet>.5) {
          float sky = clamp(.5+.5*dot(normal,normalize(vec3(-.28,.52,.84))),0.,1.);
          float edge = pow(1.-abs(normal.z),2.);
          vec3 net=vec3(.010,.032,.053)*sky+vec3(.013,.083,.123)*edge;
          outgoingLight=mix(net,dye*(.56+.58*sky),tape);
        }
        #include <opaque_fragment>
      `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        #include <normal_fragment_maps>
        // Both sides of a folded seam share one outward normal on the
        // study surface. Undo Three's back-face reversal at that seam.
        if (nrForm>.5 && nrBody.z>60. && nrBody.w>.7 &&
            nrBody.y>1020. && nrBody.y<1310. && !gl_FrontFacing) normal=-normal;
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        #include <metalnessmap_fragment>
        if(nrForm>.5) metalnessFactor=0.;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=nrForm>.5 ? .68 : mix(roughnessFactor,nrStyle>1.5 ? .34:.65,coverage);
      `,
        );
  };
  return uniforms;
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

// The matte study form has neither fabric seams nor a normal map. Average
// nearby skin normals in bind space, including coincident vertices on UV
// seams. The lookup is built once, only if the form is actually selected.
function studyNormals(source, trunk) {
  const cells = new Map(),
    points = [];
  const width = 0.03;
  const key = (x, y, z) => x * 8192 + y * 64 + z;
  for (let k = 0; k < source.length; k += 3) {
    const x = source[k],
      y = source[k + 1],
      z = source[k + 2];
    if (trunk[k / 3] < 0.35 || y < 0.92 || y > 1.42) continue;
    const id = key(Math.floor(x / width), Math.floor(y / width), Math.floor(z / width));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(k);
    const amount = smooth((y - 0.94) / 0.06) * smooth((1.414 - y) / 0.065);
    if (amount > 0) points.push({ k, id, amount });
  }
  const neighbors = [],
    weights = [];
  for (const point of points) {
    const { k, id } = point;
    point.start = neighbors.length;
    let total = 0;
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const cell = cells.get(id + key(x, y, z));
          if (!cell) continue;
          for (const j of cell) {
            const d =
              (source[k] - source[j]) ** 2 +
              (source[k + 1] - source[j + 1]) ** 2 +
              (source[k + 2] - source[j + 2]) ** 2;
            if (d >= width * width) continue;
            const w = (1 - d / (width * width)) ** 2;
            total += w;
            neighbors.push(j);
            weights.push(w);
          }
        }
    point.end = neighbors.length;
    for (let i = point.start; i < point.end; i++) weights[i] /= total;
  }
  const tmp = new Float32Array(source.length);
  return (normal) => {
    for (const { k } of points) {
      // The turned-under edge of the original sports top has an inward
      // winding. Projecting it onto the study form preserves that winding.
      if (source[k + 2] > 0.06 && source[k + 1] > 1.02 && source[k + 1] < 1.31 && normal[k + 2] < 0) {
        normal[k] *= -1;
        normal[k + 1] *= -1;
        normal[k + 2] *= -1;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      tmp.set(normal);
      for (const { k, amount, start, end } of points) {
        let x = 0,
          y = 0,
          z = 0;
        for (let i = start; i < end; i++) {
          const j = neighbors[i],
            w = weights[i];
          x += tmp[j] * w;
          y += tmp[j + 1] * w;
          z += tmp[j + 2] * w;
        }
        const scale = amount / Math.max(1e-6, Math.sqrt(x * x + y * y + z * z));
        normal[k] = tmp[k] * (1 - amount) + x * scale;
        normal[k + 1] = tmp[k + 1] * (1 - amount) + y * scale;
        normal[k + 2] = tmp[k + 2] * (1 - amount) + z * scale;
      }
    }
  };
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
    // GLB attributes can be interleaved with weights and UVs. Only the
    // writable position and normal buffers change on the animation loop.
    for (const key of ["position", "normal"]) {
      const src = geometry.attributes[key];
      const attr = new Float32BufferAttribute(new Float32Array(3 * src.count), 3);
      for (let i = 0; i < src.count; i++) attr.setXYZ(i, src.getX(i), src.getY(i), src.getZ(i));
      geometry.setAttribute(key, attr.setUsage(DynamicDrawUsage));
    }
    this.spine = mesh.skeleton.getBoneByName("Spine");
    this.spineInverse = this.spine.matrixWorld.clone().invert();
    this.chest = new Matrix4();
    this.wire = new SkinnedMesh(
      geometry,
      new MeshBasicMaterial({
        color: 0x80dbea,
        transparent: true,
        opacity: 0.18,
        wireframe: true,
        depthWrite: false,
      }),
    );
    this.wire.frustumCulled = false;
    this.wire.bind(mesh.skeleton, mesh.bindMatrix);
    this.wire.visible = false;
    mesh.add(this.wire);
    const { position, skinWeight, skinIndex } = geometry.attributes;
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
    const pos = this.mesh.geometry.attributes.position;
    pos.array.set(this.original);
    const reach = 1000 * rest[0][44];
    // Calibrate projection and lateral fullness to the fit's standing N3.
    // Falloff to the clavicle, side seam and abdomen keeps the ribs stable.
    const extra = Math.max(-29, Math.min(55, reach - 100 + (Math.cbrt(volume / 400) - 1) * 26));
    const form = this.form;
    this.bindings = [];
    this.volume = volume;
    this.rest = rest;
    this.garment?.dispose();
    this.garment = null;
    for (let i = 0; i < pos.count; i++) {
      const k = 3 * i;
      const x = this.original[k] * 1000,
        y = this.original[k + 1] * 1000 - y0,
        z = this.original[k + 2] * 1000 - z0;
      if (y < -190 || y > 193 || Math.abs(x) > 182 || z < -47 || this.trunk[i] < 0.08) continue;
      const front = smooth((z + 30) / 108) * smooth((171 - Math.abs(x)) / 55) * smooth((y + 120) / 74);
      const center = Math.abs(x) - 76;
      const w = front * Math.exp(-0.5 * ((center / 53) ** 2 + ((y - 12) / 51) ** 2)) * this.trunk[i];
      const side = smooth((z + 42) / 98) * smooth((179 - Math.abs(x)) / 36) * this.trunk[i];
      const expand = side * extra * Math.exp(-0.5 * ((center / 63) ** 2 + ((y - 9) / 59) ** 2));
      const xx = x + Math.sign(x) * smooth(Math.abs(x) / 99) * expand * 0.48;
      const yy = y + expand * (0.36 * Math.tanh((y - 9) / 43) - 0.1);
      // The study forms are intentionally smooth. Fair the ridges of
      // the baked clothing into a smooth, non-textured training surface.
      const edge =
        smooth((z + 25) / 68) *
        smooth((159 - Math.abs(x)) / 54) *
        smooth((y + 174) / 65) *
        smooth((166 - y) / 64) *
        this.trunk[i];
      const rib = 76 - 0.00015 * y * y - 0.0022 * x * x - 62 * smooth((y - 42) / 105);
      const dome =
        55 *
        (Math.exp(-0.5 * ((x - 76) / 43) ** 2) + Math.exp(-0.5 * ((x + 76) / 43) ** 2)) *
        Math.exp(-0.5 * ((y - 9) / 47) ** 2);
      const zz = z + extra * w + (form ? edge * (rib + dome - z) : 0);
      pos.setXYZ(i, xx / 1000, (yy + y0) / 1000, (zz + z0) / 1000);
      const weights = bind(xx, yy, zz, rest);
      if (weights.length) this.bindings.push([k, weights]);
    }
    this.base = pos.array.slice();
    this.mesh.geometry.computeVertexNormals();
    pos.needsUpdate = true;
  }

  surface(net) {
    this.uniforms.nrNet.value = net ? 1 : 0;
    this.wire.visible = net;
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
    const form = outfit === "tape" || outfit === "form";
    if (form !== !!this.form) {
      this.form = form;
      this.fit(this.rest, this.volume);
    }
    const { geometry } = this.mesh;
    const pos = geometry.attributes.position;
    for (const [k, weights] of this.bindings) {
      let x = 0,
        y = 0,
        z = 0;
      for (const [index, w] of weights) {
        const d = moved[index >= 19 ? 1 : 0],
          i = 3 * (index % 19);
        x += d[i] * w;
        y += d[i + 1] * w;
        z += d[i + 2] * w;
      }
      pos.array[k] = this.base[k] + x;
      pos.array[k + 1] = this.base[k + 1] + y;
      pos.array[k + 2] = this.base[k + 2] + z;
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    if (form) {
      this.soften ??= studyNormals(this.original, this.trunk);
      this.soften(geometry.attributes.normal.array);
    }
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

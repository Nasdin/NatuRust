// One skin and one skeleton for every shot. Sample the actual bone motion
// in rig space. A camera orbit never contributes to measured accelerations.
import { Matrix4, Quaternion, Vector3 } from "three";
import { Paths } from "./stage.js";

const regions = [
  ["LeftShoulder", 162, 1320, -18],
  ["RightShoulder", -162, 1320, -18],
  ["LeftArm", 203, 1190, -33],
  ["RightArm", -203, 1190, -33],
  ["LeftForeArm", 290, 1030, -11],
  ["RightForeArm", -290, 1030, -11],
  ["Spine02", 0, 985, 93],
  ["Spine01", 0, 1155, -83],
  ["Hips", 90, 790, -66],
  ["Hips", -90, 790, -66],
  ["LeftUpLeg", 86, 635, 33],
  ["RightUpLeg", -86, 635, 33],
  ["LeftLeg", 117, 326, -65],
  ["RightLeg", -117, 326, -65],
];
const stride = regions.length * 3;
function smooth(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
}
const bell = (x, y, width) => smooth(1 - Math.abs(x - y) / width);

function influences(actor) {
  const map = regions.map(() => []);
  const { original: p, trunk } = actor;
  for (let k = 0; k < p.length; k += 3) {
    const x = 1000 * p[k],
      h = 1000 * p[k + 1],
      z = 1000 * p[k + 2],
      u = Math.abs(x);
    const side = x < 0 ? 1 : 0,
      arm = 1 - trunk[k / 3];
    const add = (n, w) => {
      if (w > 0.0001) map[n].push(k, w);
    };
    const upper = smooth((u - 92) / 71);
    add(side, bell(h, 1320, 94) * upper * smooth((240 - u) / 40));
    add(2 + side, bell(h, 1192, 147) * arm * (0.52 + 0.48 * smooth((-z + 25) / 87)));
    add(4 + side, bell(h, 1036, 104) * arm);
    if (h > 625 && u < 203 && arm < 0.99) {
      add(6, bell(h, 982, 143) * smooth((z + 27) / 99) * trunk[k / 3]);
      add(7, bell(h, 1162, 212) * smooth((-z - 9) / 58) * trunk[k / 3]);
      add(8 + side, bell(h, 796, 139) * smooth((28 - z) / 93) * smooth(u / 65) * trunk[k / 3]);
    }
    if (h < 784 && u < 205) {
      add(10 + side, bell(h, 636, 155) * smooth(u / 49) * (0.67 + 0.33 * smooth((z + 18) / 87)));
      add(12 + side, bell(h, 332, 168) * (0.5 + 0.5 * smooth((-z - 12) / 78)));
    }
  }
  return map.map((m) => Float32Array.from(m));
}

export class BodyMotion {
  constructor(actor, api) {
    this.actor = actor;
    this.api = api;
    this.paths = new Paths(api);
    this.fields = new Map();
    this.weights = influences(actor);
    this.row = new Float64Array(stride);
    const skeleton = actor.mesh.skeleton;
    this.bones = regions.map(([name, ...coords]) => {
      const bone = skeleton.getBoneByName(name);
      const local = new Vector3(...coords)
        .multiplyScalar(0.001)
        .applyMatrix4(actor.mesh.bindMatrix)
        .applyMatrix4(skeleton.boneInverses[skeleton.bones.indexOf(bone)]);
      return { bone, local, bind: bone.getWorldQuaternion(new Quaternion()) };
    });
    // Reserve scratch before the host hands us any WASM-backed views.
    api.motion_buffer(640);
    this.ptr = api.refine_buffer();
    this.sleevePtr = api.sleeve_buffer();
    this.profilePtr = api.sleeve_profile();
    this.swing = new Float64Array(6);
    this.panel = new Float64Array(315);
  }
  cycle(motion, arms) {
    const { api, actor, paths, bones } = this;
    const n = api.clip_len(motion),
      duration = n * api.interval(motion);
    const count = Math.max(1, Math.min(640, Math.round(duration * 40)));
    const dt = duration / count;
    const { group } = actor;
    const prev = group.position.clone(),
      q = group.quaternion.clone();
    const samples = [];
    const rotation = new Matrix4();
    for (let i = 0; i < count; i++) {
      const { path, phase } = paths.at(motion, Math.round((n * i) / count) + 1);
      if (motion === 0 || motion === 7) {
        group.quaternion.identity();
        group.position.set(0, 0, 0);
      } else {
        group.rotation.set(path.pitch, path.yaw, path.roll, "YXZ");
        group.position.set(path.x, path.y, path.z);
      }
      if (!actor.exercise.apply(motion, phase, path)) actor.placeArms(path.arm, arms);
      group.updateMatrixWorld(true);
      samples.push(
        bones.map(({ bone, local, bind }) => {
          const center = local.clone().applyMatrix4(bone.matrixWorld);
          const inverse = new Quaternion()
            .setFromRotationMatrix(rotation.extractRotation(bone.matrixWorld))
            .invert();
          return { center, inverse: inverse.premultiply(bind) };
        }),
      );
    }
    group.position.copy(prev);
    group.quaternion.copy(q);
    const address = api.motion_buffer(count);
    if (!address) throw new Error("Could not reserve the rig motion buffer.");
    const input = new Float64Array(api.memory.buffer, address, count * stride);
    const acceleration = new Vector3();
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < bones.length; k++) {
        const { center, inverse } = samples[i][k];
        // A centred second difference with a binomial prefilter reduces
        // motion-capture quantisation. Differentiate in the world frame.
        acceleration
          .copy(center)
          .multiplyScalar(2)
          .sub(samples[(i + 2) % count][k].center)
          .sub(samples[(i + 2 * count - 2) % count][k].center)
          .multiplyScalar(0.001 / (4 * dt * dt));
        acceleration.y -= 9.81;
        acceleration.applyQuaternion(inverse);
        acceleration.y += 9.81;
        acceleration.toArray(input, i * stride + 3 * k);
      }
    }
    if (!api.motion_solve(dt)) throw new Error("Could not integrate the rig.");
    const field = new Float64Array(api.memory.buffer, address, count * stride).slice();
    // Only retain the latest arm spread for each motion. A slider drag
    // must not cache a separate whole-body cycle for every degree.
    const swingAddress = api.sleeve_motion();
    const swing = new Float64Array(api.memory.buffer, swingAddress, count * 6).slice();
    this.fields.set(motion, { arms, field, swing });
    return field;
  }

  sample({ motion, follow, softness = 1.5, arms = 24 }, phase, response, liveSwing) {
    const key = follow ? motion : 3;
    const cached = this.fields.get(key);
    const field = cached?.arms === arms ? cached.field : this.cycle(key, arms);
    const n = field.length / stride;
    const p = phase * n;
    const f = p - Math.floor(p);
    const a = Math.floor(p) % n,
      b = (a + 1) % n;
    const gain = Math.sqrt(softness / 1.5);
    const { swing } = this.fields.get(key);
    for (let k = 0; k < 6; k++)
      this.swing[k] = (1 - f) * swing[a * 6 + k] + f * swing[b * 6 + k] + (liveSwing?.[k] ?? 0);
    for (let i = 0; i < stride; i++) {
      this.row[i] =
        gain * ((1 - f) * field[a * stride + i] + f * field[b * stride + i] + (response?.[i] ?? 0));
    }
    return this.row;
  }

  refine(settings, phase, moved, panel, response, liveSwing) {
    const row = this.sample(settings, phase, response, liveSwing);
    if (settings.nedo === false) {
      this.work = 0;
      return { row, moved, panel };
    }
    const { api, ptr } = this;
    if (this.buffer?.buffer !== api.memory.buffer) {
      this.buffer = new Float64Array(api.memory.buffer, ptr, stride + 114 + 315);
      this.control = [
        this.buffer.subarray(stride, stride + 57),
        this.buffer.subarray(stride + 57, stride + 114),
      ];
    }
    const x = this.buffer;
    x.set(row);
    this.control[0].set(moved[0]);
    this.control[1].set(moved[1]);
    // A view change such as a switch to a measurement view must not change
    // the underlying motion. Drape is a physical input, visibility isn't.
    const sheet = panel && settings.feedback !== false && (settings.slack ?? 1) > 0;
    if (sheet) {
      for (let k = 0; k < panel.length; k++) x[stride + 114 + k] = panel[k] * 0.001;
    } else x.fill(0, stride + 114);
    const work = api.refine_iterations(sheet ? (settings.slack ?? 1) : 0, settings.iterations ?? 5);
    if (!Number.isFinite(work)) throw new Error("Invalid deformation input.");
    this.work = work;
    row.set(x.subarray(0, stride));
    if (sheet) for (let k = 0; k < panel.length; k++) this.panel[k] = 1000 * x[stride + 114 + k];
    return { row, moved: this.control, panel: sheet ? this.panel : panel };
  }

  sleeves({ arms, profile }, { nedo, iterations = 5, slack = 1 }) {
    const { api, sleevePtr } = this;
    const out = new Float64Array(api.memory.buffer, sleevePtr, 2 * 5 * 8 * 3);
    new Float64Array(api.memory.buffer, this.profilePtr, profile.length).set(profile);
    // Express the relative motion of each arm and its shoulder in the
    // material frame. The camera is deliberately absent from this mapping.
    const drive = new Vector3(),
      joint = new Vector3();
    for (const [i, arm] of arms.entries()) {
      drive
        .fromArray(this.swing, i * 3)
        .addScaledVector(joint.fromArray(this.row, (2 + i) * 3), 0.55)
        .addScaledVector(joint.fromArray(this.row, i * 3), -0.35)
        .multiplyScalar(slack);
      out[3 * i] = drive.dot(arm.right);
      out[3 * i + 1] = drive.dot(arm.axis);
      out[3 * i + 2] = drive.dot(arm.front);
    }
    this.sleeveWork = api.sleeve_solve(nedo === false || !slack ? 0 : iterations);
    if (!Number.isFinite(this.sleeveWork)) throw new Error("Invalid sleeve prediction.");
    return out;
  }

  apply(positions, row) {
    for (let i = 0; i < regions.length; i++) {
      const w = this.weights[i];
      for (let j = 0; j < w.length; j += 2) {
        const k = w[j],
          weight = w[j + 1];
        positions[k] += weight * row[3 * i];
        positions[k + 1] += weight * row[3 * i + 1];
        positions[k + 2] += weight * row[3 * i + 2];
      }
    }
  }
}

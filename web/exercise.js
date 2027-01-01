// A two-link solve in the character's bind space. The animation and the
// solver both sample the same Rust thorax pose. Units below are mm.
import {
  AnimationMixer,
  Quaternion,
  Vector3,
  Euler,
  Group,
  Mesh,
  MeshStandardMaterial,
  CylinderGeometry,
  CircleGeometry,
  ShaderMaterial,
} from "three";

import { Table, countertopWrist } from "./table.js";

const vec = (...v) => new Vector3(...v);
const rootY = -1193;
const q = () => new Quaternion();
const unit = (a, b) => b.clone().sub(a).normalize();
const position = (b) => b.getWorldPosition(vec());
const orientation = (b) => b.getWorldQuaternion(q());

export function bend(a, b, pole, upper, lower) {
  const forward = b.clone().sub(a);
  const span = forward.length();
  forward.normalize();
  const distance = Math.max(Math.abs(upper - lower) + 0.001, Math.min(span, upper + lower - 0.001));
  const along = (distance * distance + upper * upper - lower * lower) / (2 * distance);
  const radius = Math.sqrt(Math.max(0, upper * upper - along * along));
  const across = pole.clone().addScaledVector(forward, -pole.dot(forward)).normalize();
  return a.clone().addScaledVector(forward, along).addScaledVector(across, radius);
}

class Limb {
  constructor(root, mid, tip) {
    this.root = root;
    this.mid = mid;
    this.tip = tip;
    this.base = position(root);
    this.pivot = position(root.parent);
    this.collar = root.parent.quaternion.clone();
    const joint = position(mid);
    this.end = position(tip);
    this.first = unit(this.base, joint);
    this.second = unit(joint, this.end);
    this.upper = joint.distanceTo(this.base);
    this.lower = joint.distanceTo(this.end);
    this.parent = orientation(root.parent).invert();
    this.a = orientation(root);
    this.b = orientation(mid);
    this.c = orientation(tip);
  }

  aim(target, pole, hand, origin = this.base, parent = this.parent) {
    const span = target.distanceTo(origin);
    if (span > this.upper + this.lower) {
      target = origin.clone().addScaledVector(unit(origin, target), this.upper + this.lower - 0.001);
    }
    const joint = bend(origin, target, pole, this.upper, this.lower);
    this.rotate(origin, joint, target, hand, parent);
  }

  plant(target, pole, inverse, pelvis) {
    const start = this.base
      .clone()
      .sub(this.pivot)
      .applyQuaternion(pelvis.rotation)
      .add(pelvis.position);
    const parent = this.parent.clone().multiply(pelvis.rotation.clone().invert());
    this.aim(target, pole, inverse, start, parent);
  }

  reach(pose, sign, target, hand) {
    const key = sign > 0 ? "left" : "right";
    const protract = q().setFromEuler(
      new Euler(0, -sign * pose[key + "Turn"], sign * pose[key + "Rise"], "YXZ"),
    );
    // Move the shoulder socket with the scapula. Both arm segments and
    // the contact calculation now use the same elbow resolved in Rust.
    this.root.parent.quaternion
      .copy(this.collar)
      .multiply(this.parent)
      .multiply(protract)
      .multiply(this.parent.clone().invert());
    const base = this.base.clone().sub(this.pivot).applyQuaternion(protract).add(this.pivot);
    const joint = vec(pose[key + "X"], pose[key + "Y"], pose[key + "Z"]);
    this.rotate(base, joint, target, hand, this.parent.clone().multiply(protract.invert()));
  }

  rotate(base, joint, target, hand, parent) {
    const a = q().setFromUnitVectors(this.first, unit(base, joint));
    const b = q().setFromUnitVectors(this.second, unit(joint, target));
    this.root.quaternion.copy(parent).multiply(a).multiply(this.a);
    this.mid.quaternion.copy(this.a).invert().multiply(a.invert()).multiply(b).multiply(this.b);
    this.tip.quaternion.copy(this.b).invert().multiply(b.invert()).multiply(hand).multiply(this.c);
  }
}

// The hand mesh has no finger joints. Rotate the whole palm so the
// forefinger points forward and the palm faces the supporting surface.
function palmDown(sign) {
  const normal = vec(-sign, -0.23, -0.12).normalize();
  const level = q().setFromUnitVectors(normal, vec(0, -1, 0));
  const axis = vec(sign * 0.21, -1, 0.16).applyQuaternion(level);
  return q()
    .setFromAxisAngle(vec(0, 1, 0), sign * 0.1 - Math.atan2(axis.x, axis.z))
    .multiply(level);
}

// Solve downwards from the tracked rib cage. Distribute the bend between
// the lumbar joints and the hips while leaving the pose above them intact.
class Lumbar {
  constructor(skeleton) {
    this.chain = ["Hips", "Spine02", "Spine01"].map((name) => {
      const bone = skeleton.getBoneByName(name);
      return {
        bone,
        p: position(bone),
        frame: orientation(bone),
        parent: orientation(bone.parent).invert(),
      };
    });
    this.local = this.chain[0].bone.parent.matrixWorld.clone().invert();
  }
  place(inverse) {
    const [hip, lower, chest] = this.chain;
    const rotation = q().slerp(inverse, 0.82);
    const waist = q().slerp(inverse, 0.43);
    const position = lower.p
      .clone()
      .sub(chest.p)
      .applyQuaternion(waist)
      .add(chest.p)
      .add(hip.p.clone().sub(lower.p).applyQuaternion(rotation));
    hip.bone.position.copy(position).applyMatrix4(this.local);
    const frames = [q(), rotation, waist, q()];
    for (const [i, { bone, parent, frame }] of this.chain.entries()) {
      bone.quaternion
        .copy(parent)
        .multiply(frames[i].clone().invert())
        .multiply(frames[i + 1])
        .multiply(frame);
    }
    return { position, rotation };
  }
}

export class Exercise {
  constructor(figure, skeleton, clips) {
    figure.updateMatrixWorld(true);
    this.mixer = new AnimationMixer(figure);
    this.tracks = new Map();
    for (const clip of clips) {
      // The source omits the final sample of each period. Interpolate
      // through the wrap instead of snapping from the last key to zero.
      for (const track of clip.tracks) {
        if (track.times.length <= 1) continue;
        track.times = Float32Array.from([...track.times, clip.duration + 1 / 24]);
        const n = track.values.length / (track.times.length - 1);
        track.values = Float32Array.from([...track.values, ...track.values.slice(0, n)]);
      }
      clip.resetDuration();
      this.tracks.set(clip.name, this.mixer.clipAction(clip));
    }
    this.hips = skeleton.getBoneByName("Hips");
    this.lumbar = new Lumbar(skeleton);
    this.head = skeleton.getBoneByName("Head");
    this.neck = skeleton.getBoneByName("neck");
    this.neckRest = this.neck.quaternion.clone();
    this.neckFrame = orientation(this.neck.parent).invert();
    this.headFrame = orientation(this.head);
    this.headRest = this.head.quaternion.clone();
    this.bind = skeleton.bones.map((b) => [
      b,
      b.position.clone(),
      b.quaternion.clone(),
      b.scale.clone(),
    ]);
    const limb = (side, ...names) => new Limb(...names.map((n) => skeleton.getBoneByName(side + n)));
    this.sides = ["Left", "Right"].map((side, i) => ({
      sign: i === 0 ? 1 : -1,
      leg: limb(side, "UpLeg", "Leg", "Foot"),
      arm: limb(side, "Arm", "ForeArm", "Hand"),
    }));
  }

  apply(motion, phase, pose) {
    if (this.baseline != null) {
      this.hips.position.y = this.baseline;
      this.baseline = null;
    }
    if (motion !== this.motion) {
      this.mixer.stopAllAction();
      this.motion = motion;
      for (const [bone, p, r, s] of this.bind) {
        bone.position.copy(p);
        bone.quaternion.copy(r);
        bone.scale.copy(s);
      }
      this.action =
        motion === 0 ? this.tracks.get("run") : motion === 7 ? this.tracks.get("walk") : null;
      this.action?.reset().play();
    }
    if (this.action) {
      this.mixer.setTime(this.action.getClip().duration * phase);
      // The authored clips use centimetres and have a slight floor bias.
      // Only compensate the root, preserving the run's airborne interval.
      this.baseline = this.hips.position.y;
      this.hips.position.y -= motion === 0 ? 1.34 : 2.5;
      return true;
    }
    if (![4, 5, 6, 8, 9, 10].includes(motion)) return false;
    const inverse = q()
      .setFromEuler(new Euler(pose.pitch, pose.yaw, pose.roll, "YXZ"))
      .invert();
    const local = (v) => v.sub(vec(pose.x, pose.y, pose.z)).applyQuaternion(inverse);
    const pelvis = motion === 10 ? this.lumbar.place(inverse) : null;
    if (motion === 10) {
      // Split the world-space target between the cervical joints. Looking
      // at the working hand must not twist the whole neck from one point.
      const gaze = q().setFromEuler(new Euler(pose.headPitch, pose.headYaw, pose.headRoll, "YXZ"));
      const correction = inverse.clone().multiply(gaze);
      const neck = q().slerp(correction, 0.38);
      this.neck.quaternion
        .copy(this.neckFrame)
        .multiply(neck)
        .multiply(this.neckFrame.clone().invert())
        .multiply(this.neckRest);
      this.head.quaternion
        .copy(this.neck.quaternion)
        .invert()
        .multiply(this.neckFrame)
        .multiply(correction)
        .multiply(this.headFrame);
    } else if (motion === 4 || motion === 6) {
      const lookDown = motion === 6 ? 0.09 - 0.17 * Math.cos(phase * 2 * Math.PI) : -0.36 * pose.pitch;
      this.head.quaternion.copy(this.headRest).multiply(q().setFromAxisAngle(vec(1, 0, 0), lookDown));
    }
    for (const { sign, arm, leg } of this.sides) {
      if (motion !== 9) {
        const foot = local(leg.end.clone().add(vec(0, pose.lift || 0, pelvis ? 84 : 0)));
        const pole = vec(0, 0, 1).applyQuaternion(inverse);
        if (pelvis) leg.plant(foot, pole, inverse, pelvis);
        else leg.aim(foot, pole, inverse);
      }
      if (motion === 6 || motion === 10) {
        const wrist = local(vec(...countertopWrist(pose, sign)));
        const palm = inverse.clone().multiply(palmDown(sign));
        if (motion === 10) arm.reach(pose, sign, wrist, palm);
        else arm.aim(wrist, vec(sign * 0.63, -0.52, -1).applyQuaternion(inverse), palm);
      } else if (motion === 9) {
        // The inherited bind pose has slightly asymmetric palm thickness.
        const palmHeight = sign > 0 ? 19 : 28;
        const wrist = local(vec(sign * 215, rootY + palmHeight, 602));
        const pole = vec(sign * 0.78, 0.02, -1).applyQuaternion(inverse);
        const palm = palmDown(sign);
        arm.aim(wrist, pole, inverse.clone().multiply(palm));
      }
    }
    return motion === 9 || motion === 6 || motion === 10;
  }
}

export function platform() {
  const group = new Group();
  const side = new Mesh(
    new CylinderGeometry(1.28, 1.3, 0.026, 96),
    new MeshStandardMaterial({ color: 0x34424d, roughness: 0.85 }),
  );
  side.scale.setScalar(1000);
  side.position.y = rootY - 13;
  group.add(side);
  const shadow = new Mesh(
    new CircleGeometry(1, 64),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { strength: { value: 1 } },
      vertexShader:
        "varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "uniform float strength; varying vec2 v; void main(){gl_FragColor=vec4(0.,.008,.019,.66*strength*pow(max(0.,1.-dot(v,v)),2.));}",
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = rootY + 2;
  group.add(shadow);
  const table = new Table();
  group.add(table.group);
  return { group, shadow, side, table };
}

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
import { tableMotion } from "./path.js";
import { Sole, gaitClearance } from "./sole.js";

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

  // Correct just the stance leg. The original joint plane sets the bend
  // direction. Transport the authored twists and keep the foot orientation
  // so the toe animation, pelvis and measured upper-body drive survive.
  ground(up, dy) {
    if (Math.abs(dy) < 1e-5) return;
    const hip = position(this.root),
      knee = position(this.mid),
      ankle = position(this.tip);
    const target = ankle.clone().addScaledVector(up, dy);
    const next = bend(hip, target, unit(hip, knee), hip.distanceTo(knee), knee.distanceTo(ankle));
    const a = q().setFromUnitVectors(unit(hip, knee), unit(hip, next)).multiply(orientation(this.root));
    const b = q()
      .setFromUnitVectors(unit(knee, ankle), unit(next, target))
      .multiply(orientation(this.mid));
    const c = orientation(this.tip);
    this.root.quaternion.copy(orientation(this.root.parent).invert()).multiply(a);
    this.mid.quaternion.copy(a.invert()).multiply(b);
    this.tip.quaternion.copy(b.invert()).multiply(c);
  }

  // Convert the source sprint to a jog by bringing a high recovering
  // heel down under the pelvis. The stance foot keeps its authored
  // transform. Solve in the hip frame, independently of camera and outfit.
  stride(sign) {
    const thigh = this.parent.clone().invert().multiply(this.root.quaternion);
    const shin = thigh.clone().multiply(this.mid.quaternion);
    const upper = this.first.clone().applyQuaternion(this.a.clone().invert()).applyQuaternion(thigh);
    const lower = this.second.clone().applyQuaternion(this.b.clone().invert()).applyQuaternion(shin);
    const end = this.base.clone().addScaledVector(upper, this.upper).addScaledVector(lower, this.lower);
    const lift = end.y - rootY - 210;
    if (lift <= 0) return;
    const pitch = Math.min(1, lift / 140);
    const mix = pitch * pitch * (3 - 2 * pitch);
    const goal = end.clone();
    goal.y -= 0.69 * lift * mix;
    goal.x += (this.base.x - goal.x) * 0.59 * mix;
    goal.z += (this.base.z - goal.z) * 0.155 * mix;
    const span = (this.upper + this.lower - 22) ** 2;
    const low =
      this.base.y -
      Math.sqrt(Math.max(1, span - (goal.x - this.base.x) ** 2 - (goal.z - this.base.z) ** 2));
    goal.y = 0.5 * (goal.y + low + Math.hypot(goal.y - low, 22));
    const joint = bend(this.base, goal, vec(0.03 * sign, 0, 1), this.upper, this.lower);
    const a = thigh.clone().multiply(this.a.clone().invert());
    const b = shin.clone().multiply(this.b.clone().invert());
    const knee = q().setFromUnitVectors(upper, unit(this.base, joint));
    const ankle = q().setFromUnitVectors(lower, unit(joint, goal));
    const qa = q().slerp(knee, mix).multiply(a).multiply(this.a);
    const qb = q().slerp(ankle, mix).multiply(b).multiply(this.b);
    this.root.quaternion.copy(this.parent).multiply(qa);
    this.mid.quaternion.copy(qa).invert().multiply(qb);
    // The foot retains its relative ankle angle as the shin rotates.
  }

  // Keep the timing of the source run. Its sprinting back-swing can
  // lift an elbow to shoulder level. Retarget that arc in the shoulder
  // frame and let the forearm fold towards the centre on the forward beat.
  jog(sign) {
    const swing = this.first
      .clone()
      .applyQuaternion(this.a.clone().invert())
      .applyQuaternion(this.root.quaternion)
      .applyQuaternion(this.parent.clone().invert());
    const angle = 0.62 * Math.atan2(swing.z, -swing.y) + 0.07;
    const flex = angle + 1.73 + 0.13 * swing.z;
    const above = vec(0.34 * sign, -Math.cos(angle), Math.sin(angle)).normalize();
    const below = vec(-sign * (0.26 + 0.16 * swing.z), -Math.cos(flex), Math.sin(flex)).normalize();
    const joint = this.base.clone().addScaledVector(above, this.upper);
    const target = joint.clone().addScaledVector(below, this.lower);
    const hand = q().setFromUnitVectors(vec(sign * 0.21, -1, 0.16).normalize(), below);
    this.rotate(this.base, joint, target, hand, this.parent);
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
    this.rotate(
      base,
      joint,
      target,
      hand,
      this.parent.clone().multiply(protract.invert()),
      pose.spin !== undefined,
    );
  }

  rotate(base, joint, target, hand, parent, freeHand = false) {
    const a = q().setFromUnitVectors(this.first, unit(base, joint));
    const b = q().setFromUnitVectors(this.second, unit(joint, target));
    if (freeHand) {
      // Share axial rotation with the forearm. Taking the full change of
      // palm orientation at the wrist would collapse its skinned section.
      const axis = unit(joint, target);
      const delta = hand.clone().multiply(b.clone().invert());
      const axial = delta.x * axis.x + delta.y * axis.y + delta.z * axis.z;
      const twist = 2 * Math.atan2(axial * Math.sign(delta.w), Math.abs(delta.w));
      b.premultiply(q().setFromAxisAngle(axis, 0.58 * twist));
    }
    this.root.quaternion.copy(parent).multiply(a).multiply(this.a);
    this.mid.quaternion.copy(this.a).invert().multiply(a.invert()).multiply(b).multiply(this.b);
    this.tip.quaternion.copy(this.b).invert().multiply(b.invert()).multiply(hand).multiply(this.c);
  }
}

// The hand mesh has no finger joints. Rotate the whole palm so the
// forefinger points forward and the palm faces the supporting surface.
export function palmDown(sign) {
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
  // Orientation of the fitted waist seam between the hips and lower spine.
  // Return the rotation into the cross-section plane, in figure space.
  section(height) {
    const [hip, lower] = this.chain;
    const fraction = (lower.p.y - rootY - height) / (lower.p.y - hip.p.y);
    return q()
      .slerpQuaternions(this.waist, this.rotation, Math.max(0, Math.min(1, fraction)))
      .invert();
  }
  place(inverse) {
    const [hip, lower, chest] = this.chain;
    const rotation = q().slerp(inverse, 0.82);
    const waist = q().slerp(inverse, 0.43);
    this.rotation = rotation;
    this.waist = waist;
    this.upright = inverse.clone().invert();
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

function danceStep({ sign, leg, sole }, pose, pelvis, inverse, local) {
  // Transfer weight to the right forefoot, lift the free leg, then step
  // back out. Both feet return to the regular stance between turns.
  const { spin, pivot, trail } = pose;
  const right = sign < 0;
  const shift = right ? pivot : trail;
  const pitch = shift * (right ? 0.3 : 0.47);
  const lift = right ? 4 * 32 * pivot * (1 - pivot) : 86 * trail;
  const offset = right ? -sole.pivotDepth() : -178;
  const foot = vec(
    leg.end.x * (1 - (right ? pivot : 0.13 * trail)),
    rootY + sole.ankleHeight(pitch) + lift,
    (leg.end.z + 40 + 52) * (1 - shift) + offset * shift,
  );
  const turn = q().setFromAxisAngle(vec(0, 1, 0), spin);
  foot.applyQuaternion(turn).z -= 52;
  const ankle = inverse.clone().multiply(turn);
  const pole = vec(0.1 * sign, 0, 1).applyQuaternion(ankle);
  if (shift === 0) sole.support(leg, pelvis, local(foot), pole, inverse);
  else leg.plant(local(foot), pole, ankle.multiply(q().setFromAxisAngle(vec(1, 0, 0), pitch)), pelvis);
}

export class Exercise {
  constructor(figure, mesh, clips) {
    const { skeleton } = mesh;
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
    for (const side of this.sides) side.sole = new Sole(mesh, side.leg, side.sign);
    this.floor = gaitClearance(figure, mesh);
    this.space = figure.parent;
  }

  // Use the exact shoulder correction from glass.rs. The parent here
  // includes the current collar motion, so the pivot stays on the joint.
  makeRoom(turns, chest) {
    const frame = q().setFromRotationMatrix(chest).normalize();
    for (const [i, { arm }] of this.sides.entries()) {
      const turn = turns[i];
      if (!turn) continue;
      const axes = orientation(arm.root.parent).invert().multiply(frame);
      const delta = q().setFromEuler(new Euler(0, turn, 0.4 * turn, "YXZ"));
      const local = axes.clone().multiply(delta).multiply(axes.invert());
      arm.root.quaternion.premultiply(local);
    }
  }

  apply(motion, phase, pose) {
    this.bend = null;
    if (this.baseline != null) {
      this.hips.position.y = this.baseline;
      this.baseline = null;
    }
    if (motion !== this.motion) {
      this.mixer.stopAllAction();
      this.sourcePose = null;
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
      // The mixer skips unchanged tracks on a paused frame. Restore the
      // source rotations first so the retargeting cannot accumulate.
      if (this.sourcePose) {
        for (const [bone, rotation] of this.sourcePose) bone.quaternion.copy(rotation);
      }
      this.mixer.setTime(this.action.getClip().duration * phase);
      this.sourcePose = this.sides.flatMap(({ arm, leg }) =>
        [arm.root, arm.mid, arm.tip, leg.root, leg.mid, leg.tip].map((bone) => [
          bone,
          bone.quaternion.clone(),
        ]),
      );
      if (motion === 0) {
        for (const { arm, leg, sign } of this.sides) {
          arm.jog(sign);
          leg.stride(sign);
        }
      }
      // A constant root calibration (clip units are cm) leaves room for a
      // bent knee at full extension. Do not push the head up and down to
      // follow the difference in ankle height as the supporting foot changes.
      this.baseline = this.hips.position.y;
      this.hips.position.y -= motion === 0 ? 1.34 : 2.85;
      const feet = this.floor();
      const clearance = Math.min(...feet) - rootY;
      const t = motion === 0 ? Math.min(1, Math.max(0, clearance / 12)) : 0;
      const up = vec(0, 1, 0).transformDirection(this.space.matrixWorld);
      for (const [i, side] of this.sides.entries()) {
        const f = Math.min(1, Math.max(0, (feet[i] - rootY - clearance) / 42));
        side.leg.ground(up, -clearance * (1 - t * t * (3 - 2 * t)) * (1 - f * f * (3 - 2 * f)));
      }
      return true;
    }
    const table = tableMotion(motion);
    const dance = motion === 2;
    const stance = table || dance || [1, 4, 5, 11].includes(motion);
    if (!stance && motion !== 8 && motion !== 9) return false;
    const inverse = q()
      .setFromEuler(new Euler(pose.pitch, pose.yaw, pose.roll, "YXZ"))
      .invert();
    const local = (v) => v.sub(vec(pose.x, pose.y, pose.z)).applyQuaternion(inverse);
    const lower = dance
      ? inverse
          .clone()
          .multiply(q().setFromEuler(new Euler(0, pose.spin + pose.hipYaw, pose.hipRoll, "YXZ")))
      : inverse;
    const pelvis = stance ? this.lumbar.place(lower) : null;
    if (stance) this.bend = this.lumbar;
    if (table || dance) {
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
    } else if (motion === 4) {
      const lookDown = -0.36 * pose.pitch;
      this.head.quaternion.copy(this.headRest).multiply(q().setFromAxisAngle(vec(1, 0, 0), lookDown));
    }
    for (const side of this.sides) {
      const { sign, arm, leg, sole } = side;
      if (dance) {
        danceStep(side, pose, pelvis, inverse, local);
        const key = sign > 0 ? "left" : "right";
        const wrist = vec(pose[key + "WristX"], pose[key + "WristY"], pose[key + "WristZ"]);
        const palm = q().setFromEuler(
          new Euler(pose[key + "Pitch"], pose[key + "Yaw"], pose[key + "Bank"], "ZYX"),
        );
        arm.reach(pose, sign, wrist, palm.multiply(palmDown(sign)));
        continue;
      }
      if (motion !== 9) {
        const step = table ? 84 : stance ? 40 : 0;
        const foot = local(leg.end.clone().add(vec(0, pose.lift || 0, step)));
        const pole = vec(0, 0, 1).applyQuaternion(inverse);
        if (table) leg.plant(foot, pole, inverse, pelvis);
        else if (stance) sole.support(leg, pelvis, foot, pole, inverse);
        else leg.aim(foot, pole, inverse);
      }
      if (table) {
        const wrist = local(vec(...countertopWrist(pose, sign)));
        const palm = inverse.clone().multiply(palmDown(sign));
        arm.reach(pose, sign, wrist, palm);
      } else if (motion === 9) {
        // The inherited bind pose has slightly asymmetric palm thickness.
        const palmHeight = sign > 0 ? 19 : 28;
        const wrist = local(vec(sign * 215, rootY + palmHeight, 602));
        const pole = vec(sign * 0.78, 0.02, -1).applyQuaternion(inverse);
        const palm = palmDown(sign);
        arm.aim(wrist, pole, inverse.clone().multiply(palm));
      }
    }
    return motion === 9 || table || dance;
  }
}

export function platform() {
  const group = new Group();
  const side = new Mesh(
    new CylinderGeometry(1.28, 1.3, 0.026, 96),
    new MeshStandardMaterial({ color: 0x34424d, roughness: 0.85 }),
  );
  side.scale.setScalar(1000);
  side.receiveShadow = true;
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
        "uniform float strength; varying vec2 v; void main(){gl_FragColor=vec4(0.,.008,.019,.38*strength*pow(max(0.,1.-dot(v,v)),2.));}",
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = rootY + 2;
  group.add(shadow);
  const table = new Table();
  group.add(table.group);
  return { group, shadow, side, table };
}

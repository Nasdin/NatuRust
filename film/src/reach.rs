//! Retarget motion to the skinned avatar, in bind-space mm.
//! The solver and the renderer use the same arm segments for contact.
//! The avatar has shorter arms than the generic WipeFrame skeleton.
use crate::{TABLE_HEIGHT, WipeFrame};
use naturust::Vec3;
use std::array::from_fn;

#[derive(Clone, Copy)]
pub struct Reach {
    pub turn: f64,
    pub rise: f64,
    pub shoulder: Vec3,
    pub elbow: Vec3,
    pub wrist: Vec3,
}

fn local_wrist(pose: &WipeFrame, side: usize) -> Vec3 {
    let [x, y, z, pitch, yaw, roll] = pose.torso;
    let [px, _, pz] = pose.arms[1 - side][2];
    // The palms have different thicknesses. The moving hand also rests
    // on a 12 mm towel. Use the same worktop as the source trajectory.
    let py = TABLE_HEIGHT * 1000. + if side == 0 { 19. } else { 28. + 12. };
    let (dx, dy, dz) = (1000. * (px - x), py - 1000. * y, 1000. * (pz - z));
    let (a, b) = pitch.sin_cos();
    let (c, d) = yaw.sin_cos();
    let (e, f) = roll.sin_cos();
    let right = d * dx - c * dz;
    let forward = c * dx + d * dz;
    let up = b * dy + a * forward;
    [f * right + e * up, f * up - e * right, b * forward - a * dy]
}

impl Reach {
    // See tools/pack_arms.mjs. These CC0 skeleton samples are relative to
    // the moving thorax. Each signed coordinate uses units of 1/32 mm.
    pub(super) fn unpack(data: &[u8], count: usize) -> Vec<[Self; 2]> {
        assert_eq!(data.len(), count * 36);
        data.as_chunks::<36>()
            .0
            .iter()
            .map(|sample| {
                from_fn(|side| {
                    let joint = |j: usize| {
                        from_fn(|k| {
                            let i = side * 18 + j * 6 + k * 2;
                            f64::from(i16::from_le_bytes([sample[i], sample[i + 1]])) / 32.
                        })
                    };
                    Self {
                        turn: 0.,
                        rise: 0.,
                        shoulder: joint(0),
                        elbow: joint(1),
                        wrist: joint(2),
                    }
                })
            })
            .collect()
    }

    /// The adjustable arm rig. Rotate the bind chain about its shoulder
    /// in the same order as the two axes in Athlete.placeArms.
    pub fn spread(degrees: f64, swing: f64) -> [Self; 2] {
        from_fn(|side| {
            let sign = 1. - 2. * side as f64;
            let (shoulder, elbow, wrist) = if side == 0 {
                (
                    [177.223113, 114.54144, -94.523158],
                    [253.340713, -95.680584, -98.487073],
                    [383.817889, -276.903413, -42.937656],
                )
            } else {
                (
                    [-167.087481, 118.165473, -94.569444],
                    [-261.321452, -99.291418, -94.721703],
                    [-388.175619, -284.146569, -34.166086],
                )
            };
            let (s, c) = (sign * (degrees - 27.).to_radians()).sin_cos();
            let (a, b) = (-sign * swing * 0.39).sin_cos();
            let rotate = |p: Vec3| {
                let [x, y, z] = crate::elastic::sub(p, shoulder);
                let up = s * x + c * y;
                [
                    shoulder[0] + c * x - s * y,
                    shoulder[1] + b * up - a * z,
                    shoulder[2] + a * up + b * z,
                ]
            };
            Self {
                turn: 0.,
                rise: 0.,
                shoulder,
                elbow: rotate(elbow),
                wrist: rotate(wrist),
            }
        })
    }

    fn socket(side: usize, turn: f64, rise: f64) -> (Vec3, f64, f64) {
        // Clavicle pivot, offset to humeral head, upper and lower segment
        // lengths. These measurements are from the included rig.
        let (sign, x, y, z, dx, dz, upper, lower) = if side == 0 {
            (
                1., 39.516, 114.541, -62.684, 137.707, -31.839, 223.6133, 230.1125,
            )
        } else {
            (
                -1., -29.347, 118.165, -62.092, -137.740, -32.477, 236.997, 232.2292,
            )
        };
        let (s, c) = turn.sin_cos();
        let (v, h) = rise.sin_cos();
        let shoulder = [
            x + dx * c * h - sign * dz * s,
            y + sign * dx * v,
            z + dx * sign * s * h + dz * c,
        ];
        (shoulder, upper, lower)
    }

    /// A free wrist target and a preferred elbow direction, in thorax space.
    /// Keep the reach inside the two bone lengths even on the shorter arm.
    pub(super) fn aim(side: usize, turn: f64, rise: f64, target: Vec3, pole: Vec3) -> Self {
        use crate::elastic::{dot, sub};
        let (shoulder, upper, lower) = Self::socket(side, turn, rise);
        let delta = sub(target, shoulder);
        let span = dot(delta, delta).sqrt();
        let axis = delta.map(|v| v / span);
        let distance = span.clamp((upper - lower).abs() + 1., upper + lower - 1.);
        let along = (distance * distance + upper * upper - lower * lower) / (2. * distance);
        let radius = (upper * upper - along * along).sqrt();
        let normal = sub(pole, axis.map(|x| x * dot(pole, axis)));
        let scale = radius / dot(normal, normal).sqrt();
        Self {
            turn,
            rise,
            shoulder,
            elbow: from_fn(|i| shoulder[i] + along * axis[i] + scale * normal[i]),
            wrist: from_fn(|i| shoulder[i] + distance * axis[i]),
        }
    }

    pub(super) fn solve(pose: &WipeFrame, side: usize) -> Self {
        let wrist = local_wrist(pose, side);
        let sign = 1. - 2. * side as f64;
        let lateral = sign * wrist[0];
        let turn =
            0.295 + (wrist[2] - 305.) * 0.00155 - ((lateral - 120.) * 0.0013).clamp(-0.12, 0.09);
        // The sternum stays anchored as the scapula glides forward. Let
        // the shoulder rise with the reach and settle with a closer hand
        // instead of keeping the whole upper chest in a shrug.
        let rise = 0.195 + ((wrist[2] - 305.) * 0.00125).clamp(-0.07, 0.155);
        let (shoulder, upper, lower) = Self::socket(side, turn, rise);
        // Intersection of the two bone-length spheres. Select the lower
        // point of that circle, limiting the medial swing around the ribs.
        let offset: Vec3 = from_fn(|k| wrist[k] - shoulder[k]);
        let distance = offset.iter().map(|d| d * d).sum::<f64>().sqrt();
        let axis = offset.map(|v| v / distance);
        let along = (distance * distance + upper * upper - lower * lower) / (2. * distance);
        let radius = (upper * upper - along * along).max(0.).sqrt();
        let flat = axis[1].hypot(axis[2]);
        // A braced arm tucks under the shoulder. The wiping elbow
        // opens as its wrist sweeps away from the centre of the table.
        let target = sign * (132. + 0.41 * (lateral - 90.).max(0.));
        let across = ((target - shoulder[0] - along * axis[0]) / flat)
            .clamp(-0.985 * radius, 0.985 * radius);
        let down = (radius * radius - across * across).max(0.).sqrt();
        let right = [flat, -axis[0] * axis[1] / flat, -axis[0] * axis[2] / flat];
        let back = [0., -axis[2] / flat, axis[1] / flat];
        let elbow = from_fn(|i| shoulder[i] + along * axis[i] + across * right[i] + down * back[i]);
        Self {
            turn,
            rise,
            shoulder,
            elbow,
            wrist,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_reach_respects_the_bone_lengths_and_the_table() {
        let span = |a: Vec3, b: Vec3| (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>().sqrt();
        for preset in [
            crate::Preset::Satin,
            crate::Preset::Wipe,
            crate::Preset::Counter,
        ] {
            let clip = crate::Clip::new(preset);
            for i in 0..clip.samples.len() {
                let pose = preset.table_frame(i).unwrap();
                for (side, (upper, lower)) in [(223.6133, 230.1125), (236.997, 232.2292)]
                    .into_iter()
                    .enumerate()
                {
                    let arm = clip.reach(i).unwrap()[side];
                    let label = || format!("{preset:?} frame {i}, arm {side}");
                    assert!(
                        arm.turn > 0. && arm.rise > 0.,
                        "fixed shoulder at {}",
                        label()
                    );
                    assert!(
                        (span(arm.shoulder, arm.elbow) - upper).abs() < 1e-6,
                        "upper arm changed length at {}",
                        label()
                    );
                    assert!(
                        (span(arm.wrist, arm.elbow) - lower).abs() < 1e-6,
                        "forearm changed length at {}",
                        label()
                    );
                    assert_eq!(arm.wrist, local_wrist(&pose, side));
                    let [_, y, _, pitch, _, roll] = pose.torso;
                    let [a, b, c] = arm.elbow;
                    let level = y * 1000. + pitch.cos() * (a * roll.sin() + b * roll.cos())
                        - c * pitch.sin();
                    assert!(
                        level > 1000. * TABLE_HEIGHT + 42.,
                        "no forearm clearance at {}: {level}",
                        label()
                    );
                }
            }
            assert!(preset.table_frame(clip.samples.len()).is_none());
        }
    }
}

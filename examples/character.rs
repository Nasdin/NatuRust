//! Chest bone to skinned vertices, using synthetic adult avatar poses.
use naturust::{Config, Frame, Rotation, SwayModel, Vec3, drive_from_poses};
use std::{array::from_fn, f64::consts::TAU};

fn rotate(r: Rotation, v: Vec3) -> Vec3 {
    from_fn(|i| (0..3).map(|j| r[i][j] * v[j]).sum())
}

fn compose(a: Rotation, b: Rotation) -> Rotation {
    from_fn(|i| from_fn(|j| (0..3).map(|k| a[i][k] * b[k][j]).sum()))
}

// The chest bone may have arbitrary local axes. Use the turn relative to
// its rest pose, then place the thorax origin on the body's midline.
fn thorax_from_bone(
    position: Vec3,
    rotation: Rotation,
    rest_position: Vec3,
    rest_rotation: Rotation,
    tip: Vec3,
    n3: Vec3,
) -> (Vec3, Rotation) {
    let offset = [
        0.0,
        tip[1] - n3[1] - rest_position[1],
        tip[2] - n3[2] - rest_position[2],
    ];
    let body = compose(rotation, from_fn(|i| from_fn(|j| rest_rotation[j][i])));
    let shift = rotate(body, offset);
    (from_fn(|i| position[i] + shift[i]), body)
}

// Compute once in the rest pose. A Gaussian blend fades out completely
// beyond a 5 cm radius so distant vertices stay fixed relative to the rig.
fn vertex_weights(vertex: Vec3, tip: Vec3, rest: &Frame, size: f64) -> [f64; 19] {
    let local: Vec3 = from_fn(|j| (vertex[j] - tip[j]) / size + rest["N3"][j]);
    let distances = rest.0.map(|point| {
        (0..3)
            .map(|j| (local[j] - point[j]).powi(2))
            .sum::<f64>()
            .sqrt()
    });
    let closest = distances.into_iter().fold(f64::INFINITY, f64::min);
    let q = (1.0 - closest / 0.05).max(0.0);
    let fade = q * q * (3.0 - 2.0 * q);
    let weights = distances.map(|d| (-0.5 * (d / 0.022).powi(2)).exp());
    let total: f64 = weights.iter().sum();
    weights.map(|w| {
        let value = fade * w / total.max(f64::MIN_POSITIVE);
        if value > 1e-4 { value } else { 0.0 }
    })
}

const REST_ROTATION: Rotation = [[1., 0., 0.], [0., 0., 1.], [0., -1., 0.]];

fn yaw(angle: f64) -> Rotation {
    let (s, c) = angle.sin_cos();
    [[c, 0., s], [0., 1., 0.], [-s, 0., c]]
}

fn main() -> Result<(), naturust::Error> {
    const FRAMES: usize = 40;
    const FPS: f64 = 60.0;
    let size = 1.60 / 1.70;
    let tip = [0.095, 1.13, 0.12];
    let rest_position = [0.0, 1.10, -0.02];
    let mut model = SwayModel::new(
        400.0,
        "bra",
        Config {
            softness: 1.3,
            ..Config::adult()
        },
    )?;
    let n3 = model.rest()["N3"].map(|x| size * x);
    let mut positions = Vec::new();
    let mut rotations = Vec::new();
    for i in 0..FRAMES {
        let a = TAU * i as f64 / FRAMES as f64;
        let p = [0.0, 1.10 + 0.035 * (2.0 * a).cos(), -0.02];
        let r = compose(yaw(0.12 * a.sin()), REST_ROTATION);
        let (origin, body) = thorax_from_bone(p, r, rest_position, REST_ROTATION, tip, n3);
        positions.push(origin.map(|x| x / size));
        rotations.push(body);
    }
    let drives = drive_from_poses(&positions, &rotations, FPS, true)?;
    let vertices = [
        ("tip", tip),
        ("above", [0.095, 1.19, 0.09]),
        ("collarbone", [0.06, 1.32, 0.03]),
    ];
    let weights = vertices.map(|(name, v)| (name, vertex_weights(v, tip, model.rest(), size)));
    for i in 0..4 * FRAMES {
        let j = i % FRAMES;
        let moved = model.step(1.0 / FPS, drives[j], 0.0)?;
        if i >= 3 * FRAMES && j.is_multiple_of(5) {
            let mut row = Vec::new();
            for (name, w) in &weights {
                let local = from_fn(|a| size * (0..19).map(|k| w[k] * moved.0[k][a]).sum::<f64>());
                let world = rotate(rotations[j], local); // Add after skinning.
                row.push(format!("{name} {:+6.1} mm up", 1000.0 * world[1]));
            }
            println!("frame {j:2}  {}", row.join("   "));
        }
    }
    Ok(())
}

#[test]
fn bone_axes_cancel_at_rest_and_track_yaw() {
    let p = [0.0, 1.1, 0.0];
    for angle in [0.0, 0.5] {
        let (origin, rotation) = thorax_from_bone(
            p,
            compose(yaw(angle), REST_ROTATION),
            p,
            REST_ROTATION,
            [0.1, 1.2, 0.12],
            [0.1, 0.014, 0.106],
        );
        assert_eq!(rotation, yaw(angle));
        if angle == 0.0 {
            for (v, expected) in origin.into_iter().zip([0.0, 1.186, 0.014]) {
                assert!((v - expected).abs() < 1e-12);
            }
        }
    }
}

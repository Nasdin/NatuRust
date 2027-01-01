//! A single 60 Hz in-place cycle. Play four laps and print the settled one.
use naturust::{Config, Side, SwayModel, arm_swing, drive_from_poses};
use std::f64::consts::TAU;

fn main() -> Result<(), naturust::Error> {
    const FPS: f64 = 60.0;
    const FRAMES: usize = 24;
    let phase = |i: usize| TAU * 2.5 * i as f64 / FPS;
    let mut positions = Vec::new();
    let mut rotations = Vec::new();
    for i in 0..FRAMES {
        let a = phase(i);
        let (s, c) = (0.10 * a.sin()).sin_cos();
        positions.push([0.0, 1.19 + 0.04 * a.cos(), 0.0]);
        rotations.push([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]]);
    }
    let drives = drive_from_poses(&positions, &rotations, FPS, true)?;
    let mut left = SwayModel::new(400.0, "sports", Config::adult())?;
    let mut right = SwayModel::new(
        400.0,
        "sports",
        Config {
            side: Side::Right,
            ..Config::adult()
        },
    )?;
    for i in 0..4 * FRAMES {
        let arm = 20.0 * phase(i).sin();
        let swing = arm_swing(arm, -arm);
        let a = left.step(1.0 / FPS, drives[i % FRAMES], swing)?;
        let b = right.step(1.0 / FPS, drives[i % FRAMES], swing)?;
        if i >= 3 * FRAMES {
            println!(
                "{:.3} s  left {:+7.2} mm  right {:+7.2} mm",
                i as f64 / FPS,
                1000.0 * a["N3"][1],
                1000.0 * b["N3"][1]
            );
        }
    }
    Ok(())
}

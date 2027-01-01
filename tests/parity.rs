use naturust::{AT_REST, CONDITIONS, Config, Drive, GRAVITY, SwayModel, VOLUMES_ML};
use std::{collections::BTreeMap, f64::consts::TAU};

const DT: f64 = 1.0 / 120.0;

// Same signal, times and checkpoints as NatuPy's tests/motion.py.
fn synthetic(i: usize) -> (Drive, f64) {
    let t = i as f64 * DT;
    let s = |hz: f64, phase: f64| (TAU * hz * t + phase).sin();
    let ramp = (t / 0.3).min(1.0).powi(2);
    let mut drive = [
        3.0 * s(1.4, 0.0),
        9.0 * s(2.8, 0.4),
        4.0 * s(2.8, 1.1),
        0.8 * s(2.8, 0.0),
        2.2 * s(1.4, 0.7),
        0.7 * s(1.4, 2.0),
        14.0 * s(2.8, 1.6),
        19.0 * s(1.4, 2.2),
        6.0 * s(1.4, 3.5),
    ]
    .map(|x| x * ramp);
    drive[1] -= GRAVITY;
    (drive, ramp * 0.9 * s(1.4, 0.2))
}

#[test]
fn softer_settings_and_reduced_damping_increase_steady_tip_motion() {
    let range = |softness, damping| {
        let mut model = SwayModel::new(
            400.0,
            "bra",
            Config {
                softness,
                damping,
                ..Config::adult()
            },
        )
        .unwrap();
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for i in 0..480 {
            let (drive, arm) = synthetic(i);
            let y = model.step(DT, drive, arm).unwrap()["N3"][1];
            if i >= 240 {
                lo = lo.min(y);
                hi = hi.max(y);
            }
        }
        hi - lo
    };
    let standard = range(1., 1.);
    let soft = range(1.3, 1.);
    let light = range(1., 0.5);
    assert!(standard < soft && soft < range(2., 1.));
    assert!(standard < light && light < range(1., 0.25));
}

#[test]
fn all_36_fits_match_the_original_golden_coordinates() {
    let golden: BTreeMap<String, Vec<Vec<f64>>> =
        serde_json::from_str(include_str!("golden.json")).unwrap();
    assert_eq!(golden.len(), 36);
    let mut worst = 0.0_f64;
    let mut count = 0;
    for volume in VOLUMES_ML {
        for condition in CONDITIONS {
            let mut model = SwayModel::new(volume, condition, Config::adult()).unwrap();
            let key = format!("{volume}_{condition}");
            let expected = &golden[&key];
            assert_eq!(expected.len(), 8);
            for i in 0..160 {
                let (d, p) = synthetic(i);
                let moved = model.step(DT, d, p).unwrap();
                if i % 20 != 19 {
                    continue;
                }
                let row = &expected[i / 20];
                assert_eq!(row.len(), 57);
                for (j, (value, target)) in moved.as_slice().iter().zip(row).enumerate() {
                    let error = (1000.0 * value - target).abs();
                    assert!(error < 1e-6, "{key}, frame {i}, coordinate {j}: {error} mm");
                    worst = worst.max(error);
                    count += 1;
                }
            }
        }
    }
    assert_eq!(count, 16_416);
    println!("{count} coordinates across 36 fits, largest absolute difference {worst:.3e} mm");
}

#[test]
fn stationary_and_stress_inputs_are_bounded_for_every_fit() {
    for volume in VOLUMES_ML {
        for condition in CONDITIONS {
            let mut m = SwayModel::new(volume, condition, Config::adult()).unwrap();
            for _ in 0..30 {
                let out = m.step(1.0 / 60.0, AT_REST, 0.0).unwrap();
                assert!(out.as_slice().iter().all(|x| x.abs() < 1e-9));
            }
            m.reset();
            m.tune(2.0, 0.25).unwrap();
            for i in 0..120 {
                let s = if i / 6 % 2 == 0 { -1.0 } else { 1.0 };
                let drive = [
                    60.0 * s,
                    -9.8 + 80.0 * s,
                    60.0 * s,
                    12.0 * s,
                    12.0,
                    -12.0 * s,
                    300.0 * s,
                    300.0,
                    300.0 * s,
                ];
                let out = m.step(1.0 / 60.0, drive, s).unwrap();
                assert!(out.as_slice().iter().all(|x| x.abs() < 0.3));
            }
        }
    }
}

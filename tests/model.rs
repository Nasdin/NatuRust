use naturust::{
    AT_REST, Config, Error, Frame, GRAVITY, MAX_VOLUME_ML, POINTS, Rotation, Side, SwayModel,
    VOLUMES_ML, arm_swing, drive_from_poses,
};
use std::f64::consts::{PI, TAU};

const DT: f64 = 1.0 / 60.0;

#[test]
fn selection_requires_confirmation_and_a_known_fit() {
    let new = |v, c, opts| SwayModel::new(v, c, opts).err();
    assert_eq!(new(400.0, "bra", Config::default()), Some(Error::NotAdult));
    assert_eq!(MAX_VOLUME_ML, 984.55);
    assert_eq!(VOLUMES_ML.last(), Some(&MAX_VOLUME_ML));
    for volume in [500.0, 1000.0, 0.0, f64::NAN] {
        assert_eq!(new(volume, "bra", Config::adult()), Some(Error::Volume));
    }
    assert_eq!(
        new(400.0, "unknown", Config::adult()),
        Some(Error::Condition)
    );
    assert_eq!("left".parse::<Side>(), Err(Error::Side));
    for (alias, canonical) in [
        ("なし", "none"),
        ("ブラ", "bra"),
        ("スポブラ", "sports"),
        ("ビキニ", "bikini"),
    ] {
        let model = SwayModel::new(400.0, alias, Config::adult()).unwrap();
        assert_eq!(model.condition(), canonical);
        assert_eq!(model.volume_ml(), 400.0);
        assert_eq!(model.positions(&Frame::default()), *model.rest());
        assert!(model.rest().get("N6").is_none());
    }
}

#[test]
fn rejected_samples_and_tuning_do_not_change_playback() {
    let mut m = SwayModel::new(400.0, "bra", Config::adult()).unwrap();
    m.step(DT, AT_REST, 0.0).unwrap();
    let mut control = m.clone();
    for dt in [0.0, -1.0, f64::INFINITY, f64::NAN, 61.0] {
        assert_eq!(m.step(dt, AT_REST, 0.0), Err(Error::Step));
    }
    for arm in [-1.01, 1.2, f64::NAN, f64::INFINITY] {
        assert_eq!(m.step(DT, AT_REST, arm), Err(Error::Arm));
    }
    for (softness, damping, error) in [
        (0.9, 1.0, Error::Softness),
        (2.1, 1.0, Error::Softness),
        (f64::NAN, 1.0, Error::Softness),
        (1.5, 0.2, Error::Damping),
        (1.5, 1.1, Error::Damping),
        (1.0, f64::NAN, Error::Damping),
    ] {
        assert_eq!(m.tune(softness, damping), Err(error));
        assert_eq!(
            SwayModel::new(
                400.0,
                "bra",
                Config {
                    softness,
                    damping,
                    ..Config::adult()
                }
            )
            .err(),
            Some(error)
        );
    }
    assert_eq!(m.config(), Config::adult());
    assert_eq!(m.step(DT, [f64::NAN; 9], 0.0), Err(Error::Step));
    assert_eq!(m.step(DT, [f64::MAX; 9], 0.0), Err(Error::Overflow));
    let mut extreme = AT_REST;
    extreme[0] = 1.4e154;
    assert_eq!(m.step(DT, extreme, 0.0), Err(Error::Overflow));
    let mut fresh = SwayModel::new(400.0, "bra", Config::adult()).unwrap();
    assert_eq!(fresh.step(DT, extreme, 0.0), Err(Error::Overflow));
    assert_eq!(fresh.step(DT, AT_REST, 0.0).unwrap(), Frame::default());
    assert_eq!(
        m.step(DT, [1.0; 9], 0.6).unwrap(),
        control.step(DT, [1.0; 9], 0.6).unwrap()
    );
}

#[test]
fn mirror_reflects_only_x_in_positions_and_displacements() {
    for (v, c) in [(400.0, "bra"), (743.54, "none"), (100.0, "bikini")] {
        let mut l = SwayModel::new(v, c, Config::adult()).unwrap();
        let mut r = SwayModel::new(
            v,
            c,
            Config {
                side: Side::Right,
                ..Config::adult()
            },
        )
        .unwrap();
        let check = |a: &Frame, b: &Frame| {
            for k in POINTS {
                let [x, y, z] = a[k];
                assert_eq!(b[k], [-x, y, z]);
            }
        };
        check(l.rest(), r.rest());
        for i in 0..70 {
            let p = (i as f64 * 0.1).sin();
            let mut d = [p, -GRAVITY + 4.0 * p, -p, 0.7, -1.3, p, p * 3.5, 2.0, 1.0];
            let a = l.step(DT, d, p).unwrap();
            for j in [0, 4, 5, 7, 8] {
                d[j] = -d[j];
            }
            let b = r.step(DT, d, -p).unwrap();
            check(&a, &b);
            check(&l.positions(&a), &r.positions(&b));
        }
    }
}

#[test]
fn retuning_keeps_state_and_reset_keeps_tuning() {
    let mut a = SwayModel::new(400.0, "bra", Config::adult()).unwrap();
    let mut drive = AT_REST;
    drive[1] -= 4.0;
    for i in 0..60 {
        a.step(DT, drive, (i as f64 * 0.1).cos()).unwrap();
    }
    let mut b = a.clone();
    b.tune(2.0, 0.25).unwrap();
    let (x, y) = (
        a.step(1e-4, drive, 0.95).unwrap(),
        b.step(1e-4, drive, 0.95).unwrap(),
    );
    assert!(
        x.as_slice()
            .iter()
            .zip(y.as_slice())
            .all(|(u, v)| (u - v).abs() < 1e-4)
    );
    b.reset();
    let mut fresh = SwayModel::new(
        400.0,
        "bra",
        Config {
            softness: 2.0,
            damping: 0.25,
            ..Config::adult()
        },
    )
    .unwrap();
    for i in 0..70 {
        let p = (i as f64 * 0.1).sin();
        assert_eq!(
            b.step(DT, drive, p).unwrap(),
            fresh.step(DT, drive, p).unwrap()
        );
    }
}

fn yaw(a: f64) -> Rotation {
    let (s, c) = a.sin_cos();
    [[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]]
}

#[test]
fn poses_and_arm_angles_at_rest_and_at_limits() {
    for (l, r, goal) in [
        (31.0, -31.0, 1.0),
        (-31.0, 31.0, -1.0),
        (90.0, -90.0, 1.0),
        (5.0, 5.0, 0.0),
    ] {
        assert_eq!(arm_swing(l, r), goal);
    }
    for looping in [false, true] {
        assert_eq!(
            drive_from_poses(&[[0., 1.2, 0.]; 3], &[yaw(0.0); 3], 60.0, looping).unwrap(),
            [AT_REST; 3]
        );
    }
    let p = [[0.0; 3]; 3];
    let r = [yaw(0.0); 3];
    for fps in [0.0, f64::INFINITY, f64::NAN] {
        assert_eq!(drive_from_poses(&p, &r, fps, false), Err(Error::Poses));
    }
    assert_eq!(
        drive_from_poses(&p[..2], &r[..2], 60.0, false),
        Err(Error::Poses)
    );
    assert_eq!(
        drive_from_poses(&p, &r[..2], 60.0, false),
        Err(Error::Poses)
    );
    assert_eq!(
        drive_from_poses(&p, &[r[0], yaw(PI), r[0]], 60.0, false),
        Err(Error::RotationJump)
    );
}

#[test]
fn loop_matches_analytic_acceleration_and_yaw_including_the_seam() {
    let angle = |i: usize| TAU * i as f64 / 60.0;
    let p: Vec<_> = (0..60).map(|i| [0.0, 0.05 * angle(i).cos(), 0.0]).collect();
    let r: Vec<_> = (0..60).map(|i| yaw(0.3 * angle(i).sin())).collect();
    let drives = drive_from_poses(&p, &r, 60.0, true).unwrap();
    assert_eq!(drives.len(), 60);
    for (i, d) in drives.iter().enumerate() {
        let t = angle(i);
        let expected = [
            0.0,
            0.05 * TAU * TAU * t.cos() - GRAVITY,
            0.0,
            0.0,
            0.3 * TAU * t.cos(),
            0.0,
            0.0,
            -0.3 * TAU * TAU * t.sin(),
            0.0,
        ];
        for (x, y) in d.iter().zip(expected) {
            assert!((x - y).abs() < 0.05);
        }
    }
}

#[test]
fn unrepresentable_pose_intervals_fail_before_spline_evaluation() {
    for fps in [f64::from_bits(1), f64::MIN_POSITIVE, f64::MAX] {
        assert_eq!(
            drive_from_poses(&[[0.; 3]; 3], &[yaw(0.); 3], fps, false),
            Err(Error::Overflow)
        );
    }
}

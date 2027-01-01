use naturust::Config;
use naturust_film::{Camera, Error, Film, Pose, Tracker};
use std::f64::consts::TAU;

const CAM: Camera = Camera {
    width: 256,
    height: 384,
    span_mm: 590.,
};
const FPS: f64 = 24.;

fn image(dx: i32, dy: i32) -> Vec<u8> {
    let mut buf = vec![255; CAM.byte_len().unwrap()];
    for (k, p) in buf.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (k % CAM.width) as i32 - dx;
        let y = (k / CAM.width) as i32 - dy;
        p[0] = (128. + 62. * (x as f64 / 4.).sin() + 47. * (y as f64 / 6.).cos()) as u8;
        p[1] = ((x * 3 + y * 5).rem_euclid(213)) as u8;
        p[2] = ((y * 2 - x).rem_euclid(251)) as u8;
    }
    buf
}

#[test]
fn registers_translation_against_the_first_frame() {
    let origin = Pose::centered(0.52, 0.59);
    let mut tracker = Tracker::new(CAM, origin).unwrap();
    for (dx, dy) in [(0, 0), (2, 1), (4, 2), (3, 4), (1, 1), (0, 0)] {
        let pose = tracker.observe(&image(dx, dy)).unwrap();
        let measured_x = (pose.u - origin.u) * CAM.width as f64;
        let measured_y = (pose.v - origin.v) * CAM.height as f64;
        assert!(
            (measured_x - dx as f64).abs() < 0.35,
            "{measured_x} instead of {dx}"
        );
        assert!(
            (measured_y - dy as f64).abs() < 0.35,
            "{measured_y} instead of {dy}"
        );
        assert!(pose.roll.abs() < 0.005 && (pose.scale - 1.).abs() < 0.005);
    }
}

#[test]
fn static_shot_is_a_lossless_identity_and_bad_data_is_rejected() {
    let origin = Pose::centered(0.52, 0.59);
    let make = |track: &[Pose], cfg| Film::new(CAM, track, FPS, 400., "bra", cfg);
    let src = image(0, 0);
    let mut out = vec![0; src.len()];
    let mut film = make(&[origin; 30], Config::adult()).unwrap();
    for i in [29, 0, 2, 1, 17] {
        film.render(i, &src, &mut out, false).unwrap();
        assert!(out == src);
    }
    assert_eq!(film.render(30, &src, &mut out, false), Err(Error::Frame));
    assert_eq!(
        film.render(0, &src[1..], &mut out, false),
        Err(Error::Frame)
    );
    film.render(2, &src, &mut out, true).unwrap();
    assert!(out != src);
    assert!(make(&[origin; 2], Config::adult()).is_err());
    assert!(make(&[origin; 3], Config::default()).is_err());
    assert!(make(&[Pose::centered(f64::NAN, 0.5); 3], Config::adult()).is_err());
    assert!(
        Tracker::new(
            Camera {
                width: usize::MAX,
                ..CAM
            },
            origin
        )
        .is_err()
    );
}

#[test]
fn motion_is_local_seekable_and_sensitive_to_the_rust_fit() {
    let track: Vec<_> = (0..72)
        .map(|i| {
            let phase = i as f64 / FPS * TAU * 1.9;
            Pose {
                u: 0.52 + 0.024 * phase.sin(),
                v: 0.59 + 0.031 * phase.cos(),
                roll: 0.05 * phase.sin(),
                scale: 1.,
            }
        })
        .collect();
    let make = |condition| Film::new(CAM, &track, FPS, 400., condition, Config::adult()).unwrap();
    let mut a = make("bra");
    let mut b = make("sports");
    let src = image(0, 0);
    let mut out = vec![0; src.len()];
    let mut other = out.clone();
    a.render(34, &src, &mut out, false).unwrap();
    b.render(34, &src, &mut other, false).unwrap();
    assert!(
        a.motion(34).unwrap()[0]
            .as_slice()
            .iter()
            .any(|v| v.abs() > 0.0005)
    );
    let different = |x: &[u8], y: &[u8]| x.iter().zip(y).filter(|(a, b)| a != b).count();
    assert!(different(&src, &out) > 1000);
    assert!(different(&out, &other) > 250);
    for (i, (x, y)) in src
        .as_chunks::<4>()
        .0
        .iter()
        .zip(out.as_chunks::<4>().0.iter())
        .enumerate()
    {
        assert_eq!(x[3], y[3]);
        if i / CAM.width < 145 || i / CAM.width > 310 || i % CAM.width < 50 || i % CAM.width > 213 {
            assert_eq!(x, y);
        }
    }
    a.render(52, &src, &mut other, false).unwrap();
    a.render(34, &src, &mut other, false).unwrap();
    assert!(out == other);
}

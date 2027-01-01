#![cfg(feature = "cli")]
use std::{fs, process::Command};
use tempfile::tempdir;

fn apply() -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_naturust-film"));
    cmd.arg("apply");
    cmd
}

#[test]
fn apply_preserves_inputs_and_requires_an_explicit_adult_subject() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("test.mp4");
    fs::write(&file, b"original").unwrap();
    let rejected = apply()
        .arg(&file)
        .arg(&file)
        .arg("--adult")
        .output()
        .unwrap();
    assert!(!rejected.status.success());
    assert!(String::from_utf8_lossy(&rejected.stderr).contains("refusing to overwrite"));
    assert_eq!(fs::read(&file).unwrap(), b"original");
    let no_consent = apply().arg(&file).arg("new.mp4").output().unwrap();
    assert!(!no_consent.status.success());
    assert!(String::from_utf8_lossy(&no_consent.stderr).contains("--adult"));
}

#[test]
fn film_round_trip_with_ffmpeg() {
    for tool in ["ffmpeg", "ffprobe"] {
        if Command::new(tool).arg("-version").output().is_err() {
            assert!(
                std::env::var_os("NATURUST_REQUIRE_FFMPEG").is_none(),
                "missing {tool}"
            );
            eprintln!("skipping optional MP4 integration test, install {tool} to run");
            return;
        }
    }
    let dir = tempdir().unwrap();
    let file = dir.path().join("example video.mp4");
    let source = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=128x192:rate=24000/1001",
            "-frames:v",
            "8",
            "-c:v",
            "libx264",
            "-threads",
            "1",
        ])
        .arg(&file)
        .output()
        .unwrap();
    assert!(
        source.status.success(),
        "{}",
        String::from_utf8_lossy(&source.stderr)
    );
    for (name, opts) in [
        ("shot.mp4", &[][..]),
        (
            "bounce.mp4",
            &["--motion", "bounce", "--speed", "0.5", "--mesh"][..],
        ),
    ] {
        let result = apply()
            .current_dir(dir.path())
            .arg(&file)
            .arg(name)
            .arg("--adult")
            .args(opts)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let probe = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=nb_frames,width,height,avg_frame_rate,codec_name",
                "-of",
                "default=noprint_wrappers=1",
                "-i",
            ])
            .arg(dir.path().join(name))
            .output()
            .unwrap();
        let fields = String::from_utf8(probe.stdout).unwrap();
        for field in [
            "width=128",
            "height=192",
            "nb_frames=8",
            "avg_frame_rate=24000/1001",
            "codec_name=h264",
        ] {
            assert!(fields.lines().any(|line| line == field), "{fields}");
        }
    }
    assert_ne!(
        fs::read(dir.path().join("bounce.mp4")).unwrap(),
        fs::read(dir.path().join("shot.mp4")).unwrap()
    );
    let before = fs::read_dir(dir.path()).unwrap().count();
    let failed = apply()
        .current_dir(dir.path())
        .arg(&file)
        .args(["bad.mp4", "--adult", "--u", "10"])
        .output()
        .unwrap();
    assert!(!failed.status.success());
    assert_eq!(
        before,
        fs::read_dir(dir.path()).unwrap().count(),
        "partial file left behind"
    );
}

#![cfg(feature = "cli")]
use std::io::Write;
use std::process::{Command, Stdio};

fn pipe(bytes: &[u8], args: &[&str]) -> std::process::Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_naturust-film"))
        .args(args)
        .args(["--width", "64", "--height", "96"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    std::thread::scope(|s| {
        s.spawn(move || {
            let _ = stdin.write_all(bytes);
        });
        child.wait_with_output().unwrap()
    })
}

#[test]
fn raw_stream_round_trip_and_length_guard() {
    let input = vec![135; 64 * 96 * 4 * 5];
    assert!(!pipe(&input, &["track"]).status.success());
    assert!(!pipe(&input[1..], &["track", "--adult"]).status.success());
    let track = pipe(&input, &["track", "--adult"]);
    assert!(track.status.success());
    assert_eq!(
        std::str::from_utf8(&track.stdout).unwrap().lines().count(),
        6
    );
    let temp = std::env::temp_dir().join(format!("naturust-track-{}.csv", std::process::id()));
    std::fs::write(&temp, track.stdout).unwrap();
    let opts = ["render", "--adult", "--track", temp.to_str().unwrap()];
    let out = pipe(&input, &opts);
    assert!(out.status.success());
    assert!(out.stdout == input);
    assert!(!pipe(&input[1..], &opts).status.success());
    std::fs::remove_file(temp).unwrap();
}

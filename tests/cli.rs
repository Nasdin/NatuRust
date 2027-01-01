#![cfg(feature = "cli")]
use std::{
    fs,
    io::Write,
    process::{Command, Output, Stdio},
};

const CLI: &str = env!("CARGO_BIN_EXE_naturust");
const SAMPLE: &str =
    "t,fx,fy,fz,wx,wy,wz,ax,ay,az,p\n0,0,-9.80665,0,0,0,0,0,0,0,0\n0.02,1,-14,0,0,0,0,0,0,0,0.2\n";

fn pipe(input: &str, args: &[&str]) -> Output {
    let mut child = Command::new(CLI)
        .args(["-", "--volume", "400"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input.as_bytes()).ok();
    child.wait_with_output().unwrap()
}

#[test]
fn matches_python_compensated_readout_at_rounding_boundary() {
    let csv = SAMPLE.replace("0,0,-9.80665", "0,0.851500577649734,-9.80665");
    let out = pipe(&csv, &["--adult"]);
    assert!(out.status.success());
    let result = String::from_utf8(out.stdout).unwrap();
    assert_eq!(
        result.lines().nth(1).unwrap().split(',').nth(5),
        Some("0.003075")
    );
}

#[test]
fn pipes_reordered_headers_and_bom() {
    let expected = pipe(SAMPLE, &["--adult"]);
    let actual = pipe(
        "\u{feff}p,tag,fx,fy,fz,wx,wy,wz,ax,ay,az,t\r\n0,\"a,b\",0,-9.80665,0,0,0,0,0,0,0,0\r\n0.2,f,1,-14,0,0,0,0,0,0,0,0.02\r\n",
        &["--adult"],
    );
    assert!(actual.status.success(), "{:?}", actual.stderr);
    assert_eq!(expected.stdout, actual.stdout);
    let csv = String::from_utf8(actual.stdout).unwrap();
    assert_eq!(csv.lines().count(), 3);
    assert!(csv.starts_with("t,T1_x_mm,T1_y_mm,T1_z_mm"));
    assert!(csv.lines().all(|s| s.split(',').count() == 58));
    assert!(
        csv.lines()
            .nth(1)
            .unwrap()
            .split(',')
            .skip(1)
            .all(|s| s.parse::<f64>().unwrap() == 0.0)
    );
    assert!(
        csv.lines()
            .nth(2)
            .unwrap()
            .split(',')
            .skip(1)
            .any(|s| s.parse::<f64>().unwrap() != 0.0)
    );
}

#[test]
fn cli_matches_library_with_side_and_tuning() {
    use naturust::{Config, Side, SwayModel};
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("result.csv");
    let status = Command::new(CLI)
        .args([
            "validation/run_unseen.csv",
            "--volume",
            "534.21",
            "--condition",
            "bikini",
            "--side",
            "R",
            "--adult",
            "--softness",
            "1.2",
            "--damping",
            "0.5",
            "-o",
        ])
        .arg(&dest)
        .status()
        .unwrap();
    assert!(status.success());
    let mut output = csv::Reader::from_path(dest).unwrap();
    let mut input = csv::Reader::from_path("validation/run_unseen.csv").unwrap();
    let mut m = SwayModel::new(
        534.21,
        "bikini",
        Config {
            side: Side::Right,
            softness: 1.2,
            damping: 0.5,
            ..Config::adult()
        },
    )
    .unwrap();
    let mut last = None;
    let mut records = output.records();
    for row in input.records() {
        let values: Vec<f64> = row.unwrap().iter().map(|s| s.parse().unwrap()).collect();
        let t = values[0];
        let frame = m
            .step(
                last.map_or(0.01, |prev: f64| t - prev),
                values[1..10].try_into().unwrap(),
                values[10],
            )
            .unwrap();
        last = Some(t);
        let record = records.next().unwrap().unwrap();
        assert_eq!(record.len(), 58);
        for (actual, x) in record.iter().skip(1).zip(frame.as_slice()) {
            assert_eq!(actual, format!("{:.6}", x * 1000.0));
        }
    }
    assert!(records.next().is_none());
}

#[test]
fn fails_cleanly_without_partial_output() {
    let missing = pipe(SAMPLE, &[]);
    assert_eq!(missing.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&missing.stderr).contains("adult"));
    for bad in [
        "".into(),
        SAMPLE.replace("fy", "fx"),
        SAMPLE.replace("0.02", "0"),
        SAMPLE.replace("0.02", "NaN"),
        SAMPLE.replace("-14", "bad"),
        SAMPLE.replace("0.2\n", "5\n"),
        format!("{SAMPLE}1,2,3\n"),
        SAMPLE.lines().take(2).collect::<Vec<_>>().join("\n"),
    ] {
        let out = pipe(&bad, &["--adult"]);
        assert_eq!(out.status.code(), Some(2), "{bad}");
        assert!(!out.stderr.is_empty());
        assert!(out.stdout.is_empty());
    }
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("existing.csv");
    fs::write(&dest, "preserve me").unwrap();
    let out = pipe(
        &format!("{SAMPLE}malformed\n"),
        &["--adult", "-o", dest.to_str().unwrap()],
    );
    assert_eq!(out.status.code(), Some(2));
    assert_eq!(fs::read_to_string(dest).unwrap(), "preserve me");
}

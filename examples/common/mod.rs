//! Shared data readers and the original four-lap warm-up protocol.
use naturust::{AT_REST, Drive, Frame, SwayModel};
use std::{
    array::from_fn,
    error::Error,
    path::{Path, PathBuf},
};

pub type Result<T> = std::result::Result<T, Box<dyn Error>>;
pub const TIP_Y: usize = 14 * 3 + 1; // N3
pub const UNSEEN_PERIOD: f64 = 2.0 / 3.0;

pub fn path(file: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("validation")
        .join(file)
}

pub fn table<const N: usize>(file: &str) -> Result<Vec<[f64; N]>> {
    let mut reader = csv::Reader::from_path(path(file))?;
    reader
        .records()
        .map(|record| {
            let record = record?;
            if record.len() != N {
                return Err(format!("{file}: expected {N} columns").into());
            }
            let mut values = [0.0_f64; N];
            for (x, field) in values.iter_mut().zip(&record) {
                *x = field.parse()?;
                if !x.is_finite() {
                    return Err(format!("{file}: non-finite value").into());
                }
            }
            Ok(values)
        })
        .collect()
}

pub fn run_last_lap(model: &mut SwayModel, lap: &[[f64; 11]], period: f64) -> Result<Vec<Frame>> {
    let n = lap.len();
    let mut output = Vec::with_capacity(n);
    for i in 0..4 * n {
        let f = (2.0 * i as f64 / n as f64).min(1.0);
        let blend = f * f * (3.0 - 2.0 * f);
        let row = &lap[i % n];
        let drive: Drive = from_fn(|k| AT_REST[k] + (row[k + 1] - AT_REST[k]) * blend);
        let moved = model.step(period / n as f64, drive, row[10] * blend)?;
        if i >= 3 * n {
            output.push(moved);
        }
    }
    Ok(output)
}

pub fn range(values: impl Iterator<Item = f64>) -> f64 {
    let (low, high) = values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| {
        (lo.min(x), hi.max(x))
    });
    high - low
}

// Compare identifiers and quality flags exactly. Compare scores after
// rounding to the precision of the original published CSV tables.
pub fn report(file: &str, rows: Vec<String>) -> Result<()> {
    match std::env::args().nth(1).as_deref() {
        Some("--check") => {
            let expected = std::fs::read_to_string(path(file))?;
            if rows.len() != expected.lines().count() {
                return Err(format!("{file}: wrong row count ({})", rows.len()).into());
            }
            for (want, got) in expected.lines().zip(&rows) {
                if want != got {
                    return Err(format!("{file} differs:\nexpected {want}\n     got {got}").into());
                }
            }
            println!("{} rows match validation/{file}", rows.len() - 1);
        }
        None => {
            for row in rows {
                println!("{row}");
            }
        }
        _ => return Err("use --check to compare or no arguments to print CSV".into()),
    }
    Ok(())
}

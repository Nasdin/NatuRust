//! Recompute 16 running and 36 dance comparisons from NatuPy's FEM outputs.
mod common;
use common::{Result, TIP_Y, UNSEEN_PERIOD, path, range, report, run_last_lap, table};
use naturust::{CONDITIONS, Config, Frame, SwayModel};
use std::{fs::File, io::Read};

fn scores(frames: &[Frame], fem: &[[f64; 57]]) -> Result<String> {
    if frames.len() != fem.len() || frames.is_empty() {
        return Err(format!(
            "frame count mismatch: model {}, FEM {}",
            frames.len(),
            fem.len()
        )
        .into());
    }
    let measured = range(fem.iter().map(|x| x[TIP_Y]));
    let simulated = range(frames.iter().map(|x| 1000.0 * x["N3"][1]));
    let mut squared = 0.0;
    for (frame, reference) in frames.iter().zip(fem) {
        for (x, y) in frame.as_slice().iter().zip(reference) {
            squared += (1000.0 * x - y).powi(2);
        }
    }
    let rmse = (squared / (frames.len() * 57) as f64).sqrt();
    Ok(format!("{measured:.3},{simulated:.3},{rmse:.3}"))
}

fn main() -> Result<()> {
    let mut rows = vec!["volume_ml,condition,motion,role,fem_tip_range_mm,model_tip_range_mm,rmse_19_points_mm,fem_quality".to_owned()];
    for volume in [400.0, 743.54] {
        for condition in CONDITIONS {
            for (role, period) in [("fitted", 0.74), ("unseen", UNSEEN_PERIOD)] {
                let mut model = SwayModel::new(volume, condition, Config::adult())?;
                let lap = table(&format!("run_{role}.csv"))?;
                let frames = run_last_lap(&mut model, &lap, period)?;
                let fem = table(&format!("fem/{volume}_{condition}_run_{role}.csv"))?;
                // These six simulations had element or cloth intersection issues.
                let doubtful = condition == "sports"
                    || (volume == 743.54
                        && role == "unseen"
                        && matches!(condition, "none" | "bikini"));
                let quality = if doubtful { "doubtful" } else { "ok" };
                rows.push(format!(
                    "{volume},{condition},run,{role},{},{quality}",
                    scores(&frames, &fem)?
                ));
            }
        }
    }
    let dance = table::<11>("dance.csv")?;
    let mut archive = zip::ZipArchive::new(File::open(path("fem/dance.zip"))?)?;
    let mut roles = csv::Reader::from_path(path("dance_roles.csv"))?;
    for record in roles.records() {
        let record = record?;
        let (volume, condition, role) = (&record[0], &record[1], &record[2]);
        let mut model = SwayModel::new(volume.parse()?, condition, Config::adult())?;
        let mut frames = Vec::new();
        for row in &dance {
            let moved = model.step(0.74 / 123.0, row[1..10].try_into()?, row[10])?;
            if row[0] >= 0.12 {
                frames.push(moved);
            }
        }
        let mut data = archive.by_name(&format!("{volume}_{condition}.f32"))?;
        if data.size() != (frames.len() * 57 * 4) as u64 {
            return Err(format!("{volume}_{condition}: wrong dance data length").into());
        }
        let mut fem = vec![[0.0; 57]; frames.len()];
        for value in fem.as_flattened_mut() {
            let mut bytes = [0; 4];
            data.read_exact(&mut bytes)?;
            *value = f32::from_le_bytes(bytes) as f64;
        }
        rows.push(format!(
            "{volume},{condition},dance,{role},{},ok",
            scores(&frames, &fem)?
        ));
    }
    report("results.csv", rows)
}

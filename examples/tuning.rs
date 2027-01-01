//! Run four cycles and a four-second stop for all 288 tuning combinations.
mod common;
use common::{Result, TIP_Y, UNSEEN_PERIOD, range, report, run_last_lap, table};
use naturust::{AT_REST, CONDITIONS, Config, SwayModel, VOLUMES_ML};

fn main() -> Result<()> {
    let mut rows = vec![
        "volume_ml,condition,softness,damping,tip_range_mm,ratio,seconds_until_below_1mm"
            .to_owned(),
    ];
    let lap = table("run_unseen.csv")?;
    let dt = UNSEEN_PERIOD / lap.len() as f64;
    for volume in VOLUMES_ML {
        for condition in CONDITIONS {
            let mut standard = None;
            for (softness, damping) in [
                (1., 1.),
                (1.25, 1.),
                (1.5, 1.),
                (2., 1.),
                (1., 0.75),
                (1., 0.5),
                (1., 0.25),
                (1.5, 0.5),
            ] {
                let config = Config {
                    softness,
                    damping,
                    ..Config::adult()
                };
                let mut model = SwayModel::new(volume, condition, config)?;
                let frames = run_last_lap(&mut model, &lap, UNSEEN_PERIOD)?;
                let width = range(frames.iter().map(|frame| 1000.0 * frame.as_slice()[TIP_Y]));
                let ratio = width / *standard.get_or_insert(width);
                let mut settled = 0.0;
                for i in 0..(4.0 / dt) as usize {
                    let tip = model.step(dt, AT_REST, 0.0)?["N3"][1];
                    if (1000.0 * tip).abs() > 1.0 {
                        settled = (i + 1) as f64 * dt;
                    }
                }
                rows.push(format!(
                    "{volume},{condition},{softness},{damping},{width:.2},{ratio:.3},{settled:.2}"
                ));
            }
        }
    }
    report("tuning.csv", rows)
}

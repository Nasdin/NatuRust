//! Supplement the authored Satin performance with time-based facial controls
//! for the other avatar clips. These are animation cues, not research data.
use naturust_film::{Preset, SWEEP_FRAMES, sweep_expression, sweep_head};
use std::f64::consts::TAU;

fn controls(preset: Preset, t: f64) -> [f64; 5] {
    let smooth = |u: f64| {
        let v = u.clamp(0., 1.);
        v * v * (3. - 2. * v)
    };
    // Keep the held reference exactly still. Preserve the captured head
    // movement and expression on the long, 120 Hz table performance.
    match preset {
        Preset::Rest => return [0., 0., 0.36, 0., 0.],
        Preset::Satin => {
            let i = ((t * 120.).round() as usize) % SWEEP_FRAMES;
            let [lid, jaw, smile] = sweep_expression(i);
            let down = 0.62 + 0.38 * smooth(sweep_head(i)[0] / 0.42);
            return [lid, jaw, smile, down, 0.];
        }
        _ => {}
    }
    // Use continuous clip seconds. Recycling the gait phase would force a
    // blink on every stride. The full dance has its own expression cycle.
    let dance = preset == Preset::Dance;
    let t = if dance {
        t % (naturust_film::DANCE_FRAMES as f64 / 120.)
    } else {
        t
    };
    let blink = |at: f64| {
        let u = (if dance { t } else { t % 13.7 }) - at;
        smooth((u + 0.092) / 0.083) * (1. - smooth((u - 0.016) / 0.135))
    };
    let lid = blink(1.27)
        .max(blink(4.36))
        .max(blink(8.82))
        .max(blink(11.87));
    if dance {
        let wave = (TAU * t * 3. / 14.).cos();
        let lead = smooth((t - 2.62) / 0.44) - smooth((t - 3.43) / 0.75);
        let grin = smooth((t - 0.33) / 0.55) - smooth((t - 12.95) / 1.05);
        return [
            lid,
            0.12 + 0.11 * wave,
            0.42 + 0.31 * grin,
            0.035,
            -0.18 * lead,
        ];
    }
    let effort = match preset {
        Preset::Run | Preset::PushUp | Preset::Jump => 1.,
        Preset::Bounce => 0.61,
        Preset::Walk => 0.3,
        _ => 0.09,
    };
    let breath = 0.5 - 0.5 * (TAU * t / (4.1 - 1.82 * effort)).cos();
    let down = match preset {
        Preset::Wipe => 1.,
        Preset::Counter => {
            0.75 * smooth(
                (naturust_film::counter_head((120. * t).round() as usize)[0] + 0.04) / 0.27,
            )
        }
        Preset::PushUp => 0.55,
        Preset::Lean => 0.29 * (1. - (TAU * t / 5.).cos()),
        _ => 0.064 + 0.066 * breath,
    };
    let jaw = 0.033 + (0.038 + 0.298 * effort) * breath;
    let smile = 0.37 - 0.177 * effort + 0.064 * (t * 2.1).sin();
    let gaze = 0.04 * (t * 1.57).sin() + 0.027 * ((t * 2.54).sin() * 5.).tanh();
    [lid.max(0.24 * down), jaw, smile, down, gaze]
}

/// Lid closure, jaw opening, smile, downward and signed lateral gaze.
#[unsafe(no_mangle)]
pub extern "C" fn face_cue(clip: usize, time: f64, channel: usize) -> f64 {
    let Some(&preset) = Preset::ALL.get(clip) else {
        return f64::NAN;
    };
    if channel >= 5 || !time.is_finite() || time < 0. {
        return f64::NAN;
    }
    controls(preset, time)[channel]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expressions_follow_elapsed_time_and_retain_authored_samples() {
        for preset in Preset::ALL {
            for frame in 0..SWEEP_FRAMES {
                let t = frame as f64 / 120.;
                let sample = controls(preset, t);
                assert!(sample[..4].iter().all(|x| (0.0..=1.0).contains(x)));
                assert!(sample[4].abs() <= 0.24);
                match preset {
                    Preset::Satin => assert_eq!(sample[..3], sweep_expression(frame)),
                    Preset::Rest => assert_eq!(sample, controls(preset, 0.)),
                    _ => {}
                }
            }
        }
        assert!(controls(Preset::Run, 1.27)[0] > 0.99);
        assert!(controls(Preset::Run, 1.27 + 2. / 3.)[0] < 0.1);
        assert!(face_cue(Preset::ALL.len(), 1., 0).is_nan());
        assert!(face_cue(0, f64::INFINITY, 0).is_nan());
        assert!(face_cue(1, 0., 5).is_nan());
    }
}

//! Animation-only sizing. Keep NatuPy's discrete fits and validation API intact.
use naturust::{Config, Drive, Error, Frame, SwayModel, VOLUMES_ML};
use std::array::from_fn;

/// The extra in-between size used by the character and film controls.
pub const DEFAULT_VOLUME_ML: f64 = 750.;

#[derive(Clone)]
struct Upper {
    model: SwayModel,
    fraction: f64,
    rest: Frame,
}

fn mix(a: &Frame, b: &Frame, t: f64) -> Frame {
    Frame(from_fn(|i| {
        from_fn(|j| a.0[i][j] + (b.0[i][j] - a.0[i][j]) * t)
    }))
}

/// Both bounding fits see identical inputs, including pre-roll, tuning and reset.
/// Blend their corresponding surface points, never their internal mode bases.
#[derive(Clone)]
pub struct AvatarModel {
    lower: SwayModel,
    upper: Option<Box<Upper>>,
    volume: f64,
}

impl AvatarModel {
    /// Use a source fit directly or interpolate the 750 mL animation preset.
    pub fn new(volume: f64, condition: &str, config: Config) -> Result<Self, Error> {
        let model = |v| SwayModel::new(v, condition, config);
        let (lower, upper) = if volume == DEFAULT_VOLUME_ML {
            let i = VOLUMES_ML.partition_point(|&v| v < volume);
            let (lo, hi) = (VOLUMES_ML[i - 1], VOLUMES_ML[i]);
            let fraction = (volume - lo) / (hi - lo);
            let (lower, upper) = (model(lo)?, model(hi)?);
            let rest = mix(lower.rest(), upper.rest(), fraction);
            (
                lower,
                Some(Box::new(Upper {
                    model: upper,
                    fraction,
                    rest,
                })),
            )
        } else {
            (model(volume)?, None)
        };
        Ok(Self {
            lower,
            upper,
            volume,
        })
    }

    pub fn rest(&self) -> &Frame {
        self.upper
            .as_ref()
            .map_or_else(|| self.lower.rest(), |upper| &upper.rest)
    }

    pub fn volume_ml(&self) -> f64 {
        self.volume
    }
    pub fn condition(&self) -> &'static str {
        self.lower.condition()
    }
    pub fn config(&self) -> Config {
        self.lower.config()
    }

    pub fn tune(&mut self, softness: f64, damping: f64) -> Result<(), Error> {
        self.lower.tune(softness, damping)?;
        if let Some(upper) = &mut self.upper {
            upper.model.tune(softness, damping)?;
        }
        Ok(())
    }

    pub fn reset(&mut self) {
        self.lower.reset();
        if let Some(upper) = &mut self.upper {
            upper.model.reset();
        }
    }

    pub fn step(&mut self, dt: f64, drive: Drive, arm: f64) -> Result<Frame, Error> {
        let a = self.lower.step(dt, drive, arm)?;
        let Some(upper) = &mut self.upper else {
            return Ok(a);
        };
        let b = match upper.model.step(dt, drive, arm) {
            Ok(value) => value,
            Err(e) => {
                self.reset();
                return Err(e);
            }
        };
        Ok(mix(&a, &b, upper.fraction))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Clip, Preset};
    use naturust::{AT_REST, CONDITIONS, Side};

    #[test]
    fn in_between_volume_interpolates_positions_on_both_sides_after_retuning() {
        assert!(SwayModel::new(750., "none", Config::adult()).is_err());
        assert!(AvatarModel::new(750., "none", Config::default()).is_err());
        let clip = Clip::new(Preset::Satin);
        for label in CONDITIONS {
            for side in [Side::Left, Side::Right] {
                let cfg = Config {
                    side,
                    ..Config::adult()
                };
                let mut avatar = AvatarModel::new(750., label, cfg).unwrap();
                let [mut a, mut b] =
                    [743.54, 859.93].map(|v| SwayModel::new(v, label, cfg).unwrap());
                let t = (750. - 743.54) / (859.93 - 743.54);
                assert_eq!(avatar.volume_ml(), 750.);
                for (i, &(drive, arm)) in clip.samples.iter().take(137).enumerate() {
                    if i == 51 {
                        avatar.tune(1.5, 0.76).unwrap();
                        a.tune(1.5, 0.76).unwrap();
                        b.tune(1.5, 0.76).unwrap();
                    }
                    let da = avatar.step(clip.dt, drive, arm).unwrap();
                    let fa = a.step(clip.dt, drive, arm).unwrap();
                    let fb = b.step(clip.dt, drive, arm).unwrap();
                    for (k, (&x, &y)) in a
                        .positions(&fa)
                        .as_slice()
                        .iter()
                        .zip(b.positions(&fb).as_slice())
                        .enumerate()
                    {
                        let z = avatar.rest().as_slice()[k] + da.as_slice()[k];
                        assert!((z - ((1. - t) * x + t * y)).abs() < 1e-12);
                    }
                }
                avatar.reset();
                assert_eq!(avatar.step(clip.dt, AT_REST, 0.).unwrap(), Frame::default());
            }
        }
    }
}

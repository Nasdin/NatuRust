//! Native Rust port of NatuPy's reduced-order surface model for adult avatars.
//! One model represents one side and one continuous motion. Lengths are metres,
//! time is in seconds and angles are in radians unless stated otherwise.
//!
//! ```
//! use naturust::{AT_REST, Config, SwayModel};
//!
//! let mut model = SwayModel::new(400.0, "bra", Config::adult())?;
//! model.step(1.0 / 60.0, AT_REST, 0.0)?;
//! let mut drive = AT_REST;
//! drive[1] = -14.0;
//! let moved = model.step(1.0 / 60.0, drive, 0.0)?;
//! let tip_mm = moved["N3"].map(|x| x * 1000.0);
//! assert_ne!(tip_mm, [0.0; 3]);
//! # Ok::<(), naturust::Error>(())
//! ```
//!
//! The fits were checked against simulations of one adult body. They are
//! unsuitable for medical use or evaluating garment performance.
#![forbid(unsafe_code)]
#![warn(missing_docs)]

mod catalog;
mod drive;
mod dynamics;
mod fit;
mod history;
mod math;
mod readout;

pub use catalog::{CONDITIONS, POINTS, VOLUMES_ML};
pub use drive::{arm_swing, drive_from_poses};

use dynamics::{Dynamics, Motion, specific_force};
use fit::Fit;
use history::History;
use math::{dot, lag};
use std::{array::from_fn, fmt, ops::Index, str::FromStr};

/// Standard gravity in m/s².
pub const GRAVITY: f64 = 9.80665;
/// Largest supported volume on one side.
pub const MAX_VOLUME_ML: f64 = VOLUMES_ML[VOLUMES_ML.len() - 1];
/// Inclusive limits on stiffness reduction.
pub const SOFTNESS_RANGE: (f64, f64) = (1.0, 2.0);
/// Inclusive limits on the damping multiplier.
pub const DAMPING_RANGE: (f64, f64) = (0.25, 1.0);
/// Drive of an upright, stationary thorax.
pub const AT_REST: Drive = [0.0, -GRAVITY, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
/// Three components in left, up, forward order in the thorax frame.
pub type Vec3 = [f64; 3];
/// Row-major matrix with world-space left, up and forward axes as columns.
pub type Rotation = [Vec3; 3];
/// Specific force (gravity minus acceleration), angular velocity and angular acceleration.
pub type Drive = [f64; 9];

/// One vector per surface point in [POINTS] order. Use a name such as
/// `frame["N3"]` for a known label, or [Frame::get] for external input.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Frame(pub [Vec3; 19]);

impl Frame {
    /// Find a point by name without panicking on unknown labels.
    pub fn get(&self, label: &str) -> Option<&Vec3> {
        POINTS.iter().position(|p| *p == label).map(|i| &self.0[i])
    }
    /// The 57 coordinates, ordered x, y, z for each point.
    pub fn as_slice(&self) -> &[f64] {
        self.0.as_flattened()
    }
}

impl Index<&str> for Frame {
    type Output = Vec3;
    fn index(&self, name: &str) -> &Vec3 {
        self.get(name)
            .unwrap_or_else(|| panic!("unknown surface point {name}"))
    }
}

/// Which side of the body to simulate.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Side {
    /// The fitted side.
    #[default]
    Left,
    /// Reflection of the left-side model across the body's midline.
    Right,
}

impl FromStr for Side {
    type Err = Error;
    fn from_str(value: &str) -> Result<Self, Error> {
        match value {
            "L" => Ok(Self::Left),
            "R" => Ok(Self::Right),
            _ => Err(Error::Side),
        }
    }
}

/// Configuration for [SwayModel::new]. Default configuration requires an
/// explicit adult confirmation. Use [Config::adult] for an adult avatar.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Config {
    /// Confirm the subject is an adult.
    pub adult: bool,
    /// Side to simulate. Pass the same inputs to both sides.
    pub side: Side,
    /// From 1.0 (standard) to 2.0 (softest).
    pub softness: f64,
    /// From 0.25 (longest decay) to 1.0 (standard).
    pub damping: f64,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            adult: false,
            side: Side::Left,
            softness: 1.0,
            damping: 1.0,
        }
    }
}

impl Config {
    /// Confirm an adult avatar and use standard left-side settings.
    pub fn adult() -> Self {
        Self {
            adult: true,
            ..Self::default()
        }
    }

    fn validate(&self) -> Result<(), Error> {
        if !self.adult {
            return Err(Error::NotAdult);
        }
        if !(SOFTNESS_RANGE.0..=SOFTNESS_RANGE.1).contains(&self.softness) {
            return Err(Error::Softness);
        }
        if !(DAMPING_RANGE.0..=DAMPING_RANGE.1).contains(&self.damping) {
            return Err(Error::Damping);
        }
        Ok(())
    }
}

/// Invalid input or an unrepresentable calculation. Rejected inputs leave
/// playback state and tuning unchanged.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Error {
    /// Missing adult confirmation.
    NotAdult,
    /// Unsupported per-side volume.
    Volume,
    /// Unknown support condition.
    Condition,
    /// Unknown side identifier.
    Side,
    /// Softness outside the supported interval.
    Softness,
    /// Damping outside the supported interval.
    Damping,
    /// Invalid time interval or non-finite drive.
    Step,
    /// Invalid arm swing.
    Arm,
    /// Incomplete or non-finite pose sequence.
    Poses,
    /// A half-turn between consecutive frames cannot be resolved unambiguously.
    RotationJump,
    /// The supplied values exceeded floating-point limits.
    Overflow,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotAdult => write!(
                f,
                "adult avatars only. Confirm with Config::adult() or --adult"
            ),
            Self::Volume => write!(
                f,
                "volume must be one of {VOLUMES_ML:?} mL per side (largest {MAX_VOLUME_ML})"
            ),
            Self::Condition => write!(f, "condition must be one of {}", CONDITIONS.join(", ")),
            Self::Side => write!(f, "side must be L or R"),
            Self::Softness => write!(f, "softness must be between 1 and 2"),
            Self::Damping => write!(f, "damping must be between 0.25 and 1"),
            Self::Step => write!(
                f,
                "expected nine finite drive values and 0 < dt <= 60 seconds"
            ),
            Self::Arm => write!(f, "arm swing must be between -1 and 1"),
            Self::Poses => write!(
                f,
                "expected at least three finite poses, matching rotations and a positive finite fps"
            ),
            Self::RotationJump => write!(
                f,
                "ambiguous 180 degree rotation between frames. Add intermediate poses"
            ),
            Self::Overflow => write!(
                f,
                "numerical overflow. Check input units and discontinuities"
            ),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Default, Clone, Copy)]
struct State {
    motion: Motion,
    history: Option<History>,
    extra: Option<readout::Memory>,
    force: Vec3,
    last: Option<(Drive, f64)>,
}

/// Stateful solver for a single side of an adult avatar. Coefficients are
/// shared read-only. A step needs neither a heap allocation nor file I/O.
#[derive(Clone)]
pub struct SwayModel {
    fit: &'static Fit,
    volume_ml: f64,
    condition: &'static str,
    config: Config,
    rest: Frame,
    dynamics: Dynamics,
    state: State,
}

impl SwayModel {
    /// Select one of the 36 fits. Accepts the four names in [CONDITIONS]
    /// and their Japanese equivalents なし, ブラ, スポブラ and ビキニ.
    pub fn new(volume_ml: f64, condition: &str, config: Config) -> Result<Self, Error> {
        config.validate()?;
        let (fit, condition) = fit::lookup(volume_ml, condition)?;
        let rest = Frame(from_fn(|i| {
            let mut point = fit.points[i].rest;
            if config.side == Side::Right {
                point[0] = -point[0];
            }
            point
        }));
        Ok(Self {
            fit,
            volume_ml,
            condition,
            config,
            rest,
            dynamics: Dynamics::new(fit, config.softness, config.damping),
            state: State::default(),
        })
    }

    /// Volume of one side in millilitres.
    pub fn volume_ml(&self) -> f64 {
        self.volume_ml
    }

    /// Canonical support label.
    pub fn condition(&self) -> &'static str {
        self.condition
    }

    /// Side and current tuning values.
    pub fn config(&self) -> Config {
        self.config
    }

    /// The standing shape in thorax-local metres.
    pub fn rest(&self) -> &Frame {
        &self.rest
    }

    /// Convert displacements to local positions by adding the standing shape.
    pub fn positions(&self, moved: &Frame) -> Frame {
        Frame(from_fn(|i| {
            from_fn(|axis| self.rest.0[i][axis] + moved.0[i][axis])
        }))
    }

    /// Change stiffness and damping without restarting motion. Only the
    /// default values (1.0, 1.0) were compared with finite-element data.
    pub fn tune(&mut self, softness: f64, damping: f64) -> Result<(), Error> {
        let config = Config {
            softness,
            damping,
            ..self.config
        };
        config.validate()?;
        self.dynamics = Dynamics::new(self.fit, softness, damping);
        self.config = config;
        Ok(())
    }

    /// Clear all motion and filter history while retaining the fit and tuning.
    pub fn reset(&mut self) {
        self.state = State::default();
    }

    /// Advance by one sample and return 19 displacements from rest, in metres.
    /// The first sample initializes the filters without advancing the oscillators.
    /// Subsequent samples are interpolated over 0 < dt ≤ 60 seconds. Reset at
    /// cuts. The arm input is in [-1, 1], or zero if unknown.
    pub fn step(&mut self, dt: f64, mut drive: Drive, mut arm: f64) -> Result<Frame, Error> {
        if !(dt > 0.0 && dt <= 60.0) || !drive.iter().all(|x| x.is_finite()) {
            return Err(Error::Step);
        }
        if !arm.is_finite() || arm.abs() > 1.00001 {
            return Err(Error::Arm);
        }
        if self.config.side == Side::Right {
            // Angular quantities are axial vectors under reflection.
            for i in [0, 4, 5, 7, 8] {
                drive[i] = -drive[i];
            }
            arm = -arm;
        }

        let input = (drive, arm);
        // Commit only after a successful step, including for extreme finite inputs.
        let mut next = self.state;
        if let Some(start) = next.last {
            self.dynamics.advance(&mut next.motion, dt, start, input);
            if !self.fit.short {
                let at_rest = |d| specific_force(d, self.fit.center, [0.0; 3]);
                next.force = lag(&next.force, &at_rest(start.0), &at_rest(drive), dt, 0.015);
            }
        }
        next.last = Some(input);
        let mut out = readout::read(self.fit, next.motion, arm, next.force);
        if let Some(extra) = self.fit.extra {
            extra.correct(&mut next.extra, dt, input, next.motion, &mut out)?;
        }
        let history = History::update(&mut next.history, dt, drive, arm);
        let cap = self.fit.cap_mm;
        for (value, row) in out.0.as_flattened_mut().iter_mut().zip(&self.fit.weights) {
            *value += 0.001 * dot(row, &history).clamp(-cap, cap);
        }
        if self.config.side == Side::Right {
            for point in &mut out.0 {
                point[0] = -point[0];
            }
        }
        if !out
            .as_slice()
            .iter()
            .chain(&next.motion.z)
            .chain(&next.motion.v)
            .chain(&next.force)
            .all(|x| x.is_finite())
        {
            return Err(Error::Overflow);
        }
        self.state = next;
        Ok(out)
    }
}

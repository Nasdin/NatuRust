//! Shared animation sources for Motion Lab and the native video filter.
use super::{MotionSource, exercise, rig_frame};
use naturust::{AT_REST, Drive, arm_swing, drive_from_poses};
use std::f64::consts::TAU;

/// The order in ALL also defines the stable WebAssembly clip IDs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "cli", derive(clap::ValueEnum))]
pub enum Preset {
    Run,
    Bounce,
    Dance,
    Rest,
    Lean,
    Turn,
    Wipe,
    Walk,
    Jump,
    #[cfg_attr(feature = "cli", value(name = "pushup", alias = "push-up"))]
    PushUp,
    Satin,
    Pulse,
    Counter,
}

impl Preset {
    pub const ALL: [Self; 13] = [
        Self::Run,
        Self::Bounce,
        Self::Dance,
        Self::Rest,
        Self::Lean,
        Self::Turn,
        Self::Wipe,
        Self::Walk,
        Self::Jump,
        Self::PushUp,
        Self::Satin,
        Self::Pulse,
        Self::Counter,
    ];

    /// Table actions differ in their hand path and timing. They drive the
    /// same shoulder, elbow and contact rig from targets in world space.
    pub fn table_frame(self, index: usize) -> Option<crate::WipeFrame> {
        if index >= exercise::period(self) {
            return None;
        }
        match self {
            Self::Satin => Some(crate::sweep(index)),
            Self::Counter => Some(crate::counter(index)),
            Self::Wipe => Some(crate::WipeFrame::at(index)),
            _ => None,
        }
    }
}

/// One periodic drive and its solver time step in seconds.
pub struct Clip {
    pub samples: Vec<(Drive, f64)>,
    pub dt: f64,
    calibration: bool,
    pub(crate) reaches: Vec<[crate::Reach; 2]>,
}

/// Synthetic gestures for a five-second fashion shot. Pivot around the hips,
/// 38 cm below the thorax. Positive pitch brings the shoulders forward.
pub fn gesture_pose(turn: bool, frame: usize) -> [f64; 6] {
    let t = frame as f64 / 120.0;
    let ease = |start: f64, end: f64| {
        let x = ((t - start) / (end - start)).clamp(0., 1.);
        x * x * x * (10. + x * (6. * x - 15.))
    };
    let weight = ease(0.25, 1.8) - ease(3.2, 4.95);
    let bend = ease(0.6, 1.65) - ease(2.65, 3.9);
    let pitch = if turn { 0.07 * bend } else { 0.37 * bend };
    let yaw = if turn { 0.61 * weight } else { -0.10 * weight };
    let roll = if turn { -0.08 * bend } else { 0.05 * weight };
    let reach = 0.38 * pitch.sin();
    let x = reach * yaw.sin() + if turn { 0.037 } else { 0.013 } * weight;
    let y = 0.38 * (pitch.cos() - 1.0) - 0.011 * weight + 0.003 * (TAU * t * 0.4).sin();
    [x, y, reach * yaw.cos(), pitch, yaw, roll]
}

impl Clip {
    pub fn new(preset: Preset) -> Self {
        let mut clip = match preset {
            Preset::Run => Self::from_csv(
                include_str!("../../validation/run_unseen.csv"),
                (2.0 / 3.0) / 111.0,
            ),
            Preset::Bounce => Self::bounce(),
            Preset::Pulse => {
                // 26 mm sine at two cycles per second. The drive is
                // gravity minus analytic acceleration, with no spin.
                let samples = (0..exercise::period(preset))
                    .map(|i| {
                        let y = rig_frame(preset, i).unwrap().torso[1];
                        let mut force = AT_REST;
                        force[1] += (2. * TAU).powi(2) * y;
                        (force, 0.)
                    })
                    .collect();
                Self {
                    samples,
                    dt: 1. / 120.,
                    calibration: true,
                    reaches: Vec::new(),
                }
            }
            Preset::Rest => Self {
                calibration: false,
                samples: vec![(AT_REST, 0.0)],
                reaches: Vec::new(),
                dt: 1.0 / 120.0,
            },
            _ => Self::gesture(preset),
        };
        let poses: Option<&[u8]> = match preset {
            Preset::Run => Some(include_bytes!("../data/arms/run.i16")),
            Preset::Walk => Some(include_bytes!("../data/arms/walk.i16")),
            Preset::PushUp => Some(include_bytes!("../data/arms/pushup.i16")),
            _ => None,
        };
        if let Some(data) = poses {
            clip.reaches = crate::Reach::unpack(data, clip.samples.len());
        }
        clip
    }

    /// Arm segments in the moving thorax frame. IK and motion capture
    /// override the spread slider wherever the skeleton controls the hands.
    pub fn arms(&self, index: usize, spread: f64) -> Option<[crate::Reach; 2]> {
        let (_, swing) = *self.samples.get(index)?;
        Some(
            self.reaches
                .get(index)
                .copied()
                .unwrap_or_else(|| crate::Reach::spread(spread, swing)),
        )
    }
    pub fn reach(&self, index: usize) -> Option<[crate::Reach; 2]> {
        self.arms(index, 24.)
    }

    /// Pulse is a controlled input. The fitted model already responds to
    /// its prescribed acceleration. Remove that part from the extra body
    /// sway, preserving any simultaneous user input and contact forces.
    pub fn tissue_drive(&self, source: Drive, mut drive: Drive) -> Drive {
        if self.calibration {
            drive[1] -= source[1] - AT_REST[1];
        }
        drive
    }

    /// Settle for whole cycles, always ending at phase zero.
    pub fn warmup(&self) -> usize {
        let count = self.samples.len();
        if count == 0 || !self.dt.is_finite() || self.dt <= 0. {
            return 0;
        }
        let seconds = if self.calibration { 9. } else { 3.6 };
        let cycles = (seconds / self.dt / count as f64).ceil() as usize;
        cycles.saturating_mul(count)
    }

    pub fn source(&self, speed: f64) -> MotionSource<'_> {
        MotionSource::Performance { clip: self, speed }
    }

    fn from_csv(text: &str, dt: f64) -> Self {
        // This fixed numeric file is checked by the validation examples.
        let samples = text
            .lines()
            .skip(1)
            .map(|row| {
                let mut fields = row
                    .split(',')
                    .skip(1)
                    .map(|s| s.parse::<f64>().expect("valid embedded clip number"));
                let drive =
                    std::array::from_fn(|_| fields.next().expect("complete embedded clip row"));
                (drive, fields.next().expect("complete embedded clip row"))
            })
            .collect();
        Self {
            samples,
            calibration: false,
            dt,
            reaches: Vec::new(),
        }
    }

    fn bounce() -> Self {
        // The native bounce example, sampled at 120 Hz.
        let phase = |i: usize| TAU * i as f64 / 48.0;
        let positions: Vec<_> = (0..48)
            .map(|i| [0., 1.19 + 0.04 * phase(i).cos(), 0.])
            .collect();
        let rotations: Vec<_> = (0..48)
            .map(|i| {
                let (s, c) = (0.10 * phase(i).sin()).sin_cos();
                [[c, 0., s], [0., 1., 0.], [-s, 0., c]]
            })
            .collect();
        let drives = drive_from_poses(&positions, &rotations, 120.0, true)
            .expect("finite periodic poses at 120 Hz");
        let samples = drives
            .into_iter()
            .enumerate()
            .map(|(i, d)| {
                let angle = 20.0 * phase(i).sin();
                (d, arm_swing(angle, -angle))
            })
            .collect();
        Self {
            samples,
            calibration: false,
            reaches: Vec::new(),
            dt: 1.0 / 120.0,
        }
    }

    fn gesture(preset: Preset) -> Self {
        let frames = exercise::period(preset);
        let mut positions = Vec::with_capacity(frames);
        let mut rotations = Vec::with_capacity(frames);
        let mut swings = Vec::with_capacity(frames);
        let mut reaches = Vec::new();
        for frame in 0..frames {
            let key = rig_frame(preset, frame).expect("complete rigged clip");
            if let Some(pose) = preset.table_frame(frame) {
                reaches.push(std::array::from_fn(|i| crate::Reach::solve(&pose, i)));
            } else if preset == Preset::Dance {
                reaches.push(crate::dance_frame(frame).unwrap().arms);
            }
            swings.push(key.swing);
            let [x, y, z, pitch, yaw, roll] = key.torso;
            positions.push([x, y, z]);
            rotations.push(rotation(pitch, yaw, roll));
        }
        let mut drives = drive_from_poses(&positions, &rotations, 120., true)
            .expect("finite periodic poses at 120 Hz");
        // A cubic spline rounds the discontinuity in ground reaction at
        // takeoff and landing. In this authored jump, the trunk is upright
        // and follows an exact ballistic arc throughout free flight.
        if preset == Preset::Jump {
            for (drive, position) in drives.iter_mut().zip(&positions) {
                if position[1] > 0. {
                    *drive = [0.; 9];
                }
            }
        }
        Self {
            reaches,
            calibration: false,
            samples: drives.into_iter().zip(swings).collect(),
            dt: 1. / 120.,
        }
    }
}

pub(super) fn rotation(pitch: f64, yaw: f64, roll: f64) -> naturust::Rotation {
    let (a, b) = pitch.sin_cos();
    let (c, d) = yaw.sin_cos();
    let (e, f) = roll.sin_cos();
    // In the same YXZ order as the rendered reference rig.
    [
        [d * f + c * a * e, c * a * f - d * e, c * b],
        [b * e, b * f, -a],
        [d * a * e - c * f, d * a * f + c * e, d * b],
    ]
}

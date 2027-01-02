//! Local, single-camera animation finishing for a clothed adult avatar.
//! A similarity track estimates translation and roll. The same Rust model
//! drives a curved 3D garment in the native filter and the browser rig.
//! A monocular image cannot recover true depth, scale or tissue properties.
#![forbid(unsafe_code)]

mod avatar;
mod clips;
mod counter;
mod dance;
pub mod elastic;
mod exercise;
mod flesh;
pub use flesh::{Cage, PATCH};
mod mesh;
pub mod nedo;
mod reach;
mod satin;
mod sweep;
mod tissue;
mod track;
mod wipe;

pub use avatar::{AvatarModel, DEFAULT_VOLUME_ML};
pub use clips::{Clip, Preset, gesture_pose};
pub use counter::{COUNTER_FRAMES, counter, counter_head};
pub use dance::{DANCE_FRAMES, DanceFrame, dance_frame};
pub use exercise::{RigFrame, rig_frame};
use mesh::Garment;
pub use mesh::PhotoMesh;
use naturust::{Config, Drive, Frame, Side, drive_from_poses};
pub use reach::Reach;
use std::fmt;
pub use sweep::{SWEEP_FRAMES, sweep, sweep_expression, sweep_head};
pub use tissue::Tissue;
pub use track::Tracker;
pub use wipe::{TABLE_HEIGHT, WipeFrame};

/// Centre in fractions of image width and height (top left is zero), apparent
/// scale relative to the first frame and counterclockwise roll in radians.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Pose {
    pub u: f64,
    pub v: f64,
    pub scale: f64,
    pub roll: f64,
}

impl Pose {
    pub fn centered(u: f64, v: f64) -> Self {
        Self {
            u,
            v,
            scale: 1.0,
            roll: 0.0,
        }
    }

    /// A tracked pose must have a visible centre, positive bounded scale and
    /// roll expressed in radians on the principal interval.
    pub fn is_valid(self) -> bool {
        (0.0..=1.0).contains(&self.u)
            && (0.0..=1.0).contains(&self.v)
            && (0.25..=4.0).contains(&self.scale)
            && self.roll.abs() <= std::f64::consts::PI
    }
    fn values(self) -> [f64; 4] {
        [self.u, self.v, self.scale, self.roll]
    }

    fn from_values([u, v, scale, roll]: [f64; 4]) -> Self {
        Self { u, v, scale, roll }
    }
}

/// Width of the view at the character's torso, in mm, is a calibration input.
#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub width: usize,
    pub height: usize,
    pub span_mm: f64,
}

impl Camera {
    pub fn byte_len(self) -> Result<usize, Error> {
        if !(64..=8192).contains(&self.width)
            || !(64..=8192).contains(&self.height)
            || !(300.0..=5000.0).contains(&self.span_mm)
        {
            return Err(Error::Camera);
        }
        Ok(4 * self.width * self.height)
    }
}

#[derive(Debug, PartialEq)]
pub enum Error {
    Camera,
    Track,
    Signal,
    Frame,
    Model(naturust::Error),
}
impl From<naturust::Error> for Error {
    fn from(value: naturust::Error) -> Self {
        Self::Model(value)
    }
}
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Camera => f.write_str(
                "expected dimensions from 64 to 8192 and a view width from 300 to 5000 mm",
            ),
            Self::Track => {
                f.write_str("expected at least three valid poses at 5 to 240 frames per second")
            }
            Self::Signal => f.write_str("expected a non-empty loop sampled at 5 to 1000 Hz and playback speed from 0.25 to 1"),
            Self::Frame => f.write_str("invalid RGBA buffer length or frame index"),
            Self::Model(e) => e.fmt(f),
        }
    }
}
impl std::error::Error for Error {}

/// Smooth the measured *pose*, before taking second derivatives. About 55 ms
/// suppresses pixel jitter while retaining the timing of deliberate movement.
fn smooth(track: &[Pose], fps: f64) -> Vec<Pose> {
    let sigma = (fps * 0.055).max(0.65);
    let radius = (sigma * 3.).ceil() as usize;
    // Keep roll continuous when an imported track crosses ±π.
    let mut continuous = track.to_vec();
    for i in 1..continuous.len() {
        let delta = track[i].roll - track[i - 1].roll;
        continuous[i].roll = continuous[i - 1].roll + delta.sin().atan2(delta.cos());
    }
    (0..track.len())
        .map(|i| {
            // A local linear fit preserves constant velocity even at the
            // asymmetric ends of a shot. A truncated mean would induce a jerk.
            let mut zeroth = [0.; 4];
            let mut first = [0.; 4];
            let (mut a, mut b, mut c) = (0., 0., 0.);
            for (j, p) in continuous
                .iter()
                .enumerate()
                .take(i + radius + 1)
                .skip(i.saturating_sub(radius))
            {
                let t = j as f64 - i as f64;
                let w = (-0.5 * (t / sigma).powi(2)).exp();
                for (k, x) in p.values().into_iter().enumerate() {
                    zeroth[k] += w * x;
                    first[k] += w * t * x;
                }
                a += w;
                b += w * t;
                c += w * t * t;
            }
            let det = a * c - b * b;
            Pose::from_values(std::array::from_fn(|k| {
                (c * zeroth[k] - b * first[k]) / det
            }))
        })
        .collect()
}

/// The garment always follows the filmed pose. Its secondary motion can
/// follow the same track or preview a separate periodic animation signal.
#[derive(Clone, Copy)]
pub enum MotionSource<'a> {
    /// Infer in-plane motion from the smoothed shot.
    Tracked,
    /// A rigged preset with two independently moving contact surfaces.
    Performance { clip: &'a Clip, speed: f64 },
    /// Replay one period of (thorax drive, arm swing) samples at the
    /// original solver interval. Speed scales playback, not the forces.
    Loop {
        samples: &'a [(Drive, f64)],
        dt: f64,
        speed: f64,
    },
}

fn tracked_motion(
    camera: Camera,
    poses: &[Pose],
    fps: f64,
    models: &mut [AvatarModel; 2],
) -> Result<Vec<[Frame; 2]>, Error> {
    let span = camera.span_mm / 1000.;
    // The source has no measured optical-axis travel, yaw, pitch or arm
    // signal. Leave those inputs zero. Scale affects only projection.
    let positions = poses
        .iter()
        .map(|p| {
            [
                (p.u - poses[0].u) * span,
                (poses[0].v - p.v) * span * camera.height as f64 / camera.width as f64,
                0.,
            ]
        })
        .collect::<Vec<_>>();
    let rotations = poses
        .iter()
        .map(|p| {
            let (s, c) = p.roll.sin_cos();
            [[c, -s, 0.], [s, c, 0.], [0., 0., 1.]]
        })
        .collect::<Vec<_>>();
    let drives = drive_from_poses(&positions, &rotations, fps, false)?;
    let mut moved = Vec::with_capacity(poses.len());
    for drive in drives {
        moved.push([
            models[0].step(1. / fps, drive, 0.)?,
            models[1].step(1. / fps, drive, 0.)?,
        ]);
    }
    Ok(moved)
}

fn sampled_motion(
    count: usize,
    fps: f64,
    models: &mut [AvatarModel; 2],
    samples: &[(Drive, f64)],
    clip: Option<&Clip>,
    dt: f64,
    speed: f64,
) -> Result<Vec<[Frame; 2]>, Error> {
    if samples.is_empty() || !(0.001..=0.2).contains(&dt) || !(0.25..=1.).contains(&speed) {
        return Err(Error::Signal);
    }
    let mut tissue = Tissue::default();
    let mut step = |i: usize| -> Result<_, Error> {
        let (drive, arm) = samples[i];
        let mut body = [
            models[0].step(dt, drive, arm)?,
            models[1].step(dt, drive, arm)?,
        ];
        if let Some(clip) = clip
            && let Some(reach) = clip.reach(i)
        {
            tissue.apply(
                dt,
                clip.tissue_drive(drive, drive),
                &reach,
                models,
                &mut body,
            );
        }
        Ok(body)
    };
    // Match the 3D guide's pre-roll and sample phase, including slow motion.
    let warmup = clip.map_or(3 * samples.len(), Clip::warmup);
    for i in 0..warmup {
        step(i % samples.len())?;
    }
    let mut moved = Vec::with_capacity(count);
    let mut next = 0;
    let mut frame = [Frame::default(); 2];
    for i in 0..count {
        let target = (i as f64 / fps * speed / dt).floor() as usize;
        while next <= target {
            frame = step(next % samples.len())?;
            next += 1;
        }
        moved.push(frame);
    }
    Ok(moved)
}

/// Independent, seekable film. Replaying a frame does not advance any state.
pub struct Film {
    pub camera: Camera,
    poses: Vec<Pose>,
    moved: Vec<[Frame; 2]>,
    garment: Garment,
}

impl Film {
    pub fn new(
        camera: Camera,
        track: &[Pose],
        fps: f64,
        volume: f64,
        condition: &str,
        config: Config,
    ) -> Result<Self, Error> {
        Self::with_source(
            camera,
            track,
            fps,
            volume,
            condition,
            config,
            MotionSource::Tracked,
        )
    }

    /// Prepare all frames. The source drives both sides of the simulation,
    /// while the smoothed track places the garment in the shot.
    pub fn with_source(
        camera: Camera,
        track: &[Pose],
        fps: f64,
        volume: f64,
        condition: &str,
        config: Config,
        source: MotionSource<'_>,
    ) -> Result<Self, Error> {
        camera.byte_len()?;
        if track.len() < 3 || !(5.0..=240.0).contains(&fps) || !track.iter().all(|p| p.is_valid()) {
            return Err(Error::Track);
        }
        let mut models = [
            AvatarModel::new(
                volume,
                condition,
                Config {
                    side: Side::Left,
                    ..config
                },
            )?,
            AvatarModel::new(
                volume,
                condition,
                Config {
                    side: Side::Right,
                    ..config
                },
            )?,
        ];
        let garment = Garment::new([models[0].rest(), models[1].rest()]);
        let poses = smooth(track, fps);
        let moved = match source {
            MotionSource::Tracked => tracked_motion(camera, &poses, fps, &mut models)?,
            MotionSource::Loop { samples, dt, speed } => {
                sampled_motion(track.len(), fps, &mut models, samples, None, dt, speed)?
            }
            MotionSource::Performance { clip, speed } => sampled_motion(
                track.len(),
                fps,
                &mut models,
                &clip.samples,
                Some(clip),
                clip.dt,
                speed,
            )?,
        };
        Ok(Self {
            camera,
            poses,
            moved,
            garment,
        })
    }

    pub fn motion(&self, index: usize) -> Option<&[Frame; 2]> {
        self.moved.get(index)
    }

    /// Draw a colour-keyed inspection grid on an already rendered frame
    /// of the blue satin close-up. Use the regular mesh on other materials.
    pub fn satin_grid(&self, index: usize, dest: &mut [u8]) -> Result<(), Error> {
        if dest.len() != self.camera.byte_len()? {
            return Err(Error::Frame);
        }
        let body = self.motion(index).ok_or(Error::Frame)?;
        satin::overlay(self.camera, self.poses[index], body, dest);
        Ok(())
    }

    /// Render into an equally sized RGBA destination. The texture source must
    /// always be the unmodified source frame to avoid feedback across seeks.
    pub fn render(
        &mut self,
        index: usize,
        src: &[u8],
        dest: &mut [u8],
        overlay: bool,
    ) -> Result<(), Error> {
        if src.len() != self.camera.byte_len()? || src.len() != dest.len() {
            return Err(Error::Frame);
        }
        let Some(moved) = self.moved.get(index) else {
            return Err(Error::Frame);
        };
        dest.copy_from_slice(src);
        if !overlay
            && moved
                .iter()
                .all(|m| m.as_slice().iter().all(|v| v.abs() < 1e-10))
        {
            return Ok(());
        }
        self.garment
            .draw(self.camera, self.poses[index], moved, src, dest, overlay);
        Ok(())
    }
}

#[cfg(test)]
mod smoothing_tests {
    use super::*;

    #[test]
    fn constant_velocity_and_wrapped_angles_remain_linear_at_both_ends() {
        let track: Vec<_> = (0..24)
            .map(|i| {
                let t = i as f64;
                let roll = 3. + 0.02 * t;
                Pose {
                    u: 0.4 + 0.003 * t,
                    v: 0.5 - 0.012 * t,
                    scale: 1.,
                    roll: roll.sin().atan2(roll.cos()),
                }
            })
            .collect();
        for (i, p) in smooth(&track, 24.).iter().enumerate() {
            assert!((p.u - track[i].u).abs() < 1e-12);
            assert!((p.v - track[i].v).abs() < 1e-12);
            assert!((p.roll - 3. - 0.02 * i as f64).abs() < 1e-12);
        }
    }
}

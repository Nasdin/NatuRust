//! Native entry points for the browser and ComfyUI garment filter.
#![forbid(unsafe_code)]
mod movie;

use clap::{Args, Parser, Subcommand};
use naturust::{CONDITIONS, Config};
use naturust_film::{Camera, Clip, Film, MotionSource, Pose, Preset, Tracker};
use std::{
    error::Error,
    io::{self, Read, Write},
    path::PathBuf,
    process::ExitCode,
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Parser)]
#[command(
    version,
    about = "Fit simulated motion to a clothed fictional adult character."
)]
struct Options {
    #[command(subcommand)]
    action: Action,
}

#[derive(Args)]
struct Calibration {
    /// Approximate scene width at the character's torso in millimetres.
    #[arg(long, default_value_t = 590.)]
    span_mm: f64,
    /// Confirm the source is a fictional adult avatar.
    #[arg(long, required = true)]
    adult: bool,
}

impl Calibration {
    fn camera(&self, width: usize, height: usize) -> Result<Camera> {
        let camera = Camera {
            width,
            height,
            span_mm: self.span_mm,
        };
        camera.byte_len()?;
        Ok(camera)
    }
}

#[derive(Args)]
struct View {
    #[arg(long)]
    width: usize,
    #[arg(long)]
    height: usize,
    #[command(flatten)]
    calibration: Calibration,
}
impl View {
    fn camera(&self) -> Result<Camera> {
        self.calibration.camera(self.width, self.height)
    }
}

#[derive(Args)]
struct Anchor {
    /// Initial horizontal centre, fraction of frame width from the left.
    #[arg(long, default_value_t = 0.525)]
    u: f64,
    /// Initial vertical centre, fraction of frame height from the top.
    #[arg(long, default_value_t = 0.595)]
    v: f64,
}

#[derive(Args)]
struct Settings {
    #[arg(long, default_value_t = 400.)]
    volume: f64,
    #[arg(long, default_value="bra", value_parser=CONDITIONS)]
    condition: String,
    #[arg(long, default_value_t = 1.)]
    softness: f64,
    #[arg(long, default_value_t = 1.)]
    damping: f64,
    /// Draw the animated mesh over the source.
    #[arg(long)]
    mesh: bool,
    /// Inspect blue satin in the close-up using a colour-keyed grid.
    #[arg(long, conflicts_with = "mesh")]
    satin_grid: bool,
    /// Use a Motion Lab loop. Omit to derive the drive from the shot.
    #[arg(long, value_enum)]
    motion: Option<Preset>,
    /// Playback speed for a preset, from 0.25 to 1.
    #[arg(long, requires = "motion")]
    speed: Option<f64>,
}

#[derive(Subcommand)]
enum Action {
    /// Track one local video and write a silent MP4 (requires FFmpeg and ffprobe).
    Apply {
        input: PathBuf,
        /// A new .mp4 file. Existing files are preserved.
        output: PathBuf,
        #[command(flatten)]
        calibration: Calibration,
        #[command(flatten)]
        anchor: Anchor,
        #[command(flatten)]
        settings: Settings,
    },
    /// Track packed RGBA8 on stdin. Writes a pose CSV to stdout.
    Track {
        #[command(flatten)]
        view: View,
        #[command(flatten)]
        anchor: Anchor,
    },
    /// Animate packed RGBA8 on stdin with a pose CSV. Writes RGBA8 to stdout.
    Render {
        #[command(flatten)]
        view: View,
        #[arg(long)]
        track: PathBuf,
        #[arg(long, default_value_t = 24.)]
        fps: f64,
        #[command(flatten)]
        settings: Settings,
    },
}

fn read_frame(input: &mut impl Read, buf: &mut [u8]) -> io::Result<bool> {
    if input.read(&mut buf[..1])? == 0 {
        return Ok(false);
    }
    input.read_exact(&mut buf[1..])?;
    Ok(true)
}

fn track(
    camera: Camera,
    anchor: Anchor,
    mut input: impl Read,
    mut save: impl FnMut(Pose) -> io::Result<()>,
) -> Result<()> {
    let mut tracker = Tracker::new(camera, Pose::centered(anchor.u, anchor.v))?;
    let mut pixels = vec![0; camera.byte_len()?];
    let mut count = 0;
    while read_frame(&mut input, &mut pixels)? {
        save(tracker.observe(&pixels)?)?;
        count += 1;
    }
    if count < 3 {
        return Err("at least three frames required".into());
    }
    Ok(())
}

impl Settings {
    fn render(
        &self,
        camera: Camera,
        poses: &[Pose],
        fps: f64,
        mut input: impl Read,
        mut output: impl Write,
    ) -> Result<()> {
        let config = Config {
            softness: self.softness,
            damping: self.damping,
            ..Config::adult()
        };
        let clip = self.motion.map(Clip::new);
        let source = clip.as_ref().map_or(MotionSource::Tracked, |c| {
            c.source(self.speed.unwrap_or(1.))
        });
        let mut film = Film::with_source(
            camera,
            poses,
            fps,
            self.volume,
            &self.condition,
            config,
            source,
        )?;
        let mut pixels = vec![0; camera.byte_len()?];
        let mut result = vec![0; pixels.len()];
        for i in 0..poses.len() {
            if !read_frame(&mut input, &mut pixels)? {
                return Err("fewer frames than track rows".into());
            }
            film.render(i, &pixels, &mut result, self.mesh)?;
            if self.satin_grid {
                film.satin_grid(i, &mut result)?;
            }
            output.write_all(&result)?;
            // A raw pipe caller can stream a frame at a time.
            output.flush()?;
        }
        if input.read(&mut pixels[..1])? != 0 {
            return Err("more frames than track rows".into());
        }
        Ok(())
    }
}

fn run() -> Result<()> {
    match Options::parse().action {
        Action::Apply {
            input,
            output,
            calibration,
            anchor,
            settings,
        } => movie::apply(&input, &output, calibration, anchor, settings),
        Action::Track { view, anchor } => {
            let camera = view.camera()?;
            let mut output = io::stdout().lock();
            writeln!(output, "u,v,scale,roll")?;
            track(
                camera,
                anchor,
                io::stdin().lock(),
                |Pose { u, v, scale, roll }| writeln!(output, "{u:.9},{v:.9},{scale:.9},{roll:.9}"),
            )
        }
        Action::Render {
            view,
            track,
            fps,
            settings,
        } => {
            let camera = view.camera()?;
            let mut reader = csv::Reader::from_path(track)?;
            if !reader.headers()?.iter().eq(["u", "v", "scale", "roll"]) {
                return Err("expected u,v,scale,roll columns".into());
            }
            let mut poses = Vec::new();
            for record in reader.records() {
                let r = record?;
                poses.push(Pose {
                    u: r[0].parse()?,
                    v: r[1].parse()?,
                    scale: r[2].parse()?,
                    roll: r[3].parse()?,
                });
            }
            settings.render(camera, &poses, fps, io::stdin().lock(), io::stdout().lock())
        }
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("naturust-film: {e}");
            ExitCode::from(2)
        }
    }
}

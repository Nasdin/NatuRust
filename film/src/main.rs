//! Native filter used by the ComfyUI node. Frames are tightly packed RGBA8,
//! top row first, with one input and one output frame per rendering step.
#![forbid(unsafe_code)]
use clap::{Args, Parser, Subcommand};
use naturust::{CONDITIONS, Config};
use naturust_film::{Camera, Film, Pose, Tracker};
use std::{
    error::Error,
    io::{self, Read, Write},
    path::PathBuf,
    process::ExitCode,
};

#[derive(Parser)]
#[command(
    version,
    about = "Fit simulated motion to a fully clothed fictional adult character. Reads raw RGBA8 on stdin."
)]
struct Options {
    #[command(subcommand)]
    action: Action,
}

#[derive(Args)]
struct View {
    #[arg(long)]
    width: usize,
    #[arg(long)]
    height: usize,
    /// Approximate scene width at the character's torso in millimetres.
    #[arg(long, default_value_t = 590.)]
    span_mm: f64,
    /// Confirm the source is an adult avatar.
    #[arg(long)]
    adult: bool,
}
impl View {
    fn camera(&self) -> Result<Camera, Box<dyn Error>> {
        if !self.adult {
            return Err("confirm a fictional adult subject with --adult".into());
        }
        Ok(Camera {
            width: self.width,
            height: self.height,
            span_mm: self.span_mm,
        })
    }
}

#[derive(Subcommand)]
enum Action {
    /// Fit the shoulders of an uncut waist-up shot. Writes a track CSV.
    Track {
        #[command(flatten)]
        view: View,
        /// Initial horizontal centre, fraction of frame width from the left.
        #[arg(long, default_value_t = 0.525)]
        u: f64,
        /// Initial vertical centre, fraction of frame height from the top.
        #[arg(long, default_value_t = 0.595)]
        v: f64,
    },
    /// Animate the fitted garment. Writes raw RGBA8 on stdout.
    Render {
        #[command(flatten)]
        view: View,
        #[arg(long)]
        track: PathBuf,
        #[arg(long, default_value_t = 24.)]
        fps: f64,
        #[arg(long, default_value_t = 400.)]
        volume: f64,
        #[arg(long,default_value="bra",value_parser=CONDITIONS)]
        condition: String,
        #[arg(long, default_value_t = 1.)]
        softness: f64,
        #[arg(long, default_value_t = 1.)]
        damping: f64,
        /// Draw the animated mesh over the source.
        #[arg(long)]
        mesh: bool,
    },
}

fn read_frame(input: &mut impl Read, buf: &mut [u8]) -> io::Result<bool> {
    if input.read(&mut buf[..1])? == 0 {
        return Ok(false);
    }
    input.read_exact(&mut buf[1..])?;
    Ok(true)
}

fn run() -> Result<(), Box<dyn Error>> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    match Options::parse().action {
        Action::Track { view, u, v } => {
            let camera = view.camera()?;
            let mut tracker = Tracker::new(camera, Pose::centered(u, v))?;
            let mut pixels = vec![0; camera.byte_len()?];
            writeln!(output, "u,v,scale,roll")?;
            let mut count = 0;
            while read_frame(&mut input, &mut pixels)? {
                let Pose { u, v, scale, roll } = tracker.observe(&pixels)?;
                writeln!(output, "{u:.9},{v:.9},{scale:.9},{roll:.9}")?;
                count += 1;
            }
            if count < 3 {
                return Err("at least three frames required".into());
            }
        }
        Action::Render {
            view,
            track,
            fps,
            volume,
            condition,
            softness,
            damping,
            mesh,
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
            let config = Config {
                softness,
                damping,
                ..Config::adult()
            };
            let mut film = Film::new(camera, &poses, fps, volume, &condition, config)?;
            let mut pixels = vec![0; camera.byte_len()?];
            let mut result = vec![0; pixels.len()];
            for i in 0..poses.len() {
                if !read_frame(&mut input, &mut pixels)? {
                    return Err("fewer frames than track rows".into());
                }
                film.render(i, &pixels, &mut result, mesh)?;
                output.write_all(&result)?;
                // A ComfyUI caller can stream a frame at a time.
                output.flush()?;
            }
            if input.read(&mut pixels[..1])? != 0 {
                return Err("more frames than track rows".into());
            }
        }
    }
    Ok(())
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

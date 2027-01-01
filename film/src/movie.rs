//! Stream two decodes of a local video. Only the small pose track, the
//! simulation and the current pair of images need to live in memory.
use super::{Anchor, Calibration, Camera, Result, Settings, track};
use std::{
    path::Path,
    process::{ChildStdin, ChildStdout, Command, Stdio},
};

struct Video {
    camera: Camera,
    rate: String,
    fps: f64,
}

fn frame_rate(value: &str) -> Option<(String, f64)> {
    let (num, den) = value.split_once('/')?;
    let num = num.parse::<u32>().ok()?;
    let den = den.parse::<u32>().ok()?;
    let fps = f64::from(num) / f64::from(den);
    (5.0..=240.0)
        .contains(&fps)
        .then(|| (format!("{num}/{den}"), fps))
}

impl Video {
    fn probe(input: &Path, calibration: &Calibration) -> Result<Self> {
        let data = Command::new("ffprobe")
            .args(["-v", "error", "-protocol_whitelist", "file,pipe"])
            .args([
                "-select_streams",
                "v:0",
                "-show_entries",
                concat!(
                    "stream=width,height,avg_frame_rate,r_frame_rate:",
                    "stream_tags=rotate:stream_side_data=rotation",
                ),
            ])
            .args(["-of", "default=noprint_wrappers=1", "-i"])
            .arg(input)
            .output()
            .map_err(|e| format!("cannot start ffprobe, install FFmpeg ({e})"))?;
        if !data.status.success() {
            return Err(format!(
                "ffprobe failed: {}",
                String::from_utf8_lossy(&data.stderr).trim()
            )
            .into());
        }
        Self::parse(std::str::from_utf8(&data.stdout)?, calibration)
    }

    fn parse(info: &str, calibration: &Calibration) -> Result<Self> {
        let field = |name| {
            info.lines()
                .filter_map(|line| line.split_once('='))
                .find_map(|(key, value)| (key == name).then_some(value))
        };
        let mut width = field("width").ok_or("missing video width")?.parse()?;
        let mut height = field("height").ok_or("missing video height")?.parse()?;
        // FFmpeg normally honours the display matrix on decode.
        let angle = field("rotation")
            .or_else(|| field("TAG:rotate"))
            .unwrap_or("0")
            .parse::<i32>()?;
        match angle.rem_euclid(180) {
            90 => std::mem::swap(&mut width, &mut height),
            0 => (),
            _ => return Err("rotate the input to a right angle before tracking".into()),
        }
        let (rate, fps) = field("avg_frame_rate")
            .and_then(frame_rate)
            .or_else(|| field("r_frame_rate").and_then(frame_rate))
            .ok_or("expected a video with a frame rate from 5 to 240 fps")?;
        Ok(Self {
            camera: calibration.camera(width, height)?,
            rate,
            fps,
        })
    }

    fn decode(&self, input: &Path, consume: impl FnOnce(ChildStdout) -> Result<()>) -> Result<()> {
        let mut child = ffmpeg()
            .args(["-protocol_whitelist", "file,pipe", "-i"])
            .arg(input)
            .args([
                "-map",
                "0:v:0",
                "-vf",
                &format!("fps={}", self.rate),
                "-pix_fmt",
                "rgba",
                "-threads",
                "1",
                "-f",
                "rawvideo",
                "pipe:1",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot start ffmpeg ({e})"))?;
        let result = consume(child.stdout.take().expect("decoder stdout piped"));
        let status = child.wait()?;
        result?;
        if !status.success() {
            return Err(format!("FFmpeg decoding failed ({status})").into());
        }
        Ok(())
    }

    fn encode(&self, output: &Path, produce: impl FnOnce(ChildStdin) -> Result<()>) -> Result<()> {
        let size = format!("{}x{}", self.camera.width, self.camera.height);
        let mut child = ffmpeg()
            .args([
                "-f",
                "rawvideo",
                "-pixel_format",
                "rgba",
                "-video_size",
                &size,
                "-framerate",
                &self.rate,
                "-i",
                "pipe:0",
                "-an",
                "-c:v",
                "libx264",
                "-threads",
                "1",
                "-vf",
                "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-crf",
                "15",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                "-metadata",
                "comment=Simulated character motion with NatuRust",
                "-y",
            ])
            .arg(output)
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| format!("cannot start ffmpeg ({e})"))?;
        let result = produce(child.stdin.take().expect("encoder stdin piped"));
        let status = child.wait()?;
        result?;
        if !status.success() {
            return Err(format!("FFmpeg encoding failed ({status}), check libx264 support").into());
        }
        Ok(())
    }
}

fn ffmpeg() -> Command {
    let mut cmd = Command::new("ffmpeg");
    cmd.args([
        "-v",
        "error",
        "-nostdin",
        "-threads",
        "1",
        "-filter_threads",
        "1",
    ]);
    cmd
}

pub(super) fn apply(
    input: &Path,
    output: &Path,
    calibration: Calibration,
    anchor: Anchor,
    settings: Settings,
) -> Result<()> {
    if output.try_exists()? {
        return Err(format!("refusing to overwrite {}", output.display()).into());
    }
    if !output
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mp4"))
    {
        return Err("choose a new .mp4 output file".into());
    }
    if !input.is_file() {
        return Err("expected a local video file".into());
    }
    let input = input.canonicalize()?;
    let video = Video::probe(&input, &calibration)?;
    let parent = output
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let temp = tempfile::Builder::new()
        .suffix(".mp4")
        .tempfile_in(parent)?
        .into_temp_path();
    let mut poses = Vec::new();
    video.decode(&input, |reader| {
        track(video.camera, anchor, reader, |pose| {
            poses.push(pose);
            Ok(())
        })
    })?;
    video.encode(&temp, |writer| {
        video.decode(&input, |reader| {
            settings.render(video.camera, &poses, video.fps, reader, writer)
        })
    })?;
    temp.persist_noclobber(output)?;
    eprintln!(
        "Saved {} frames at {:.3} fps to {}",
        poses.len(),
        video.fps,
        output.display()
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_accounts_for_rotation_and_fractional_rates() {
        let calibration = Calibration {
            span_mm: 590.,
            adult: true,
        };
        let info =
            "width=1920\nheight=1080\nr_frame_rate=30/1\navg_frame_rate=30000/1001\nrotation=-90\n";
        let video = Video::parse(info, &calibration).unwrap();
        assert_eq!((video.camera.width, video.camera.height), (1080, 1920));
        assert_eq!(video.rate, "30000/1001");
        let fallback = Video::parse(&info.replace("30000/1001", "0/0"), &calibration).unwrap();
        assert_eq!(fallback.rate, "30/1");
        assert!(Video::parse(&info.replace("-90", "35"), &calibration).is_err());
        assert!(Video::parse("width=96\nheight=64\navg_frame_rate=0/0", &calibration).is_err());
    }
}

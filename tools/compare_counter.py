"""Compare palm and optional neckline motion in two fixed-camera Counter clips."""

import argparse
from base64 import b64encode
import csv
import json
from math import isfinite
from pathlib import Path
from statistics import correlation, mean
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
GUIDE = HERE.parent / "assets/demos/counter-guide.mp4"
W, H = 320, 32
FPS = 24
FRAMES = 226


def default_guide(folder):
    """Use the original recording, never the 225-frame Wan outline."""
    wan = (folder.parent / "motion-wan.json").is_file()
    h3 = (folder.parent / "motion-h3.json").is_file()
    if wan and h3:
        raise ValueError("Extract the Wan and H3 ZIPs into separate folders.")
    if wan:
        directory = folder
    elif h3:
        directory = folder.parent / "input"
    else:
        return GUIDE
    clips = [
        p
        for p in directory.iterdir()
        if p.is_file() and p.suffix.lower() in {".mp4", ".webm"}
    ]
    if len(clips) != 1:
        raise ValueError("Use --guide FILE to choose the original recording.")
    return clips[0]


def read(cmd):
    return subprocess.run(cmd, check=True, capture_output=True).stdout


def check_clock(path):
    """An average of 24 fps can hide dropped frames and uneven timestamps."""
    info = json.loads(
        read(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=avg_frame_rate:frame=best_effort_timestamp_time",
                "-threads",
                "2",
                "-read_intervals",
                f"%+#{FRAMES + 4}",
                "-select_streams",
                "v:0",
                "-of",
                "json",
                str(path.resolve()),
            ]
        )
    )
    if not info["streams"]:
        raise ValueError("No video")
    num, den = map(int, info["streams"][0]["avg_frame_rate"].split("/"))
    if not den or num != den * FPS:
        raise ValueError("Expected 24 fps")
    stamps = info.get("frames", [])
    if len(stamps) != FRAMES:
        raise ValueError("Expected the 226-frame standalone clip")
    # Allow millisecond rounding in WebM. A constant start offset is fine.
    times = [float(frame.get("best_effort_timestamp_time", "nan")) for frame in stamps]
    if any(
        not isfinite(t) or abs(t - times[0] - i / FPS) > 0.0011
        for i, t in enumerate(times)
    ):
        raise ValueError("Expected evenly spaced 24 fps frames")


def decode(path, plane, size):
    """Decode one fixed region per frame. Reject short, extended or retimed takes."""
    check_clock(path)
    frames = read(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-xerror",
            "-threads",
            "2",
            "-i",
            str(path.resolve()),
            "-map",
            "0:v:0",
            "-an",
            "-filter_threads",
            "1",
            "-vf",
            plane,
            "-frames:v",
            str(FRAMES + 1),
            "-fps_mode",
            "passthrough",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    if len(frames) != FRAMES * size:
        raise ValueError("Expected the 226-frame standalone clip")
    return (frames[i : i + size] for i in range(0, len(frames), size))


def track(path):
    """Estimate palm x from red chroma in the strip spanning the top of the towel."""
    plane = (
        f"scale={W}:480:flags=area:out_color_matrix=bt601:out_range=tv,"
        f"format=yuv444p,crop={W}:{H}:0:404,extractplanes=v"
    )

    def palm_x(frame, start, end):
        bins = [0] * W
        for y in range(0, W * H, W):
            for i in range(start, end):
                if frame[y + i] >= 141:
                    bins[i] += 1
        total = sum(bins)
        if total < 0.015 * W * H or total > 0.255 * W * H:
            return None
        c = 0
        for pos, n in enumerate(bins):
            c += n
            if c * 2 >= total:
                return 100 * (pos + 0.5) / W

    active, anchor = [], []
    for frame in decode(path, plane, W * H):
        active.append(palm_x(frame, 0, 240))
        anchor.append(palm_x(frame, 240, W))
    return active, anchor


def neckline_height(rgb, threshold=10):
    """Trace the visible opening of this blue dress, as a percentage from the top."""
    # Use the central quarter of the frame to exclude the moving forearm.
    # Scan down from halfway, stopping on five consecutive cool pixels.
    stride = 80 * 3
    boundary = []
    for x in range(0, stride, 3):
        warm = cool = 0
        for y, i in enumerate(range(x, len(rgb), stride)):
            if rgb[i] - rgb[i + 2] >= threshold:
                warm += 1
                cool = 0
            else:
                cool += 1
                if cool == 5:
                    if warm >= 15:
                        boundary.append(y - 4)
                    break
    if len(boundary) < 20:
        return None
    # Ignore up to four isolated columns at the bottom of the opening.
    return 100 * (240 + sorted(boundary)[-5] + 0.5) / 480


def neckline(path):
    crop = "scale=320:480:flags=area,format=rgb24,crop=80:144:120:240"
    trace = []
    for i, pixels in enumerate(decode(path, crop, 80 * 144 * 3)):
        y = neckline_height(pixels)
        if y is None:
            raise ValueError(
                f"{path.name}: unclear blue neckline at frame {i}. Check the footage."
            )
        trace.append(y)
    return trace


def smooth(samples):
    return [mean(samples[max(i - 2, 0) : i + 3]) for i in range(len(samples))]


def reversals(values):
    """Report prominent rightward peaks without fitting their count or timing to the guide."""
    span = 16
    return [
        i
        for i in range(span, len(values) - span)
        if values[i] == max(values[i - span : i + span + 1])
        and values[i] > values[i - 1]
        and values[i] - max(values[i - span], values[i + span]) > 3
    ]


def measured(path):
    active, anchor = track(path)
    for label, samples in (("moving", active), ("stationary", anchor)):
        if None in samples:
            raise ValueError(
                f"{path.name}: unreliable {label} hand at frame {samples.index(None)}. Check the footage visually."
            )
    return smooth(active), smooth(anchor)


def report_data(tracks, folds):
    """Find the turns before rounding. Only pair the reaches when both clips have three."""
    data = {"fps": FPS, "frames": FRAMES, "samples": {}, "turns": []}
    if tracks:
        data["turns"] = reversals(tracks["guide"][0])
        result_turns = reversals(tracks["result"][0])
        if len(data["turns"]) == len(result_turns) == 3:
            data["resultTurns"] = result_turns
        for key, index in [("wipe", 0), ("anchor", 1)]:
            data["samples"][key] = [tracks[k][index] for k in ("guide", "result")]
    if folds:
        data["samples"]["neckline"] = [folds["guide"], folds["result"]]
    for pair in data["samples"].values():
        for i, values in enumerate(pair):
            pair[i] = [round(v, 3) for v in values]
    return data


def save_report(output, sources, tracks, folds):
    """One file, one video clock. Both panels always show the same frame index."""
    data = report_data(tracks, folds)
    with TemporaryDirectory() as tmp:
        movie = Path(tmp) / "paired.mp4"
        inputs, filters = [], []
        for i, key in enumerate(("guide", "result")):
            path = sources[key]
            inputs += ["-threads", "2", "-i", str(path.resolve())]
            filters.append(
                f"[{i}:v:0]settb=1/{FPS},setpts=N,"
                "scale=480:704:force_original_aspect_ratio=decrease:force_divisible_by=2:"
                "out_range=tv:out_color_matrix=bt709,"
                f"pad=480:704:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v{i}]"
            )
        filters.append("[v0][v1]hstack=shortest=1[out]")
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-nostdin",
                "-xerror",
                *inputs,
                "-filter_complex_threads",
                "2",
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[out]",
                "-map_metadata",
                "-1",
                "-an",
                "-c:v",
                "libx264",
                "-colorspace",
                "bt709",
                "-color_trc",
                "bt709",
                "-color_primaries",
                "bt709",
                "-threads",
                "2",
                "-crf",
                "17",
                "-g",
                "12",
                "-movflags",
                "+faststart",
                str(movie),
            ],
            check=True,
        )
        check_clock(movie)
        video = b64encode(movie.read_bytes()).decode("ascii")
    template = (HERE / "counter-report.html").read_text(encoding="utf8")
    logo = HERE / "icon.svg"
    if not logo.is_file():
        logo = GUIDE.parents[1] / "icon.svg"
    icon = b64encode(logo.read_bytes()).decode("ascii")
    html = template.replace("{{DATA}}", json.dumps(data, separators=(",", ":")))
    with output.open("x", encoding="utf8") as page:
        page.write(html.replace("{{ICON}}", icon).replace("{{MOVIE}}", video))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "result", type=Path, nargs="?", help="the standalone 24 fps, 226-frame result"
    )
    p.add_argument(
        "--guide", type=Path, help="override the original 226-frame recording"
    )
    p.add_argument(
        "--csv",
        action="store_true",
        help="write frame positions as percentages of width or height",
    )
    p.add_argument(
        "--satin",
        action="store_true",
        help="also follow the blue neckline in this shot",
    )
    p.add_argument(
        "--report", type=Path, help="save a standalone, frame-synced HTML comparison"
    )
    p.add_argument(
        "--visual",
        action="store_true",
        help="compare any 9.4 s take visually without Counter-specific tracking",
    )
    args = p.parse_args()
    if args.report:
        if not args.result or args.report.suffix.lower() != ".html":
            p.error("--report needs a result clip and a new .html filename")
        if args.report.exists():
            p.error(f"{args.report} already exists. Choose a new report filename.")
    if args.visual and (not args.report or args.satin or args.csv):
        p.error("Use --visual with --report and without --satin or --csv.")
    sources = {"guide": args.guide or default_guide(HERE)}
    if args.result:
        sources["result"] = args.result
    if args.visual:
        for path in sources.values():
            check_clock(path)
        save_report(args.report, sources, {}, {})
        return
    tracks = {k: measured(path) for k, path in sources.items()}
    folds = {k: neckline(path) for k, path in sources.items()} if args.satin else {}
    if args.report:
        save_report(args.report, sources, tracks, folds)
    if args.csv:
        writer = csv.writer(sys.stdout, lineterminator="\n")
        labels = [f"{k}_{side}_x_pct" for k in tracks for side in ("wipe", "anchor")]
        writer.writerow(
            ["frame", "t_s", *labels, *[f"{k}_neckline_y_pct" for k in folds]]
        )
        for i in range(FRAMES):
            writer.writerow(
                [
                    i,
                    f"{i / FPS:.5f}",
                    *[f"{s[i]:.4f}" for series in tracks.values() for s in series],
                    *[f"{s[i]:.4f}" for s in folds.values()],
                ]
            )
        return
    peaks = []
    for name, (active, anchor) in tracks.items():
        turns = reversals(active)
        peaks.append(turns)
        print(
            f"{name} · rightward turns {turns} · moving palm range {max(active) - min(active):.1f}%"
            f" · planted palm range {max(anchor) - min(anchor):.1f}% of width"
        )
        if name in folds:
            ys = folds[name]
            print(
                f"{name} · visible neckline {min(ys):.1f}–{max(ys):.1f}% from the top"
            )
    if args.result:
        if len(peaks[0]) != 3 or len(peaks[1]) != 3:
            raise ValueError(
                "Could not match three distinct sweeps. Check the hand tracks and the footage."
            )
        offsets = [b - a for a, b in zip(*peaks)]
        print("Result minus guide (frames)", offsets)
        score = correlation(tracks["guide"][0], tracks["result"][0])
        print(f"Same-frame correlation of horizontal position {score:.4f}")
        if args.satin:
            r = correlation(folds["guide"], folds["result"])
            print(f"Same-frame correlation of neckline height {r:.4f}")
    print("Colour-based estimates for this framing only. Check both hands visually.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))

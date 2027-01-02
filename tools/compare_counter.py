"""Compare hand timing in two fixed-camera Counter clips. Python 3.10+ and FFmpeg."""

import argparse
import csv
import json
from pathlib import Path
from statistics import correlation, mean
import subprocess
import sys

GUIDE = Path(__file__).resolve().parents[1] / "assets/demos/counter-guide.mp4"
W, H = 320, 32
FPS = 24
FRAMES = 226


def track(path):
    """Estimate palm x from red chroma in the strip spanning the top of the towel."""

    def read(cmd):
        return subprocess.run(cmd, check=True, capture_output=True).stdout

    info = json.loads(
        read(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=avg_frame_rate",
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
    # Always sample the same part of the frame. The stationary palm stays
    # in the rightmost quarter of this composition. Ignore the sleeves and set.
    plane = (
        f"scale={W}:480:flags=area:out_color_matrix=bt601:out_range=tv,"
        f"format=yuv444p,crop={W}:{H}:0:404,extractplanes=v"
    )
    frames = read(
        [
            "ffmpeg",
            "-v",
            "error",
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
    if len(frames) != FRAMES * W * H:
        raise ValueError("Expected the 226-frame standalone clip")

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
    for i in range(FRAMES):
        frame = frames[i * W * H : (i + 1) * W * H]
        active.append(palm_x(frame, 0, 240))
        anchor.append(palm_x(frame, 240, W))
    return active, anchor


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


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("result", type=Path, nargs="?", help="the standalone 24 fps, 226-frame result")
    p.add_argument("--guide", type=Path, default=GUIDE, help="the original fixed-camera guide")
    p.add_argument(
        "--csv", action="store_true", help="write both hand tracks as a percentage of frame width"
    )
    args = p.parse_args()
    tracks = {"guide": measured(args.guide)}
    if args.result:
        tracks["result"] = measured(args.result)
    if args.csv:
        writer = csv.writer(sys.stdout, lineterminator="\n")
        writer.writerow(
            ["frame", "t_s", *[f"{k}_{side}_x_pct" for k in tracks for side in ("wipe", "anchor")]]
        )
        for i in range(FRAMES):
            writer.writerow(
                [
                    i,
                    f"{i / FPS:.5f}",
                    *[f"{s[i]:.4f}" for series in tracks.values() for s in series],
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
    if args.result:
        if len(peaks[0]) != 3 or len(peaks[1]) != 3:
            raise ValueError(
                "Could not match three distinct sweeps. Check the hand tracks and the footage."
            )
        offsets = [b - a for a, b in zip(*peaks)]
        print("Result minus guide (frames)", offsets)
        score = correlation(tracks["guide"][0], tracks["result"][0])
        print(f"Same-frame correlation of horizontal position {score:.4f}")
    print("Colour-based estimates for this framing only. Check both hands visually.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))

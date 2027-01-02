"""Regression checks for the fixed-camera Counter timing estimate."""

from base64 import b64decode
import csv
import json
from pathlib import Path
import re
from shutil import which
from statistics import correlation
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools.compare_counter import (
    FRAMES,
    GUIDE,
    check_clock,
    default_guide,
    measured,
    neckline,
    neckline_height,
    report_data,
    reversals,
    save_report,
)


class ClockTests(unittest.TestCase):
    def test_kit_uses_the_recording_even_when_the_control_is_a_different_format(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            tools = root / "review"
            inputs = root / "input"
            tools.mkdir()
            inputs.mkdir()
            self.assertEqual(default_guide(tools), GUIDE)
            wan = root / "motion-wan.json"
            wan.touch()
            (inputs / "outline.mp4").touch()
            with self.assertRaisesRegex(ValueError, "--guide"):
                default_guide(tools)
            original = tools / "original.webm"
            original.touch()
            self.assertEqual(default_guide(tools), original)
            wan.rename(root / "motion-h3.json")
            self.assertEqual(default_guide(tools), inputs / "outline.mp4")
            (inputs / "extra.webm").touch()
            with self.assertRaisesRegex(ValueError, "--guide"):
                default_guide(tools)
            wan.touch()
            with self.assertRaisesRegex(ValueError, "separate folders"):
                default_guide(tools)

    def test_rejects_irregular_or_missing_times_even_when_average_is_24_fps(self):
        frames = [
            {"best_effort_timestamp_time": round(5 + i / 24, 3)} for i in range(FRAMES)
        ]
        info = {"streams": [{"avg_frame_rate": "24/1"}], "frames": frames}
        with patch(
            "tools.compare_counter.read", side_effect=lambda _: json.dumps(info)
        ):
            check_clock(GUIDE)
            for frame in [{}, {"best_effort_timestamp_time": 6.9}]:
                frames[48] = frame
                with self.assertRaisesRegex(ValueError, "evenly spaced"):
                    check_clock(GUIDE)


class NecklineTests(unittest.TestCase):
    def test_requires_a_clear_warm_to_cool_boundary_across_multiple_columns(self):
        warm, cool = bytes([170, 120, 100]), bytes([80, 110, 135])
        self.assertIsNone(neckline_height(cool * 80 * 144))
        self.assertIsNone(neckline_height(warm * 80 * 144))
        # Four isolated columns must not move the lower edge. A short
        # two-pixel glint must not cut off the opening either.
        rows = [warm * 80] * 144
        rows[30:32] = [cool * 80] * 2
        rows[80:94] = [cool * 76 + warm * 4] * 14
        rows[94:] = [cool * 80] * 50
        self.assertAlmostEqual(neckline_height(b"".join(rows)), 100 * 320.5 / 480)


@unittest.skipUnless(which("ffprobe") and which("ffmpeg"), "video tools unavailable")
class TimingTests(unittest.TestCase):
    def test_visible_opening_tracks_projected_fabric_in_the_guide(self):
        with GUIDE.with_name("counter.csv").open() as f:
            projection = [
                100 * float(row["cowl_y_px"]) / 896 for row in csv.DictReader(f)
            ]
        visible = neckline(GUIDE)
        self.assertEqual(len(visible), FRAMES)
        self.assertGreater(max(visible) - min(visible), 7.5)
        self.assertGreater(correlation(projection, visible), 0.985)
        self.assertLess(max(abs(p - y) for p, y in zip(projection, visible)), 2.5)

    def test_track_detects_known_delay_and_the_static_hand(self):
        active, anchor = measured(GUIDE)
        self.assertGreater(max(active) - min(active), 40)
        self.assertLess(max(anchor) - min(anchor), 1)
        turns = reversals(active)
        self.assertEqual(len(turns), 3)
        # The palm estimate and the towel point in the 3D trace are distinct.
        for palm, towel in zip(turns, [35, 112, 192]):
            self.assertLessEqual(abs(palm - towel), 2)
        with TemporaryDirectory() as tmp:
            delayed = Path(tmp) / "delay.mkv"
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-nostdin",
                    "-threads",
                    "2",
                    "-i",
                    str(GUIDE),
                    "-vf",
                    f"tpad=start=4:start_mode=clone,trim=end_frame={FRAMES}",
                    "-an",
                    "-c:v",
                    "ffv1",
                    "-threads",
                    "2",
                    str(delayed),
                ],
                check=True,
            )
            shifted, other = measured(delayed)
            self.assertEqual(reversals(shifted), [t + 4 for t in turns])
            tracks = {"result": (shifted, other), "guide": (active, anchor)}
            data = report_data(tracks, {})
            self.assertEqual(data["turns"], turns)
            self.assertEqual(data["resultTurns"], [t + 4 for t in turns])
            self.assertEqual(data["samples"]["wipe"][0], [round(v, 3) for v in active])
            tracks["result"] = (other, other)
            self.assertNotIn("resultTurns", report_data(tracks, {}))
            original, moved = neckline(GUIDE), neckline(delayed)
            self.assertGreater(correlation(original[:-4], moved[4:]), 0.999)

    def test_standalone_report_embeds_both_panels_and_only_the_requested_tracks(self):
        with TemporaryDirectory() as tmp:
            target = Path(tmp) / "check.html"
            guide = measured(GUIDE)
            sources = {"guide": GUIDE, "result": GUIDE}
            tracks = {label: guide for label in sources}
            save_report(target, sources, tracks, {})
            html = target.read_text(encoding="utf8")
            self.assertNotIn(str(GUIDE.parent), html)
            self.assertNotIn("{{", html)
            self.assertIn("AI-generated video", html)

            def embedded(name):
                return re.search(rf'<script id="{name}"[^>]*>([^<]+)</script>', html)[
                    1
                ].strip()

            data = json.loads(embedded("data"))
            self.assertEqual(data["turns"], reversals(guide[0]))
            self.assertEqual(data["resultTurns"], data["turns"])
            self.assertEqual(set(data["samples"]), {"wipe", "anchor"})
            self.assertEqual(len(data["samples"]["wipe"][0]), FRAMES)
            movie = Path(tmp) / "check.mp4"
            movie.write_bytes(b64decode(embedded("mp4"), validate=True))
            check_clock(movie)
            size = subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "stream=width,height",
                    "-of",
                    "csv=p=0",
                    str(movie),
                ]
            )
            self.assertEqual(size.strip(), b"960,704")

    def test_visual_review_omits_tracking_and_preserves_existing_reports(self):
        with TemporaryDirectory() as tmp:
            page = Path(tmp) / "check.html"
            cmd = [
                sys.executable,
                str(Path(__file__).with_name("compare_counter.py")),
                str(GUIDE),
                "--visual",
                "--report",
                str(page),
            ]
            subprocess.run(cmd, check=True)
            text = page.read_text(encoding="utf8")
            data = json.loads(
                re.search(r'<script id="data"[^>]*>([^<]+)</script>', text)[1]
            )
            self.assertEqual(
                data, {"fps": 24, "frames": 226, "turns": [], "samples": {}}
            )
            again = subprocess.run(cmd, capture_output=True, text=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertIn("already exists", again.stderr)
            self.assertEqual(text, page.read_text(encoding="utf8"))

    def test_wrong_duration_fails(self):
        with self.assertRaisesRegex(ValueError, "226-frame"):
            measured(GUIDE.with_name("naturust-mesh.mp4"))

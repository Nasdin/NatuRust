"""Regression checks for the fixed-camera Counter timing estimate."""

import csv
from pathlib import Path
from shutil import which
from statistics import correlation
import subprocess
from tempfile import TemporaryDirectory
import unittest

from tools.compare_counter import (
    FRAMES,
    GUIDE,
    measured,
    neckline,
    neckline_height,
    reversals,
)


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
            shifted, _ = measured(delayed)
            self.assertEqual(reversals(shifted), [t + 4 for t in turns])
            original, moved = neckline(GUIDE), neckline(delayed)
            self.assertGreater(correlation(original[:-4], moved[4:]), 0.999)

    def test_wrong_duration_fails(self):
        with self.assertRaisesRegex(ValueError, "226-frame"):
            measured(GUIDE.with_name("naturust-mesh.mp4"))

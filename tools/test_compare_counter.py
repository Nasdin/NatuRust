"""Regression checks for the fixed-camera Counter timing estimate."""

from pathlib import Path
from shutil import which
import subprocess
from tempfile import TemporaryDirectory
import unittest

from tools.compare_counter import FRAMES, GUIDE, measured, reversals


@unittest.skipUnless(which("ffprobe") and which("ffmpeg"), "video tools unavailable")
class TimingTests(unittest.TestCase):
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

    def test_wrong_duration_fails(self):
        with self.assertRaisesRegex(ValueError, "226-frame"):
            measured(GUIDE.with_name("naturust-mesh.mp4"))

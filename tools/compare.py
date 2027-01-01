"""Compare the two CLIs on the entire reference set with a trusted NatuPy checkout.

Run from the repository root with CPython 3.12 or newer. The Python package is
only imported by this check. No model execution path in NatuRust uses it.
"""

import argparse
import itertools
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

REVISION = "1a670c3200bfa291daf37f8d082a164c81fd90ea"


def check_output(*args):
    return subprocess.check_output(args, text=True).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="Path to a clean NatuPy checkout")
    path = parser.parse_args().reference.resolve()
    if sys.version_info < (3, 12):
        parser.error("Use Python 3.12 or later for compensated floating-point summation.")
    if check_output("git", "-C", path, "rev-parse", "HEAD") != REVISION:
        parser.error("Use the NatuPy revision " + REVISION)
    if check_output("git", "-C", path, "status", "--porcelain", "--", "src"):
        parser.error("Use an unmodified NatuPy source tree.")
    sys.path.insert(0, str(path / "src"))
    from natupy import CONDITIONS, VOLUMES_ML
    from natupy.__main__ import main as reference

    metadata = json.loads(check_output("cargo", "metadata", "--locked", "--format-version=1", "--no-deps"))
    subprocess.run(["cargo", "build", "--locked", "--release", "--bin", "naturust"], check=True)
    name = "naturust.exe" if os.name == "nt" else "naturust"
    binary = Path(metadata["target_directory"]) / "release" / name
    motions = ("run_fitted", "run_unseen", "dance")
    count = frames = 0
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "reference.csv"
        for volume, condition, side, motion in itertools.product(VOLUMES_ML, CONDITIONS, "LR", motions):
            args = [
                f"validation/{motion}.csv", "--volume", str(volume),
                "--condition", condition, "--side", side, "--adult",
            ]
            if side == "R":
                args += ["--softness", "1.37", "--damping", "0.55"]
            reference([*args, "-o", str(file)])
            expected = file.read_bytes()
            actual = subprocess.check_output([binary, *args])
            if actual != expected:
                for i, (a, b) in enumerate(itertools.zip_longest(actual.splitlines(), expected.splitlines()), 1):
                    if a != b:
                        sys.exit(f"First differing row {i} for {args!r}\nRust {a!r}\nNatuPy {b!r}")
                sys.exit(f"Line endings differ for {args!r}")
            count += 1
            frames += actual.count(b"\n") - 1
    print(f"{count} identical CSVs, {frames:,} frames, {frames * 57:,} displacement coordinates")


if __name__ == "__main__":
    main()

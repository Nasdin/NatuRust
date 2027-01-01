"""Pack the pinned NeDO graph network without loading pickle or PyTorch.

Input from https://github.com/zhojyu/nedo/tree/b857e4536ba1306a8d610349a8e7eb1da46634e9
Apache-2.0. See film/data/NeDO-LICENSE.txt for the upstream terms.
"""

import hashlib
import io
from pathlib import Path
import struct
import sys
import zipfile


def pack(checkpoint):
    data = Path(checkpoint).read_bytes()
    if hashlib.sha256(data).hexdigest() != (
        "28de72490a5ffe23f207f47d04ff5f2efb6c38c0ae7f6285b26b2703a34981cf"
    ):
        raise ValueError("Expected NeDO checkpoints/2026-12-28.pt")
    # Pairs of weights and bias. A zero denotes the scale of a LayerNorm.
    shapes = [
        (9, 96),
        (96, 96),
        (0, 96),
        (96, 96),
        (0, 96),
        (96, 384),
        (384, 96),
        (0, 96),
        (96, 96),
        (96, 3),
        (96, 96),
        (96, 3),
    ]
    result = bytearray()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert archive.read("archive/byteorder") == b"little"
        for layer, (features, outputs) in enumerate(shapes):
            weights = archive.read(f"archive/data/{layer*2}")
            bias = archive.read(f"archive/data/{layer*2+1}")
            assert len(weights) == 4 * max(features, 1) * outputs
            assert len(bias) == 4 * outputs
            # Store dense layers in input-major order. One input feeds
            # consecutive outputs, so the Rust loop can vectorize.
            if features:
                rows = struct.iter_unpack(f"<{features}f", weights)
                for column in zip(*rows):
                    result.extend(struct.pack(f"<{outputs}f", *column))
            else:
                result.extend(weights)
            result.extend(bias)
    return result


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "film/data/nedo-f32.bin"
    target.write_bytes(pack(sys.argv[1]))
    print(target, target.stat().st_size)

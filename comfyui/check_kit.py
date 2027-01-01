"""Exercise the shipped ComfyUI node and WebAssembly with workflow 01 on CPU."""

import json
import sys
from pathlib import Path


def check(comfyui):
    root = Path(__file__).resolve().parent
    if not (comfyui / "comfy" / "model_management.py").is_file():
        raise SystemExit("Pass the ComfyUI folder containing main.py and comfy/.")
    sys.path[:0] = [str(root / "custom_nodes"), str(comfyui)]
    # Initialise the same progress and interrupt callbacks as the live node.
    # No ComfyUI server, weights or cloud requests are involved.
    sys.argv[1:] = ["--cpu"]
    import comfy.options

    comfy.options.enable_args_parsing()
    import av
    import numpy as np
    import torch
    from naturust import MOTIONS, NatuRustFilm

    torch.set_num_threads(1)
    graph = json.loads((root / "workflows/api/01-apply-to-video.json").read_text("utf-8"))
    inputs = {node["class_type"]: node["inputs"] for node in graph.values()}
    with av.open(str(root / "input" / inputs["LoadVideo"]["file"])) as video:
        stream = video.streams.video[0]
        rate = stream.average_rate
        frames = [f.reformat(144, 192, "rgb24").to_ndarray() for f in video.decode(stream)]
    if rate != 24 or len(frames) != 120:
        raise ValueError("Expected the five-second workflow 01 sample at 24 fps.")
    images = torch.from_numpy(np.stack(frames)).float().div_(255)
    # Preserve integer widget values from the API graph, including the frame
    # rate. The node must convert every f64 argument before calling Wasmtime.
    args = dict(inputs["NatuRustFilm"], images=images, fps=24)
    node = NatuRustFilm()
    tracks = set()
    for motion in ["tracked", *MOTIONS]:
        args["motion"] = motion
        output, csv = node.apply(**args)
        samples = np.loadtxt(csv.splitlines(), skiprows=1, delimiter=",")
        if samples.shape != (len(frames), 7) or not np.isfinite(samples).all():
            raise ValueError(f"Invalid displacement samples for {motion}")
        if output.shape != images.shape or not torch.isfinite(output).all():
            raise ValueError(f"Invalid frame batch for {motion}")
        if not torch.any((output - images).abs() > 0.01):
            raise ValueError(f"No visible garment for {motion}")
        if csv in tracks:
            raise ValueError(f"Repeated displacement track for {motion}")
        tracks.add(csv)
        print(f"{motion:8}  {len(samples)} frames  {np.ptp(samples[:, 2]):6.2f} mm vertical travel")
    print(f"Passed {len(tracks)} tracks on CPU.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python check_kit.py /path/to/ComfyUI")
    check(Path(sys.argv[1]).resolve())

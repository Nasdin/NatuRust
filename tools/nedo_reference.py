"""Regenerate film/tests/data/nedo-iterations.txt from the pinned PyTorch model.

Run python3 tools/nedo_reference.py /path/to/nedo. Requires CPU PyTorch, NumPy
and SciPy only for regenerating this fixture. See docs/deformation.md.
"""

import math
from pathlib import Path
import sys
from types import ModuleType

import torch

from pack_nedo import pack


def reference(repo):
    root = Path(__file__).resolve().parents[1]
    checkpoint = repo / "checkpoints/2026-12-28.pt"
    if pack(checkpoint) != (root / "film/data/nedo-f32.bin").read_bytes():
        raise ValueError("Checkpoint differs from the packaged network")

    # Load upstream network.py and state.py without starting the CUDA runtime.
    for name in ("nedo", "nedo.nn"):
        package = ModuleType(name)
        package.__path__ = [str(repo.joinpath(*name.split(".")))]
        sys.modules[name] = package
    from nedo.nn.network import LearnedOptimizer, MeshGraph
    from nedo.state import History

    torch.set_num_threads(1)
    network = LearnedOptimizer()
    network.load_state_dict(torch.load(checkpoint, weights_only=True, map_location="cpu")["network"])
    network.eval()

    # The same directed neighborhood and self edges as Solver.__init__.
    edges = torch.tensor([[0, 1], [0, 2], [1, 2], [1, 3], [2, 3]]).T
    loops = torch.arange(4).expand(2, -1)
    graph = MeshGraph.build(torch.cat((edges, edges.flip(0), loops), dim=1), 4)
    pinned = torch.tensor([True, False, False, False])
    target = torch.tensor([[0.2, 0., 0.], [0.006, -0.004, 0.001],
                           [0.002, 0.005, -0.003], [-0.008, -0.002, 0.006]],
                          dtype=torch.float64)[None]
    x = torch.zeros_like(target)
    history = network.initial_history(x)
    with torch.inference_mode():
        for i in range(6):
            # Diagonal springs with a moving candidate and one fixed corner.
            gradient = (x - target) * x.new_tensor([12., 27., 36.])
            proposal, predicted = network(gradient=gradient, history=history, pinned=pinned, graph=graph)
            proposal[:, pinned] = 0.
            # Shorten an accepted displacement to test history after projection.
            accepted = proposal.clone()
            if i == 1:
                accepted[:, 2] *= 0.125
            x += accepted
            history = History(predicted.last_gradient, accepted,
                              predicted.log_scale.clamp_max(math.log(0.5 * 0.85 * 0.02)))
            row = torch.cat([history.log_scale.exp().flatten(), proposal.flatten()])
            yield " ".join(f"{s:.12g}" for s in row.tolist())


if __name__ == "__main__":
    print("\n".join(reference(Path(sys.argv[1]).resolve())))

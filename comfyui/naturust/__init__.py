"""ComfyUI adapter. The packaged Rust module handles tracking, physics and rasterization."""

from functools import lru_cache
from pathlib import Path

import numpy as np
import torch


@lru_cache(maxsize=1)
def _module():
    try:
        import wasmtime
    except ImportError as error:
        raise RuntimeError(
            "Install naturust/requirements.txt with ComfyUI's Python and restart ComfyUI."
        ) from error
    here = Path(__file__).resolve().parent
    binary = here / "naturust.wasm"
    if not binary.is_file():
        # Also support a link to the adapter inside a local source build.
        binary = here.parent.parent / "dist" / "naturust.wasm"
    if not binary.is_file():
        raise RuntimeError("Missing naturust.wasm. Install the complete NatuRust ComfyUI bundle.")
    config = wasmtime.Config()
    config.parallel_compilation = False
    engine = wasmtime.Engine(config)
    module = wasmtime.Module.from_file(engine, binary)
    if module.imports:
        raise RuntimeError("Expected a self-contained NatuRust WebAssembly module.")
    return engine, module


VOLUMES = ["100", "200", "300", "400", "534.21", "635.07", "743.54", "750", "859.93", "984.55"]
SUPPORT = ["none", "bra", "sports", "bikini"]
MOTIONS = ["run", "bounce", "dance", "rest", "lean", "turn", "wipe", "walk", "jump", "pushup", "satin"]


class NatuRustFilm:
    CATEGORY = "NatuRust"
    FUNCTION = "apply"
    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("images", "tip_motion_csv")
    DESCRIPTION = (
        "Track a fixed-camera waist-up shot of one fully clothed fictional adult. "
        "Apply a fitted 3D garment and export the simulated tip displacement in mm."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "fps": ("FLOAT", {"default": 24.0, "min": 5.0, "max": 240.0, "step": 0.01}),
                "adult_avatar": ("BOOLEAN", {"default": False}),
                "volume_ml": (VOLUMES, {"default": "750"}),
                "support": (SUPPORT, {"default": "none"}),
                "softness": ("FLOAT", {"default": 1.5, "min": 1.0, "max": 2.0, "step": 0.01}),
                "damping": ("FLOAT", {"default": 1.0, "min": 0.25, "max": 1.0, "step": 0.01}),
                "center_x": ("FLOAT", {"default": 0.525, "min": 0., "max": 1., "step": 0.005}),
                "center_y": ("FLOAT", {"default": 0.595, "min": 0., "max": 1., "step": 0.005}),
                "view_width_mm": ("FLOAT", {"default": 590., "min": 300., "max": 5000., "step": 5.}),
                "show_mesh": ("BOOLEAN", {"default": False}),
            },
            "optional": {
                "motion": (["tracked", *MOTIONS], {"default": "tracked"}),
            },
        }

    def apply(self, images, fps, adult_avatar, volume_ml, support, softness, damping,
              center_x, center_y, view_width_mm, show_mesh, motion="tracked"):
        from comfy.model_management import throw_exception_if_processing_interrupted
        from comfy.utils import ProgressBar

        if not adult_avatar:
            raise ValueError("Use only a fictional adult avatar and confirm adult_avatar.")
        if images.ndim != 4 or images.shape[-1] != 3 or images.shape[0] < 3:
            raise ValueError("Connect a batch of at least three RGB video frames.")
        count, height, width, _ = images.shape
        # API graphs can encode FLOAT widgets as JSON integers. Wasmtime
        # requires Python floats for f64 even for exact values like 24 fps.
        camera = float(view_width_mm), float(center_x), float(center_y)
        args = float(fps), float(volume_ml), SUPPORT.index(support), float(softness), float(damping)
        engine, module = _module()
        import wasmtime

        # No WASI, files, network imports, global state or keys in the module.
        with wasmtime.Store(engine) as store:
            api = wasmtime.Instance(store, module, []).exports(store)
            mem = api["memory"]
            if not api["film_start"](store, width, height, *camera, 1):
                raise ValueError("Use a video at least 64 px per side, up to 4096 × 2160 pixels.")
            src = api["film_pixels"](store, 0)
            dest = api["film_pixels"](store, 1)
            rgba = np.full((height, width, 4), 255, dtype=np.uint8)
            progress = ProgressBar(2 * count)

            def upload(frame):
                throw_exception_if_processing_interrupted()
                rgb = frame.detach().to(device="cpu", dtype=torch.float32).numpy()
                rgba[:, :, :3] = np.rint(np.clip(rgb, 0., 1.) * 255.)
                mem.write(store, rgba.tobytes(), src)

            for frame in images:
                upload(frame)
                if not api["film_observe"](store):
                    raise RuntimeError("Tracking failed. Check the source clip.")
                progress.update(1)

            if motion == "tracked":
                fitted = api["film_fit"](store, *args)
            else:
                fitted = api["film_fit_motion"](store, *args, MOTIONS.index(motion), 1.)
            if not fitted:
                raise ValueError("Invalid frame rate, motion track or model settings.")
            result = torch.empty(images.shape, dtype=torch.float32, device="cpu")
            rows = ["t,L_N3_x_mm,L_N3_y_mm,L_N3_z_mm,R_N3_x_mm,R_N3_y_mm,R_N3_z_mm"]
            for i, frame in enumerate(images):
                upload(frame)
                if not api["film_render"](store, i, int(show_mesh)):
                    raise RuntimeError(f"Could not render frame {i}.")
                data = mem.read(store, dest, dest + rgba.nbytes)
                pixels = np.frombuffer(data, dtype=np.uint8).reshape(rgba.shape)
                result[i].copy_(torch.from_numpy(pixels[:, :, :3])).div_(255.)
                tip = [api["film_tip"](store, i, side, axis) * 1000
                       for side in range(2) for axis in range(3)]
                rows.append(",".join(f"{x:.8f}" for x in (i / fps, *tip)))
                progress.update(1)
        return result, "\n".join(rows) + "\n"


NODE_CLASS_MAPPINGS = {"NatuRustFilm": NatuRustFilm}
NODE_DISPLAY_NAME_MAPPINGS = {"NatuRustFilm": "NatuRust · Garment Motion"}

"""Check the models for this Motion Lab ZIP. Downloads require --download."""

import argparse
from dataclasses import dataclass
import errno
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

# Sizes from the pinned Hugging Face revisions, keyed by the SHA-256 in the
# editor graph. The dry run needs neither a network connection nor ComfyUI.
SIZES = {
    "640ccc0577e6a5d4bb15cd91b11b699ef914fc55f126c5a1c544e152130784f2": 4_309_519_800,
    "c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68": 6_735_906_897,
    "2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b": 253_815_318,
    "35a88d51044231fe332301d7a62aa81e3f2cba62febeb446e2c1e3e0ef76f2c6": 15_687_142_551,
    "52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e": 2_811_065_184,
    "8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48": 605_254_808,
    "ece96bbbce76670ec782de84acc888fd9d9b210bd2ab97c1957b39896734f9f1": 15_983_746_636,
    "8f2c3c3eba161df8d0c6099598b4730f641f5ce01e04cd16d2427cff8a35218f": 155_110_792,
    "edfa0e2858caeba7be9108883f61da8525d3c58af998c94ac7a449d9603d7574": 155_110_272,
    "5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c": 1_956_193_000,
    "4f57821f5837f32f7142b67d815606dbd7550f194e5c769f7d6c3f83b146a5e6": 690_592_992,
}
FOLDERS = {"diffusion_models", "text_encoders", "vae", "loras", "latent_upscale_models"}
SOURCE = re.compile(
    r"https://huggingface\.co/[\w.-]+/[\w.-]+/resolve/[0-9a-f]{40}/[\w./-]+"
)


@dataclass(frozen=True)
class File:
    target: Path
    url: str
    digest: str
    size: int

    @property
    def partial(self):
        return self.target.with_name(f".naturust-{self.digest}.part")


def manifest(kit, models, hd):
    if not models.is_dir():
        raise ValueError(
            "Give the existing models folder inside your ComfyUI installation."
        )
    graphs = [
        kit / name
        for name in ("motion-h3.json", "motion-wan.json")
        if (kit / name).is_file()
    ]
    if len(graphs) != 1:
        raise ValueError("Extract one Motion Lab ZIP into its own folder.")
    path = graphs[0]
    if hd:
        path = kit / "refine/motion-h3-refine.json"
        if graphs[0].name != "motion-h3.json" or not path.is_file():
            raise ValueError("--hd requires the 9.4 s H3 ZIP.")
    nodes = json.loads(path.read_text(encoding="utf-8"))["nodes"]
    files = []
    for row in (m for n in nodes for m in n["properties"].get("models", [])):
        folder, name, url, digest = (
            row[k] for k in ("directory", "name", "url", "hash")
        )
        if (
            folder not in FOLDERS
            or not re.fullmatch(r"[\w.-]+\.safetensors", name)
            or not SOURCE.fullmatch(url)
            or "/../" in url
            or not url.endswith("/" + name)
            or row["hash_type"] != "SHA256"
            or digest not in SIZES
        ):
            raise ValueError(
                "Unrecognized model. Extract a fresh kit or install manually."
            )
        files.append(File(models / folder / name, url, digest, SIZES[digest]))
    if not files or len({f.target for f in files}) != len(files):
        raise ValueError("Missing or repeated model entries. Extract a fresh kit.")
    return sorted(files, key=lambda f: f.size)


def verify(path, model):
    if not path.is_file() or path.stat().st_size != model.size:
        raise ValueError(f"Unexpected size for {path}. Inspect it before retrying.")
    h = sha256()
    with path.open("rb") as src:
        for data in iter(lambda: src.read(4 * 1024 * 1024), b""):
            h.update(data)
    if h.hexdigest() != model.digest:
        raise ValueError(f"Wrong SHA-256 for {path}. Inspect it before retrying.")


def amount(size):
    for unit, scale in (("GB", 10**9), ("MB", 10**6), ("kB", 1000)):
        if size >= scale:
            return f"{size / scale:.2f} {unit}"
    return f"{size} bytes"


def plan(files):
    missing = []
    volumes = {}
    for model in files:
        target = model.target
        # ComfyUI also lists files in model subdirectories.
        found = [target] if target.exists() else list(target.parent.rglob(target.name))
        if len(found) > 1:
            raise ValueError(
                f"Multiple copies of {target.name}. Choose the exact file in ComfyUI."
            )
        if found:
            print("Checking", found[0], flush=True)
            verify(found[0], model)
            continue
        part = model.partial
        if (
            target.is_symlink()
            or part.is_symlink()
            or (part.exists() and (not part.is_file() or part.stat().st_nlink != 1))
        ):
            raise ValueError(
                f"Check the existing link or partial file for {target.name}."
            )
        remaining = model.size - (part.stat().st_size if part.exists() else 0)
        if remaining < 0:
            raise ValueError(
                f"Oversized download at {part}. Move it aside before retrying."
            )
        mount = target.parent if target.parent.exists() else target.parent.parent
        space = volumes.setdefault(mount.stat().st_dev, [mount, 0])
        space[1] += remaining
        missing.append(model)
        print(f"Missing {target.name} · {amount(remaining)} left")
    for root, required in volumes.values():
        free = shutil.disk_usage(root).free
        print(
            f"{amount(required)} needed on the drive containing {root} · {amount(free)} free"
        )
        if required > free:
            raise ValueError("Not enough free disk space for this workflow.")
    return missing


def publish(part, target):
    """Publish a verified file without replacing another installation."""
    try:
        target.hardlink_to(part)
    except OSError as error:
        if error.errno not in (errno.EPERM, errno.ENOTSUP, errno.ENOSYS) and getattr(
            error, "winerror", None
        ) not in (1, 50):
            raise
        # Removable drives may not support hard links. Reserve the destination
        # exclusively, then rename the verified file over our own empty entry.
        target.touch(exist_ok=False)
        try:
            part.replace(target)
        except OSError:
            target.unlink()
            raise
    else:
        part.unlink()


def install(model):
    target, part = model.target, model.partial
    target.parent.mkdir(exist_ok=True)
    if not part.exists() or part.stat().st_size < model.size:
        print("Downloading", target.name, flush=True)
        subprocess.run(
            [
                "curl",
                "-q",
                "--fail",
                "--location",
                "--proto",
                "=https",
                *(
                    ["--progress-bar"]
                    if sys.stderr.isatty()
                    else ["--silent", "--show-error"]
                ),
                "--connect-timeout",
                "30",
                "--speed-limit",
                "1",
                "--speed-time",
                "120",
                "--retry",
                "3",
                "--continue-at",
                "-",
                "--output",
                str(part),
                model.url,
            ],
            check=True,
        )
    verify(part, model)
    publish(part, target)
    print("Verified", target.name)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("models", type=Path, help="path to ComfyUI/models")
    p.add_argument("--hd", action="store_true", help="include the second H3 pass")
    p.add_argument(
        "--download", action="store_true", help="use curl to download missing weights"
    )
    args = p.parse_args()
    kit = Path(__file__).resolve().parent
    files = manifest(kit, args.models.expanduser().resolve(), args.hd)
    if (kit / "motion-h3.json").exists():
        print(
            "Check H3 usage and display restrictions before use. https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE"
        )
    missing = plan(files)
    if missing and not args.download:
        print(
            "Dry run. To fetch missing files, repeat with --download. Check model terms first."
        )
        return
    for model in missing:
        install(model)
    print(f"Verified all {len(files)} files. Refresh the model list in ComfyUI.")


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        subprocess.CalledProcessError,
    ) as error:
        sys.exit(f"Motion Lab: {error}")
    except KeyboardInterrupt:
        sys.exit("Stopped. Run the same command to resume.")

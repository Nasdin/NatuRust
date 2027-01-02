"""Check or run an extracted Motion Lab starter on the local ComfyUI server."""

import argparse
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
from itertools import chain
import mimetypes
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import time
from urllib.parse import urlencode
from uuid import UUID

ROOT = Path(__file__).resolve().parent
LOADERS = {
    "CLIPLoader": ("clip_name", "text_encoders"),
    "VAELoader": ("vae_name", "vae"),
    "UNETLoader": ("unet_name", "diffusion_models"),
    "LoraLoaderModelOnly": ("lora_name", "loras"),
    "LatentUpscaleModelLoader": ("model_name", "latent_upscale_models"),
}
MEDIA = {
    "LoadImage": ("image", (".png", ".jpg", ".jpeg", ".webp")),
    "LoadVideo": ("file", (".mp4", ".webm")),
}


def upload_name(data, path):
    return "naturust-" + sha256(data).hexdigest()[:20] + path.suffix.lower()


class Comfy:
    """Use only IPv4 loopback. Never forward local media to a proxy or redirect."""

    def __init__(self, port):
        self.port = port

    def request(self, route, body=None, kind="application/json", *, binary=False):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=60)
        try:
            conn.request(
                "GET" if body is None else "POST",
                "/api" + route,
                body,
                {"Content-Type": kind},
            )
            reply = conn.getresponse()
            data = reply.read()
            if not 200 <= reply.status < 300:
                raise ValueError(
                    f"ComfyUI {route} returned HTTP {reply.status}. {data[:700].decode(errors='replace')}"
                )
            return data if binary else json.loads(data)
        except (OSError, HTTPException) as exc:
            raise ValueError(
                f"Check ComfyUI on 127.0.0.1:{self.port}. Request {route} failed ({exc})."
            ) from exc
        finally:
            conn.close()

    def upload(self, path):
        data = path.read_bytes()
        name = upload_name(data, path)
        boundary = secrets.token_hex(24)
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        header = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        )
        body = header.encode() + data + f"\r\n--{boundary}--\r\n".encode()
        # ComfyUI uses this multipart endpoint for both images and video.
        record = self.request("/upload/image", body, f"multipart/form-data; boundary={boundary}")
        if record.get("type") != "input" or record.get("subfolder") or record.get("name") != name:
            raise ValueError(
                "ComfyUI returned an unexpected input path. Check the input directory."
            )
        return name

    def submit(self, graph):
        result = self.request("/prompt", json.dumps({"prompt": graph}).encode())
        return UUID(result["prompt_id"])

    def wait(self, job, timeout=6 * 3600, *, review=None):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            history = self.request(f"/history/{job}").get(str(job))
            if history is None:
                time.sleep(4)
                continue
            status = history.get("status", {})
            if not status.get("completed") or status.get("status_str") != "success":
                for event, info in reversed(status.get("messages", [])):
                    if event in ("execution_error", "execution_interrupted"):
                        raise ValueError(
                            f"{event} at {info.get('node_type', 'render')}. {info.get('exception_message', '')}"
                        )
                raise ValueError("The job did not complete. Check the ComfyUI queue.")
            outputs = history.get("outputs", {})
            # The kit saves its final movie at node 22. Other nodes can emit previews.
            candidates = [outputs.get("22", {})] if review else outputs.values()
            for output in candidates:
                for key in ("images", "videos", "gifs"):
                    for item in output.get(key, []):
                        if item.get("type") == "output" and item["filename"].lower().endswith(
                            ".mp4"
                        ):
                            if review:
                                review.save(self, history["prompt"][2], item)
                            return Path("output") / item["subfolder"] / item["filename"]
            raise ValueError("No saved MP4 in the completed job. Check the Save Video node.")
        raise ValueError(f"The job may still be running. Check again with --resume {job}.")


def check_models(graph, server, *more):
    """Accept an unambiguous model in a subfolder, including on Windows."""
    problems = set()
    for node in chain(graph.values(), *(g.values() for g in more)):
        kind = node["class_type"]
        if kind not in server:
            problems.add(f"Missing node {kind}. Update ComfyUI.")
        elif kind in LOADERS:
            field, folder = LOADERS[kind]
            name = node["inputs"][field]
            spec = server[kind]["input"]["required"][field]
            choices = spec[0] if isinstance(spec[0], list) else spec[1]["options"]
            matches = [x for x in choices if x.replace("\\", "/").split("/")[-1] == name]
            if name in choices:
                continue
            if len(matches) == 1:
                node["inputs"][field] = matches[0]
            else:
                issue = "Multiple matches for" if matches else "Missing"
                problems.add(f"{issue} models/{folder}/{name}")
    if problems:
        raise ValueError(
            "\n".join(sorted(problems)) + "\nSee the model list in README.txt and refresh ComfyUI."
        )


def video_info(path):
    if shutil.which("ffprobe"):
        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-count_frames",
                "-show_entries",
                "stream=width,height,avg_frame_rate,r_frame_rate,nb_read_frames",
                "-of",
                "json",
                str(path.resolve()),
            ],
            check=True,
            capture_output=True,
        )
        streams = json.loads(probe.stdout)["streams"]
        if not streams:
            raise ValueError("The guide contains no video stream.")
        stream = streams[0]
        for field in ("avg_frame_rate", "r_frame_rate"):
            num, den = map(int, stream[field].split("/"))
            if num > 0 and den > 0:
                return (
                    stream["width"],
                    stream["height"],
                    int(stream["nb_read_frames"]),
                    num / den,
                )
        raise ValueError("Could not determine the video frame rate.")
    try:
        import av
    except ImportError:
        raise ValueError(
            "Use the ComfyUI Python environment (PyAV) or install ffprobe to check a custom guide."
        ) from None
    with av.open(str(path)) as container:
        stream = container.streams.video[0]
        return (
            stream.width,
            stream.height,
            sum(1 for _ in container.decode(stream)),
            float(stream.average_rate),
        )


def bundled(root, graph, kind):
    """Resolve only files inside this kit's input folder."""
    key, _ = MEDIA[kind]
    [node] = [n for n in graph.values() if n["class_type"] == kind]
    name = node["inputs"][key]
    directory = (root / "input").resolve()
    path = (directory / name).resolve()
    if path.parent != directory or name != path.name or "\\" in name:
        raise ValueError(f"Unexpected {kind} path in the kit.")
    return path


def prepare(root, args):
    api_dir = root / "api"
    wan = (api_dir / "motion-wan.api.json").is_file()
    if wan and (api_dir / "motion-h3.api.json").exists():
        raise ValueError("Extract the Wan and H3 ZIPs into separate folders.")
    graph_file = api_dir / ("motion-wan.api.json" if wan else "motion-h3.api.json")
    if not api_dir.is_dir():
        graph_file = root / "counter-h3.api.json"
    graph = json.loads(graph_file.read_text(encoding="utf-8"))
    if api_dir.is_dir():
        video = bundled(root, graph, "LoadVideo")
        picture = bundled(root, graph, "LoadImage")
    else:
        video = root.parent / "assets/demos/counter-guide.mp4"
        picture = root.parent / "web/media/counter.png"
    if wan:
        if args.guide:
            raise ValueError(
                "Wan needs the outline video in its ZIP. Export a new Wan ZIP to change the motion."
            )
        if video.stem != "naturust-outline-" + sha256(video.read_bytes()).hexdigest()[:20]:
            raise ValueError("Outline file changed. Extract the Wan ZIP again.")
    elif args.guide or video.name not in {"counter-guide.mp4", "naturust-counter-satin.mp4"}:
        video = args.guide or video
        w, h, count, fps = video_info(video)
        if (w, h, count) != (608, 896, 226) or abs(fps - 24) > 0.01:
            raise ValueError(
                f"Expected 608x896, 226 frames at 24 fps. Got {w}x{h}, {count} at {fps:.3f} fps."
            )
    elif sha256(video.read_bytes()).hexdigest() != (
        "dd14fd53672317d3e67328923bc3f807a102c46279c16de3c1b5847eeae74621"
    ):
        raise ValueError(
            "The bundled guide changed. Extract the starter again or pass --guide for a custom H3 take."
        )
    if args.prompt:
        if wan:
            graph["5"]["inputs"]["text"] = args.prompt
        else:
            if not all(t in args.prompt for t in ("<Video 1>", "<Picture 1>")):
                raise ValueError("Include <Video 1> and <Picture 1> in the H3 prompt.")
            graph["7"]["inputs"]["prompt"] = args.prompt
    uploads = []
    for kind, path in (("LoadImage", args.portrait or picture), ("LoadVideo", video)):
        field, suffixes = MEDIA[kind]
        if path.suffix.lower() not in suffixes or not path.is_file() or not path.stat().st_size:
            raise ValueError(f"Choose a non-empty {', '.join(suffixes)} file for {kind}.")
        [node] = [n for n in graph.values() if n["class_type"] == kind]
        uploads.append((node["inputs"], field, path))
    return graph, uploads


def refinement(root):
    api = root / "api"
    path = (
        api / "motion-h3-refine.api.json" if api.is_dir() else root / "counter-h3-refine.api.json"
    )
    if not path.is_file() or (api / "motion-wan.api.json").exists():
        raise ValueError("HD requires the 9.4 s H3 kit with the optional second pass.")
    return json.loads(path.read_text(encoding="utf-8"))


def reuse_first_pass(graph, server, job):
    """Bind the known HD graph to one completed local job. Never replay server-supplied nodes."""
    history = server.request(f"/history/{job}").get(str(job))
    if (
        not history
        or history.get("status", {}).get("status_str") != "success"
        or not history["status"].get("completed")
    ):
        raise ValueError("No completed first pass for this ID. Check the local ComfyUI history.")
    source = history["prompt"][2]
    expected = {
        "1": "LoadImage",
        "2": "LoadVideo",
        "7": "MiniMaxH3ReferenceToVideo",
        "23": "LTXVSeparateAVLatent",
        "24": "SaveLatent",
    }
    if any(source.get(k, {}).get("class_type") != kind for k, kind in expected.items()):
        raise ValueError("Expected a first pass from the 9.4 s MiniMax H3 kit.")
    reference = source["7"]["inputs"]
    if (
        "25" in source
        or source["24"]["inputs"]["samples"] != ["23", 0]
        or [reference.get(f) for f in ("width", "height", "length")] != [608, 896, 226]
    ):
        raise ValueError("Choose the original 608 × 896, 226-frame H3 job.")
    saved = history["outputs"].get("24", {}).get("latents", [])
    if len(saved) != 1 or saved[0].get("type") != "output":
        raise ValueError("This job did not save one video latent. Check node 24.")
    item = saved[0]
    folder = item["subfolder"].replace("\\", "/")
    if folder != "NatuRust/latents" or not re.fullmatch(
        r"AI-generated-H3-video_\d+_\.latent", item["filename"]
    ):
        raise ValueError("Unexpected saved first-pass filename. Use the editor to choose a latent.")
    # ComfyUI recognises [output] for LoadLatent. Leave the file where SaveLatent wrote it.
    graph["25"]["inputs"]["latent"] = f"{folder}/{item['filename']} [output]"
    for key, field in (("1", "image"), ("2", "file"), ("7", "prompt")):
        value = source[key]["inputs"][field]
        if not isinstance(value, str) or not value:
            raise ValueError(f"Missing first-pass {field}.")
        if field != "prompt" and not re.fullmatch(
            r"[\w .-]+\.(png|jpe?g|webp|mp4|webm)", value, re.I
        ):
            raise ValueError("Use the editor to load first-pass images and videos in subfolders.")
        graph[key]["inputs"][field] = value


class Review:
    """Keep the final MP4 next to an offline comparison with this exact take."""

    def __init__(self, folder, control):
        self.folder = folder
        if folder.exists() or folder.is_symlink() or not folder.parent.is_dir():
            raise ValueError("Choose a new --review folder inside an existing directory.")
        extracted = (ROOT / "api").is_dir()
        self.tool = (
            ROOT / "review/compare.py" if extracted else ROOT.parent / "tools/compare_counter.py"
        )
        icon = self.tool.with_name("icon.svg") if extracted else ROOT.parent / "assets/icon.svg"
        files = [self.tool, self.tool.with_name("counter-report.html"), icon]
        if not all(path.is_file() for path in files):
            raise ValueError("Missing review files. Extract a complete 9.4 s kit.")
        self.check_tools()
        self.wan = (ROOT / "api/motion-wan.api.json").is_file()
        self.control = upload_name(control.read_bytes(), control)
        self.guide = control
        if self.wan:
            originals = [
                p for p in self.tool.parent.glob("original.*") if p.suffix in (".mp4", ".webm")
            ]
            if len(originals) != 1:
                raise ValueError(
                    "Expected one original recording in review/. Extract a fresh Wan ZIP."
                )
            self.guide = originals[0]
        self.recording = (
            upload_name(self.guide.read_bytes(), self.guide) if self.wan else self.control
        )

    @staticmethod
    def check_tools():
        if not all(shutil.which(name) for name in ("ffprobe", "ffmpeg")):
            raise ValueError("--review needs ffprobe and ffmpeg with libx264 on PATH.")
        encoders = subprocess.check_output(["ffmpeg", "-v", "error", "-encoders"])
        if b"libx264" not in encoders.split():
            raise ValueError("--review requires an FFmpeg build with the libx264 encoder.")

    def check_take(self, graph):
        generator = "WanVaceToVideo" if self.wan else "MiniMaxH3ReferenceToVideo"
        videos = [n["inputs"]["file"] for n in graph.values() if n["class_type"] == "LoadVideo"]
        if videos != [self.control] or not any(
            n["class_type"] == generator for n in graph.values()
        ):
            raise ValueError(
                "This job does not match the uploaded take. Use the original kit and job ID "
                "from run.py or compare a saved MP4 with review/compare.py."
            )

    def save(self, server, graph, item):
        self.check_take(graph)
        if upload_name(self.guide.read_bytes(), self.guide) != self.recording:
            raise ValueError(
                "Recording changed during rendering. Restore it before using --resume."
            )
        name = item["filename"]
        if item["subfolder"] != "NatuRust" or not re.fullmatch(r"AI-generated-[\w-]+\.mp4", name):
            raise ValueError("Unexpected output path. Choose a job from this kit.")
        params = urlencode({"type": "output", "subfolder": "NatuRust", "filename": name})
        data = server.request("/view?" + params, binary=True)
        if data[4:8] != b"ftyp":
            raise ValueError("The ComfyUI output is not an MP4. Check the saved video.")
        # Never merge two runs, even if another job finished while we were waiting.
        self.folder.mkdir()
        video = self.folder / ("AI-generated-Wan.mp4" if self.wan else "AI-generated-H3.mp4")
        report = self.folder / "index.html"
        with video.open("xb") as f:
            f.write(data)
        print("Saved", video, flush=True)
        command = [sys.executable, "-I", str(self.tool), str(video.resolve())]
        command += [
            "--guide",
            str(self.guide.resolve()),
            "--visual",
            "--report",
            str(report.resolve()),
        ]
        subprocess.run(command, check=True)
        print("Open", report, "in a browser to compare all 226 frames offline.")


def queue(server, graph, review=None):
    job = server.submit(graph)
    print(f"Queued. To reconnect use --resume {job}", flush=True)
    print("ComfyUI saved", server.wait(job, review=review))
    return job


def main():
    p = argparse.ArgumentParser(
        description=__doc__,
        epilog="Use trusted kits only. Check model terms before use. MiniMax H3 restricts use and display of results in the EU, UK, South Korea and US.",
    )
    p.add_argument("--port", type=int, default=8188, help="local ComfyUI port (default 8188)")
    group = p.add_mutually_exclusive_group()
    group.add_argument(
        "--run",
        action="store_true",
        help="send the inputs to local ComfyUI and queue one render",
    )
    group.add_argument(
        "--resume",
        type=UUID,
        metavar="ID",
        help="wait for an existing job without resubmitting",
    )
    passes = p.add_mutually_exclusive_group()
    passes.add_argument(
        "--hd",
        action="store_true",
        help="include the 992 × 1472 H3 pass after the first",
    )
    passes.add_argument(
        "--refine",
        type=UUID,
        metavar="ID",
        help="reuse a completed H3 first pass for HD",
    )
    p.add_argument("--guide", type=Path, help="H3 only. Use a 9.4 s Motion Lab MP4 or WebM")
    p.add_argument("--portrait", type=Path, help="replace the fictional adult portrait")
    p.add_argument("--prompt", help="replace the video description")
    p.add_argument(
        "--review",
        type=Path,
        metavar="FOLDER",
        help="save the final MP4 and an offline comparison in a new folder (requires FFmpeg)",
    )
    args = p.parse_args()
    if not 1 <= args.port <= 65535:
        p.error("port must be between 1 and 65535")
    if args.review and not (args.run or args.resume):
        p.error("Use --review with --run or --resume ID.")
    if (args.resume or args.refine) and (
        (args.guide and not args.review) or args.portrait or args.prompt or args.hd
    ):
        p.error("Existing jobs keep their original settings. Omit the new take options.")
    server = Comfy(args.port)
    review = None
    if not (args.resume or args.refine) or args.review:
        graph, uploads = prepare(ROOT, args)
        if args.review:
            [control] = [path for _, field, path in uploads if field == "file"]
            review = Review(args.review, control)
    if args.resume:
        print("ComfyUI saved", server.wait(args.resume, review=review))
        return
    hd = refinement(ROOT) if args.hd or args.refine else None
    if args.refine:
        graph, uploads = hd, []
        reuse_first_pass(graph, server, args.refine)
        if review:
            review.check_take(graph)
    check_models(graph, server.request("/object_info"), hd if args.hd else {})
    if not args.run:
        count = "both passes in order" if args.hd else "one render"
        print(f"Checked the local workflow and model names. Add --run to queue {count}.")
        return
    for inputs, field, path in uploads:
        inputs[field] = server.upload(path)
    job = queue(server, graph, None if args.hd else review)
    if args.hd:
        reuse_first_pass(hd, server, job)
        queue(server, hd, review)


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        IndexError,
        subprocess.CalledProcessError,
    ) as exc:
        sys.exit(f"Motion Lab: {exc}")
    except KeyboardInterrupt:
        sys.exit("Stopped waiting. Check the ComfyUI queue before submitting again.")

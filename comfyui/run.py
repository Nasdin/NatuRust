"""Check or run an extracted Motion Lab starter on the local ComfyUI server."""

import argparse
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
import mimetypes
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import time
from uuid import UUID

ROOT = Path(__file__).resolve().parent
LOADERS = {
    "CLIPLoader": ("clip_name", "text_encoders"),
    "VAELoader": ("vae_name", "vae"),
    "UNETLoader": ("unet_name", "diffusion_models"),
    "LoraLoaderModelOnly": ("lora_name", "loras"),
}
MEDIA = {
    "LoadImage": ("image", (".png", ".jpg", ".jpeg", ".webp")),
    "LoadVideo": ("file", (".mp4", ".webm")),
}


class Comfy:
    """Use only IPv4 loopback. Never forward local media to a proxy or redirect."""

    def __init__(self, port):
        self.port = port

    def request(self, route, body=None, kind="application/json"):
        conn = HTTPConnection("127.0.0.1", self.port, timeout=60)
        try:
            conn.request(
                "GET" if body is None else "POST", "/api" + route, body, {"Content-Type": kind}
            )
            reply = conn.getresponse()
            data = reply.read()
            if not 200 <= reply.status < 300:
                raise ValueError(
                    f"ComfyUI {route} returned HTTP {reply.status}. {data[:700].decode(errors='replace')}"
                )
            return json.loads(data)
        except (OSError, HTTPException) as exc:
            raise ValueError(
                f"Check ComfyUI on 127.0.0.1:{self.port}. Request {route} failed ({exc})."
            ) from exc
        finally:
            conn.close()

    def upload(self, path):
        data = path.read_bytes()
        name = "naturust-" + sha256(data).hexdigest()[:20] + path.suffix.lower()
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

    def wait(self, job, timeout=6 * 3600):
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
            for output in history.get("outputs", {}).values():
                for key in ("images", "videos", "gifs"):
                    for item in output.get(key, []):
                        if item.get("type") == "output" and item["filename"].lower().endswith(
                            ".mp4"
                        ):
                            return Path("output") / item["subfolder"] / item["filename"]
            raise ValueError("No saved MP4 in the completed job. Check the Save Video node.")
        raise ValueError(f"The job may still be running. Check again with --resume {job}.")


def check_models(graph, server):
    """Accept an unambiguous model in a subfolder, including on Windows."""
    problems = set()
    for node in graph.values():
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
                return stream["width"], stream["height"], int(stream["nb_read_frames"]), num / den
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
    if wan and args.guide:
        raise ValueError(
            "The Wan graph uses an outline control. Use the H3 kit for a raw Motion Lab export."
        )
    if args.guide or (not wan and video.name not in {"counter-guide.mp4", "naturust-counter.mp4"}):
        video = args.guide or video
        w, h, count, fps = video_info(video)
        if (w, h, count) != (608, 896, 226) or abs(fps - 24) > 0.01:
            raise ValueError(
                f"Expected 608x896, 226 frames at 24 fps. Got {w}x{h}, {count} at {fps:.3f} fps."
            )
    elif sha256(video.read_bytes()).hexdigest() != (
        "83cce5313ca67a45f21504224a65073ab12495dba0465928e36ccd28f42d1f86"
        if wan
        else "dd14fd53672317d3e67328923bc3f807a102c46279c16de3c1b5847eeae74621"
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


def main():
    p = argparse.ArgumentParser(
        description=__doc__,
        epilog="Use trusted kits only. Check model terms before use. MiniMax H3 restricts use and display of results in the EU, UK, South Korea and US.",
    )
    p.add_argument("--port", type=int, default=8188, help="local ComfyUI port (default 8188)")
    group = p.add_mutually_exclusive_group()
    group.add_argument(
        "--run", action="store_true", help="send the inputs to local ComfyUI and queue one render"
    )
    group.add_argument(
        "--resume", type=UUID, metavar="ID", help="wait for an existing job without resubmitting"
    )
    p.add_argument("--guide", type=Path, help="H3 only. Use a 9.4 s Motion Lab MP4 or WebM")
    p.add_argument("--portrait", type=Path, help="replace the fictional adult portrait")
    p.add_argument("--prompt", help="replace the video description")
    args = p.parse_args()
    if not 1 <= args.port <= 65535:
        p.error("port must be between 1 and 65535")
    server = Comfy(args.port)
    if args.resume:
        job = args.resume
    else:
        graph, uploads = prepare(ROOT, args)
        check_models(graph, server.request("/object_info"))
        if not args.run:
            print("Input files, node types and model names found. Add --run to queue one render.")
            return
        for inputs, field, path in uploads:
            inputs[field] = server.upload(path)
        job = server.submit(graph)
        print(f"Queued. To reconnect use --resume {job}", flush=True)
    print("ComfyUI saved", server.wait(job))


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

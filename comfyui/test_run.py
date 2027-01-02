"""Contract checks for the local Motion Lab starter. No model or GPU needed."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import uuid4

from comfyui import run


def preset(**options):
    settings = {"guide": None, "portrait": None, "prompt": None}
    return run.prepare(run.ROOT, argparse.Namespace(**(settings | options)))


def inventory(graph):
    info = {}
    for node in graph.values():
        kind = node["class_type"]
        fields = info.setdefault(kind, {"input": {"required": {}}})["input"]["required"]
        if kind in run.LOADERS:
            key, _ = run.LOADERS[kind]
            fields.setdefault(key, [[]])[0].append(node["inputs"][key])
    return info


class StarterTests(unittest.TestCase):
    def test_dry_run_only_reads_local_inventory(self):
        graph, _ = preset()
        with patch.object(run.Comfy, "request", return_value=inventory(graph)) as fetch:
            with patch("sys.argv", ["run.py"]), patch("builtins.print"):
                run.main()
            fetch.assert_called_once_with("/object_info")

    def test_one_submission_and_resume(self):
        graph, _ = preset()
        server = inventory(graph)
        job = str(uuid4())
        calls = []

        def reply(route, body=None, kind=""):
            calls.append(route)
            if route == "/object_info":
                return server
            if route == "/upload/image":
                self.assertIn("multipart/form-data", kind)
                name = body.split(b'filename="')[1].split(b'"')[0].decode()
                self.assertRegex(name, r"^naturust-[a-f0-9]{20}\.(png|mp4)$")
                return {"name": name, "type": "input", "subfolder": ""}
            if route == "/prompt":
                sent = json.loads(body)["prompt"]
                self.assertEqual(sent["7"], graph["7"])
                for key, field in (("1", "image"), ("2", "file")):
                    self.assertNotEqual(sent[key]["inputs"][field], graph[key]["inputs"][field])
                return {"prompt_id": job}
            self.assertEqual(route, "/history/" + job)
            saved = {"subfolder": "NatuRust", "filename": "movie.mp4", "type": "output"}
            return {
                job: {
                    "outputs": {"22": {"images": [saved]}},
                    "status": {"status_str": "success", "completed": True},
                }
            }

        with patch.object(run.Comfy, "request", side_effect=reply), patch("builtins.print") as out:
            with patch("sys.argv", ["run.py", "--run"]):
                run.main()
            out.assert_called_with("ComfyUI saved", Path("output/NatuRust/movie.mp4"))
            with patch("sys.argv", ["run.py", "--resume", job]):
                run.main()
        self.assertEqual(
            calls,
            [
                "/object_info",
                "/upload/image",
                "/upload/image",
                "/prompt",
                "/history/" + job,
                "/history/" + job,
            ],
        )

    def test_missing_node_and_model_reported_before_upload(self):
        graph, _ = preset()
        info = inventory(graph)
        del info["MiniMaxH3ReferenceToVideo"]
        info["VAELoader"]["input"]["required"]["vae_name"][0].clear()
        with patch.object(run.Comfy, "request", return_value=info) as fetch:
            with patch("sys.argv", ["run.py", "--run"]), self.assertRaises(ValueError) as error:
                run.main()
            fetch.assert_called_once_with("/object_info")
            self.assertIn("Missing node MiniMaxH3ReferenceToVideo", str(error.exception))
            self.assertIn("Missing models/vae/minimax_h3_audio", str(error.exception))
            self.assertIn("Missing models/vae/minimax_h3_video", str(error.exception))

    def test_windows_subfolders_and_ambiguous_matches(self):
        graph, _ = preset()
        info = inventory(graph)
        field = info["CLIPLoader"]["input"]["required"]
        filename = field["clip_name"][0][0]
        field["clip_name"] = ["COMBO", {"options": ["first\\" + filename, "second/" + filename]}]
        with self.assertRaisesRegex(ValueError, "Multiple matches"):
            run.check_models(graph, info)
        field["clip_name"][1]["options"].pop()
        run.check_models(graph, info)
        self.assertEqual(graph["4"]["inputs"]["clip_name"], "first\\" + filename)

    def test_wrong_take_and_prompt_fail_before_render(self):
        guide = run.ROOT.parent / "assets/demos/counter-guide.mp4"
        prompt = "Use <Video 1> with <Picture 1>"
        graph, media = preset(guide=guide, prompt=prompt)
        self.assertEqual(graph["7"]["inputs"]["prompt"], prompt)
        self.assertEqual(media[1][2], guide)
        with self.assertRaisesRegex(ValueError, "226 frames"):
            preset(guide=guide.with_name("naturust-mesh.mp4"))
        with self.assertRaisesRegex(ValueError, "Picture"):
            preset(prompt="Only <Video 1>")

    def test_personal_media_names_stay_inside_this_kit(self):
        graph, _ = preset()
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "input").mkdir()
            (root / "api").mkdir()
            filename = "naturust-mesh-100.webm"
            graph["2"]["inputs"]["file"] = filename
            graph["1"]["inputs"]["image"] = "naturust-jersey.png"
            (root / "api/motion-h3.api.json").write_text(json.dumps(graph))
            for name in [filename, "naturust-jersey.png"]:
                (root / "input" / name).write_bytes(b"test")
            with patch.object(run, "video_info", return_value=(608, 896, 226, 24)) as probe:
                _, media = run.prepare(
                    root, argparse.Namespace(guide=None, portrait=None, prompt=None)
                )
                probe.assert_called_once_with((root / "input" / filename).resolve())
                self.assertEqual(media[0][2].name, "naturust-jersey.png")
            for filename in (
                "../secret.mp4",
                "C:\\private.mp4",
                "/var/data.mp4",
                "hidden/child.mp4",
            ):
                graph["2"]["inputs"]["file"] = filename
                with self.assertRaisesRegex(ValueError, "Unexpected LoadVideo"):
                    run.bundled(root, graph, "LoadVideo")

    def test_failure_and_missing_saved_movie_are_not_success(self):
        server = run.Comfy(8188)
        job = uuid4()
        events = [
            ["execution_error", {"node_type": "KSampler", "exception_message": "out of memory"}]
        ]
        for status, expected in (
            ({"messages": events, "completed": True}, "out of memory"),
            ({"status_str": "success", "completed": True}, "No saved MP4"),
        ):
            with patch.object(server, "request", return_value={str(job): {"status": status}}):
                with self.assertRaisesRegex(ValueError, expected):
                    server.wait(job)

    def test_transport_uses_loopback_and_rejects_redirects(self):
        with patch.object(run, "HTTPConnection") as connection:
            conn = connection.return_value
            conn.getresponse.return_value.status = 307
            conn.getresponse.return_value.read.return_value = b"redirect"
            with self.assertRaisesRegex(ValueError, "HTTP 307"):
                run.Comfy(8000).request("/object_info")
            connection.assert_called_once_with("127.0.0.1", 8000, timeout=60)
            self.assertEqual(conn.request.call_args.args[:2], ("GET", "/api/object_info"))
            conn.close.assert_called_once()

    def test_rejects_a_server_renamed_upload(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "example.png"
            path.write_bytes(b"test")
            with patch.object(
                run.Comfy, "request", return_value={"name": "wrong.png", "type": "input"}
            ):
                with self.assertRaisesRegex(ValueError, "unexpected input path"):
                    run.Comfy(8188).upload(path)

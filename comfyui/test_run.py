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
    def test_wan_starter_checks_control_inputs_and_runs_without_h3(self):
        graph = json.loads((run.ROOT / "counter-wan.api.json").read_text())
        info = inventory(graph)
        src = run.ROOT.parent
        args = argparse.Namespace(guide=None, portrait=None, prompt="Follow the contour.")
        with TemporaryDirectory() as tmp:
            kit = Path(tmp)
            (kit / "api").mkdir()
            inputs = kit / "input"
            inputs.mkdir()
            (kit / "api/motion-wan.api.json").write_text(json.dumps(graph))
            picture = inputs / graph["7"]["inputs"]["image"]
            control = inputs / graph["8"]["inputs"]["file"]
            picture.write_bytes((src / "web/media/counter.png").read_bytes())
            control.write_bytes((src / "assets/demos/counter-outline.mp4").read_bytes())
            prepared, files = run.prepare(kit, args)
            run.check_models(prepared, info)
            self.assertEqual([p for _, _, p in files], [picture.resolve(), control.resolve()])
            self.assertEqual(prepared["5"]["inputs"]["text"], args.prompt)
            self.assertEqual(prepared["6"], graph["6"])
            with self.assertRaisesRegex(ValueError, "requires the 9.4 s H3 kit"):
                run.refinement(kit)
            args.guide = src / "assets/demos/counter-guide.mp4"
            with self.assertRaisesRegex(ValueError, "outline video"):
                run.prepare(kit, args)
            args.guide = None
            control.write_bytes(b"wrong input")
            with self.assertRaisesRegex(ValueError, "Outline file changed"):
                run.prepare(kit, args)
            (kit / "api/motion-h3.api.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "separate folders"):
                run.prepare(kit, args)

    def test_hd_checks_the_extra_weight_before_it_starts_the_first_job(self):
        first, _ = preset()
        info = inventory(run.refinement(run.ROOT))
        info.update(inventory(first))
        info["LatentUpscaleModelLoader"]["input"]["required"]["model_name"] = [
            "COMBO",
            {"options": []},
        ]
        with patch.object(run.Comfy, "request", return_value=info) as fetch:
            with patch("sys.argv", ["run.py", "--run", "--hd"]):
                with self.assertRaisesRegex(ValueError, "latent_upscale_models/minimax_h3"):
                    run.main()
            fetch.assert_called_once_with("/object_info")

    def test_hd_keeps_the_first_references_and_can_run_separately(self):
        prompt = "Keep the action from <Video 1> and the subject in <Picture 1>."
        info = inventory(run.refinement(run.ROOT))
        first, _ = preset()
        info.update(inventory(first))
        jobs = {}
        files = []

        def reply(route, body=None, kind=""):
            if route == "/object_info":
                return info
            if route == "/upload/image":
                name = body.split(b'filename="')[1].split(b'"')[0].decode()
                files.append(name)
                return {"name": name, "type": "input"}
            if route == "/prompt":
                job = str(uuid4())
                jobs[job] = json.loads(body)["prompt"]
                return {"prompt_id": job}
            job = route.split("/")[-1]
            saved = {"type": "output", "subfolder": "NatuRust", "filename": "result.mp4"}
            latent = {
                "type": "output",
                "subfolder": "NatuRust\\latents",
                "filename": "AI-generated-H3-video_00017_.latent",
            }
            return {
                job: {
                    "status": {"completed": True, "status_str": "success"},
                    "prompt": [1, job, jobs[job]],
                    "outputs": {"22": {"images": [saved]}, "24": {"latents": [latent]}},
                }
            }

        with patch.object(run.Comfy, "request", side_effect=reply), patch("builtins.print"):
            with patch("sys.argv", ["run.py", "--run", "--hd", "--prompt", prompt]):
                run.main()
            original, hd = jobs
            with patch("sys.argv", ["run.py", "--refine", original]):
                run.main()
            self.assertEqual(len(jobs), 2)
            with patch("sys.argv", ["run.py", "--refine", original, "--run"]):
                run.main()
            with patch("sys.argv", ["run.py", "--refine", hd, "--run"]):
                with self.assertRaisesRegex(ValueError, "original 608"):
                    run.main()
        self.assertEqual(len(jobs), 3)
        self.assertEqual(len(files), 2)
        second = jobs[hd]
        self.assertEqual(second, list(jobs.values())[-1])
        for key in ("1", "2", "7"):
            self.assertEqual(second[key]["inputs"], jobs[original][key]["inputs"])
        self.assertEqual(second["7"]["inputs"]["prompt"], prompt)
        self.assertEqual(
            second["25"]["inputs"]["latent"],
            "NatuRust/latents/AI-generated-H3-video_00017_.latent [output]",
        )

    def test_refine_rejects_missing_history_or_unexpected_saved_paths(self):
        job = uuid4()
        first, _ = preset()
        hd = run.refinement(run.ROOT)
        server = run.Comfy(8188)
        with patch.object(server, "request", return_value={}):
            with self.assertRaisesRegex(ValueError, "completed first pass"):
                run.reuse_first_pass(hd, server, job)
        record = {
            "status": {"completed": True, "status_str": "success"},
            "prompt": [1, str(job), first],
            "outputs": {},
        }
        with patch.object(server, "request", return_value={str(job): record}):
            with self.assertRaisesRegex(ValueError, "save one video latent"):
                run.reuse_first_pass(hd, server, job)
            record["outputs"]["24"] = {
                "latents": [
                    {
                        "type": "output",
                        "subfolder": "NatuRust/latents",
                        "filename": "../other.latent",
                    }
                ]
            }
            with self.assertRaisesRegex(ValueError, "Unexpected saved"):
                run.reuse_first_pass(hd, server, job)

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

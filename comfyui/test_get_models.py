"""Model checks run without network access or real weights."""

from dataclasses import replace
import errno
from hashlib import sha256
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from comfyui import get_models as gm


class ModelSetup(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.models = self.root / "models"
        self.models.mkdir()
        self.data = b"model payload"
        self.file = gm.File(
            self.models / "vae" / "test.safetensors",
            "https://huggingface.co/example/weights/resolve/"
            + "0" * 40
            + "/test.safetensors",
            sha256(self.data).hexdigest(),
            len(self.data),
        )
        output = patch("sys.stdout", io.StringIO())
        output.start()
        self.addCleanup(output.stop)

    def test_every_pinned_model_has_a_known_size(self):
        used = set()
        for graph, name, hd, size in [
            ("motion-h3", "h3", False, 35_242_319_971),
            ("counter-h3", "h3", False, 37_353_623_243),
            ("counter-h3-refine", "h3", True, 38_044_216_235),
            ("counter-wan", "wan", False, 11_299_242_015),
        ]:
            kit = self.root / graph
            kit.mkdir()
            f = kit / f"motion-{name}.json"
            if hd:
                f.touch()
                f = kit / "refine" / "motion-h3-refine.json"
                f.parent.mkdir()
            shutil.copyfile(Path(__file__).with_name(graph + ".json"), f)
            entries = gm.manifest(kit, self.models, hd)
            self.assertEqual(sum(m.size for m in entries), size)
            used.update(m.digest for m in entries)
            if name == "wan" or graph == "motion-h3":
                with self.assertRaisesRegex(ValueError, "requires"):
                    gm.manifest(kit, self.models, True)
        self.assertEqual(set(gm.SIZES), used)

    def test_unknown_source_or_destination_fails_before_download(self):
        graph = json.loads(
            Path(__file__).with_name("counter-wan.json").read_text(encoding="utf8")
        )
        model = next(
            m for n in graph["nodes"] for m in n["properties"].get("models", [])
        )
        for field, value in [
            ("name", "../outside.safetensors"),
            ("directory", "../"),
            ("url", "https://untrusted.invalid/" + model["name"]),
            ("hash", "0" * 64),
        ]:
            with patch.dict(model, {field: value}):
                (self.root / "motion-wan.json").write_text(json.dumps(graph))
                with self.assertRaises(ValueError):
                    gm.manifest(self.root, self.models, False)
        self.assertEqual(list(self.models.iterdir()), [])

    def test_dry_run_accounts_for_existing_bytes_and_insufficient_storage(self):
        with (
            patch.object(gm.subprocess, "run") as fetch,
            patch.object(gm.shutil, "disk_usage") as disk,
        ):
            disk.return_value.free = self.file.size
            self.assertEqual(gm.plan([self.file]), [self.file])
            self.assertFalse(self.file.target.parent.exists())
            second = replace(
                self.file,
                target=self.models / "loras" / "second.safetensors",
                digest="1" * 64,
            )
            with self.assertRaisesRegex(ValueError, "free disk"):
                gm.plan([self.file, second])
            self.file.target.parent.mkdir()
            self.file.partial.write_bytes(self.data[:-2])
            disk.return_value.free = 2
            self.assertEqual(gm.plan([self.file]), [self.file])
            fetch.assert_not_called()

    def test_partial_resume_verifies_before_publish_and_reuses_a_nested_copy(self):
        f = self.file
        f.target.parent.mkdir()
        f.partial.write_bytes(self.data[:3])

        def finish(cmd, check):
            self.assertTrue(check)
            self.assertEqual(cmd[cmd.index("--proto") + 1], "=https")
            self.assertEqual(cmd[cmd.index("--continue-at") + 1], "-")
            self.assertEqual(cmd[-1], f.url)
            self.assertFalse(f.target.exists())
            with Path(cmd[cmd.index("--output") + 1]).open("ab") as out:
                out.write(self.data[3:])

        with patch.object(gm.subprocess, "run", side_effect=finish) as fetch:
            gm.install(f)
            self.assertEqual(f.target.read_bytes(), self.data)
            self.assertFalse(f.partial.exists())
            self.assertEqual(gm.plan([f]), [])
            nested = f.target.parent / "sub" / f.target.name
            nested.parent.mkdir()
            f.target.rename(nested)
            self.assertEqual(gm.plan([f]), [])
            fetch.assert_called_once()

    def test_corrupt_download_and_conflicting_existing_file_are_never_installed(self):
        f = self.file
        f.target.parent.mkdir()
        f.partial.write_bytes(b"?" * f.size)
        with patch.object(gm.subprocess, "run") as fetch:
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                gm.install(f)
            self.assertFalse(f.target.exists())
            f.partial.write_bytes(self.data)
            f.target.write_bytes(b"mine")
            with self.assertRaisesRegex(ValueError, "size"):
                gm.plan([f])
            with self.assertRaises(FileExistsError):
                gm.install(f)
            self.assertEqual(f.target.read_bytes(), b"mine")
            fetch.assert_not_called()

    def test_drive_without_hardlinks(self):
        f = self.file
        f.target.parent.mkdir()
        f.partial.write_bytes(self.data)
        with patch.object(
            Path, "hardlink_to", side_effect=OSError(errno.ENOTSUP, "unsupported")
        ):
            gm.install(f)
        self.assertEqual(f.target.read_bytes(), self.data)
        self.assertFalse(f.partial.exists())

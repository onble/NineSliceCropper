import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "skills" / "9slice-input" / "run.mjs"
SOURCE = ROOT / "tests" / "fixtures" / "cocos-3.8.8" / "source.png"


class SkillEntryTests(unittest.TestCase):
    def test_mixed_center_sizes_are_preserved_in_each_png_and_sidecar(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            source = directory / "panel.png"
            original = Image.new("RGBA", (100, 60))
            original.putdata([(x, y, 127, x + y) for y in range(60) for x in range(100)])
            original.save(source)
            batch = self.run_command("start", "--output-dir", directory / "batch", "--should-check", "false",
                                     "--", source, source, source)
            for item, (w, h) in zip(batch["items"], [(2, 2), (6, 4), (3, 5)]):
                options = [] if item["index"] == 1 else ["--center-size", w, h]
                common = ["--input", source, "--bounds", 12, 88, 8, 52, *options]
                preview = self.run_command("preview", "--output-dir", item["previewDir"], *common)
                output = self.run_command("export", "--output-dir", item["assetDir"], *common)
                config = json.loads(Path(output["config"]).read_text(encoding="utf-8"))
                self.assertEqual(config["centerSize"], {"width": w, "height": h})
                inset = config["cocos"]
                self.assertEqual([inset["inset" + side] for side in ("Left", "Right", "Top", "Bottom")],
                                 [12, 12, 8, 8])
                with Image.open(output["png"]) as png, Image.open(preview["candidate"]) as candidate:
                    self.assertEqual(png.size, (24 + w, 16 + h))
                    self.assertEqual(candidate.size, png.size)
                    self.assertEqual(candidate.tobytes(), png.tobytes())
                    xs = [*range(12 + (w + 1) // 2), *range(88 - w // 2, 100)]
                    ys = [*range(8 + (h + 1) // 2), *range(52 - h // 2, 60)]
                    for y, sy in enumerate(ys):
                        for x, sx in enumerate(xs):
                            self.assertEqual(png.getpixel((x, y)), original.getpixel((sx, sy)))

            outcomes = directory / "outcomes.json"
            outcomes.write_text(json.dumps({"items": [{"index": i, "status": "exported"} for i in (1, 2, 3)]}))
            finish = ["finish", "--batch", batch["batch"], "--outcomes", outcomes]
            self.assertEqual([row["status"] for row in self.run_command(*finish)["items"]], ["exported"] * 3)
            config["centerSize"]["width"] = 2
            Path(output["config"]).write_text(json.dumps(config), encoding="utf-8")
            self.assertEqual(self.run_command(*finish)["items"][2]["status"], "failed")

    def run_command(self, *args):
        run = subprocess.run(["node", str(RUN), *map(str, args)], check=True, capture_output=True,
                             env={**os.environ, "NINESLICE_PYTHON": sys.executable}, encoding="utf-8")
        return json.loads(run.stdout)

    def test_automatic_caller_gets_valid_pairs_without_rendering(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            batch = self.run_command("start", "--output-dir", directory / "batch", "--should-check", "false",
                                     "--", SOURCE, SOURCE)
            for item in batch["items"]:
                self.run_command("export", "--input", SOURCE, "--output-dir", item["assetDir"],
                                 "--bounds", 3, 16, 5, 22)
            (Path(batch["items"][0]["assetDir"]) / "source.png").write_bytes(b"damaged nonempty file")
            outcomes = directory / "outcomes.json"
            outcomes.write_text('{"items":[{"index":2,"status":"exported"},{"index":1,"status":"exported"}]}')
            result = self.run_command("finish", "--batch", batch["batch"], "--outcomes", outcomes)
            self.assertEqual([item["status"] for item in result["items"]], ["failed", "exported"])
            self.assertEqual(result["review"], {"status": "disabled"})
            self.assertFalse(list(Path(batch["batch"]).parent.glob("review-*")))
            sidecar = json.loads(Path(result["items"][1]["config"]).read_text(encoding="utf-8"))
            self.assertEqual(sidecar["cocos"]["insetRight"], 4)

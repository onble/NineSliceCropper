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

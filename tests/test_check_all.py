import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
CHECK = ROOT / "scripts" / "check_all.py"
sys.path.insert(0, str(CHECK.parent))


class CocosPreviewTests(unittest.TestCase):
    def test_against_creator_388_render_texture_readback(self):
        from check_all import render_sliced

        # 3.8.8 Web, SLICED, untrimmed nonrotated SpriteFrame, LINEAR, SwiftShader.
        # GL readback has already been flipped to PNG top-down row order.
        fixtures = ROOT / "tests" / "fixtures" / "cocos-3.8.8"
        for original, expected, background in (
            ("source.png", "cocos-388.png", None),
            ("source-alpha.png", "cocos-388-alpha-over-37-53-71.png", (37, 53, 71, 255)),
        ):
            with self.subTest(source=original), Image.open(fixtures / original) as source:
                result = render_sliced(source, (7, 13, 11, 19), (40, 60))
                if background:
                    result = Image.alpha_composite(Image.new("RGBA", result.size, background), result)
                with Image.open(fixtures / expected) as oracle:
                    self.assertEqual(result.tobytes(), oracle.convert("RGBA").tobytes())

    def test_zero_width_and_height_sample_the_intersection(self):
        from check_all import render_sliced

        pixels = Image.new("RGBA", (20, 30))
        pixels.putdata([(x * 10, y * 8, (x + y) * 4, 255)
                       for y in range(30) for x in range(20)])
        result = render_sliced(pixels, (7, 13, 11, 19), (40, 60))
        self.assertEqual(result.size, (40, 60))
        self.assertEqual(result.getpixel((0, 0)), (0, 0, 0, 255))
        self.assertEqual(result.getpixel((20, 30)), (65, 84, 68, 255))
        self.assertEqual(result.getpixel((20, 0)), (65, 0, 26, 255))
        self.assertEqual(result.getpixel((0, 30)), (0, 84, 42, 255))
        self.assertEqual(result.getpixel((39, 59)), pixels.getpixel((19, 29)))

    def test_regular_and_single_axis_zero_centers_preserve_linear_rgba(self):
        from check_all import render_sliced

        image = Image.new("RGBA", (4, 4))
        image.putdata([(x * 40, y * 40, 0, x * 30 + y * 20)
                       for y in range(4) for x in range(4)])
        reg = render_sliced(image, (1, 1, 1, 1), (8, 8))
        self.assertEqual(reg.getpixel((2, 2)), (40, 40, 0, 50))
        for bounds, expected in [
            ((1, 3, 1, 1), (20, 40, 0, 35)),
            ((1, 1, 1, 3), (40, 20, 0, 40)),
        ]:
            with self.subTest(bounds=bounds):
                result = render_sliced(image, bounds, (8, 8))
                self.assertEqual(result.getpixel((2, 2)), expected)
        shrunk = render_sliced(image, (2, 2, 2, 2), (1, 1))
        self.assertEqual(shrunk.getpixel((0, 0)), (60, 60, 0, 75))

    def test_review_reads_16_bit_source_with_transparent_midgray(self):
        from check_all import read_png

        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "gray.png"
            image = Image.new("I;16", (2, 2))
            image.putdata([0, 32768, 32769, 65535])
            image.save(path, transparency=32768)
            rgba = read_png(path, {"width": 2, "height": 2})
            self.assertEqual(rgba.getpixel((1, 0)), (128, 128, 128, 0))
            self.assertEqual(rgba.getpixel((0, 1)), (128, 128, 128, 255))

    def fixture(self, root, folder):
        directory = root / folder
        output = directory / "export"
        output.mkdir(parents=True)
        source = directory / "按钮.png"
        texture = output / source.name
        Image.new("RGBA", (8, 9), (120, 110, 100, 78)).save(source)
        Image.new("RGBA", (4, 5), (10, 20, 30, 80)).save(texture)
        bounds = {"left": 2, "right": 6, "top": 2, "bottom": 6}
        config = output / "按钮.9slice.json"
        data = {
            "schemaVersion": 1,
            "source": {"file": source.name, "width": 8, "height": 9},
            "requestedBounds": bounds, "effectiveBounds": bounds,
            "mirror": {"horizontal": "none", "vertical": "none"},
            "texture": {"file": texture.name, "width": 4, "height": 5},
            "cocos": {"type": "SLICED", "insetLeft": 2, "insetRight": 2,
                      "insetTop": 2, "insetBottom": 3},
        }
        config.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return {"source": str(source.relative_to(root)), "config": str(config.relative_to(root))}

    def cli(self, root, items, output="review"):
        manifest = root / "manifest.json"
        manifest.write_text(json.dumps({"items": items}), encoding="utf-8")
        return subprocess.run([sys.executable, str(CHECK), "--manifest", str(manifest),
                               "--output-dir", str(root / output)], encoding="utf-8",
                              capture_output=True)

    def test_real_cli_mixed_batch_duplicate_names_and_existing_output(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            left, right = [self.fixture(root, folder) for folder in ("a", "b")]
            run = self.cli(root, [left, {"source": "bad.png", "config": "missing.json"},
                                  {**right, "index": 5}])
            self.assertEqual(run.returncode, 0, run.stderr)
            result = json.loads(run.stdout)
            self.assertEqual([r["status"] for r in result["items"]], ["ready", "error", "ready"])
            self.assertEqual([r["index"] for r in result["items"]], [1, 2, 5])
            self.assertEqual(len(result["pages"]), 1)
            self.assertTrue(Path(result["pages"][0]).is_file())
            files = [r["stretched"] for r in result["items"] if r["status"] == "ready"]
            self.assertNotEqual(*files)
            with Image.open(files[0]) as preview:
                self.assertEqual(preview.size, (8, 10))
                self.assertEqual(preview.getpixel((3, 3)), (10, 20, 30, 80))
            self.assertNotEqual(self.cli(root, [left]).returncode, 0)
            self.assertTrue(Path(files[0]).is_file())

    def test_bad_texture_metadata_or_escape_and_empty_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            cases = [self.fixture(root, f"case{n}") for n in range(3)]
            for item, (group, key, value) in zip(cases, [
                ("texture", "width", 8), ("cocos", "insetRight", 3),
                ("texture", "file", "../按钮.png"),
            ]):
                path = root / item["config"]
                config = json.loads(path.read_text(encoding="utf-8"))
                config[group][key] = value
                path.write_text(json.dumps(config), encoding="utf-8")
            result = self.cli(root, cases)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual([e["status"] for e in json.loads(result.stdout)["items"]], ["error"] * 3)
            empty = self.cli(root, [], output="empty")
            self.assertEqual(empty.returncode, 0, empty.stderr)
            self.assertEqual(json.loads(empty.stdout), {"pages": [], "items": []})

    def test_paginated_review_retains_original_input_indices(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            item = self.fixture(root, "panel")
            indices = [1, 3, 4, 7, 8]
            run = self.cli(root, [{**item, "index": i} for i in indices])
            self.assertEqual(run.returncode, 0, run.stderr)
            result = json.loads(run.stdout)
            self.assertEqual([r["index"] for r in result["items"]], indices)
            self.assertEqual([Path(p).name for p in result["pages"]], ["page-001.png", "page-002.png"])
            self.assertTrue(all(Path(p).is_file() for p in result["pages"]))


if __name__ == "__main__":
    unittest.main()

import json
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image


CLI = Path(__file__).resolve().parents[1] / "scripts" / "nine_slice.py"


def write_keyed_png(path, depth, color_type, key, row):
    """Four-by-four PNG with unfiltered scanlines and a tRNS color key."""
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))

    header = struct.pack(">IIBBBBB", 4, 4, depth, color_type, 0, 0, 0)
    pixels = zlib.compress((b"\0" + row) * 4)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"tRNS", key)
                     + chunk(b"IDAT", pixels) + chunk(b"IEND", b""))


class ExportCliTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.source = self.root / "蓝色 面板.png"
        self.original = Image.new("RGBA", (7, 5))
        for y in range(5):
            for x in range(7):
                self.original.putpixel((x, y), (x * 36, y * 50, 133, (x + y) * 25))
        self.original.save(self.source)

    def invoke(self, action, directory, bounds=(2, 4, 1, 3), *options):
        return subprocess.run(
            [sys.executable, str(CLI), action, "--input", str(self.source),
             "--output-dir", str(directory), "--bounds", *map(str, bounds), *options],
            capture_output=True,
        )

    def result(self, process):
        self.assertEqual(process.returncode, 0, process.stderr.decode("utf-8", "replace"))
        return json.loads(process.stdout)

    def test_preview_and_export_agree_with_original_pixels_and_cocos_insets(self):
        original_bytes = self.source.read_bytes()
        preview = self.result(self.invoke("preview", self.root / "work" / "preview"))
        exported = self.result(self.invoke("export", self.root / "work" / "export"))
        for path in [preview["guides"], preview["candidate"], exported["png"], exported["config"]]:
            self.assertTrue(Path(path).is_absolute() and Path(path).is_file())
        config = json.loads(Path(exported["config"]).read_text(encoding="utf-8"))
        self.assertEqual(Path(exported["config"]).name, "蓝色 面板.9slice.json")
        self.assertEqual(config["source"], {"file": self.source.name, "width": 7, "height": 5})
        self.assertEqual(config["schemaVersion"], 2)
        self.assertEqual(config["texture"], {"file": self.source.name, "width": 7, "height": 5})
        self.assertEqual(config["cocos"], {
            "type": "SLICED", "insetLeft": 2, "insetRight": 3, "insetTop": 1, "insetBottom": 2,
        })
        with Image.open(exported["png"]) as texture, Image.open(preview["candidate"]) as candidate:
            self.assertEqual(texture.tobytes(), candidate.tobytes())
            self.assertEqual(texture.tobytes(), self.original.tobytes())  # Both gaps already measure 2 px.
        with Image.open(preview["guides"]) as guides:
            self.assertEqual(guides.size, self.original.size)
            self.assertNotEqual(guides.tobytes(), self.original.tobytes())
        self.assertEqual(self.source.read_bytes(), original_bytes)

    def test_mirror_from_right_and_bottom_uses_effective_guides(self):
        result = self.result(self.invoke("export", self.root / "out", (1, 5, 1, 4),
                                         "--horizontal", "right", "--vertical", "bottom"))
        config = json.loads(Path(result["config"]).read_text(encoding="utf-8"))
        self.assertEqual(config["requestedBounds"], {"left": 1, "right": 5, "top": 1, "bottom": 4})
        self.assertEqual(config["effectiveBounds"], {"left": 2, "right": 5, "top": 1, "bottom": 4})
        self.assertEqual(config["mirror"], {"horizontal": "right", "vertical": "bottom"})
        self.assertEqual(config["cocos"], {
            "type": "SLICED", "insetLeft": 2, "insetRight": 2, "insetTop": 1, "insetBottom": 1,
        })
        with Image.open(result["png"]) as texture:
            for y, source_y in enumerate([4, 3, 3, 4]):
                for x, source_x in enumerate([6, 5, 4, 4, 5, 6]):
                    self.assertEqual(texture.getpixel((x, y)), self.original.getpixel((source_x, source_y)))

    def test_odd_untouched_axis_preserves_center_column(self):
        result = self.result(self.invoke("export", self.root / "out", (2, 5, 1, 4), "--center-size", "3", "2",
                                         "--vertical", "top"))
        with Image.open(result["png"]) as texture:
            self.assertEqual(texture.size, (7, 4))
            self.assertEqual(texture.getpixel((3, 2)), self.original.getpixel((3, 1)))

    def test_grayscale_16_bit_midtones_and_transparent_color(self):
        image = Image.new("I;16", (4, 4))
        image.putdata([0, 32768, 0, 0, 32769, 65535, 0, 0] * 2)
        image.save(self.source, transparency=32768)
        exported = self.result(self.invoke("export", self.root / "out", (1, 3, 1, 3)))
        with Image.open(exported["png"]) as texture:
            self.assertEqual(texture.getpixel((1, 0)), (128, 128, 128, 0))
            self.assertEqual(texture.getpixel((0, 1)), (128, 128, 128, 255))
            self.assertEqual(texture.getpixel((1, 1)), (255, 255, 255, 255))

    def test_rgb16_color_key_collision_fails_before_writing(self):
        key = struct.pack(">3H", 0x8080, 0x4040, 0x2020)
        opaque = struct.pack(">3H", 0x8081, 0x4040, 0x2020)
        write_keyed_png(self.source, 16, 2, key, (key + opaque) * 2)
        for action in ("preview", "export"):
            with self.subTest(action=action):
                output = self.root / action
                result = self.invoke(action, output, (1, 1, 1, 1))
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("16-bit RGB", json.loads(result.stderr)["error"])
                self.assertFalse(output.exists())

    def test_sub_byte_grayscale_color_key_matches_original_sample(self):
        for depth, row, first, second in ((2, b"\x66", 85, 170), (4, b"\x12\x12", 17, 34)):
            with self.subTest(depth=depth):
                write_keyed_png(self.source, depth, 0, struct.pack(">H", 1), row)
                result = self.result(self.invoke("export", self.root / str(depth), (1, 3, 1, 3)))
                with Image.open(result["png"]) as texture:
                    self.assertEqual(texture.getpixel((0, 0)), (first, first, first, 0))
                    self.assertEqual(texture.getpixel((1, 0)), (second, second, second, 255))

    def test_rgb8_color_key_still_exports(self):
        image = Image.new("RGB", (4, 4), (128, 64, 32))
        image.putpixel((1, 0), (129, 64, 32))
        image.save(self.source, transparency=(128, 64, 32))
        result = self.result(self.invoke("export", self.root / "out", (1, 3, 1, 3)))
        with Image.open(result["png"]) as texture:
            self.assertEqual(texture.getpixel((0, 0)), (128, 64, 32, 0))
            self.assertEqual(texture.getpixel((1, 0)), (129, 64, 32, 255))

    def test_rejects_invalid_centers_before_writing(self):
        for bounds, options, marker in [
            ((2, 4, 1, 3), ["--center-size", "1", "2"], "至少 2"),
            ((2, 4, 1, 3), ["--center-size", "2", "0"], "至少 2"),
            ((2, 4, 1, 3), ["--center-size", "2", "3"], "原图切线"),
            ((2, 3, 1, 4), ["--horizontal", "left"], "原图切线"),
            ((2, 4, 1, 3), ["--horizontal", "right"], "有效切线"),
            ((2, 4, 1, 3), ["--vertical", "bottom"], "有效切线"),
        ]:
            for action in ("preview", "export"):
                with self.subTest(bounds=bounds, options=options, action=action):
                    directory = self.root / action
                    result = self.invoke(action, directory, bounds, *options)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(marker, json.loads(result.stderr)["error"])
                    self.assertFalse(directory.exists())

    def test_rejects_invalid_bounds_existing_directory_and_non_png(self):
        original_bytes = self.source.read_bytes()
        output = self.root / "bad"
        for bounds in [(0, 4, 1, 3), (2, 7, 1, 3), (4, 1, 1, 3)]:
            self.assertNotEqual(self.invoke("export", output, bounds).returncode, 0)
        self.assertFalse(output.exists())
        self.assertNotEqual(self.invoke("export", self.root).returncode, 0)
        self.assertEqual(self.source.read_bytes(), original_bytes)
        self.original.convert("RGB").save(self.source, format="JPEG")
        self.assertNotEqual(self.invoke("export", output).returncode, 0)
        self.assertFalse(output.exists())

    def test_concurrent_exports_never_overwrite_another_result(self):
        output = self.root / "same"
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.invoke("export", output), range(2)))
        self.assertEqual(sum(p.returncode == 0 for p in results), 1)
        self.assertEqual(sorted(p.name for p in output.iterdir()), ["蓝色 面板.9slice.json", self.source.name])


if __name__ == "__main__":
    unittest.main()

"""Preview or export one four-corner texture using NineSliceCropper's geometry."""

import argparse
import json
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw


GEOMETRY = Path(__file__).resolve().with_name("slice-geometry.mjs")


def read_png(path):
    with open(path, "rb") as stream, Image.open(stream, formats=("PNG",)) as source:
        if source.mode in ("L", "RGB") and "transparency" in source.info:
            data_position = stream.tell()
            stream.seek(24)  # PNG signature + IHDR length, type, width and height.
            depth = stream.read(1)[0]
            stream.seek(data_position)
            if depth in (2, 4):
                # Pillow expands low-bit gray samples to L8 but leaves tRNS at its original depth.
                source.info["transparency"] *= 255 // ((1 << depth) - 1)
            elif depth == 16 and source.mode == "RGB":
                # Pillow exposes RGB16 as RGB8. Low bytes may distinguish an opaque pixel from tRNS.
                raise ValueError("16-bit RGB PNG with tRNS transparency requires full-precision color-key "
                                 "decoding. Save the original as an RGBA PNG with an explicit alpha channel.")
        if source.mode == "I;16":
            # Direct RGBA conversion clips 16-bit gray values above 255 to white.
            # Resolve tRNS before dropping low bytes: two grays may map to one byte.
            samples = source.tobytes("raw", "I;16")
            image = Image.frombytes("L", source.size, samples[1::2]).convert("RGBA")
            transparent = source.info.get("transparency")
            if transparent is not None:
                alpha = bytes(0 if value == transparent else 255
                              for (value,) in struct.iter_unpack("<H", samples))
                image.putalpha(Image.frombytes("L", source.size, alpha))
            return image
        return source.convert("RGBA")


def slice_plan(image, bounds, horizontal, vertical, center_size):
    spec = {"size": {"width": image.width, "height": image.height}, "bounds": bounds,
            "horizontal": horizontal, "vertical": vertical, "centerSize": center_size}
    try:
        run = subprocess.run(
            ["node", str(GEOMETRY)], input=json.dumps(spec), capture_output=True,
            encoding="utf-8", check=False,
        )
    except FileNotFoundError as exc:
        raise ValueError("Install Node.js 22.18+ and make node available on PATH.") from exc
    if run.returncode:
        raise ValueError(run.stderr.strip() or "Project geometry failed.")
    return json.loads(run.stdout)


def mirror(image, horizontal, vertical):
    width, height = image.size
    if horizontal != "none":
        half = width // 2
        start = 0 if horizontal == "left" else width - half
        strip = image.crop((start, 0, start + half, height))
        image.paste(strip.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (width - half - start, 0))
    if vertical != "none":
        half = height // 2
        start = 0 if vertical == "top" else height - half
        strip = image.crop((0, start, width, start + half))
        image.paste(strip.transpose(Image.Transpose.FLIP_TOP_BOTTOM), (0, height - half - start))


def compose(image, plan):
    size = plan["outputSize"]
    texture = Image.new("RGBA", (size["width"], size["height"]))
    for region in plan["regions"].values():
        src, dst = region["source"], region["destination"]
        x, y = src["x"], src["y"]
        corner = image.crop((x, y, x + src["width"], y + src["height"]))
        texture.paste(corner, (dst["x"], dst["y"]))
    if "icc_profile" in image.info:
        texture.info["icc_profile"] = image.info["icc_profile"]
    return texture


def draw_guides(image, bounds):
    result = image.copy()
    draw = ImageDraw.Draw(result)
    for key in ("left", "right"):
        x = bounds[key]
        draw.line((x, 0, x, image.height - 1), fill=(0, 190, 255, 255))
    for key in ("top", "bottom"):
        y = bounds[key]
        draw.line((0, y, image.width - 1, y), fill=(255, 105, 45, 255))
    return result


def process(args):
    # Keep a final-component symlink recognizable as an existing destination.
    output = args.output_dir.absolute()
    if os.path.lexists(output):
        raise FileExistsError(f"Output already exists: {output}")
    original = args.input
    image = read_png(original)
    requested = dict(zip(("left", "right", "top", "bottom"), args.bounds))
    center_size = dict(zip(("width", "height"), args.center_size))
    plan = slice_plan(image, requested, args.horizontal, args.vertical, center_size)
    bounds = plan["effectiveBounds"]
    mirror(image, args.horizontal, args.vertical)
    texture = compose(image, plan)

    # Stage two complete files on the same volume. Concurrent competing runs
    # cannot rename another directory over a published nonempty result.
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".9slice-", dir=output.parent) as scratch:
        stage = Path(scratch)
        if args.action == "preview":
            names = {"guides": "guides.png", "candidate": "candidate.png"}
            draw_guides(image, bounds).save(stage / names["guides"])
            texture.save(stage / names["candidate"])
        else:
            names = {"png": original.stem + ".png", "config": original.stem + ".9slice.json"}
            texture.save(stage / names["png"], optimize=True)
            config = {
                "schemaVersion": 2,
                "centerSize": center_size,
                "source": {"file": original.name, "width": image.width, "height": image.height},
                "requestedBounds": requested,
                "effectiveBounds": bounds,
                "mirror": {"horizontal": args.horizontal, "vertical": args.vertical},
                "texture": {"file": names["png"], **plan["outputSize"]},
                "cocos": {"type": "SLICED", "insetLeft": bounds["left"],
                          "insetRight": image.width - bounds["right"], "insetTop": bounds["top"],
                          "insetBottom": image.height - bounds["bottom"]},
            }
            (stage / names["config"]).write_text(
                json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
        if os.path.lexists(output):
            raise FileExistsError(f"Output already exists: {output}")
        stage.rename(output)
    return {key: str(output / name) for key, name in names.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preview", "export"))
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True, help="New, unused output directory")
    parser.add_argument("--bounds", type=int, nargs=4, metavar=("L", "R", "T", "B"), required=True,
                        help="Cut-line coordinates in source pixels measured from the top left")
    parser.add_argument("--horizontal", choices=("none", "left", "right"), default="none",
                        help="Horizontal mirror source side")
    parser.add_argument("--vertical", choices=("none", "top", "bottom"), default="none",
                        help="Vertical mirror source side")
    parser.add_argument("--center-size", type=int, nargs=2, metavar=("WIDTH", "HEIGHT"), default=(2, 2),
                        help="Retained stretchable center size in source pixels, at least 2 on each axis")
    args = parser.parse_args()
    try:
        print(json.dumps(process(args)))
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

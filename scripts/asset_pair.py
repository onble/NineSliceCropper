"""Validate the resource pair before returning it to the caller."""
import json
from pathlib import Path
import sys

from PIL import Image
from nine_slice import read_png as decode_png


def read_png(path, metadata):
    image = decode_png(path)
    if image.size != (metadata["width"], metadata["height"]):
        raise ValueError(f"PNG size differs from sidecar: {path.name}")
    return image


def path_from(base, value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected a nonempty file path")
    return (base / value).resolve()


def load_texture(source, sidecar):
    data = json.loads(sidecar.read_text(encoding="utf-8-sig"))
    version = data["schemaVersion"]
    if type(version) is not int or version not in (1, 2):
        raise ValueError("Unsupported .9slice.json version")
    if data["source"]["file"] != source.name or data["cocos"]["type"] != "SLICED":
        raise ValueError("Source filename or sprite type differs from the batch")
    width, height = data["source"]["width"], data["source"]["height"]
    if any(type(v) is not int or v < 2 for v in (width, height)):
        raise ValueError("Invalid source dimensions")
    center_width, center_height = 0, 0  # Version 1 textures contain only the fixed borders.
    if version == 2:
        center_width = data["centerSize"]["width"]
        center_height = data["centerSize"]["height"]
        if any(type(v) is not int or v < 2 for v in (center_width, center_height)):
            raise ValueError("Invalid retained center size")
    for key in ("requestedBounds", "effectiveBounds"):
        bounds = data[key]
        l, r, t, b = (bounds[k] for k in ("left", "right", "top", "bottom"))
        if any(type(v) is not int for v in (l, r, t, b)) or not (0 < l <= r < width and 0 < t <= b < height):
            raise ValueError(f"Invalid {key}")
        if r - l < center_width or b - t < center_height:
            raise ValueError(f"Retained center does not fit {key}")
    mirror = data["mirror"]
    if mirror["horizontal"] not in ("none", "left", "right") or mirror["vertical"] not in ("none", "top", "bottom"):
        raise ValueError("Invalid mirror source side")
    insets = tuple(data["cocos"][key] for key in ("insetLeft", "insetRight", "insetTop", "insetBottom"))
    expected = (l, width - r, t, height - b)
    if any(type(v) is not int for v in insets) or insets != expected:
        raise ValueError("Cocos insets disagree with effective bounds")
    texture_name = source.stem + ".png"
    if (data["texture"]["file"] != texture_name or sidecar.name != source.stem + ".9slice.json"
            or any(type(data["texture"][key]) is not int for key in ("width", "height"))):
        raise ValueError("Texture metadata disagrees with output filename or geometry")
    texture_path = path_from(sidecar.parent, texture_name)
    if texture_path.parent != sidecar.parent or not texture_path.is_file():
        raise ValueError("Missing adjacent output texture")
    texture = read_png(texture_path, data["texture"])
    left, right, top, bottom = insets
    if (texture.width - left - right, texture.height - top - bottom) != (center_width, center_height):
        raise ValueError("PNG size and Cocos insets disagree with retained center size")
    return data, texture, insets


def validate_batch(items):
    errors = {}
    for item in items:
        try:
            load_texture(Path(item["source"]), Path(item["config"]))
        except (OSError, ValueError, KeyError, TypeError, Image.DecompressionBombError) as exc:
            errors[item["index"]] = str(exc)
    return errors


if __name__ == "__main__":
    print(json.dumps(validate_batch(json.load(sys.stdin))))

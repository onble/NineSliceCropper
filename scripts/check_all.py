"""Make contact sheets from exported Cocos SLICED textures and their sidecars."""
import argparse
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from asset_pair import load_texture, path_from, read_png


def axis_samples(source, first, last, target):
    # Creator 3.8.8 sliced.ts (target vertices) and sprite-frame.ts (sliced UVs).
    border_scale = min(1.0, target / (first + last)) if first + last else 1.0
    edges = [0, first * border_scale, target - last * border_scale, target]
    source_edges = [0, first, source - last, source]
    coords = np.interp(np.arange(target) + 0.5, edges, source_edges)
    # GPU texture filtering uses texel centers at half-integer coordinates.
    texels = np.clip(coords - 0.5, 0, source - 1)
    lo = texels.astype(np.intp)
    return lo, np.minimum(lo + 1, source - 1), (texels - lo).astype(np.float32)


def render_sliced(image, insets, target):
    """Sample an untrimmed standalone frame, CLAMP/LINEAR with straight alpha."""
    left, right, top, bottom = insets
    w, h = target
    x0, x1, wx = axis_samples(image.width, left, right, w)
    y0, y1, wy = axis_samples(image.height, top, bottom, h)
    wx = wx.reshape(1, -1, 1)
    source = np.asarray(image.convert("RGBA"))
    result = np.empty((h, w, 4), dtype=np.uint8)
    # Bound temporary interpolation arrays independently of the source height.
    rows_per_strip = max(1, 131072 // w)
    for row in range(0, h, rows_per_strip):
        rows = slice(row, min(h, row + rows_per_strip))
        lo = y0[rows, None]
        hi = y1[rows, None]
        weight = wy[rows, None, None]
        above = source[lo, x0] * (1 - wx) + source[lo, x1] * wx
        below = source[hi, x0] * (1 - wx) + source[hi, x1] * wx
        result[rows] = np.floor(above * (1 - weight) + below * weight + 0.5)
    return Image.fromarray(result)


def load_item(base, item):
    source_path = path_from(base, item["source"])
    config_path = path_from(base, item["config"])
    config, texture, insets = load_texture(source_path, config_path)
    source = read_png(source_path, config["source"])
    return source_path, source, texture, insets


CELL = (350, 180)
PER_PAGE = 4


def sheet_font(size):
    for name in ("msyh.ttc", "PingFang.ttc", "NotoSansCJK-Regular.ttc", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def tile(image):
    width, height = CELL
    scale = min(width / image.width, height / image.height, 3)
    dims = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
    preview = image.resize(dims, Image.Resampling.LANCZOS if scale < 1 else Image.Resampling.NEAREST)
    grid = Image.new("RGB", CELL, "#d8dce0")
    draw = ImageDraw.Draw(grid)
    for y in range(0, height, 12):
        for x in range(12 * ((y // 12) % 2), width, 24):
            draw.rectangle((x, y, x + 11, y + 11), fill="#c5cbd0")
    grid.paste(preview, ((width - dims[0]) // 2, (height - dims[1]) // 2), preview.getchannel("A"))
    return grid


def save_sheet(rows, destination):
    width, height = CELL
    margin = 16
    row_height = height + 64
    sheet = Image.new("RGB", (3 * width + 4 * margin, margin + row_height * len(rows)), "white")
    draw = ImageDraw.Draw(sheet)
    title, caption = sheet_font(17), sheet_font(15)
    for offset, (index, name, cells) in enumerate(rows):
        y = margin + offset * row_height
        draw.text((margin, y), f"#{index}   {name}", fill="#1c2940", font=title)
        for column, (label, cell) in enumerate(cells):
            x = margin + column * (width + margin)
            draw.text((x, y + 24), label, fill="#39516b", font=caption)
            sheet.paste(cell, (x, y + 48))
    sheet.save(destination)


def check_batch(manifest, output):
    entries = json.loads(manifest.read_text(encoding="utf-8-sig"))["items"]
    if not isinstance(entries, list):
        raise ValueError("manifest.items must be an array")
    output.mkdir(parents=True, exist_ok=False)
    result = {"pages": [], "items": []}
    rows = []
    seen = set()

    def flush():
        page = output / f"page-{len(result['pages']) + 1:03}.png"
        save_sheet(rows, page)
        result["pages"].append(str(page))
        rows.clear()

    for position, item in enumerate(entries, start=1):
        record = {"index": position, "source": "", "status": "error"}
        result["items"].append(record)
        try:
            if not isinstance(item, dict):
                raise ValueError("Expected an object with source and config")
            record["source"] = str(path_from(manifest.parent, item["source"]))
            index = item.get("index", position)
            if type(index) is not int or index < 1 or index in seen:
                raise ValueError("Expected a unique positive index")
            seen.add(index)
            record["index"] = index
            path, source, texture, insets = load_item(manifest.parent, item)
            stretched = render_sliced(texture, insets, (texture.width * 2, texture.height * 2))
            stretched_path = output / f"{index:04}-stretched.png"
            cells = [(f"{label}   {im.width} x {im.height}", tile(im))
                     for label, im in (("Original", source), ("Export", texture), ("Sliced 2x", stretched))]
            stretched.save(stretched_path)
            rows.append((index, path.name, cells))
            record.update(status="ready", stretched=str(stretched_path))
        except (OSError, ValueError, KeyError, TypeError, Image.DecompressionBombError) as exc:
            record["reason"] = str(exc)
        if len(rows) == PER_PAGE:
            flush()
    if rows:
        flush()
    return result


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path, help="A new directory for this review")
    args = parser.parse_args()
    try:
        result = check_batch(args.manifest.resolve(), args.output_dir.absolute())
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"{exc}\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()

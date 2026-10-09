#!/usr/bin/env python3
"""Build deterministic, print-like table materials; requires Pillow and Noto Serif CJK.

Run: python scripts/build_table_materials.py [--font /path/to/NotoSerifCJK-Regular.ttc]
Coordinates are in final pixels, rendered at 2x for clean small-size downsampling.
The TTC's first face is Japanese, matching the printed deck labels.
"""
from __future__ import annotations

import argparse
import math
from pathlib import Path
import random

from PIL import Image, ImageChops, ImageDraw, ImageFont

WEB = Path(__file__).resolve().parents[1]
OUTPUT = WEB / "public" / "materials"
SCALE = 2
CARD_SIZE = (1120, 1612)
THEMES = {
    "neutral": ("幻想郷闘乱記", "#24212b", "#2b2732", "#c6b58e"),
    "hakurei": ("博麗", "#361e26", "#3e252d", "#d6b99a"),
    "moriya": ("守矢", "#20332d", "#283b33", "#b9c2a0"),
    "kleinji": ("命蓮寺", "#243342", "#2c3b4b", "#b5c2c8"),
}


def points(vertices):
    return [(round(x * SCALE), round(y * SCALE)) for x, y in vertices]


def box(bounds):
    return tuple(round(v * SCALE) for v in bounds)


def line(draw, vertices, color, width=1):
    draw.line(points(vertices), fill=color, width=round(width * SCALE), joint="curve")


def centered_text(draw, center, text, size, color, font_path):
    font = ImageFont.truetype(str(font_path), round(size * SCALE), index=0)
    bounds = draw.textbbox((0, 0), text, font=font)
    x = center[0] * SCALE - (bounds[0] + bounds[2]) / 2
    y = center[1] * SCALE - (bounds[1] + bounds[3]) / 2
    draw.text((round(x), round(y)), text, fill=color, font=font)


def save(image, name, size):
    image = image.resize(size, Image.Resampling.LANCZOS)
    if image.mode == "RGBA":
        image.save(OUTPUT / name, "WEBP", lossless=True, method=6, exact=True)
    else:
        # Keep full-resolution lettering; lossless paper grain dominates file size.
        image.save(OUTPUT / name, "WEBP", quality=90, method=6)


def card_back(theme, font_path):
    label, deep, light, ink = THEMES[theme]
    w, h = CARD_SIZE
    image = Image.new("RGB", (w * SCALE, h * SCALE), deep)
    draw = ImageDraw.Draw(image)
    # Mirrored tiles keep the geometric composition centered in both axes.
    tile = 70
    for x in range(0, w // 2, tile):
        for y in range(0, h // 2, tile):
            color = light if (x // tile + y // tile) % 2 else deep
            for sx in (-1, 1):
                for sy in (-1, 1):
                    x1, x2 = sorted((w / 2 + sx * x, w / 2 + sx * min(x + tile, w / 2)))
                    y1, y2 = sorted((h / 2 + sy * y, h / 2 + sy * min(y + tile, h / 2)))
                    draw.rectangle(box((x1, y1, x2, y2)), fill=color)
    # Seeded, low-amplitude paper grain is baked, never generated in the browser.
    grain = Image.frombytes("L", image.size, random.Random(2119).randbytes(image.width * image.height))
    grain = grain.point(lambda value: 125 + value // 43).convert("RGB")
    image = ImageChops.add(image, grain, scale=1, offset=-128)
    draw = ImageDraw.Draw(image)
    for inset, width in ((23, 4), (37, 1), (61, 3), (76, 1)):
        draw.rounded_rectangle(box((inset, inset, w - inset, h - inset)), radius=round((35 if inset < 40 else 13) * SCALE), outline=ink, width=width * SCALE)
    # Fine registration ornaments, identically reflected at every corner.
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = w / 2 + sx * (w / 2 - 108), h / 2 + sy * (h / 2 - 108)
            line(draw, [(cx, cy - 15), (cx + 15, cy), (cx, cy + 15), (cx - 15, cy), (cx, cy - 15)], ink, 2)
            line(draw, [(cx + sx * 23, cy), (cx + sx * 105, cy)], ink, 1)
            line(draw, [(cx, cy + sy * 23), (cx, cy + sy * 105)], ink, 1)
    center = (w / 2, h / 2)
    # Two equilateral triangles on one circumcircle: a regular six-point star.
    for radius, width in ((352, 9), (334, 2)):
        for rotation in (-math.pi / 2, math.pi / 2):
            triangle = [(center[0] + radius * math.cos(rotation + i * math.tau / 3), center[1] + radius * math.sin(rotation + i * math.tau / 3)) for i in range(3)]
            line(draw, triangle + triangle[:1], ink, width)
    centered_text(draw, center, "闘", 193, ink, font_path)
    centered_text(draw, (w / 2, 255), label, 92, ink, font_path)
    centered_text(draw, (w / 2, h - 239), "T O U R A N K I", 39, ink, font_path)
    for cy in (352, h - 352):
        line(draw, [(w / 2 - 110, cy), (w / 2 - 20, cy)], ink, 2)
        line(draw, [(w / 2 + 20, cy), (w / 2 + 110, cy)], ink, 2)
        line(draw, [(w / 2, cy - 7), (w / 2 + 7, cy), (w / 2, cy + 7), (w / 2 - 7, cy), (w / 2, cy - 7)], ink, 2)
    save(image, f"card-back-{theme}.webp", CARD_SIZE)




def spell_sigil():
    size = 512
    image = Image.new("RGBA", (size * SCALE, size * SCALE))
    draw = ImageDraw.Draw(image)
    ink = (214, 186, 129, 205)
    for radius, width in ((231, 2), (218, 1), (144, 1)):
        draw.ellipse(box((256 - radius, 256 - radius, 256 + radius, 256 + radius)), outline=ink, width=width * SCALE)
    for rotation in (-math.pi / 2, math.pi / 2):
        triangle = [(256 + 204 * math.cos(rotation + i * math.tau / 3), 256 + 204 * math.sin(rotation + i * math.tau / 3)) for i in range(3)]
        line(draw, triangle + triangle[:1], ink, 3)
    for i in range(36):
        angle = i * math.tau / 36
        line(draw, [(256 + r * math.cos(angle), 256 + r * math.sin(angle)) for r in (220, 230 if i % 3 else 238)], ink, 2)
    save(image, "spell-sigil.webp", (size, size))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font", type=Path, default=Path("/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc"))
    args = parser.parse_args()
    if not args.font.is_file():
        parser.error("Noto Serif CJK font not found; supply --font with its installed path")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for theme in THEMES:
        card_back(theme, args.font)
    spell_sigil()
    files = sorted(OUTPUT.glob("*.webp"))
    print(f"Generated {len(files)} WebP materials ({sum(path.stat().st_size for path in files):,} bytes), font: {args.font}")


if __name__ == "__main__":
    main()

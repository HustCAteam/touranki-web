#!/usr/bin/env python3
"""Export lossless WebP app icons and the PNG required by Apple Home Screen icons.

Requires Pillow. Original project artwork remains in assets/icons, outside the
published site. Run from any directory: python3 scripts/build_app_icons.py
"""
from pathlib import Path

from PIL import Image

WEB = Path(__file__).resolve().parents[1]
SOURCE = WEB / "assets" / "icons"
OUTPUT = WEB / "public" / "icons"


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        with Image.open(SOURCE / f"icon-{size}.png") as original:
            image = original.convert("RGBA")
            target = OUTPUT / f"icon-{size}.webp"
            image.save(target, "WEBP", lossless=True, method=6, exact=True)
            print(f"{target.name}: {target.stat().st_size:,} bytes")
            if size == 192:
                target = OUTPUT / "apple-touch-icon.png"
                image.save(target, "PNG", optimize=True)
                print(f"{target.name}: {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()

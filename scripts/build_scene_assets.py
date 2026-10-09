#!/usr/bin/env python3
"""Export the selected scene illustrations and undarkened table backdrop.

Requires Pillow. Run from any directory with this script's absolute or relative
path. Images retain their complete composition and aspect ratio, without
upscaling; display crops and backdrop darkening belong to the web layout.
"""
from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

WEB = Path(__file__).resolve().parents[1]
SOURCE = WEB / "assets" / "sources" / "images"
OUTPUT = WEB / "public"
MAX_DIMENSION = 2048
QUALITY = 84
ASSETS = {
    "cards/scene_human_village.webp": "人类村落/__kamishirasawa_keine_touhou_drawn_by_namiki_remiter00__sample-b2fa94ba383862b2cd7b903166a6d837.jpg",
    "cards/scene_hakurei.webp": "博丽神社/__hakurei_reimu_kirisame_marisa_remilia_scarlet_komeiji_koishi_ibuki_suika_and_5_more_touhou_drawn_by_nengo__sample-4744c779ace3e1cf8671c7f2326bd2d7.jpg",
    "cards/scene_kleinji.webp": "命莲寺/__hijiri_byakuren_touhou_and_1_more_drawn_by_shiba_0__3d82f401d782397d2113514a4789ac79.png",
    "cards/scene_moriya.webp": "守矢神社/__kochiya_sanae_touhou_and_1_more_drawn_by_fuzichoco__f37832d006d7c5020b89b19061235cc3.png",
    "cards/scene_eientei.webp": "永远亭/__houraisan_kaguya_touhou_drawn_by_shimoda_masaya__sample-65d71d5c36afa0d131d7821b7fa40cdb.jpg",
    "cards/scene_magic_forest.webp": "魔法之森/__kirisame_marisa_and_alice_margatroid_touhou_drawn_by_an2a__sample-8aac1c7eb7e3f8d5029ad1ad0d6efec1.jpg",
    "materials/table-background.webp": "背景/命莲寺（深秘录）昼.png",
}


def to_srgb(image: Image.Image) -> Image.Image:
    mode = "RGBA" if image.getbands()[-1] == "A" or "transparency" in image.info else "RGB"
    profile = image.info.get("icc_profile")
    if not profile:
        # Untagged source images are interpreted as sRGB by web browsers.
        return image.convert(mode)
    if image.mode == "P":
        image = image.convert(mode)
    return ImageCms.profileToProfile(
        image,
        ImageCms.ImageCmsProfile(BytesIO(profile)),
        ImageCms.createProfile("sRGB"),
        outputMode=mode,
    )


def main() -> None:
    total = 0
    for destination, source in ASSETS.items():
        with Image.open(SOURCE / source) as original:
            image = to_srgb(ImageOps.exif_transpose(original))
            image.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)
            target = OUTPUT / destination
            target.parent.mkdir(parents=True, exist_ok=True)
            # Pixels are already sRGB; omit source profiles and EXIF orientation.
            image.save(target, "WEBP", quality=QUALITY, method=6, exact=True)
            size = target.stat().st_size
            total += size
            print(f"{destination}: {image.width}x{image.height}, {size:,} bytes")
    print(f"Generated {len(ASSETS)} WebP assets ({total:,} bytes)")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Publish Crimson artwork and role portraits from archived originals (Pillow)."""
from __future__ import annotations

import json
from pathlib import Path
from shutil import copyfile

from PIL import Image, ImageDraw, ImageFilter, ImageOps

WEB = Path(__file__).resolve().parents[1]
ART = WEB / 'assets' / 'crimson'
SCANS = WEB / 'assets' / 'sources' / '卡面和卡背' / '卡面和卡背' / '卡背黑色纯色，一共40张'
PUBLIC = WEB / 'public'
MATERIALS = PUBLIC / 'materials'
PORTRAITS = PUBLIC / 'portraits'
# Contact sheet order, independent of each game's shuffled board.
PLACES = ('hakurei', 'eientei', 'kleinji', 'moriya', 'human_village', 'magic_forest')


def identity_and_guidance() -> None:
    with Image.open(ART / 'kitsune.webp') as source:
        # Extend just the night sky and cords. The mask keeps its proportions
        # in both the narrow seat and the wider inspection portrait.
        mask = source.convert('RGB').resize((384, 384), Image.Resampling.LANCZOS)
        portrait = Image.new('RGB', (576, 384))
        portrait.paste(mask, (96, 0))
        portrait.paste(ImageOps.mirror(mask.crop((0, 0, 96, 384))))
        portrait.paste(ImageOps.mirror(mask.crop((288, 0, 384, 384))), (480, 0))
        portrait.save(MATERIALS / 'kitsune.webp', quality=93, method=6)
    with Image.open(ART / 'sumi.webp') as source:
        alpha = ImageOps.invert(source.convert('L')).point(lambda n: 0 if n < 12 else n)
        alpha = alpha.crop(alpha.getbbox())
        alpha.thumbnail((960, 240), Image.Resampling.LANCZOS)
        stroke = Image.new('RGBA', alpha.size, 'white')
        stroke.putalpha(alpha)
        stroke.save(MATERIALS / 'sumi.webp', lossless=True, method=6)
    with Image.open(ART / 'baika.webp') as source:
        source.thumbnail((1200, 800), Image.Resampling.LANCZOS)
        source.save(MATERIALS / 'baika.webp', quality=89, method=6)
    with Image.open(ART / 'tsukikage.webp') as source:
        source.convert('RGB').save(MATERIALS / 'tsukikage.webp', quality=86, method=6)


def scenes() -> None:
    identity_and_guidance()
    for name in ('wide.webp', 'portrait.webp', 'yin.svg', 'sakura.svg', 'crest.webp'):
        target = 'crimson-lake.webp' if name == 'wide.webp' else name
        copyfile(ART / name, MATERIALS / target)
    with Image.open(ART / 'six-scenes.png') as atlas:
        if atlas.size != (1536, 1024):
            raise ValueError('Expected a 3×2 sheet of 512px panels')
        for index, place in enumerate(PLACES):
            y, x = divmod(index, 3)
            left, top = x * 512, y * 512
            scene = atlas.crop((left + 2, top + 2, left + 510, top + 510))
            scene.save(PUBLIC / 'cards' / f'scene_{place}.webp', quality=92, method=6)
            # The approved miniature includes its own gold rim and transparent surround.
            copyfile(ART / f'icon-{place}.webp', MATERIALS / f'icon_{place}.webp')


def cutout(art: Image.Image, outline: str, holes: list[str]) -> Image.Image:
    # Hand-traced at half the resolution of the scan's 580×590 illustration.
    mask = Image.new('L', art.size)
    draw = ImageDraw.Draw(mask)
    for path in [outline, *holes]:
        points = [tuple(int(n) * 2 for n in pair.split(',')) for pair in path.split()]
        draw.polygon(points, fill=255 if path == outline else 0)
    art.putalpha(mask.filter(ImageFilter.GaussianBlur(1.1)))
    return art.crop(art.getbbox())


def portraits() -> None:
    roles = json.loads((ART / 'portraits.json').read_text(encoding='utf-8'))
    for role, spec in roles.items():
        with Image.open(SCANS / spec['source']) as scan:
            art = scan.crop((80, 80, 660, 670)).convert('RGB')
        # Preserve the original calibration of the slanted face crop.
        x, y, w = spec['face']
        h = round(w * 342 / 384)
        avatar = art.crop((2*x - w, 2*y - h, 2*x + w, 2*y + h))
        avatar.save(PORTRAITS / f'{role}.webp', quality=92, method=6)
        bust = PORTRAITS / f'{role}-bust.webp'
        if 'outline' in spec:
            cutout(art, spec['outline'], spec.get('holes', [])).save(bust, quality=90, method=6)
        else:
            # Reimu was already hand-cut in the approved composition.
            copyfile(ART / bust.name, bust)


if __name__ == '__main__':
    for folder in (MATERIALS, PUBLIC / 'cards', PORTRAITS):
        folder.mkdir(exist_ok=True)
    scenes()
    portraits()

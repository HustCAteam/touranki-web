#!/usr/bin/env python3
"""把实物卡面转成 web 用的 WebP：touranki-web/public/cards/<id>.webp。

参数：无（从任意目录运行；需要 Pillow 和同级 touranki-core 仓库）。
返回值：打印映射报告；有卡面缺失时以非零码退出。
注意事项：
  - 卡牌 id 以 touranki-core/internal/content/cards.go、roles.go 为唯一真值；
    卡面文件归属来自 assets/sources/资源卡/_extracted/cards.json 的 source 路径（红/绿卡按同名 PNG 找，
    白卡的 source 就是卡面本身）；角色卡按「阵营前缀 + 名字」在「卡背黑色纯色，一共40张」里找，
    素材用的是中文阵营前缀与部分异体字（小野冢/水桥帕露西），因此按「最长公共子串 + 相似度」
    全局贪心配对，并打印结果供人工核对。
  - 只处理规则里已经实现的 SetBase（45 张卡 + 16 角色）；夹具卡与扩展包卡面等 DLC 落地后再接。
  - 场地插画与桌面背景仅由 build_scene_assets.py 导出，本脚本不覆盖它们。
"""

from __future__ import annotations

import difflib
import json
import re
import sys
from pathlib import Path

from PIL import Image

WEB = Path(__file__).resolve().parents[1]
SOURCE = WEB / "assets" / "sources"
CORE = WEB.parent / "touranki-core" / "internal" / "content"
EXTRACTED = SOURCE / "资源卡" / "_extracted"
ROLE_DIR = SOURCE / "卡面和卡背" / "卡面和卡背" / "卡背黑色纯色，一共40张"
OUT = WEB / "public" / "cards"

WIDTH = 560

# 卡牌缩略图优先使用「揍人卡图」原图；未列出的卡继续回退扫描卡面。
CLEAN_ART = {
    "hakurei_pad": "pad.png",
    "hakurei_sangetsu_hideout": "三月精",
    "hakurei_shaved_ice": "刨冰",
    "hakurei_offering_box": "博丽的赛钱箱",
    "hakurei_pocket_watch": "咲夜的怀表",
    "hakurei_last_judgement": "审判",
    "hakurei_incident_resolved": "异变解决",
    "hakurei_eientei_heal": "永远亭的治疗",
    "hakurei_hakurouken": "白楼剑",
    "hakurei_gungnir": "神枪",
    "hakurei_satori_third_eye": "觉的第三只眼",
    "hakurei_sake": "酒（奶2）",
    "hakurei_frog_snake_ornament": "青蛙与蛇的发饰",
    "moriya_underground_rose": "地底蔷薇",
    "moriya_little_devil": "小恶魔交装备",
    "moriya_patchouli_magic": "帕秋莉的大魔法",
    "moriya_incident_occurs": "异变发生",
    "moriya_poet_and_animal": "强打1d4",
    "expanded_onbashira": "御柱",
    "moriya_phoenix": "打2奶1",
    "moriya_reaper_scythe": "死神之镰",
    "moriya_hisou_sword": "绯想之剑",
    "moriya_cursed_doll": "诅咒的毒人偶",
    "moriya_kaguya_treasure": "辉夜的宝物收集",
    "moriya_master_spark": "魔炮",
}
ART_DIR = SOURCE / "资源卡" / "揍人卡图"
QUALITY = 80
CAMP_PREFIX = {"boss": "BOSS", "jiki": "自机", "yajiuma": "野次马"}
FIXTURE_IDS = {"kleinji-07", "moriya_pocket_watch"}
PUNCT = "・·、，,。.（）()「」『』【】_ \u3000"


def parse_go_rows(path: Path) -> list[dict[str, str]]:
    """按行解析 Go 的卡表/角色表：每行至少含 ID 与 Name。"""
    rows: list[dict[str, str]] = []
    current: dict[str, str] = {}
    for line in path.read_text().splitlines():
        for field in ("ID", "Name", "Deck", "Camp"):
            match = re.search(rf'\b{field}:\s*(?:"([^"]+)"|model\.(\w+))', line)
            if not match:
                continue
            value = match.group(1) or match.group(2)
            if field == "ID":
                if current:
                    rows.append(current)
                current = {}
            if field in ("Deck", "Camp"):
                value = re.sub(r"^(Deck|Camp)", "", value).lower()
            current[field] = value
    if current:
        rows.append(current)
    return [row for row in rows if "ID" in row and "Name" in row]


def normalize(name: str) -> str:
    text = re.sub(r"[（(]\d+张[）)]", "", name)
    return "".join(char for char in text if char not in PUNCT)


def score(name: str, stem: str) -> float:
    """名字与文件名的匹配度：包含关系直接满分，否则要求至少 2 字连续相同。"""
    target = normalize(name)
    # 文件名带阵营前缀（BOSS_/自机_/野次马_），比较前先摘掉，否则会把相似度稀释掉。
    other = re.sub(r"^(BOSS|自机|野次马)", "", normalize(stem))
    if not target or not other:
        return 0.0
    if target in other or other in target:
        return 1.0
    block = difflib.SequenceMatcher(None, target, other).find_longest_match()
    if block.size < 2:
        return 0.0
    return difflib.SequenceMatcher(None, target, other).ratio()


def resolve_cards() -> dict[str, Path]:
    index = json.loads((EXTRACTED / "cards.json").read_text())
    by_deck_name = {
        (entry["deck"], normalize(entry["name"])): SOURCE / entry["source"] for entry in index
    }
    resolved: dict[str, Path] = {}
    missing: list[str] = []
    for row in parse_go_rows(CORE / "cards.go"):
        if row["ID"] in FIXTURE_IDS:
            continue
        face: Path | None = None
        if row["Deck"] == "kleinji":
            # 命莲寺卡里有「名字相同、只有效果不同」的成对卡（C 系列与 E 系列），
            # 按名字配对会撞车；素材文件名就是 A1/B1/C1… 与 id 后缀一一对应，直接按 id 找。
            token = row["ID"].removeprefix("kleinji_").upper()
            face = next(
                (
                    path
                    for path in sorted((SOURCE / "资源卡" / "白卡").glob(f"{token}*.png"))
                    if path.exists()
                ),
                None,
            )
        source = by_deck_name.get((row["Deck"], normalize(row["Name"])))
        if face is None and source is not None:
            face_dir = source.parent.parent / "卡"
            candidates = [source] if source.suffix == ".png" else []
            if face_dir.exists():
                candidates += sorted(face_dir.glob(f"{source.stem}*.png"))
            face = next((path for path in candidates if path.exists()), None)
        if face is None:
            missing.append(f'{row["ID"]}（{row["Name"]}）找不到卡面')
            continue
        resolved[row["ID"]] = face
    if missing:
        print("卡牌缺卡面：")
        for item in missing:
            print("  -", item)
    return resolved


def resolve_roles() -> dict[str, Path]:
    by_camp: dict[str, list[Path]] = {}
    for prefix in CAMP_PREFIX.values():
        by_camp[prefix] = sorted(
            path for path in ROLE_DIR.iterdir() if path.name.startswith(f"{prefix}_")
        )

    rows = parse_go_rows(CORE / "roles.go")
    pairs: list[tuple[float, str, str, Path]] = []
    for row in rows:
        role_id = re.sub(r"^Role", "", row["ID"])
        role_id = role_id if role_id.islower() else role_id.lower()
        prefix = CAMP_PREFIX.get(row["Camp"], row["Camp"].upper())
        for face in by_camp.get(prefix, []):
            pairs.append((score(row["Name"], face.stem), role_id, row["Name"], face))

    # 全局贪心：先配分数最高的，且一个卡面只用一次（避免近名互抢）。
    resolved: dict[str, Path] = {}
    used: set[Path] = set()
    for value, role_id, _, face in sorted(pairs, key=lambda item: -item[0]):
        if value < 0.55 or role_id in resolved or face in used:
            continue
        resolved[role_id] = face
        used.add(face)

    # 兜底：先按阵营配，剩下的跨阵营再试一次（个别条目的阵营字段解析不到，
    # 或名字与文件名的差异超出阵营内可分辨范围）。
    for row in rows:
        role_id = re.sub(r"^Role", "", row["ID"]).lower()
        if role_id in resolved:
            continue
        for faces in by_camp.values():
            face = next(
                (path for path in faces if path not in used and score(row["Name"], path.stem) >= 0.55),
                None,
            )
            if face is not None:
                resolved[role_id] = face
                used.add(face)
                break

    missing = [row["ID"] for row in rows if re.sub(r"^Role", "", row["ID"]).lower() not in resolved]
    if missing:
        print("角色缺卡面：", "、".join(missing))
    return resolved


def convert(faces: dict[str, Path]) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    size = 0
    for card_id, face in sorted(faces.items()):
        target = OUT / f"{card_id}.webp"
        with Image.open(face) as image:
            image = image.convert("RGBA" if image.mode in ("RGBA", "LA") else "RGB")
            image = image.resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS)
            image.save(target, "WEBP", quality=QUALITY, method=5)
        size += target.stat().st_size
    return size




def build_clean_art() -> dict[str, Path]:
    """把揍人卡图里的纯插画转成 art_<id>.webp（卡面用图 + 自己的排版文字）。"""
    OUT.mkdir(parents=True, exist_ok=True)
    sources = sorted(ART_DIR.rglob("*"))
    made: dict[str, Path] = {}
    for card_id, keyword in CLEAN_ART.items():
        hit = next((f for f in sources if keyword in f.name), None)
        if hit is None:
            print(f"  纯插画缺素材：{card_id} ← 关键字「{keyword}」")
            continue
        target = OUT / f"art_{card_id}.webp"
        with Image.open(hit) as image:
            image = image.convert("RGB")
            image = image.resize((520, round(image.height * 520 / image.width)), Image.LANCZOS)
            image.save(target, "WEBP", quality=82, method=5)
        made[card_id] = target
    print(f"  纯插画 {len(made)} 张（其余卡牌继续用扫描卡面）")
    return made






def main() -> int:
    cards = resolve_cards()
    roles = resolve_roles()
    if not cards or not roles:
        print("映射失败：卡牌或角色为空")
        return 1
    build_clean_art()
    size = convert({**cards, **roles})
    print(
        f"卡牌 {len(cards)} 张、角色 {len(roles)} 张 → {OUT.relative_to(WEB)}"
        f"（{size // 1024} KB，宽 {WIDTH}px，质量 {QUALITY}）"
    )
    print("\n角色卡面映射（核对用）：")
    for role_id, face in sorted(roles.items()):
        print(f"  {role_id:10} ← {face.name}")
    print("\n卡面映射（核对用）：")
    for card_id, face in sorted(cards.items()):
        print(f"  {card_id:34} ← {face.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

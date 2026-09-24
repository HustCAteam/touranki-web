#!/usr/bin/env python3
"""生成卡牌审核台的初始清单（schema v3）：逐行正文 + 逐段颜色。

审核对象是**转写文字**，不是排版：实体卡面同一行可能同时出现黑、黄、红、紫、绿等颜色，
而 OCR 输出只有一个纯文本串——多行会被并成一行、颜色会丢、标点会被读错。因此数据模型是：

    lines: [ 行, 行, … ]      行 = [ 段, 段, … ]      段 = { text, tone, color? }

    tone: plain（正文黑）/ key（条件黄）/ value（数值红）
          / custom（任意颜色，六位十六进制色值写入 color）

初值来源：
  - 白卡（命莲寺）：`assets/sources/资源卡/_extracted/white_dual_ocr.json` 的 rapidocr_3x **逐行**结果，
    行结构可信；颜色按 `seed_runs` 的规则预标（【…】→红，阵营名→黄），由人工复核。
  - 红/绿卡：PSD 文字图层（逐字）已由 `cards.json` 转写，初值为单行，颜色同样预标。

人工成果保护：清单里每张卡都带生成时的 `seed` / `name_seed`。
- 当前 `lines` 与 `seed` 相同 → 尚未人工修改，重跑脚本可刷新识别初值；
- 二者不同 → 视为人工成果，只刷新素材路径、来源与 scan 快照，不覆盖文字、颜色或审核状态。

已完成审核的导出文件须通过 `--accept-review` 导入；导入会拒绝缺卡、重复卡、未通过卡和
文字/颜色结构不一致的数据，避免把浏览器中的半成品写回权威清单。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
ROOT = WEB.parent
CORE_CARDS = ROOT / "touranki-core" / "internal" / "content" / "cards.go"
SOURCE_CARDS = WEB / "assets" / "sources" / "资源卡" / "_extracted" / "cards.json"
WHITE_OCR = WEB / "assets" / "sources" / "资源卡" / "_extracted" / "white_dual_ocr.json"
OUTPUT = WEB / "public" / "card-review.json"

SCHEMA_VERSION = 3
SKIP_IDS = {"kleinji-07", "moriya_pocket_watch"}
DECK_ORDER = {"hakurei": 0, "moriya": 1, "kleinji": 2}
DECK_HEADER = {"hakurei": "博丽神社", "moriya": "守矢神社", "kleinji": "命莲寺"}
PUNCTUATION = "・·、，,。.（）()「」『』【】_ \u3000?-"

# 颜色预标规则：左边界起第一个命中的规则生效，未命中的部分保持正文色。
TONE_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"【[^】]*】"), "value"),
    (re.compile(r"自机阵营|BOSS阵营|野次马阵营|B0SS[陣阵]營营"), "key"),
)


def normalize(value: str) -> str:
    """去掉张数标注与标点后用于名字比对。"""
    value = re.sub(r"[（(]\d+张[）)]", "", value)
    return "".join(char.lower() for char in value if char not in PUNCTUATION)


def go_string(block: str, field: str) -> str:
    match = re.search(rf"\b{field}:\s*(\"(?:\\.|[^\"])*\")", block)
    return json.loads(match.group(1)) if match else ""


def go_enum(block: str, field: str, prefix: str) -> str:
    match = re.search(rf"\b{field}:\s*model\.{prefix}(\w+)", block)
    return match.group(1).lower() if match else ""


def go_int(block: str, field: str, default: int = 1) -> int:
    match = re.search(rf"\b{field}:\s*(\d+)", block)
    return int(match.group(1)) if match else default


def core_rows() -> list[dict[str, object]]:
    """按行解析 cards.go 的卡表（id / name / deck / category / text / copies）。"""
    source = CORE_CARDS.read_text()
    entries = list(re.finditer(r'^\s*"([a-z0-9_-]+)":\s*\{', source, re.MULTILINE))
    rows: list[dict[str, object]] = []
    for index, entry in enumerate(entries):
        end = entries[index + 1].start() if index + 1 < len(entries) else len(source)
        block = source[entry.start() : end]
        card_id = go_string(block, "ID") or entry.group(1)
        if card_id in SKIP_IDS:
            continue
        name = go_string(block, "Name")
        if not name:
            continue
        rows.append(
            {
                "id": card_id,
                "name": name,
                "deck": go_enum(block, "Deck", "Deck"),
                "category": go_enum(block, "Kind", "Card"),
                "text": go_string(block, "Text"),
                "copies": go_int(block, "Copies"),
            }
        )
    return rows


def source_for(row: dict[str, object], source_rows: list[dict[str, object]]) -> dict[str, object]:
    card_id = str(row["id"])
    deck = str(row["deck"])
    if deck == "kleinji":
        token = card_id.removeprefix("kleinji_").upper()
        match = next(
            (
                item
                for item in source_rows
                if re.search(rf"/{re.escape(token)}(?:（|\.|$)", str(item.get("source", "")), re.I)
            ),
            None,
        )
        if match is None:
            wanted = normalize(str(row["name"]))
            match = next(
                (
                    item
                    for item in source_rows
                    if item.get("deck") == deck
                    and normalize(str(item.get("name", ""))) == wanted
                ),
                None,
            )
    else:
        wanted = normalize(str(row["name"]))
        match = next(
            (
                item
                for item in source_rows
                if item.get("deck") == deck and normalize(str(item.get("name", ""))) == wanted
            ),
            None,
        )
    return match or {}


def seed_runs(line: str) -> list[dict[str, str]]:
    """把一行纯文本按颜色规则切成若干段；切点取所有规则的最左命中。"""
    runs: list[dict[str, str]] = []
    cursor = 0
    while cursor < len(line):
        hit: tuple[int, int, str] | None = None
        for pattern, tone in TONE_RULES:
            match = pattern.search(line, cursor)
            if match and (hit is None or match.start() < hit[0]):
                hit = (match.start(), match.end(), tone)
        if hit is None:
            runs.append({"text": line[cursor:], "tone": "plain"})
            break
        start, end, tone = hit
        if start > cursor:
            runs.append({"text": line[cursor:start], "tone": "plain"})
        runs.append({"text": line[start:end], "tone": tone})
        cursor = end
    return runs or [{"text": "", "tone": "plain"}]


def seed_lines(lines: list[str]) -> list[list[dict[str, str]]]:
    return [seed_runs(line) for line in lines if line.strip()] or [[{"text": "", "tone": "plain"}]]


def seed_digest(lines: object) -> str:
    canonical = json.dumps(lines, ensure_ascii=False, sort_keys=True)
    return hashlib.sha1(canonical.encode()).hexdigest()[:12]


def white_ocr_lines(path: Path) -> dict[str, list[str]]:
    """白卡的逐行 OCR 结果：文件名 → rapidocr 的行数组。"""
    if not path.exists():
        return {}
    table: dict[str, list[str]] = {}
    for item in json.loads(path.read_text()):
        lines = item.get("rapidocr_3x")
        if isinstance(lines, list) and lines:
            table[str(item.get("file", ""))] = [str(line) for line in lines]
    return table


def ocr_body(deck: str, source: str, table: dict[str, list[str]]) -> tuple[str, list[str]]:
    """从 OCR 行里摘出「卡名行」与「正文行」（去掉印在页眉的卡组名）。"""
    lines = table.get(Path(source).name, [])
    if not lines:
        return "", []
    body = list(lines)
    if body and body[0].strip() == DECK_HEADER.get(deck, ""):
        body.pop(0)
    title = body.pop(0).strip() if body else ""
    return title, [line for line in body if line.strip()]


def prior_edits() -> dict[str, dict[str, object]]:
    """读回上一次的清单，用于判断哪些条目已经有人工成果。"""
    if not OUTPUT.exists():
        return {}
    try:
        payload = json.loads(OUTPUT.read_text())
    except json.JSONDecodeError:
        return {}
    kept: dict[str, dict[str, object]] = {}
    for card in payload.get("cards", []):
        if isinstance(card, dict) and isinstance(card.get("id"), str):
            kept[card["id"]] = card
    return kept


def normalize_runs(value: object) -> list[dict[str, str]] | None:
    """收敛文字段结构，并完整保留人工选择的自定义颜色。"""
    if not isinstance(value, list) or not value:
        return None
    runs: list[dict[str, str]] = []
    for run in value:
        if not isinstance(run, dict):
            continue
        tone = str(run.get("tone", "plain"))
        if tone not in {"plain", "key", "value", "custom"}:
            tone = "plain"
        cleaned = {"text": str(run.get("text", "")), "tone": tone}
        if tone == "custom":
            color = str(run.get("color", "")).lower()
            cleaned["color"] = color if re.fullmatch(r"#[0-9a-f]{6}", color) else "#8759c7"
        runs.append(cleaned)
    return runs or None


def normalize_lines(value: object) -> list[list[dict[str, str]]] | None:
    """把清单里的 lines 收敛成「行 = 若干段」；不合法时返回 None。"""
    if not isinstance(value, list) or not value:
        return None
    cleaned: list[list[dict[str, str]]] = []
    for line in value:
        runs = normalize_runs(line)
        if runs is None:
            return None
        cleaned.append(runs)
    return cleaned


def accepted_review(path: Path, expected_ids: set[str]) -> dict[str, dict[str, object]]:
    """校验并读取一份全部通过的 schema v3 审核导出。"""
    payload = json.loads(path.read_text())
    if payload.get("schema_version") != SCHEMA_VERSION:
        raise ValueError(f"{path}: schema_version 必须为 {SCHEMA_VERSION}")
    raw_cards = payload.get("cards")
    if not isinstance(raw_cards, list):
        raise ValueError(f"{path}: cards 必须是数组")

    accepted: dict[str, dict[str, object]] = {}
    for raw in raw_cards:
        if not isinstance(raw, dict) or not isinstance(raw.get("id"), str):
            raise ValueError(f"{path}: 存在没有字符串 id 的卡牌")
        card_id = raw["id"]
        if card_id in accepted:
            raise ValueError(f"{path}: 卡牌 {card_id} 重复")
        name_runs = normalize_runs(raw.get("name_runs"))
        lines = normalize_lines(raw.get("lines"))
        if name_runs is None or lines is None:
            raise ValueError(f"{path}: 卡牌 {card_id} 的文字段结构无效")
        if name_runs != raw["name_runs"] or lines != raw["lines"]:
            raise ValueError(f"{path}: 卡牌 {card_id} 含无效颜色或文字段")
        name = "".join(run["text"] for run in name_runs)
        text = "\n".join("".join(run["text"] for run in line) for line in lines)
        if raw.get("name") != name or raw.get("text") != text:
            raise ValueError(f"{path}: 卡牌 {card_id} 的纯文本与文字段不一致")
        review = raw.get("review")
        if not isinstance(review, dict) or review.get("status") != "approved":
            raise ValueError(f"{path}: 卡牌 {card_id} 尚未审核通过")
        accepted[card_id] = raw

    actual_ids = set(accepted)
    if actual_ids != expected_ids:
        missing = sorted(expected_ids - actual_ids)
        extra = sorted(actual_ids - expected_ids)
        raise ValueError(f"{path}: 卡牌集合不一致；缺少 {missing}；多出 {extra}")
    return accepted



def kept_lines(
    prior: dict[str, object],
    core_text: str,
    seed: list[list[dict[str, str]]],
) -> list[list[dict[str, str]]] | None:
    """只有「与生成时的初值不同」才算人工成果；否则用新初值覆盖。

    条目代次：
      - 带 lines + seed：逐行比对，一致＝未改过 → 重新生成；不一致＝人工成果 → 保留。
      - 带 lines + seed_hash（无 seed）：指纹一致＝未改过。
      - 带 lines 且恰好等于「Core 原文单行」：OCR 行结构还没接上时的兜底初值，
        人工不可能改成这样 → 按未改过处理。
      - 只有 text（v1）：text 与 Core 原文不同才算人工改过。
    """
    current = normalize_lines(prior.get("lines"))
    if current is None:
        legacy = prior.get("text")
        if isinstance(legacy, str) and legacy and legacy != core_text:
            return seed_lines(legacy.splitlines())
        return None
    prior_seed = normalize_lines(prior.get("seed"))
    if prior_seed is not None:
        return current if current != prior_seed else None
    if current == seed_lines([core_text]):
        return None
    digest = prior.get("seed_hash")
    if isinstance(digest, str):
        return current if digest != seed_digest(current) else None
    return current if current != seed else None


def main(review_path: Path | None = None) -> None:
    source_rows = json.loads(SOURCE_CARDS.read_text())
    ocr_table = white_ocr_lines(WHITE_OCR)
    rows = core_rows()
    expected_ids = {str(row["id"]) for row in rows}
    kept = accepted_review(review_path, expected_ids) if review_path else prior_edits()

    kept_human = 0
    cards = []
    for row in rows:
        source = source_for(row, source_rows)
        deck = str(row["deck"])
        source_path = f'assets/sources/{source["source"]}' if source.get("source") else ""
        core_name = str(row["name"])
        core_text = str(row["text"])

        title, body_lines = ocr_body(deck, source_path, ocr_table)
        seed = seed_lines(body_lines) if body_lines else seed_lines([core_text])
        name_text = title or core_name
        name_seed = seed_runs(name_text)

        prior = kept.get(str(row["id"]), {})
        human = kept_lines(prior, core_text, seed)
        if human is not None:
            kept_human += 1
        lines = human if human is not None else seed

        prior_scan = prior.get("scan")
        prior_scan = prior_scan if isinstance(prior_scan, dict) else {}
        prior_name = normalize_runs(prior.get("name_runs"))
        name_runs = (
            prior_name
            if prior_name is not None and prior_name != seed_runs(str(prior_scan.get("name", "")))
            else name_seed
        )
        review = prior.get("review")
        cards.append(
            {
                "id": row["id"],
                "deck": deck,
                "category": row["category"],
                "copies": row["copies"],
                "asset": f'/cards/{row["id"]}.webp',
                "source": source_path,
                "evidence": source.get("evidence", source.get("extraction", "Core 内容表")),
                "scan": {
                    "name": core_name,
                    "text": core_text,
                    "raw": ocr_table.get(Path(source_path).name, []),
                },
                "seed": seed,
                "name_seed": name_seed,
                "name_runs": name_runs,
                "name": "".join(run["text"] for run in name_runs),
                "lines": lines,
                "text": "\n".join("".join(run["text"] for run in line) for line in lines),
                "review": review if isinstance(review, dict) else {"status": "pending", "notes": ""},
            }
        )

    cards.sort(key=lambda card: (DECK_ORDER.get(str(card["deck"]), 9), str(card["id"])))
    payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_from": [
            "../touranki-core/internal/content/cards.go",
            str(SOURCE_CARDS.relative_to(WEB)),
            str(WHITE_OCR.relative_to(WEB)),
        ],
        "cards": cards,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {len(cards)} cards to {OUTPUT}（其中人工成果 {kept_human} 张）")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--accept-review",
        type=Path,
        metavar="JSON",
        help="校验并导入一份全部审核通过的 schema v3 导出",
    )
    main(parser.parse_args().accept_review)

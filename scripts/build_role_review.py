#!/usr/bin/env python3
"""生成并校验角色卡人工审核清单。

角色卡面是最终依据。清单保存角色名、HP、逐行正文和逐段颜色，同时附上当前 Core
登记快照，供审核完成后逐项修正后端规则；本脚本绝不直接改写 Core。
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from build_card_review import normalize_lines, normalize_runs

WEB = Path(__file__).resolve().parents[1]
ROOT = WEB.parent
CORE_ROLES = ROOT / "touranki-core" / "internal" / "content" / "roles.go"
MODEL_ROLES = ROOT / "touranki-core" / "internal" / "model" / "role.go"
SOURCE_ROLES = WEB / "assets" / "sources" / "资源卡" / "_extracted" / "roles.json"
OUTPUT = WEB / "public" / "role-review.json"

SCHEMA_VERSION = 3
CAMP_ORDER = {"jiki": 0, "boss": 1, "yajiuma": 2}
SOURCE_NAME_BY_ID = {
    "cirno": "琪露诺",
    "kaguya": "蓬莱山辉夜",
    "komachi": "小野冢小町",
    "eirin": "八意永琳",
    "kanako": "八坂神奈子",
    "parsee": "水桥帕露西",
    "reimu": "博丽灵梦",
    "marisa": "雾雨魔理沙",
    "sakuya": "十六夜咲夜",
    "youmu": "魂魄妖梦",
    "sanae": "东风谷早苗",
    "remilia": "蕾米莉亚",
    "yuyuko": "西行寺幽幽子",
    "yukari": "八云紫",
    "utsuho": "灵乌路空",
    "nue": "封兽鵺",
}


def quoted_constants(source: str) -> dict[str, str]:
    """读取简单 Go 字符串常量（允许在名称和值之间出现类型）。"""
    values: dict[str, str] = {}
    for line in source.splitlines():
        code = line.split("//", 1)[0]
        match = re.match(r'^\s*(\w+)(?:\s+\w+)?\s*=\s*"([^"]+)"', code)
        if match:
            values[match.group(1)] = match.group(2)
    return values


def constant_summaries(source: str) -> dict[str, str]:
    summaries: dict[str, str] = {}
    for line in source.splitlines():
        code, marker, comment = line.partition("//")
        if not marker:
            continue
        match = re.match(r"\s*(\w+)(?:\s+\w+)?\s*=", code)
        if match and comment.strip():
            summaries[match.group(1)] = comment.strip()
    return summaries


def go_string(block: str, field: str) -> str:
    match = re.search(rf'\b{field}:\s*("(?:\\.|[^"])*")', block)
    return json.loads(match.group(1)) if match else ""


def core_rows() -> list[dict[str, object]]:
    """抽取 16 名当前 Core 角色及其声明层规则快照。"""
    model_source = MODEL_ROLES.read_text()
    content_source = CORE_ROLES.read_text()
    model_values = quoted_constants(model_source)
    content_values = quoted_constants(content_source)
    values = {**model_values, **content_values}

    for line in content_source.splitlines():
        match = re.match(r"\s*(\w+)\s*=\s*model\.(\w+)", line.split("//", 1)[0])
        if match and match.group(2) in model_values:
            values[match.group(1)] = model_values[match.group(2)]

    summaries = {**constant_summaries(model_source), **constant_summaries(content_source)}
    entries = list(re.finditer(r"^\s*model\.(Role\w+):\s*\{", content_source, re.MULTILINE))
    rows: list[dict[str, object]] = []
    for index, entry in enumerate(entries):
        end = entries[index + 1].start() if index + 1 < len(entries) else len(content_source)
        block = content_source[entry.start() : end]
        role_symbol = entry.group(1)
        role_id = model_values.get(role_symbol, role_symbol.removeprefix("Role").lower())
        name = go_string(block, "Name")
        hp_match = re.search(r"\bHP:\s*(\d+)", block)
        camp_match = re.search(r"\bCamp:\s*model\.Camp(\w+)", block)
        win_match = re.search(r"\bWinCond:\s*model\.(\w+)", block)
        reveal_match = re.search(r"\bReveal:\s*model\.(\w+)", block)
        ability_symbols = list(dict.fromkeys(re.findall(r"\b(Ability[A-Za-z0-9_]+)\b", block)))
        if not name or hp_match is None or camp_match is None or win_match is None:
            continue
        win_symbol = win_match.group(1)
        reveal_symbol = reveal_match.group(1) if reveal_match else ""
        rows.append(
            {
                "id": role_id,
                "name": name,
                "hp": int(hp_match.group(1)),
                "camp": camp_match.group(1).lower(),
                "backend": {
                    "name": name,
                    "hp": int(hp_match.group(1)),
                    "camp": camp_match.group(1).lower(),
                    "win_condition": {
                        "id": values.get(win_symbol, win_symbol),
                        "symbol": win_symbol,
                        "summary": summaries.get(win_symbol, ""),
                    },
                    "reveal_rule": (
                        {
                            "id": values.get(reveal_symbol, reveal_symbol),
                            "symbol": reveal_symbol,
                            "summary": summaries.get(reveal_symbol, ""),
                        }
                        if reveal_symbol
                        else None
                    ),
                    "abilities": [
                        {
                            "id": values.get(symbol, symbol),
                            "symbol": symbol,
                            "summary": summaries.get(symbol, ""),
                        }
                        for symbol in ability_symbols
                    ],
                },
            }
        )
    return rows


def plain_runs(value: str) -> list[dict[str, str]]:
    return [{"text": value, "tone": "plain"}]


def seed_body(value: str) -> list[list[dict[str, str]]]:
    """把扁平 OCR 拆成可校订的语义行；不擅自修正文义。"""
    marker = re.search(r"[【（(]?胜利条件】", value)
    body = value[marker.start() :] if marker else value
    body = re.sub(r"^[【（(]?胜利条件】", "【胜利条件】", body)
    body = re.sub(r"(?<!【)(通常能力|特殊能力)】", r"【\1】", body)
    body = re.sub(r"\s+(?=【(?:通常能力|特殊能力)】)", "\n", body)
    body = re.sub(r"\s+(?=\d+、)", "\n", body)
    body = re.sub(r"。\s*", "。\n", body)
    lines = [line.strip() for line in body.splitlines() if line.strip()]
    return [plain_runs(line) for line in lines] or [plain_runs("")]


def source_table() -> dict[str, dict[str, object]]:
    rows = json.loads(SOURCE_ROLES.read_text())
    by_name = {
        str(row.get("name")): row
        for row in rows
        if isinstance(row, dict) and isinstance(row.get("name"), str)
    }
    missing = sorted(name for name in SOURCE_NAME_BY_ID.values() if name not in by_name)
    if missing:
        raise ValueError(f"{SOURCE_ROLES}: 缺少角色 OCR：{missing}")
    return by_name


def positive_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value > 0:
        return value
    return None


def prior_reviews() -> dict[str, dict[str, object]]:
    if not OUTPUT.exists():
        return {}
    try:
        payload = json.loads(OUTPUT.read_text())
    except json.JSONDecodeError:
        return {}
    return {
        str(role["id"]): role
        for role in payload.get("roles", [])
        if isinstance(role, dict) and isinstance(role.get("id"), str)
    }


def accepted_review(path: Path, expected_ids: set[str]) -> dict[str, dict[str, object]]:
    """拒绝任何未完成或结构不一致的角色审核导出。"""
    payload = json.loads(path.read_text())
    if payload.get("schema_version") != SCHEMA_VERSION or payload.get("document_type") != "roles":
        raise ValueError(f"{path}: 必须是 schema {SCHEMA_VERSION} 的 roles 审核文件")
    raw_roles = payload.get("roles")
    if not isinstance(raw_roles, list):
        raise ValueError(f"{path}: roles 必须是数组")

    accepted: dict[str, dict[str, object]] = {}
    for raw in raw_roles:
        if not isinstance(raw, dict) or not isinstance(raw.get("id"), str):
            raise ValueError(f"{path}: 存在没有字符串 id 的角色")
        role_id = raw["id"]
        if role_id in accepted:
            raise ValueError(f"{path}: 角色 {role_id} 重复")
        name_runs = normalize_runs(raw.get("name_runs"))
        lines = normalize_lines(raw.get("lines"))
        if name_runs is None or lines is None:
            raise ValueError(f"{path}: 角色 {role_id} 的文字段结构无效")
        if name_runs != raw["name_runs"] or lines != raw["lines"]:
            raise ValueError(f"{path}: 角色 {role_id} 含无效颜色或文字段")
        name = "".join(run["text"] for run in name_runs)
        text = "\n".join("".join(run["text"] for run in line) for line in lines)
        if raw.get("name") != name or raw.get("text") != text:
            raise ValueError(f"{path}: 角色 {role_id} 的纯文本与文字段不一致")
        if positive_int(raw.get("hp")) is None:
            raise ValueError(f"{path}: 角色 {role_id} 的 HP 必须是正整数")
        review = raw.get("review")
        if not isinstance(review, dict) or review.get("status") != "approved":
            raise ValueError(f"{path}: 角色 {role_id} 尚未审核通过")
        accepted[role_id] = raw

    actual_ids = set(accepted)
    if actual_ids != expected_ids:
        missing = sorted(expected_ids - actual_ids)
        extra = sorted(actual_ids - expected_ids)
        raise ValueError(f"{path}: 角色集合不一致；缺少 {missing}；多出 {extra}")
    return accepted


def human_lines(prior: dict[str, object], seed: list[list[dict[str, str]]]) -> list[list[dict[str, str]]] | None:
    current = normalize_lines(prior.get("lines"))
    prior_seed = normalize_lines(prior.get("seed"))
    return current if current is not None and prior_seed is not None and current != prior_seed else None


def human_name(prior: dict[str, object], seed: list[dict[str, str]]) -> list[dict[str, str]] | None:
    current = normalize_runs(prior.get("name_runs"))
    prior_seed = normalize_runs(prior.get("name_seed"))
    return current if current is not None and prior_seed is not None and current != prior_seed else None


def main(review_path: Path | None = None) -> None:
    rows = core_rows()
    if set(SOURCE_NAME_BY_ID) != {str(row["id"]) for row in rows}:
        raise ValueError("角色源映射与 Core 的 16 名角色不一致")
    sources = source_table()
    expected_ids = {str(row["id"]) for row in rows}
    kept = accepted_review(review_path, expected_ids) if review_path else prior_reviews()

    human_count = 0
    roles: list[dict[str, object]] = []
    for row in rows:
        role_id = str(row["id"])
        source = sources[SOURCE_NAME_BY_ID[role_id]]
        seed = seed_body(str(source.get("text", "")))
        name_seed = plain_runs(str(source.get("name", row["name"])))
        source_hp = positive_int(source.get("hp"))
        hp_seed = source_hp if source_hp is not None else int(row["hp"])
        prior = kept.get(role_id, {})

        if review_path:
            lines = normalize_lines(prior.get("lines")) or seed
            name_runs = normalize_runs(prior.get("name_runs")) or name_seed
            hp = positive_int(prior.get("hp")) or hp_seed
        else:
            lines = human_lines(prior, seed) or seed
            name_runs = human_name(prior, name_seed) or name_seed
            prior_hp = positive_int(prior.get("hp"))
            prior_hp_seed = positive_int(prior.get("hp_seed"))
            hp = prior_hp if prior_hp is not None and prior_hp_seed is not None and prior_hp != prior_hp_seed else hp_seed

        if lines != seed or name_runs != name_seed or hp != hp_seed:
            human_count += 1
        review = prior.get("review")
        roles.append(
            {
                "id": role_id,
                "camp": row["camp"],
                "asset": f"/cards/{role_id}.webp",
                "source": f'assets/sources/{source["source"]}' if source.get("source") else "",
                "evidence": "完整实体角色卡卡面 + roles.json OCR；卡面为最终依据",
                "scan": {
                    "name": source.get("name", ""),
                    "text": source.get("text", ""),
                    "raw": source.get("tesseract", []),
                },
                "backend": row["backend"],
                "seed": seed,
                "name_seed": name_seed,
                "hp_seed": hp_seed,
                "name_runs": name_runs,
                "name": "".join(run["text"] for run in name_runs),
                "hp": hp,
                "lines": lines,
                "text": "\n".join("".join(run["text"] for run in line) for line in lines),
                "review": review if isinstance(review, dict) else {"status": "pending", "notes": ""},
            }
        )

    roles.sort(key=lambda role: (CAMP_ORDER.get(str(role["camp"]), 9), str(role["id"])))
    payload = {
        "schema_version": SCHEMA_VERSION,
        "document_type": "roles",
        "generated_from": [
            "../touranki-core/internal/content/roles.go",
            "../touranki-core/internal/model/role.go",
            str(SOURCE_ROLES.relative_to(WEB)),
        ],
        "roles": roles,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {len(roles)} roles to {OUTPUT}（其中人工成果 {human_count} 名）")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--accept-review",
        type=Path,
        metavar="JSON",
        help="校验并导入一份全部审核通过的 schema v3 角色审核导出",
    )
    main(parser.parse_args().accept_review)

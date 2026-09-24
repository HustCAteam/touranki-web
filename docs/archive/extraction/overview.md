# 资源卡抽取产物（不在任何仓库里，仅供核对）

> 历史原始材料，来源：`资源卡/_extracted/README.md`。其中目录、工具和待确认项保留当时表述，不代表当前状态；现行归档与生成入口见[素材说明](../../assets.md)。


| 文件 | 内容 |
| :--- | :--- |
| `cards.json` | 45 张卡的结构化记录：卡组、卡名、张数、文本、来源路径、抽取方式 |
| `REVIEW.md` | 人工核对清单（按卡组列出，便于逐张对照实体卡） |
| `cards_extracted.md` | 原始抽取输出（未整理的逐行结果） |
| `white_dual_ocr.json` | 白卡的双引擎 OCR 原文（RapidOCR 3× 与 tesseract 5×） |
| `tools/` | 可复跑的抽取脚本 |

## 管线

1. 卡组归属：对成品卡页眉做 OCR → 博丽神社 / 守矢神社 / 命莲寺。
2. 红/绿卡（28 张）：`uv venv /tmp/psdenv && uv pip install psd-tools`，读 `{红,绿}卡/psd/*.psd` 的**文字图层**（`tools/dump_psd.py`）→ 逐字精确。
3. 白卡（17 张）：`uv venv /tmp/ocrenv && uv pip install rapidocr-onnxruntime`，RapidOCR 3× 与 tesseract 5×（语言包从 tessdata_fast 下载到 `/tmp/tessdata`，不动系统）双引擎比对（`tools/dual_ocr_white.py`）。
4. 冲突项复核：字形闭合孔数统计 + 该区域 ASCII 渲染（`tools/digit_probe.py`、`tools/show_glyph.py`）。
   例：D 系列 `回复【2】点` 被 RapidOCR 误读为 `8`，孔数=0（8 必有环）且 ASCII 图显示方括号与「2」，据此定为 `【2】`。
5. 张数：取自成品卡文件名的「（N张）」标注；红卡 16、绿卡 16（与规则"各 16 张"吻合），命莲寺 20（待确认）。
6. 结构化：`tools/build_dataset.py` 生成 `cards.json` 与 `REVIEW.md`。

## 未能从这批素材得到的信息

- 命莲寺卡组为何是 20 张（规则写"各 16 张"）。
- 场所卡（6 张，含骰目号码）与角色卡（HP / 胜利条件）——需要另外的素材。

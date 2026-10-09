# 卡面文字审核

[文档目录](README.md) · [素材归档与生成](assets.md)

下列命令在 Web 仓库根目录执行。`/path/to/…` 替换为本次浏览器导出的文件路径；[历史审核导出](archive/README.md)仅作追溯，不应覆盖当前批准清单。生成器仍需相邻的 `touranki-core` 内容定义。

普通卡牌打开 `http://127.0.0.1:5173/card-review`，角色技能打开
`http://127.0.0.1:5173/role-review`。两个审核台都只把完整实体卡面作为依据，不在图片上叠字；
右栏可校订名称、逐行正文、换行和逐字颜色。角色审核还必须核对 HP、胜利条件、通常能力、
公开条件、全部特殊能力和次数限制；「当前后端登记」仅用于定位差异，不能覆盖卡面原文。

选中文字后可使用黑／黄／红／紫／绿预设，也可用取色器写入任意六位十六进制颜色。
`Enter` 断行，行首 `Backspace` 合并上一行。浏览器自动保存本机草稿，完成后必须导出 JSON。

卡牌清单是 `public/card-review.json`，角色清单是 `public/role-review.json`，均使用 schema 3。
`name` / `text` 保存纯文本，`name_runs` / `lines` 保存分段颜色；自定义色段形如
`{"text":"文字","tone":"custom","color":"#8759c7"}`。角色清单另含 `hp` 与只读 `backend`
快照。生成命令：

```bash
python scripts/build_card_review.py
python scripts/build_role_review.py
python scripts/build_card_assets.py
```

重新生成会根据归档提取数据刷新 `scan`／`seed`，并根据当前 Core 刷新只读 `backend` 快照；
这些字段可能与旧审核文件不同，不代表人工批准结果被改写。已有人工修改和审核状态会保留。
只重建图片时，执行 `build_card_assets.py` 即可，不必重建两份审核清单。

审核全部通过后，把浏览器导出的结果导回对应清单，再生成游戏界面同步使用的静态文案：

```bash
python scripts/build_card_review.py --accept-review /path/to/card-review-export.json
python scripts/build_role_review.py --accept-review /path/to/role-review-export.json
python scripts/build_reviewed_copy.py
```

导入会拒绝缺项、重复 ID、未通过条目、无效 HP，以及纯文本和颜色段不一致的文件。生成器会保留
人工修改，并把全部已批准名称、卡牌正文、角色 HP、胜利条件与角色说明写入
`src/reviewed-copy.ts`。游戏牌桌只读取这份同步生成的文案；`pnpm check` 会拒绝过期文件。
角色审核导入只冻结人工确认的卡面事实，运行时规则仍以 Core／Server 为权威；协议字段、交互要求和
回归路径统一记录在 [开发与接口说明](development.md)，Web 不从卡面文字反推合法动作。

`public/cards/<id>.webp` 必须是带标题和规则区的完整卡面，不能用纯插画替代。
旧版纯插画产物只在 `assets/retired/cards/` 归档，不再导出到 `public/`。

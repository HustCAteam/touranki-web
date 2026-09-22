# Touranki Web

幻想郷闘乱記的浏览器客户端（首要发行形态 PWA）。它只接收当前观察者有权看到的投影，
不持有完整秘密状态，也不在客户端裁决规则：动作按 `state.turn.step` 与 `pending` 给出，
合法性由 Core 判定，被拒绝时按服务端错误码提示。

## 运行

```bash
# 1) 先起权威服务端（touranki-server，默认 127.0.0.1:8080）
# 2) 前端：
corepack enable
pnpm install
pnpm dev          # http://127.0.0.1:5173，/api（含 WS）反向代理到服务端
```

打开页面 → 填名号入席 → 「開宴」或按房间号「参加」→ 全员「準備完了」→ 房主「開始対局」。
同一个浏览器**多开标签页**即可多人：身份保存在 `sessionStorage`，标签页之间互不干扰。

服务端地址可用 `TOURANKI_SERVER_URL` 覆盖（默认 `http://127.0.0.1:8080`）。

## 实体文字人工审核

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
python ../资源卡/_extracted/tools/build_card_assets.py
```

审核全部通过后，把浏览器导出的结果导回对应清单，再生成游戏界面同步使用的静态文案：

```bash
python scripts/build_card_review.py --accept-review ../review_result/touranki-card-review-2026-09-21.json
python scripts/build_role_review.py --accept-review ../review_result/touranki-role-review-2026-09-22.json
python scripts/build_reviewed_copy.py
```

导入会拒绝缺项、重复 ID、未通过条目、无效 HP，以及纯文本和颜色段不一致的文件。生成器会保留
人工修改，并把全部已批准名称、卡牌正文、角色 HP、胜利条件与角色说明写入
`src/reviewed-copy.ts`。游戏牌桌只读取这份同步生成的文案；`pnpm check` 会拒绝过期文件。
角色审核导入只冻结人工确认的卡面事实，运行时规则仍以 Core／Server 为权威；协议字段、交互要求和
回归路径统一记录在 `docs/RULES_HANDOFF_2026-09-22.md`，Web 不从卡面文字反推合法动作。

`public/cards/<id>.webp` 必须是带标题和规则区的完整卡面；纯插画只能写入
`art_<id>.webp`，不能覆盖审核或游戏使用的实体卡面。

## 分层

| 文件 | 职责 |
| :--- | :--- |
| `src/types.ts` | 与 core 投影/服务端信封一一对应的类型 + 展示映射（假名、步骤、阵营） |
| `src/api.ts` | HTTP 信封与 WebSocket 封装：鉴权握手、30s 心跳、退避重连、`sync` 补齐 |
| `src/store.ts` | 状态仓：快照覆盖、事件按 `seq` 去重、卷物流水、卡面文本缓存、错误提示 |
| `src/format.ts` | 公开事件 → 一行中文（只用事件里公开的字段） |
| `src/cards.tsx` `table.tsx` `actions.tsx` `lobby.tsx` `App.tsx` | 牌面、棋盘、行动栏、大厅、外壳 |
| `src/styles.css` | 和紙＋漆黒 主题；明朝体与ルビ只用系统字体（CSP `font-src 'self'`） |
| `src/card-review.tsx` `src/review.css` | 普通卡牌与角色技能共用的 OCR、HP、换行、颜色和审核状态校订台 |
| `scripts/build_card_review.py` `scripts/build_role_review.py` `scripts/build_reviewed_copy.py` | 生成、保护、严格验收审核清单，并同步游戏内批准文案 |

## 与权威仓库的边界

- 只用 `/api/v1` 的 REST 与 WebSocket；**不** import 领域引擎或服务端内部；
- 隐藏信息只出现在 `private` / `pending`（仅发给本人），不靠前端 CSS 遮挡；
- 进房与刷新后主动拉 `state?since_seq=0` 回补历史事件（卷物不该是空的），
  WS 重连用 `sync{since_seq}` 补齐增量并按 `seq` 去重。

## 合法性：界面只长合法操作

`state.legal_actions` 是 Core 枚举出来的「此刻这名玩家可以提交的全部 action」，前端**原样回发**，
不做任何规则判断：

- 有询问未处理时，非当事人的 `legal_actions` 是空数组 → 界面只剩「等待 ○○ 处理询问…」，
  不会出现点了必被拒的按钮（例如命莲寺卡还没回应就想攻击）；
- 攻击候选直接来自 `legal_actions`；Master Spark 全体模式只认显式 `attack_all: true`，普通攻击、
  强制攻击与是否允许 `pass` 都不由目标数量或角色文字推断；
- `pending.options` 负责展示通用选择，提交时优先回发匹配的完整 `legal_actions` 项，保留未知字段；
- 每条 action 会被翻译成手势：`slot` → 拖到场所卡，`target`/`targets` → 拖到玩家席，
  `card` → 拖那张装备，`params.target` → 拖到目标。没有可拖落点时就只是按钮；
- 能力次数／累计值、攻击免疫与额外回合队列均直接显示协议投影，不在前端重算。

## 视觉

- **实物卡面**：`public/cards/<id>.webp` 由 `资源卡/_extracted/tools/build_card_assets.py`
  从实体卡扫描件生成（45 张卡牌 + 16 名角色，560px 宽 WebP，合计约 3 MB），
  身份卡、装备、命莲寺卡都用真图；六张场所卡没有素材，用排版版式 + 原创 SVG。
- **场景**：六处场所用东方角色的卡面画像裁出插画（`scene_<place>.webp`，博丽灵梦／东风谷早苗／
  圣白莲／宇佐见堇子／蓬莱山辉夜／爱丽丝），前端用 `grayscale + multiply` 压成墨绘质感。
- 去方块的版式：區域不画框，场所卡／玩家席／装备／牌堆都是不规则圆角并带轻微倾斜；
  骰目用汉字数字的印章；步骤用朱印；玩家席和紙卡面 + 伤口刻度；六处场所带假名ルビ。
- **悬停解释**：`data-tip` 覆盖骰目、伤害、區域、装备、命莲寺、審判、公開規則等名词与机制
  （文案在 `src/glossary.ts`）。
- **查看他人**：悬停或点击玩家席，右侧面板换成那个人的角色卡与公开信息；身份未公开时只显示
  卡背与「只看得到公开信息」——身份卡本身不在投影里，前端拿不到也不该拿到。
- **出牌区**：分「手牌／状態／装備」三格；待处理的命莲寺卡先进入手牌，装备与手牌都使用完整实体卡面。

## 测试与验收

```bash
pnpm check       # typecheck + node 测试（PWA 外壳）+ 生产构建
pnpm test:e2e    # Playwright：真浏览器 + 真 Go 服务端（webServer 自动拉起两者）
```

没有 Playwright 自带 Chromium 时用 `CHROME_PATH=/usr/bin/google-chrome-stable` 指定系统 Chrome。
端到端跑的是完整链路：三人入席 → 开宴 → 准备 → 开局 → 开局落位断言 → 掷骰移动 →
卷物回补断言；截图不入库。

## 已知限制

- 六张场所卡没有扫描件，用排版版式 + 原创 SVG 占位（骰目与区域配对已按原作核对）；
  扩展包（24 张）的卡面已随素材就位，但规则未实现，暂不入库；
- 角色能力名尚未进投影，`御身` 面板里的能力显示为 id（需要 core 的 `proto` 增字段）；
- PWA 只缓存应用外壳：断网不能多人游戏，也没有推送。

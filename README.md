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

## 卡牌文字审核

打开 `http://127.0.0.1:5173/card-review`。审核台只把完整实体卡面作为对照，不会在图片上叠字；
右栏直接校订卡名、逐行正文、换行和逐字颜色。选中文字后可使用黑／黄／红／紫／绿预设，
也可用取色器写入任意六位十六进制颜色。`Enter` 断行，行首 `Backspace` 合并上一行。

审核清单是 `public/card-review.json`（schema 3）。`name` / `text` 保存纯文本，
`name_runs` / `lines` 保存分段颜色；自定义色段形如
`{"text":"文字","tone":"custom","color":"#8759c7"}`。生成命令：

```bash
python scripts/build_card_review.py
python ../资源卡/_extracted/tools/build_card_assets.py
```

生成器会保留已人工修改的文字与颜色。`public/cards/<id>.webp` 必须是带标题和规则区的完整卡面；
纯插画只能写入 `art_<id>.webp`，不能覆盖审核或游戏使用的实体卡面。

## 分层

| 文件 | 职责 |
| :--- | :--- |
| `src/types.ts` | 与 core 投影/服务端信封一一对应的类型 + 展示映射（假名、步骤、阵营） |
| `src/api.ts` | HTTP 信封与 WebSocket 封装：鉴权握手、30s 心跳、退避重连、`sync` 补齐 |
| `src/store.ts` | 状态仓：快照覆盖、事件按 `seq` 去重、卷物流水、卡面文本缓存、错误提示 |
| `src/format.ts` | 公开事件 → 一行中文（只用事件里公开的字段） |
| `src/cards.tsx` `table.tsx` `actions.tsx` `lobby.tsx` `App.tsx` | 牌面、棋盘、行动栏、大厅、外壳 |
| `src/styles.css` | 和紙＋漆黒 主题；明朝体与ルビ只用系统字体（CSP `font-src 'self'`） |
| `src/card-review.tsx` `src/review.css` | OCR 文字、换行、颜色与审核状态校订 |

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
- 攻击候选直接来自 `legal_actions`（含「射程内全体」与强制攻击时无 `pass`），
  场所行动（含目标、卡组、夺取哪件装备）同样由 Core 枚举；
- 每条 action 会被翻译成手势：`slot` → 拖到场所卡，`target`/`targets` → 拖到玩家席，
  `card` → 拖那张装备，`params.target` → 拖到目标。没有可拖落点时就只是按钮。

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
- **出牌区**：分「装備区／状態／命蓮寺」三格；装备与命莲寺记录都用真卡面，装备可直接拖到目标身上。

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

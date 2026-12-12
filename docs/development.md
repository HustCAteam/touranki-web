# Web 开发与接口

[文档目录](README.md) · [项目首页](../README.md)

下文源码路径相对于 Web 仓库根目录；运行规则以 Core 为权威。

## 分层

| 文件 | 职责 |
| :--- | :--- |
| `src/types.ts` | 与 core 投影/服务端信封一一对应的类型 + 展示映射（假名、步骤、阵营） |
| `src/api.ts` | HTTP 信封与 WebSocket 封装：鉴权握手、30s 心跳、退避重连、`sync` 补齐 |
| `src/store.ts` | 最新授权、在途请求与独立的实时帧游标；记录按批次和原始出现次序合并 |
| `src/presentation.ts` | 只演队首帧，从上一投影逐拍推进位置、伤害、卡牌、身份、回合与记录 |
| `src/beat-motion.tsx` `src/audio.ts` | 座号位移、投骰、命中等局部演出；按实际接触播放已解码的声音 |
| `src/card-motion.tsx` | 按真实 DOM 端点搬运卡牌；旋转落位、完成回调与缩放／滚动重新定位 |
| `src/App.tsx` | 组合根：连接授权投影、演出、对象动作和页面；只保存抽屉／确认框等本地交互状态 |
| `src/table-layout.css` `src/dice.css` | 上方席位按座号排列；场域按本局配对；桌心保留给决策、骰面和结果 |
| `src/player-hud.tsx` | 本人身份、技能、手牌扇面、待处理牌、装备与状态；非空间选项进入桌心 |
| `src/player-inspector.tsx` `src/player-inspector.css` | 独立角色详情：按可见权限组合完整卡面、公开事实与本人私有信息，不继承缩略卡裁切 |
| `src/klein-memory.tsx` | 本人详情中的私有记录卡：卡面、交付双方、实际处理宣言与键盘可访问悬停说明 |
| `src/drag.tsx` | 拖动与点选共用来源和目标；撤权、切局、失焦、隐藏、取消时清理手势 |
| `src/animated-number.tsx` | 随正文排印的等宽数字和可中断增减过渡；辅助技术读取权威值，减少动态效果时直接更新 |
| `src/format.ts` | 纯展示转换：公开事件文案、已授权能力状态的文字与样式，不推断规则真值 |
| `src/actions.tsx` | 合法动作适配器：将 Core 的动作映射到实体对象、拖放落点和选择控件；提交时保留完整动作 |
| `src/cards.tsx` `src/table.tsx` | 可组合的卡面／棋子，以及场所、座席、牌堆、卷物与骰子演出；不持有权威对局状态 |
| `src/lobby.tsx` | 入席后的房间、准备与 Bot 管理界面 |
| `src/card-atlas.tsx` | 按需加载图鉴与简繁检索；弃牌视图只读对应公开堆中当前的卡号序列 |
| `src/game-display.tsx` | 右上角规则、声音、显示、离席、日志与公屏浮窗 |
| `src/panel-motion.ts` | 表层进退只等待表层自身的过渡；重开时取消旧关闭请求 |
| `src/settlement.tsx` | 胜者群像与全员战报。只使用终局已公开的身份、胜者和统计，不加载原角色卡 |
| `src/tooltip.tsx` | 统一解释浮层：指针悬停／键盘焦点、视口定位与 Escape 关闭 |
| `src/styles.css` | 共用绯夜色板、明朝体、安全区与动态偏好；组件各自负责布局 |
| `src/card-review.tsx` `src/review.css` | 普通卡牌与角色技能共用的 OCR、HP、换行、颜色和审核状态校订台 |
| `scripts/build_card_review.py` `scripts/build_role_review.py` `scripts/build_reviewed_copy.py` | 生成、保护、严格验收审核清单，并同步游戏内批准文案 |
| `scripts/build_table_materials.py` | 离线生成高清卡背和符卡印记，输出 `public/materials/*.webp` |
| `scripts/build_scene_assets.py` | 从 `assets/crimson` 的同源图稿和逐角色取景表生成场所、背景、头像与骰纹 |
| `scripts/build_audio_assets.py` | 校验 Kenney 原包，裁切、配平，生成同源短样本和署名清单 |

采用 **React 组件组合 + 单向数据流 + 合法动作适配器**，不在展示组件内复制 Core 规则：

```text
Core 授权投影 → API → Store → Presentation 串行演出 → App → 展示组件
玩家操作 → Actions 对象适配 → Store.send 原样回发 → API → Core 校验
```

协作时按职责落点修改：新增协议字段先改 Core 投影和 `types.ts`；新增操作先接 `actions.tsx`，
不要在组件里猜合法性；调整座次只改座次映射／布局，不重排权威玩家列表；共同展示逻辑放进
`format.ts` 或对应的共享组件，HUD 与详情互不导入。CSS 只保留一个职责归属，移走的规则不再留副本。

## 与权威仓库的边界

- 只用 `/api/v1` 的 REST 与 WebSocket；**不** import 领域引擎或服务端内部；
- 隐藏信息只出现在 `private` / `pending`（仅发给本人），不靠前端 CSS 遮挡；
- `private.klein_memory[].judgment` 可选，保存 `{seq, giver, receiver, declaration}`；宣言为
  `obey`／`nothing`。只有递卡者和收卡者各自的对应记录会补齐，刷新后仍可查看。
  这是实际公开宣言的历史，不是身份、条件命中或真话判定；未交付／待回应／自留装备等无宣言记录不伪造结论。
- `private.klein_memory[].held` 是可选的本人抽牌实例标记。新版 Core 的 drawn 记录明确给出
  `true`／`false`，本人详情只隐藏与当前实体手牌对应的记录，保留收到或已处理的同名牌历史。
  旧 Core 缺少该字段时，按最新未结算 drawn 回退匹配；不能把 received 当成手牌。
- `pending.private_info.held` 明确区分正在操作的持牌和临时牌；为 `false` 的收到／直接抽取牌
  使用独立端点，不复用同名持牌或消耗其记录。Store 为演出帧保留前一私有快照，只有权威
  hand 中确实新增的抽牌才在飞行中暂隐末份。旧 Core 缺字段时仍兼容即时交付及无 held 的历史。
- 进房与刷新后主动拉 `state?since_seq=0` 回补历史事件（卷物不该是空的），
  WS 重连用 `sync{since_seq}` 补齐增量并按 `seq` 去重；历史只进卷物，不重播演出。
- 实时 `state.events` 只包含本次动作的可见事件，与同一序号的状态原子接收。权威状态可以继续推进，显示状态按队列播放，上一位的演出结束后才换手番；演出期间不开放过期动作。
- 实时事件游标独立于 REST 快照版本：快照先到也不会吞掉稍后到达的同序号实时动画；重复推送不重播，较旧推送不回退权威状态。
- 只接受连接有效、已同步、授权未改变、演出空闲且无在途请求的动作。响应按 `request_id` 关联；成功应答不授予新动作。超时、断线只同步，不重发。以 `prompt_id` 和完整 `value` 匹配当前询问，不按显示文字或真值判断。
- 终局读取 `state.result` 或 `room.result`；身份迟于结果时先展示已知资料。已公开资料不因旧快照重新隐藏。
- 首次可信操作解锁 Web Audio；静音、后台、离局立即止声。校对 URL 独立加载，不建立对局连接或解锁音频。生产构建生成公共外壳资源表；服务工作线程只接受同源白名单，不缓存接口和会话。
- 卡牌交付在 React 修改 DOM 前保存来源姿态，并随事件排队；剩余同名牌的重排只影响新位置。
  动画去重缓存裁剪时保留完整场景键。拖拽在状态推进、演出锁定或取消时移除窗口监听，松手不再提交旧动作。
- 图鉴使用公开核准牌面，不读取对局。弃牌按 `discard_visible` 和 `discard_cards` 展示；副本独立，最新在前。补牌后清空，不从日志推断牌序。个人日志按收件人和参与者 ID 过滤，不按名号匹配。
- 在有房间的连接收到 `welcome` 后发 `chat_sync`。按 `room_id` 和消息 `id` 合并实时 `chat` 与最近 80 条发言，换房清空。发言回执、超时和草稿不参与对局 `seq`、权限、行动锁或演出队列，不重发。正文与名号以纯文本显示，不转简繁、不写入本机存储。
- 战报取同一局 `finished` 房间的完整 `since_seq=0` 历史，不从截断的屏幕记录或 WS 增量相加。公开 `turn_started` 按人计回合，`damage.amount` 计实际承伤，来源不同于本人时计入来源的伤害；`died.by` 同样排除自身。没有完整历史时不显示推算的零分。

## 合法性：界面只长合法操作

`legal_actions` 是 Core 枚举出来的「此刻这名玩家可以提交的全部 action」，前端**原样回发**，
不做任何规则判断：

- 有询问未处理时，非当事人的 `legal_actions` 是空数组 → 界面只剩「等待 ○○ 处理询问…」，
  不会出现点了必被拒的按钮（例如命莲寺卡还没回应就想攻击）；
- 攻击候选直接来自 `legal_actions`；Master Spark 全体模式只认显式 `attack_all: true`，普通攻击、
  强制攻击与是否允许 `pass` 都不由目标数量或角色文字推断；
- `pending.options` 负责展示通用选择，只回发匹配的完整 `legal_actions` 项，保留未知字段；
- 命莲寺宣言只用当前 `prompt_id` 下选项与授权的交集，不按前端角色名增减选项。神社抽牌未生效时，`discard_card` 的 `private_info.card` 留在本人手牌区，`text` 说明原因。收到本人 `respond` 之后才按权威 `card_resolved` 落入弃牌堆。
- `private.abilities[].usable` 只表示此刻能否**主动**发动，反应型能力可能仍为 `false`。
  收到能力询问时，桌心并排显示已授权的发动与拒绝，关联卡牌不重复承接同一次确认。只有核反应进入 `post_roll` 后才显示真实骰目对应的场所，不从客户端指定骰面。
- 符卡以 `params.target` 或 `params.slot` 选择玩家或场所。相同目标的 `option`、`card` 必须各自对应准确的效果文字与原始动作。唯一目标也不自动施放。改选、撤权、取消不发动作。
- 每条 action 会被翻译成桌面对象手势：`slot` → 拖棋子到场所卡，`target`/`targets` → 拖卡牌或符卡到玩家席，
  `card` → 拖那张装备，`params.target` → 拖动对应符卡；拖动时移动原尺寸实体而非文字浮窗。无空间落点的选择附在手牌、符卡、装备或牌桌印记上；
- 能力次数／累计值、攻击免疫与额外回合队列均直接显示协议投影，不在前端重算。
- 永远亭先点击目标玩家的角色卡或棋子，再在居中窗口选择伤害／回复；选择目标和取消均不提交动作，确认后才原样回发该目标、该模式对应的完整合法动作。

## 配套协议

- [Core 引擎与协议](https://github.com/HustCAteam/touranki-core/blob/go_dev_core/docs/engine.md)
- [Server REST、WebSocket 与部署配置](https://github.com/HustCAteam/touranki-server/blob/go_dev_server/docs/server.md)
- [测试与验收](testing.md)

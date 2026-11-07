# Web 开发与接口

[文档目录](README.md) · [项目首页](../README.md)

下文源码路径相对于 Web 仓库根目录；运行规则以 Core 为权威。

## 分层

| 文件 | 职责 |
| :--- | :--- |
| `src/types.ts` | 与 core 投影/服务端信封一一对应的类型 + 展示映射（假名、步骤、阵营） |
| `src/api.ts` | HTTP 信封与 WebSocket 封装：鉴权握手、30s 心跳、退避重连、`sync` 补齐 |
| `src/store.ts` | 状态仓：快照覆盖、事件按 `seq` 去重、卷物流水、卡面文本缓存、错误提示 |
| `src/presentation.ts` | 原子动作快照串行演出；播放结束前锁住显示回合、骰具和合法操作入口 |
| `src/card-motion.tsx` | 按真实 DOM 端点搬运卡牌；旋转落位、完成回调与缩放／滚动重新定位 |
| `src/App.tsx` | 组合根：连接授权投影、演出、对象动作和页面；只保存抽屉／确认框等本地交互状态 |
| `src/table-seating.ts` `src/table-layout.css` | 纯座次映射与空间布局：按本人位置旋转 Core 座次，生成中轴对称的上排／两侧座席，安排中央场所与边缘牌堆 |
| `src/player-hud.tsx` | 右下角本人角色／符卡状态卡，直接显示装备、状态与命莲寺记录牌面；底部中央无框待处理牌 |
| `src/player-inspector.tsx` `src/player-inspector.css` | 独立角色详情：按可见权限组合完整卡面、公开事实与本人私有信息，不继承缩略卡裁切 |
| `src/klein-memory.tsx` | HUD／详情共用的私有记录卡：卡面、交付双方、实际处理宣言与键盘可访问悬停说明 |
| `src/action-guide.tsx` | 场所／攻击阶段按合法对象的实际形状保留正常亮度，其余界面渐暗；状态文字和阶段按钮保持明亮 |
| `src/animated-number.tsx` | 手写数字的可中断增减过渡；辅助技术读取权威值，减少动态效果时直接更新 |
| `src/format.ts` | 纯展示转换：公开事件文案、已授权能力状态的文字与样式，不推断规则真值 |
| `src/actions.tsx` | 合法动作适配器：将 Core 的动作映射到实体对象、拖放落点和选择控件；提交时保留完整动作 |
| `src/cards.tsx` `src/table.tsx` | 可组合的卡面／棋子，以及场所、座席、牌堆、卷物与骰子演出；不持有权威对局状态 |
| `src/lobby.tsx` | 入席后的房间、准备与 Bot 管理界面 |
| `src/tooltip.tsx` | 统一解释浮层：指针悬停／键盘焦点、视口定位与 Escape 关闭 |
| `src/styles.css` | 共用和紙＋漆黒主题与原始字号；HUD、详情和空间布局由各自样式文件负责 |
| `src/card-review.tsx` `src/review.css` | 普通卡牌与角色技能共用的 OCR、HP、换行、颜色和审核状态校订台 |
| `scripts/build_card_review.py` `scripts/build_role_review.py` `scripts/build_reviewed_copy.py` | 生成、保护、严格验收审核清单，并同步游戏内批准文案 |
| `scripts/build_table_materials.py` | 离线生成高清卡背和符卡印记，输出 `public/materials/*.webp` |
| `scripts/build_scene_assets.py` | 从 `assets/sources/images` 转出六张指定场地插画与命莲寺昼景背景，不改原图 |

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
  `true`／`false`，共享牌区只隐藏与当前实体手牌对应的记录，保留收到或已处理的同名牌历史。
  旧 Core 缺少该字段时，按最新未结算 drawn 回退匹配；不能把 received 当成手牌。
- `pending.private_info.held` 明确区分正在操作的持牌和临时牌；为 `false` 的收到／直接抽取牌
  使用独立端点，不复用同名持牌或消耗其记录。Store 为演出帧保留前一私有快照，只有权威
  hand 中确实新增的抽牌才在展示阶段暂隐末份。旧 Core 缺字段时仍兼容即时交付及无 held 的历史。
- 进房与刷新后主动拉 `state?since_seq=0` 回补历史事件（卷物不该是空的），
  WS 重连用 `sync{since_seq}` 补齐增量并按 `seq` 去重；历史只进卷物，不重播演出。
- 实时 `state.events` 只包含本次动作的可见事件，与同一序号的状态原子接收。权威状态可以继续推进，显示状态按队列播放，上一位的演出结束后才换手番；演出期间不开放过期动作。
- 实时事件游标独立于 REST 快照版本：快照先到也不会吞掉稍后到达的同序号实时动画；重复推送不重播，较旧推送不回退权威状态。
- 卡牌交付在 React 修改 DOM 前保存来源姿态，并随事件排队；剩余同名牌的重排只影响新位置。
  动画去重缓存裁剪时保留完整场景键。拖拽在状态推进、演出锁定或取消时移除窗口监听，松手不再提交旧动作。
- 抽牌就绪后的 4.2 秒计时使用按场景稳定的关闭回调，查看角色等无关渲染不能重置
  原期限；新场景／就绪阶段仍重新计时，手动关闭行为不变。

## 合法性：界面只长合法操作

`legal_actions` 是 Core 枚举出来的「此刻这名玩家可以提交的全部 action」，前端**原样回发**，
不做任何规则判断：

- 有询问未处理时，非当事人的 `legal_actions` 是空数组 → 界面只剩「等待 ○○ 处理询问…」，
  不会出现点了必被拒的按钮（例如命莲寺卡还没回应就想攻击）；
- 攻击候选直接来自 `legal_actions`；Master Spark 全体模式只认显式 `attack_all: true`，普通攻击、
  强制攻击与是否允许 `pass` 都不由目标数量或角色文字推断；
- `pending.options` 负责展示通用选择，提交时优先回发匹配的完整 `legal_actions` 项，保留未知字段；
- `private.abilities[].usable` 只表示此刻能否**主动**发动，反应型能力可能仍为 `false`。
  收到能力询问时，符卡按对应的合法 `respond` 显示确认文字与可操作状态，支持点击、Enter、空格；
  只有已渲染的符卡确实承接肯定回应时才隐藏通用肯定选项，否则保留选择入口。关联卡牌不重复承接同一次能力确认。
- 每条 action 会被翻译成桌面对象手势：`slot` → 拖棋子到场所卡，`target`/`targets` → 拖卡牌或符卡到玩家席，
  `card` → 拖那张装备，`params.target` → 拖动对应符卡；拖动时移动原尺寸实体而非文字浮窗。无空间落点的选择附在手牌、符卡、装备或牌桌印记上；
- 能力次数／累计值、攻击免疫与额外回合队列均直接显示协议投影，不在前端重算。
- 永远亭先点击目标玩家的角色卡或棋子，再在居中窗口选择伤害／回复；选择目标和取消均不提交动作，确认后才原样回发该目标、该模式对应的完整合法动作。

## 配套协议

- [Core 引擎与协议](https://github.com/HustCAteam/touranki-core/blob/go_dev_core/docs/engine.md)
- [Server REST、WebSocket 与部署配置](https://github.com/HustCAteam/touranki-server/blob/go_dev_server/docs/server.md)
- [测试与验收](testing.md)

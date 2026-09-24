# 规则审核改动 Web 交接（2026-09-22）

> 历史交接记录；保留当时的字段说明和迁移要求，不代表当前协议。现行约定见[开发与接口](../development.md)、[Core 协议](https://github.com/HustCAteam/touranki-core/blob/go_dev_core/docs/engine.md)和[Server 接口](https://github.com/HustCAteam/touranki-server/blob/go_dev_server/docs/server.md)。

## 权威数据

本轮前端显示与交互必须以人工审核结果为准，不再使用旧规则说明推断行为：

- 卡牌审核源：[2026-09-21 导出](reviews/touranki-card-review-2026-09-21.json)
- 角色审核源：[2026-09-22 导出](reviews/touranki-role-review-2026-09-22.json)
- Web 当前卡牌数据：[card-review.json](../../public/card-review.json)（45 张）
- Web 当前角色数据：[role-review.json](../../public/role-review.json)（16 名）

卡名、角色名、HP、规则文字、图片路径直接取上述 Web 产物。游戏中的可操作性、目标、时机和选项只取 Server 下发的 `legal_actions` 与 `pending`，不要在 Web 再实现一套规则。

## 前端必须适配的协议变化

### 1. `legal_actions` 是唯一操作来源

每份收件人专属的 `state` 消息都带 `legal_actions` 数组。数组元素就是可以原样放入客户端 `action` 字段回发的对象；空数组表示当前玩家只能等待。

- 不要从 `turn.step`、距离、装备或角色文字自行拼动作。
- Core 已移除旧的 `turn.legal_attack_targets`；删除 `src/types.ts` 中同名字段，不要用距离或目标列表重建动作。
- 不要删除未知但合法的动作字段。
- 同一回合的 `move`、`area`、`attack` 阶段都可能同时出现 `type: "ability"`。
- 开局落位期间 `turn.player` 可能暂时为空；若本人有操作，仍以 `legal_actions` 为准。

Master Spark 的全体攻击是独立动作，例如：

```json
{
  "type": "attack",
  "targets": ["p-2", "p-3"],
  "attack_all": true
}
```

`attack_all: true` 具有规则含义，不能用“targets 恰好包含所有人”代替，也不能在提交时丢失。

### 2. `pending` 使用通用选项模型

`pending` 只发给应答玩家，其他玩家通过 `waiting_for` 得知当前等待对象。结构为：

```text
id, player, kind, text, options[], allow_pass, context
```

当前 `kind`：

- `choose_place`
- `choose_player`
- `choose_place_card`
- `choose_deck`
- `choose_mode`
- `choose_equipment`
- `choose_dice`
- `yes_no`
- `klein_resolve`

`options[*]` 已由 Core 算好并包含 `label`。UI 应展示这些选项，实际提交优先直接使用匹配的 `legal_actions` 项。`allow_pass: true` 时展示放弃按钮并回发该 prompt 对应的 `pass` 合法动作。

`context` 可能包含 `ability`、`card`、`owner`、`player`、`candidates`、`place`、`slot`、`d4`、`d6`、`amount`、`by`、`effect`、`reason`、`handler`、`params`、`move_rolls`。这些字段用于辅助展示，不用于前端重新判定合法性。

### 3. 私有能力状态新增计数

`private.abilities[]` 现在包含：

```text
id, usable, used, uses, progress
```

- `uses`：已发动次数。
- `progress`：能力累计值，例如魔理沙 Master Spark 的累计伤害。
- `usable`：当前时刻能否主动使用；被动或钩子型能力可始终为 `false`。
- `used` 仅表示曾经使用过，不能替代 `uses` 或 `progress`。

### 4. 公开状态新增字段

- `players[*].attack_immune_until_move`：三月精装备造成的攻击免疫，持续到该玩家下次开始移动；省略或 `false` 表示无免疫。
- `turn.extra_turn_queue`：等待执行的额外回合玩家队列。
- `turn.extra_turn_resume`：当前额外回合结束后恢复到的玩家。
- `turn.extra_turns` 保留，用于当前玩家尚余的普通额外回合数。

额外回合 UI 不要只看一个整数；永琳“生命游戏”复制怀表效果时会使用队列与恢复玩家。

## 需要实现或回归的交互

### 卡牌

- 博丽护符的攻击修正和受击修正允许为 `-1`；显示层不要按无符号数处理。
- 三月精发动后展示 `attack_immune_until_move`，到持有者下一次移动开始时消失。
- 刨冰是可选公开/重置效果；必须允许 `pass`。
- 赛钱箱、青蛙与蛇的护符等免疫为被动结果，不需要前端弹出伪操作。
- 灵摆会掷两组移动骰并给出目的地选择；`pending.context.move_rolls` 可显示每个目的地对应的 `d4`/`d6`。
- 白楼剑在击杀后可选择夺取死者全部装备；可放弃。
- 冈格尼尔之枪允许自机/蕾米莉亚绕过公开限制，公开时攻击伤害 `+2`。
- Master Spark 必须提供普通攻击与显式 `attack_all: true` 的全体攻击两个模式；全体模式也会让使用者承受本次攻击伤害。
- 火之鸟的攻击骰改为 `1d4`，且存在目标时必须攻击。
- 小恶魔为多步选择：先选装备，再选接收玩家。
- 歌仙与动物只攻击普通射程外目标；旧版“射程内全体攻击”必须删除。
- 命莲寺 E 类卡由接收者选择装备；不要由出牌者替选。
- 可选卡牌效果统一通过 `pending`/`pass` 表达。
- 从者飞行妖精可选择任意玩家（包括自己）；蕾米莉亚因此受到伤害时会出现当次公开机会。

### 角色

- 魔理沙：回合开始可对另一人造成 `1d6`；跨回合累计伤害，累计值超过 6 后失效。展示 `progress`。
- 灵梦：梦想封印一局一次，可修改一次攻击骰，目标不受阵营限制；“瞬”一局一次，允许相邻移动。
- 咲夜：一局一次，回合开始在“对另一人造成 `1d4`”与“取得场上一件装备”之间选择。
- 早苗：攻击时在普通攻击与“回复一名玩家等于本次攻击伤害的伤害值”之间选择。删除旧版重掷骰交互。
- 妖梦：只在伤害为 4、5、6、8、9 时公开；受攻击伤害后可对来源反击，濒死时不能反击，且不能持有装备。
- 鵺：可无视命莲寺指示；自己的回合可对另一人造成 1 点，整局第一次发动也可改为回复。能力可每回合使用，不是整局一次。
- 蕾米莉亚：伤害不超过 9 时通常不能公开；从者飞行妖精伤害会开放当次公开。自己的攻击造成伤害后回复 2 点，每次攻击最多一次。
- 灵乌路空：Mega Flare 选择一个场所并使其中所有玩家受 1 点；核热一局一次，先掷两骰，再选择结算或阻止，对点数和对应场所所有玩家造成 3 点。
- 八云紫：伤害为 8 或 9 时必须公开；攻击忽略射程和区域。删除旧版相邻移动能力。
- 幽幽子：可获得 X 个额外回合，X 为死亡玩家数；不是整局一次，也不是仅限回合开始按钮。
- 琪露诺：存在合法目标时必须攻击；伤害不低于 9 时可立即公开，公开后伤害归零。该效果可放弃。
- 永琳：跟随右邻；生命游戏在自己回合一局一次把任意玩家伤害设为 7；起死回生免疫博丽卡与永远亭效果，并可选择复制施加给其他人的相同效果；中天一局一次在回合开始改为跟随左邻。
- 辉夜：持有 4 件装备即胜；任意玩家死亡后可拿一件装备，若由辉夜击杀则可拿全部。均为可选。
- 神奈子：击杀最大 HP 至少 13 的角色获胜，或游戏在守矢神社结束时获胜；击杀最大 HP 不超过 12 后必须公开；回合开始没有扩建御柱时不能公开。扩建后且没有被强制公开时，终局地点条件扩展到整个神社区域。
- 小町：至少已有 `floor(玩家数/3)` 人死亡后，由自己的攻击击杀一人获胜；能力是自己受 2 点后再次攻击同一目标。
- 帕露西：第一个死亡或存活至只剩 2 人时获胜；回合开始若自己的伤害不是全场最低，可回复 1 点。

角色显示名修正：`蕾米莉亚`、`水桥帕露西`。

## 建议验收路径

1. 开局状态 `turn.player` 为空且出现 `choose_place` 时，玩家仍可通过 `legal_actions` 完成落位。
2. 在 move/area/attack 三个阶段分别确认能力按钮来自 `legal_actions`，而不是固定挂在某一步。
3. 打出灵摆，展示两次骰目并按选项移动。
4. 持有 Master Spark 时分别提交普通攻击与 `attack_all: true`，确认全体模式不会被序列化层删字段。
5. 发动灵乌路空核热，确认掷骰后才出现“结算/阻止”选择。
6. 触发一个可选卡牌/角色效果，确认 `pass` 可见且能继续结算。
7. 触发三月精后显示攻击免疫，并在持有者下次移动开始后清除。
8. 触发永琳复制怀表效果，确认额外回合队列及恢复玩家显示正确。

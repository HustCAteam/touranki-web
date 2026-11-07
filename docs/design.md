# Visual Constitution

[文档目录](README.md) · [素材归档与生成](assets.md)

This is a digital tabletop game, NOT a dashboard, admin panel,
mobile app, SaaS interface, or text browser game.

The primary interface is the game table itself.

## Fundamental rule

Represent game concepts spatially and visually whenever possible.

DO:

- play a card by interacting with the card
- choose a player by clicking their portrait / play area
- choose a token by clicking the token
- show health with tokens / tracks / visual counters
- show turn order spatially around the table
- show decks as physical stacks
- show discarded cards as a discard pile
- animate cards moving between meaningful locations

DO NOT:

- create an "Actions" panel containing buttons for game actions
- replace game objects with text rows
- open a modal for ordinary gameplay, except Eientei's requested target-first damage/heal choice
- put every state into a sidebar
- use buttons when the game object itself can be clicked
- make the user read paragraphs to understand the board state

UI chrome exists only for meta-functions:
settings, rules, log, reconnect, surrender, accessibility, etc.
If an interaction can be expressed by manipulating a game object,
do not create a button for it.

Current art-direction exceptions: one bottom-right RPG-style self character/spell HUD.
The portrait protrudes to the left of a left-borderless state card whose bottom
meets the screen edge. The information pane is 75% of its previous width
(404px → 303px at 1440px); the portrait remains 212px wide. Keep the information
pane no taller than the portrait and leave room for the centered hand.
Equipment, active effects and private Klein-card history appear as actual card faces,
not behind a details button. Small interface text keeps its original font sizes.
Opponent card positions mirror across the screen's vertical axis: an eight-player
table has five evenly spaced top seats and one side seat on each side at equal
height, slightly above the middle. Other counts follow the same symmetry.
Bookmark-shaped counters keep their clearance. Compact decks and discard stacks occupy
bottom left; unframed pending cards occupy bottom center. Handwritten counters
animate changes without adding HP/damage panels. The six field cards stay in one
horizontal row centered on the screen; their available band excludes seats and HUD.
Only necessary area/attack choices dim the background, with a reversible fade.
Legal objects remain visually unchanged: no added focus outlines or frames. Drawing
preserves only the eligible deck's top card; table instructions and skip/end-turn
controls stay bright. The hand stays above the dimming mask even while tilted or
hovered; legal action validation is unchanged. Dice reuse the original lively motion in one continuous window
from click through server result; attack results report authoritative effective damage.

Role details are a separate presentation component, not an enlarged thumbnail:
show the complete 560:806 card and let the drawer scroll its accompanying text.
The HUD and inspector share one Klein-memory renderer. Recorded handling declarations
identify giver and recipient but never claim hidden-condition truth; only authorized
private projections supply them. Pointer hover and keyboard focus expose the same
information, with Escape to dismiss.

The local tabletop role card also stays face-down until its authoritative revealed
state changes; private hover/details remain available to its owner.
Reactive spells use the authoritative pending response, not the active-use `usable`
flag. Show the confirmation label on the actionable spell; keep the prompt's
affirmative choice if no rendered spell owns it. Never hide the only acceptance
route, or expose a duplicate card/spell confirmation for the same reaction.

## Forbidden visual clichés

Unless explicitly required by the game's art direction:

- no glassmorphism
- no neon glow
- no purple/blue gradient backgrounds
- no glowing card borders
- no generic futuristic HUD
- no excessive rounded rectangles
- no nested panels inside panels
- no cards used merely as containers for unrelated UI
- no giant CTA buttons
- no gradient text
- no arbitrary shadows on every object
- no floating dashboard widgets
- no "premium SaaS" aesthetic

Before adding a label, badge, button, panel, or textual status,
ask whether position, shape, orientation, stacking, opacity,
animation, or another visual property can communicate it instead.

Before implementing any UI, produce an interaction map.

For every player action, list:

GAME INTENT
OBJECT BEING MANIPULATED
VISUAL REPRESENTATION
DIRECT INTERACTION
FEEDBACK

Do not introduce buttons or panels until this analysis is complete.

Phase 1
Only analyze references and existing game.

Phase 2
Produce one static visual prototype.
No game logic.

Phase 3
After visual approval, implement interactions.

1. Board Game Arena

不要学它“漂亮”。

BGA 有些游戏甚至算不上特别漂亮。

学它的信息组织。

BGA 官方开发指南甚至明确说不要把游戏元素藏到 dialog/menu 里。

这正好治你现在这个病。

1. Root Digital

学：

数字增强实体桌游，而不是重新发明一个 App。

中央地图仍然是地图，底部仍然是你的牌，棋子仍然真正在地图上移动。Dire Wolf 本身就是在做 Root 等实体桌游的数字适配。

1. Wingspan

它特别值得看的是：

UI decoration 很少压过游戏组件本身。

鸟牌、食物、蛋、栖息地本身就是视觉主体，而不是做成一堆“状态 widget”。它的数字版明确是原桌游的数字化实现。


## 图像呈现

- **实物卡面**：`public/cards/<id>.webp` 由 `scripts/build_card_assets.py` 从实体扫描生成（45 张卡牌、16 名角色，560px 宽 WebP）。桌面／横屏及详情中显示完整卡面；手机竖屏使用裁切缩略图。六张场所卡采用规则排版与场景插画，不冒充实体扫描件。
- **场景**：使用 `assets/sources/images/` 中指定插画，包括魔法之森的魔理沙与爱丽丝。桌面／横屏主体等比完整显示，同图 `cover + blur(12px)` 底层填满比例空隙；竖屏场所按短卡尺寸裁切主体。不留黑边、不使用椭圆遮罩，标题与说明区域覆盖局部暗渐变。
- **背景**：采用「命莲寺（深秘录）昼」，由 CSS 黑色渐变压暗，不改写原图。六张 `scene_<place>.webp` 与 `materials/table-background.webp` 统一由 `scripts/build_scene_assets.py` 生成。
- **固定图案**：共用卡背标题为「幻想郷闘乱記」，居中正六芒星配深浅棋格；卡背为 1120×1612 WebP，符卡印记为 512×512 透明 WebP。生成方法与依赖见[素材说明](assets.md)。

## 当前牌桌表现

- **桌面及横屏布局**：六张场地卡保留横排，整体相对屏幕水平居中，不随左侧牌堆偏移。对手角色卡沿画面中轴对称：八人局上方五席等距分布，左右各一席同高、位于中间偏上；其他人数按相同对称原则分配，本人仍在右下。三个紧凑牌堆在左下，弃牌区不侵入场地；底部中央留给待处理牌。宽度小于 960px 或高度小于 640px 的横屏按可用宽高降低密度，仍保留同一牌桌结构。
- **手机竖屏**：竖屏且宽度小于 960px 时使用单视口紧凑牌桌，不要求横转、不整页缩放或纵向滚动。七个对手以四列两行同时显示，六个场所为两列三行；底部首行放牌堆与手牌缩略图，下方放本人身份、体力、伤害、状态、两项能力及阶段操作。角色、场所、手牌和记录只显示裁切缩略图及关键文字，不铺开完整卡面；“手牌详情”与“角色详情”显式打开完整信息，查看不执行卡牌操作或公开身份。冗长状态、记录和多选项仅在各自区域内滚动，日志从顶部展开。
- **全屏应用**：PWA 声明 `display: fullscreen`、`orientation: any`。普通“进入全屏”保持设备方向；“应用显示”中的“横屏全屏”才尝试锁定横屏。只依据 Fullscreen、Screen Orientation 和 display-mode 能力，不按 UA 分支；拒绝或不支持时给出手动旋转／添加到主屏幕说明，不伪装全屏，也不阻挡竖屏牌桌。实际无地址栏及方向锁定能力取决于浏览器和系统。
- **浏览器适配**：视口启用 `viewport-fit=cover`，使用安全区间距与 `vh`→`dvh` 回退；固定文字自动放大策略，紧凑表单输入字号至少 16px，保留用户捏合缩放。卡牌悬停抬起仅用于支持精细指针悬停的设备，键盘焦点仍可查看说明；触摸点击不触发残留的 hover 面板。说明面板按 `visualViewport` 的可见范围定位，并随缩放、滚动和尺寸变化更新。
- **小字**：字号由各布局分别约束，不应用全局放大或缩小倍率。竖屏保留两项能力并排及独立操作列；桌面窄资料区可将能力改为单列，长内容在局部滚动。
- **数字**：HP、累计伤害、牌数与能力计数使用本地 Caveat 手写数字字体，增减时滚动过渡并给出方向提示；授权见 `public/fonts/OFL-Caveat.txt`。系统要求减少动态效果时不播放过渡。
- 开局保留原版拉幕、開宴标题与发牌展开，投掷恢复原版 `dice-roll-a`／`dice-roll-b` 动作。同一个骰窗由静止待掷原地切换为即时滚动，再接上权威结果；网络等待期间不隐藏、不重建窗口、不编造骰目。
- 移动、开局、攻击与地底蔷薇按公开 `dice_rolled` 播放骰目，不等移动／伤害完成；合计 7 先播放再开放选场所。
  地底蔷薇的 `roll_dice` 询问只能由持有者主动点击投掷，结果为 7 或无人受伤也显示骰子。
  攻击窗显示同次攻击的服务端实际伤害／回复，逐目标展示并保留 0；反应未完成时显示等待结算，完成后沿用原骰目，不再次投掷。
- **合法操作引导**：仅在场所、攻击阶段的必要选择中启用。抽牌只保留合法牌堆最上方卡牌的正常亮度，其他牌堆、侧边叠层与弃牌堆渐暗；选择玩家时保留其角色卡、书签数字与棋子。没有额外描边或高亮框。手牌始终位于聚焦遮罩之上，牌面、旋转和悬停抬起都不被压暗；棋盘上方状态文字与跳过／不攻击按钮也保持明亮。明暗切换有双向渐变，并跟随布局、缩放与滚动，不遮挡点击。
- **悬停解释**：`data-tip` 覆盖骰目、伤害、區域、装备、命莲寺、審判、公開規則等名词与机制，
  并按审核清单逐段保留条件色、数值色与自定义色；
  原纯蓝色描述统一使用天蓝色 `#87ceeb`，审核清单与游戏文案同步。
- **角色与终局**：桌面模式下，本人唯一角色卡在右下状态卡左侧放大展示；未公开时桌面显示卡背，仅在本人的悬停和详情中查看私有正面，公开后才翻正。资料区保持此前的 75% 宽度（1440px 视口由 404px 改为 303px），角色卡仍为 212px，整体最多 499px。状态框不画左边框，下沿贴屏幕底边；桌面高度不超过角色卡，避免挡住场所。HP／伤害仅保留彩色手写数字，不加底框；審判、装备、生效牌与命莲寺记录都在状态卡内，记录直接展示缩略牌面，不设独立“详情”入口。其他玩家的数字采用书签样式。竖屏裁切图像，但保留原有正背面翻转与公开规则。双击或按 Enter 仍公开身份；终局全员角色保持正面，刷新或迟到的旧快照不能翻回卡背。
- **查看角色**：悬停查看规则，点击无当前操作的座席或棋子打开详情；竖屏另提供本人的“角色详情”按钮。详情卡面按 `560:806` 完整显示，规则文字随抽屉滚动，不沿用缩略卡高度；他人身份未公开时只显示共用卡背与公开信息，不渲染其角色或私有记录。
- **手牌、待处理牌与装备**：桌面／横屏手牌不设边框、标题或空槽，抽到后自然收在屏幕底部中央，多张牌按扇形叠放；悬停展开后可点击主动打出，进入目标选择时再拖给玩家。竖屏改为小图、名称和独立的详情按钮，原有点击／拖放操作保留。空手牌不渲染占位卡或详情按钮。装备和本人可见的命莲寺记录在状态卡内横排缩略牌面。
  抽牌、转交、弃牌分段播放；队列等待真实飞行动画完成，后台暂停或滚动不再直接丢弃该段。
  神社功能牌仍按抽后结算，只在等待选择期间暂留，回应结算后进入弃牌堆；命莲寺白牌则进入本人私有手牌，可跨回合保留，只有 Core 下发 `play_card` 合法动作时才能主动打出。命莲寺记录是独立的私有历史，不等同于当前手牌，也不能从记录再次使用。
  收到或直接抽取但未入手的临时牌拥有独立牌面和动画端点；已有同名持牌始终保留可见，
  临时牌结算只移除本次实例。普通持牌交付仍使用首份副本的提交前姿态，新持牌抽取落在新增末槽。
  已处理的记录悬停或键盘聚焦后同时显示交付双方与收卡者宣言；HUD 和详情复用同一组件，Escape 可关闭说明。
- **测试 Bot**：“补满房间”补到房间定员，而非仅补到三人；已有真人或 Bot 时也按剩余座位补齐，满员后禁用。

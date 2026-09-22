# Visual Constitution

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
- open a modal for ordinary gameplay
- put every state into a sidebar
- use buttons when the game object itself can be clicked
- make the user read paragraphs to understand the board state

UI chrome exists only for meta-functions:
settings, rules, log, reconnect, surrender, accessibility, etc.
If an interaction can be expressed by manipulating a game object,
do not create a button for it.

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

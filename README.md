# Touranki Web

幻想乡闘乱记的浏览器客户端和首要发行形态 PWA。它只接收当前观察者有权看到的投影，不持有完整秘密状态，也不在客户端自行裁决规则。

```bash
corepack enable
pnpm install
pnpm check
pnpm dev
```

当前 PWA 能安装并缓存应用外壳；断网多人游戏、离线权威引擎、推送通知和正式部署尚未实现。跨仓版本与任务入口见 [touranki-project](https://github.com/HustCAteam/touranki-project)。

DEMO-001 已提供原创 SVG 牌桌、一人加三名机器人、地图/术牌/攻击、秘密情报、结算、刷新恢复及手机布局。
所有规则为项目原创简化，非原作定稿。前端只消费 `@hustcateam/protocol@0.2.0`，不导入领域引擎。

四仓上层目录执行 `node touranki-project/scripts/demo.mjs` 可同时启动前后端。
PWA 与浏览器验收须先 `pnpm build`，再用启动器的 `--production` 模式。
安装 Playwright Chromium 后 `pnpm test:e2e` 运行真实浏览器验收；也支持 `CHROME_PATH` 指定已有 Chrome。
生成截图不入库。`src/art.tsx` 的占位插图为项目原创 SVG。

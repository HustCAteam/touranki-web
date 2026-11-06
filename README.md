# Touranki Web

《幻想郷闘乱記》的浏览器客户端，支持 PWA。游戏规则和隐藏信息由 Core／Server 管理；本仓库负责牌桌、交互及素材。

线上入口：[touranki.1037.games](https://touranki.1037.games/)；Compose 发布方式与后端重启限制见 [Server 生产部署](https://github.com/HustCAteam/touranki-server/blob/go_dev_server/docs/server.md#生产部署)。

服务器源码工作树为 `/root/touranki/touranki-web`（`main` 分支）；`/root/touranki/web` 仅保存已部署静态产物，不是源码仓库。修改源码后先提交并推送现有 GitHub 仓库，再按部署说明发布。

## 启动

需要 Node.js **22.12–26.x**、pnpm **11.3**；运行检查还需 Python 3（`python` 命令）。先按 [Server 说明](https://github.com/HustCAteam/touranki-server/blob/go_dev_server/README.md)启动后端，再在本目录执行：

```bash
pnpm install
pnpm dev
```

打开 `http://127.0.0.1:5173`。默认代理后端 `http://127.0.0.1:8080`；其他地址使用 `TOURANKI_SERVER_URL=http://主机:端口 pnpm dev`。

填名号入席 → 创建或加入房间 → 全员准备 → 房主开始。可用多个标签页或测试 Bot 联调；身份按标签页保存。

手机竖屏使用单屏缩略牌桌，完整卡面通过“手牌详情／角色详情”查看；横屏保留桌面牌桌。顶部“进入全屏”保持当前方向，“应用设置”提供横屏全屏和添加到主屏幕说明。PWA 请求全屏但不强制横屏；全屏及方向锁定受浏览器／系统支持限制，不支持时仍可直接游玩。

在“应用设置”的“背景音乐”中点播放即可听默认曲目《云流》（雲流れ，みかん箱／Foxtail-Grass Studio）。也可以选择本机的音频或带音轨的 MP4 循环播放。文件仅在当前标签页中读取，刷新后恢复默认曲目。

## 构建与检查

```bash
pnpm check                   # 文案校验、类型检查、测试、生产构建
pnpm build                   # 仅构建，产物在 dist/
pnpm exec vite preview       # 本地预览构建产物，默认端口 4173
```

## 注意事项与已知问题

- 正式部署需同时代理 `/api` 的 HTTP／WebSocket；PWA 需要 HTTPS 或本机安全环境。
- PWA 只缓存公共外壳，不支持离线多人游戏或推送；手机布局已完成跨浏览器模拟验收，真实 iOS／Android 的软键盘、安全区和安装仍需真机验证。
- 原始素材（含未使用图片和 PSD）收录在 `assets/sources/`，不随发布包自动分发；对外使用前须核实各自授权。
- 扩展卡素材已收录，规则尚未接入对局。

## 文档

- [文档导航](docs/README.md)
- [素材归档与生成](docs/assets.md) · [文字审核](docs/review.md)
- [开发与接口](docs/development.md) · [视觉与交互规范](docs/design.md)
- [测试与验收](docs/testing.md) · [历史档案](docs/archive/README.md)

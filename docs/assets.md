# 素材归档与生成

[文档目录](README.md) · [卡面文字审核](review.md)

## 入库范围

全部原图都保留，不按当前是否使用筛选；原文件名、目录和文件字节不变。

| Web 内路径 | 内容 | 数量 |
| --- | --- | --- |
| [`assets/sources/images/`](../assets/sources/images/) | 六处场景的全部候选插画、背景、官方标记图片、AI 图 | 60 张 |
| [`assets/sources/资源卡/`](../assets/sources/资源卡/) | 普通卡面、原画、28 个分层 PSD；`_extracted/` 保留原始数据与 OCR | 105 份图像／设计文件 + 4 份 JSON |
| [`assets/sources/卡面和卡背/`](../assets/sources/卡面和卡背/) | 角色卡、扩展卡、卡背及未使用变体 | 64 张 |

合计 **229 份图像／设计文件和 4 份 JSON，354,806,469 字节**。原件不放进 `public/`，不会自动进入 Vite 发布包或 PWA 缓存；网页只使用 `public/` 中的发布产物。

[导入清单](../assets/source-manifest.json)记录每个来源、仓库内路径、字节数与 SHA-256。原始 `images.7z` 和 `卡面和卡背.zip` 已核对，没有未导入的独有图片；清单保留压缩包及成员的校验信息，不重复存储压缩包。仅排除 `__MACOSX`、`.DS_Store`、资源分叉与 Python 缓存等非素材文件。

抽取 JSON 中的 `source` 字段保留历史来源路径，生成器相对于 `assets/sources/` 解析。扩展素材已入库，但不因此自动加入可发牌集合或实现扩展规则。

项目自制图标的 PNG／SVG 原件另存于 [`assets/icons/`](../assets/icons/)，不属于上述导入清单。旧版的 25 张纯插画和 6 张场景 WebP 原样移入 [`assets/retired/cards/`](../assets/retired/cards/)，保留素材但不再发布或由当前生成器导出。

## 发布图片与体积

当前发布 **75 张 WebP 和 1 张 iOS 专用 PNG**，不修改源素材或降低完整卡面的文字质量：

| 内容 | 导出策略 |
| --- | --- |
| 45 张普通卡、16 张角色完整卡面 | 560px 宽、WebP quality 80；本轮文件字节不变 |
| 六处场景与背景 | 保持构图和尺寸，最长边上限 2048px；从原件导出 sRGB WebP，quality 84 |
| 四种卡背 | 保持 1120×1612，WebP quality 90，避免以无损格式存储细微纸纹 |
| 透明符卡印记 | 512×512 无损 WebP，保留透明边缘 |
| 应用图标 | 192／512px 无损 WebP，像素与原 PNG 一致 |
| Apple Touch Icon | 单独保留 `apple-touch-icon.png`（14,605 字节），兼容 iOS 添加到主屏幕 |

2026-10-09 本地生产构建，未计算传输压缩：发布图片 **8,871,113 → 4,036,187 字节（−54.50%）**；整个 `dist/` **11,240,574 → 6,405,289 字节（−43.02%）**。这是发布包体积，不代表每次打开页面都会下载全部资源，也不包括原件归档或 Git 历史。

Service Worker 公共缓存已更新为 `touranki-shell-v5`。同名图片更新时必须同步提升缓存版本；新 Worker 安装后，关闭旧标签页再打开即可激活并删除旧缓存。API 请求仍不进入缓存。

## 来源与使用注意

[场景原始说明](archive/images-notes.md)和[早期抽取记录](archive/extraction/overview.md)保留了素材提供时的描述。文件名中的作者、`official`／`scene` 标记仅保留来源信息，不能当作已核实的授权。

素材由项目现有资料导入，**重用／再分发许可尚未逐项核实**；对外发布前应按来源确认，不为这些文件补造统一许可。

## 重建运行时素材

以下命令在 Web 仓库根目录执行。需要 Python 3；图片生成器需要 Pillow，可在自己的 Python 虚拟环境中安装。卡面及审核生成还读取相邻 `../touranki-core` 的权威卡牌／角色定义，不再读取仓库外的图片目录。

```bash
python3 scripts/build_card_assets.py
python3 scripts/build_scene_assets.py
python3 scripts/build_app_icons.py
```

- `build_card_assets.py`：只生成 45 张已实现普通卡、16 张角色的完整 `public/cards/<id>.webp`；不再导出无页面引用的 `art_<id>.webp`。完整卡面不能用纯插画覆盖；名称匹配报告应人工核对。
- `build_scene_assets.py`：唯一负责六张 `scene_<place>.webp` 和 `materials/table-background.webp`，使用已选定的场景原图，保持主体比例并转换为 sRGB。卡面生成器不会覆盖场景。
- `build_app_icons.py`：从 `assets/icons/` 的原 PNG 生成两个无损 WebP 图标和一张兼容 iOS 的 PNG；manifest、favicon 和公共缓存同步使用这些发布路径。
- 运行时卡面来自实体扫描；六处场所采用独立插画与规则排版，不冒充实体扫描件。重建不会启用尚未实现的卡牌。

共用卡背、符卡印记由 Pillow 程序生成；另需安装 Noto Serif CJK 字体：

```bash
python3 scripts/build_table_materials.py --font /path/to/NotoSerifCJK-Regular.ttc
```

将字体路径替换为本机实际文件；脚本默认查找 `/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc`。共用卡背为 1120×1612 WebP，符卡印记为 512×512 WebP。本地 Caveat 数字字体的许可见 [`OFL-Caveat.txt`](../public/fonts/OFL-Caveat.txt)。

## 背景音乐

`public/audio/yunliu.m4a` 是《雲流れ》（云流），收录于みかん箱／Foxtail-Grass Studio 的《pastoral landscape》，编曲为ハム。音轨取自项目方提供的 MP4，项目方已确认可随本游戏分发。[曲目信息](https://music.163.com/song?id=785902)

## 审核数据

```bash
python3 scripts/build_card_review.py
python3 scripts/build_role_review.py
python3 scripts/build_reviewed_copy.py
```

默认重建保留 `public/card-review.json`、`public/role-review.json` 中已批准的人工校订；不要先删掉这些清单。审核台、颜色分段、导入校验和本机草稿流程见[卡面文字审核](review.md)。`pnpm check` 会检查批准文案与生成的 `src/reviewed-copy.ts` 一致。

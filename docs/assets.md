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

绯夜图稿在 [`assets/crimson/`](../assets/crimson/)，与历史导入清单分开。角色头像来自既有角色素材，完整卡面的发布质量不变。

| 内容 | 导出策略 |
| --- | --- |
| 45 张普通卡、16 张角色完整卡面 | 560px 宽、WebP quality 80；本轮文件字节不变 |
| 六处场景与背景 | 全彩母图上排博丽、永远亭、命莲寺，下排守矢、人类村落、魔法之森；每格 512px，内收 2px。大图与小景同源，宽屏与竖屏各有独立远景 |
| 头像和骰纹 | 逐角色标注取景，16 对头像与半身图；题签纹章、两张透明骰纹。身份不使用卡背 |
| 隐名与指引 | GPT Image 2 为本作生成的祭典狐面 `kitsune.webp` 与水墨笔触 `sumi.webp`。保留原图；发布时延展狐面两侧夜色，笔触按灰度提取透明度，界面另行着色 |
| 符卡发动 | GPT Image 2 为本作生成的金梅和纸 `baika.webp`；发布版缩至 1200×800。仅与玩家自己可见的角色立绘组合，不包含文字或身份信息 |
| 终局 | GPT Image 2 生成无字金月朱云底画 `tsukikage.webp`，原稿 1672×941，发布版使用不透明 WebP quality 86。人物单独叠放，底画不含角色。 |
| 四种卡背 | 保持 1120×1612，WebP quality 90，避免以无损格式存储细微纸纹 |
| 透明符卡印记 | 512×512 无损 WebP，保留透明边缘 |
| 应用图标 | 192／512px 无损 WebP，像素与原 PNG 一致 |
| Apple Touch Icon | 单独保留 `apple-touch-icon.png`（14,605 字节），兼容 iOS 添加到主屏幕 |

发布包与首次访问下载量不同。v7 外壳缓存按构建资源清单升级，API 和用户草稿不进入缓存。

## 来源与使用注意

[场景原始说明](archive/images-notes.md)和[早期抽取记录](archive/extraction/overview.md)保留了素材提供时的描述。文件名中的作者、`official`／`scene` 标记仅保留来源信息，不能当作已核实的授权。

素材由项目现有资料导入，**重用／再分发许可尚未逐项核实**；对外发布前应按来源确认，不为这些文件补造统一许可。

- 东方 Project 二次创作，原作：上海爱丽丝幻乐团。见[二次创作指南](https://touhou-project.news/guideline/)。绯夜六地、远景与骰纹使用本项目提供的新稿；旧网络场景只归档，不作为生成输入。原卡面和衍生头像仍须随原件复核授权。
- 标题与浮签排印使用 [Noto Serif CJK SC](../public/fonts/OFL-NotoSerifCJK.txt)，数字随正文。用 FontTools `pyftsubset` 从 NotoSerifCJK-Bold.ttc 和 NotoSerifCJK-Medium.ttc 的 SC 字面（索引 2）按界面用字分别生成 `public/fonts/serif.woff2` 和 `public/fonts/mincho.woff2`。
- [Casino Audio 1.1](https://kenney.nl/assets/casino-audio) 和 [Impact Sounds 1.0](https://kenney.nl/assets/impact-sounds) 为 Kenney CC0，逐文件对应及原许可证见 [audio/LICENSE.txt](../public/audio/LICENSE.txt)。移动、掠声、开局和弦及短音程为程序合成。安装 FFmpeg 后运行 `python3 scripts/build_audio_assets.py`，脚本从 `assets/audio/` 读取原包，缺少时下载并核对 SHA-256，导出 24 kHz 单声道 WAV。

## 重建运行时素材

以下命令在 Web 仓库根目录执行。需要 Python 3；图片生成器需要 Pillow，可在自己的 Python 虚拟环境中安装。卡面及审核生成还读取相邻 `../touranki-core` 的权威卡牌／角色定义，不再读取仓库外的图片目录。

```bash
python3 scripts/build_card_assets.py
python3 scripts/build_scene_assets.py
python3 scripts/build_app_icons.py
```

- `build_card_assets.py`：只生成 45 张已实现普通卡、16 张角色的完整 `public/cards/<id>.webp`；不再导出无页面引用的 `art_<id>.webp`。完整卡面不能用纯插画覆盖；名称匹配报告应人工核对。
- `build_scene_assets.py`：负责 `scene_<place>.webp`、`materials/` 下的全彩小景、远景、纹章、骰纹、隐名图及 `portraits/`。图集索引不是场上位置。卡面生成器不会覆盖场景。
- `build_app_icons.py`：从 `assets/icons/` 的原 PNG 生成两个无损 WebP 图标和一张兼容 iOS 的 PNG；manifest、favicon 和公共缓存同步使用这些发布路径。
- 运行时卡面来自实体扫描；六处场所采用独立插画与规则排版，不冒充实体扫描件。重建不会启用尚未实现的卡牌。

共用卡背、符卡印记由 Pillow 程序生成；另需安装 Noto Serif CJK 字体：

```bash
python3 scripts/build_table_materials.py --font /path/to/NotoSerifCJK-Regular.ttc
```

将字体路径替换为本机实际文件；脚本默认查找 `/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc`。共用卡背为 1120×1612 WebP，符卡印记为 512×512 WebP。

## 审核数据

```bash
python3 scripts/build_card_review.py
python3 scripts/build_role_review.py
python3 scripts/build_reviewed_copy.py
```

默认重建保留 `public/card-review.json`、`public/role-review.json` 中已批准的人工校订；不要先删掉这些清单。审核台、颜色分段、导入校验和本机草稿流程见[卡面文字审核](review.md)。`pnpm check` 会检查批准文案与生成的 `src/reviewed-copy.ts` 一致。

# Explainer Notebook

> 实验室方格纸手绘笔记风 · 单文件高清互动 HTML 演示网页 Skill（v2.2.1）  
> Single-file offline HTML explainer deck skill with lab-grid paper, 6 standard component specs, optional transparent multi-layer parallax hero tools, pure SVG vector morphing animations, hidden-by-default presenter cue badges, and dual-viewport automated headless QA.

适用于 **Google Antigravity / Claude Code / Codex / Cursor** 等支持 Agent Skills 的 AI 工具。把论文、工具实测、工作流对比或讲稿交给 AI，直接生成 **100% 离线可跑、零外部 CDN 依赖、零廉价 SaaS 卡片堆砌** 的 16:9 高清动态演示网页，特别适合录屏口播伴随演示、技术复盘与课堂/汇报展示。

## 核心特点（v2.2.1）

- **零依赖纯 SVG 默认主线（保持 v2.1 轻量）**：纯白底叠加 26px 淡蓝方格线，内容与 `pathLength="1"` 纯矢量连续变形 SVG 动画直接在纸面呼吸；无生图环境的用户依旧 100% 零依赖跑通全部流程。
- **6 类标准组件 + 可选组件 ⑦ 速查卡**：内置 [component_cheatsheet.md](references/component_cheatsheet.md)，覆盖左右反差对照、纯矢量连续变形机理、实时步骤模拟器、动态生长手绘柱状图 + 三线表、真机高清截图标注、高对比可收藏提示词卡，以及可选的**首屏具象透明拆层轻视差页**，并附带实操视频精简 2 页结构等柔性选型参考。
- **透明拆层指南与纯本地切层/打包脚本**：内置 [parallax_hero_guide.md](references/parallax_hero_guide.md)（三阶拆层路由、通用 Prompt 模板与抠底/光效防溢出工艺备忘）与纯本地脚本 [scripts/prepare_parallax_layers.py](scripts/prepare_parallax_layers.py)（仅依赖 `Pillow` + `numpy`，提供 `split` 零成本白底洪泛切层与 `pack` 真 RGBA 校验、共享边界框裁切缩放、透明 WebP 压缩与蓝格纸回叠校验）。
- **演播触发词角标**：每页通过 `data-cue` 声明口播切页触发短语，默认完全隐藏（正式录屏零干扰），排练或演播时按 **`N`** 键切换显示/隐藏，切页自动同步更新，且在输入框聚焦时不误触发。
- **交付前自动画面质检（v2.2.1 双视口与碰撞/空白升级）**：内置零依赖 Node.js 质检脚本 [scripts/qa_deck.mjs](scripts/qa_deck.mjs)，自动探测 Playwright / Puppeteer 或系统 Chromium，支持 `--dual-viewport` / `--viewports 1440x810,1180x720` 双视口验收（并 100% 兼容单 `--viewport`），逐页检查文字密度、中部异常大块空白提示（`[dead_void]`，黄灯不阻断）、16:9 纵横向溢出、关键元素重叠碰撞（`[overlap]`，红灯阻断）、破图与外链 CDN、控制台报错、重复 ID、多页按钮串页、视差容器完整性与裁切溢出，以及单文件内联 `data:image/` 总字节预算告警（`--max-inline-image-kb`，默认 300 KB），并输出每页动画中段与终态截图。
- **100% 单文件离线自包含**：所有 CSS / JS / SVG / 图片全部内联，打开浏览器即看，零 404、零破图、零卡顿。

## 目录结构

```text
explainer-notebook/
├── SKILL.md                                # Skill 主指令（v2.2.1 工艺底线、组件选型、演播角标与双视口 QA 门禁）
├── references/
│   ├── component_cheatsheet.md             # 6 类标准组件 + 可选组件 ⑦（透明拆层轻视差）速查卡
│   ├── starter_template.html               # 轻量 16:9 整屏翻页、方格纸底座与 N 键演播触发词角标模板
│   ├── vector_story_engine.md              # 纯矢量连续变形 SVG 动画引擎与可换皮角色骨骼
│   ├── illustration_prompt_guide.md        # 可选纯白底无字手绘插画提示词规范
│   └── parallax_hero_guide.md              # 可选透明拆层轻视差三阶路由、通用 Prompt 与工艺备忘
└── scripts/
    ├── prepare_parallax_layers.py          # 本地透明拆层（split）与真 RGBA 校验打包（pack）脚本
    └── qa_deck.mjs                         # 交付前自动画面质检脚本（双视口、碰撞/空白提示、视差容器与图片体积检查）
```

## 快速安装

### 方式一：直接让你的 AI 帮你装（最省事）

在 Antigravity / Claude Code / Codex / Cursor 里直接发这句话：

> 帮我安装这个 GitHub Skill：`https://github.com/HenLuu/explainer-notebook`，放到当前工具对应的 skills 目录里。

### 方式二：CLI 一键安装

```bash
npx skills add HenLuu/explainer-notebook -g
```

### 方式三：手动克隆到对应 Skill 目录

```bash
# Google Antigravity
git clone https://github.com/HenLuu/explainer-notebook.git ~/.gemini/config/skills/explainer-notebook

# Claude Code
git clone https://github.com/HenLuu/explainer-notebook.git ~/.claude/skills/explainer-notebook

# Codex
git clone https://github.com/HenLuu/explainer-notebook.git ~/.codex/skills/explainer-notebook
```

## 怎么用

装好后，在对话里附上你的文章、实测数据、截图或口播稿，直接说：

> 用 `explainer-notebook` 帮我把这份内容做成一个 4–6 页的 16:9 动态演示 HTML 网页，核心流程变化用纯矢量 SVG 动画演示，保留我的真实数据，每页附上 `data-cue` 口播触发词，全部内联成单文件并在交付前跑一遍 `scripts/qa_deck.mjs` 质检。

### 准备可选透明视差图层（`scripts/prepare_parallax_layers.py`）

需要为首屏 Hero 或具象实物隐喻页制作 2–4 层透明视差图时使用（纯本地执行，仅需 `Pillow` 与 `numpy`）：

```bash
# 路径 A：白底无重叠简图 → 零成本本地洪泛去底 + 连通域自动切层 + 蓝格纸回叠校验图
python3 scripts/prepare_parallax_layers.py split \
  --input ./master_hero.png --out-dir ./layers_out --planes 3 --width 880 --quality 86 --emit-data-uris

# 路径 A（手动分组）：按连通域编号或归一化坐标框指定各层
python3 scripts/prepare_parallax_layers.py split \
  --input ./master_hero.png --out-dir ./layers_out --groups "1,2;3;4" --emit-data-uris

# 路径 B：模型直出的真透明 RGBA PNG → 校验透明度 + 共享边界框对齐裁切缩放 + 压成透明 WebP
python3 scripts/prepare_parallax_layers.py pack \
  --input ./raw_layers --out-dir ./packed_layers --pad 16 --width 880 --quality 86 --emit-data-uris
```

### 运行自动画面质检脚本（`scripts/qa_deck.mjs`）

需要 Node.js 22+（或已安装 Playwright / Puppeteer）以及本机任意 Chromium 内核浏览器（Chrome / Chromium / Edge / Playwright 缓存浏览器，支持通过 `--browser` 或 `CHROME_PATH` 指定）：

```bash
# 推荐：交付前跑标准 16:9 + 窄屏/侧栏双视口质检（输出 ./qa-shots/1440x810 与 ./qa-shots/1180x720）
node scripts/qa_deck.mjs ./deck.html --dual-viewport --out-dir ./qa-shots

# 自定义多视口 + 调整单屏字数、内联图片预算与中部空白提示阈值 + 输出 JSON 结构化报告
node scripts/qa_deck.mjs ./deck.html --viewports 1440x810,1180x720 --max-chars 220 --max-inline-image-kb 300 --max-void-ratio 0.36 --json

# 兼容单视口调用（截图直接输出到 --out-dir）
node scripts/qa_deck.mjs ./deck.html --viewport 1440x810 --out-dir ./qa-shots

# 显式指定浏览器路径
CHROME_PATH="/path/to/chromium" node scripts/qa_deck.mjs ./deck.html --dual-viewport
```

- 所有视口均无红灯硬伤时退出码为 `0`；任一视口存在溢出截断、关键元素重叠碰撞（`[overlap]`）、视差容器异常/溢出、破图、外链 CDN、控制台/页面报错、重复 ID 或多页串页等任意硬伤时退出码为 `1`。
- 单文件内联 `data:image/` 总字节数超出 `--max-inline-image-kb`（默认 `300 KB`）时输出 `[WARN] [inline_image_budget]`，激活页中部出现异常大块连续空白带时输出 `[WARN] [dead_void]`（可用 `--max-void-ratio` 微调或置 `0` 关闭），均为黄灯提示、不阻断退出码。
- 截图输出目录默认生成每页的 `slide-XX-mid.png`（约 400ms 动画中段）与 `slide-XX-end.png`（约 1000ms 动画终态）；多视口模式下自动按 `<W>x<H>/` 分目录存放，便于交付前目视抽查。

## 开源协议

[MIT License](LICENSE) · Author: 横侓 ([@HenLuu](https://github.com/HenLuu))

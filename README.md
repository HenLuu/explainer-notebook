# Explainer Notebook

> 实验室方格纸手绘笔记风 · 单文件高清互动 HTML 演示网页 Skill（v2.1）  
> Single-file offline HTML explainer deck skill with lab-grid paper, 6 standard component specs, pure SVG vector morphing animations, hidden-by-default presenter cue badges, and automated headless QA.

适用于 **Google Antigravity / Claude Code / Codex / Cursor** 等支持 Agent Skills 的 AI 工具。把论文、工具实测、工作流对比或讲稿交给 AI，直接生成 **100% 离线可跑、零外部 CDN 依赖、零廉价 SaaS 卡片堆砌** 的 16:9 高清动态演示网页，特别适合录屏口播伴随演示、技术复盘与课堂/汇报展示。

## 核心特点（v2.1）

- **开放方格纸 + 统一手绘墨线**：纯白底叠加 26px 淡蓝方格线，内容与动画直接在纸面呼吸，告别千篇一律的紫色渐变和圆角卡片墙。
- **6 类标准组件速查卡（v2.1 新增）**：内置 [component_cheatsheet.md](references/component_cheatsheet.md)，覆盖左右反差对照、纯矢量连续变形机理、实时步骤模拟器、动态生长手绘柱状图 + 三线表、真机高清截图标注与高对比可收藏提示词卡，既锁住版式与密度下限，又保留每期创意位。
- **纯矢量连续变形 SVG 动画**：用 `pathLength="1"` 自绘线条与物理状态联动表现因果反转、流程改造与资源变化，拒绝静态大图切片弹窗。
- **演播触发词角标（v2.1 新增）**：每页通过 `data-cue` 声明口播切页触发短语，默认完全隐藏（正式录屏零干扰），排练或演播时按 **`N`** 键切换显示/隐藏，切页自动同步更新，且在输入框聚焦时不误触发。
- **交付前自动画面质检（v2.1 新增）**：内置零依赖 Node.js 质检脚本 [scripts/qa_deck.mjs](scripts/qa_deck.mjs)，自动探测 Playwright / Puppeteer 或系统 Chromium，逐页检查文字密度、16:9 纵横向溢出、破图与外链 CDN、控制台报错、重复 ID 与多页按钮串页，并自动输出每页动画中段与终态截图。
- **100% 单文件离线自包含**：所有 CSS / JS / SVG / 图片全部内联，打开浏览器即看，零 404、零破图、零卡顿。

## 目录结构

```text
explainer-notebook/
├── SKILL.md                                # Skill 主指令（v2.1 工艺底线、组件选型、演播角标与 QA 门禁）
├── references/
│   ├── component_cheatsheet.md             # 6 类实验室方格纸标准组件速查卡（版式/字数预算/代码骨架/避坑）
│   ├── starter_template.html               # 16:9 整屏翻页、方格纸底座与 N 键演播触发词角标模板
│   ├── vector_story_engine.md              # 纯矢量连续变形 SVG 动画引擎与可换皮角色骨骼
│   └── illustration_prompt_guide.md        # 可选纯白底无字手绘插画提示词规范
└── scripts/
    └── qa_deck.mjs                         # 交付前自动画面质检脚本（5 类检查 + 动画中段/终态截图）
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

### 运行自动画面质检脚本（`scripts/qa_deck.mjs`）

需要 Node.js 22+（或已安装 Playwright / Puppeteer）以及本机任意 Chromium 内核浏览器（Chrome / Chromium / Edge / Playwright 缓存浏览器，支持通过 `--browser` 或 `CHROME_PATH` 指定）：

```bash
# 标准 1440×810 质检并导出中段/终态截图到指定目录
node scripts/qa_deck.mjs ./deck.html --out-dir ./qa-shots

# 使用 1280×720 演播视口 + 调整单屏字数告警阈值 + 输出 JSON 结构化报告
node scripts/qa_deck.mjs ./deck.html --viewport 1280x720 --max-chars 220 --json

# 显式指定浏览器路径
CHROME_PATH="/path/to/chromium" node scripts/qa_deck.mjs ./deck.html
```

- 无红灯硬伤时退出码为 `0`；存在溢出截断、破图、外链 CDN、控制台/页面报错、重复 ID 或多页串页等任意硬伤时退出码为 `1`。
- 截图输出目录默认生成每页的 `slide-XX-mid.png`（约 400ms 动画中段）与 `slide-XX-end.png`（约 1000ms 动画终态），便于交付前目视抽查。

## 开源协议

[MIT License](LICENSE) · Author: 横侓 ([@HenLuu](https://github.com/HenLuu))

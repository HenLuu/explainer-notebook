# Explainer Notebook

> 实验室方格纸手绘笔记风 · 单文件高清互动 HTML 演示网页 Skill  
> Single-file offline HTML explainer deck skill with lab-grid paper, pure SVG vector morphing animations, interactive simulators, and hand-drawn charts.

适用于 **Google Antigravity / Claude Code / Codex / Cursor** 等支持 Agent Skills 的 AI 工具。把论文、工具实测、工作流对比或讲稿交给 AI，直接生成 **100% 离线可跑、零外部 CDN 依赖、零廉价 SaaS 卡片堆砌** 的 16:9 高清动态演示网页，特别适合录屏口播伴随演示、技术复盘与课堂/汇报展示。

## 核心特点

- **开放方格纸 + 统一手绘墨线**：纯白底叠加 26px 淡蓝方格线，内容与动画直接在纸面呼吸，告别千篇一律的紫色渐变和圆角卡片墙。
- **纯矢量连续变形 SVG 动画**：用 `pathLength="1"` 自绘线条与物理状态联动表现因果反转、流程改造与资源变化，拒绝静态大图切片弹窗。
- **按叙事职责混搭组件**：开放剧场动画、实时物理交互模拟器、动态生长手绘柱状图 + 学术三线表、高清 Retina 实证原图自由组合。
- **100% 单文件离线自包含**：所有 CSS / JS / SVG / 图片全部内联，打开浏览器或嵌入侧边栏即看，零 404、零破图、零卡顿。
- **16:9 整屏翻页**：原生支持方向键、数字键、按钮与防抖滚轮整屏切换，每一幕锁死 `100vh` 完整构图，天然适配录屏。

## 目录结构

```text
explainer-notebook/
├── SKILL.md                                # Skill 主指令（工艺底线、媒介分工与验收标准）
└── references/
    ├── starter_template.html               # 16:9 整屏翻页与实验室方格纸起步骨架
    ├── vector_story_engine.md              # 纯矢量连续变形 SVG 动画引擎与可换皮角色骨骼
    └── illustration_prompt_guide.md        # 可选纯白底无字手绘插画提示词规范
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

> 用 `explainer-notebook` 帮我把这份内容做成一个 4–6 页的 16:9 动态演示 HTML 网页，核心流程变化用纯矢量 SVG 动画演示，保留我的真实数据，全部内联成单文件离线可打开。

## 开源协议

[MIT License](LICENSE) · Author: 横侓 ([@HenLuu](https://github.com/HenLuu))

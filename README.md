# Explainer Notebook

> 双模手绘视觉讲解引擎 Skill（v2.3.0）· 一源双出：日常交互 HTML 讲解网页 + HyperFrames 4K 手绘动画视频  
> Open-source dual-mode visual explainer engine with a pluggable style-card layer (`styles/`): single-file offline interactive HTML decks (Mode A) + deterministic GSAP/HyperFrames 4K hand-drawn videos (Mode B).

适用于 **Google Antigravity / Claude Code / Codex / Cursor** 等支持 Agent Skills 的 AI 工具。采用 **「通用开源底层引擎（80% 复用）+ 上层可插拔风格卡（`styles/`）」** 两层架构：同一套确定性纯矢量 SVG 场景与物理动效，既能产出 **100% 离线可跑的单文件点击交互 HTML**，也能直接接入 `oil-subtitle` 毫秒级时间轴一次性渲染 **真 4K（3840×2160, 30fps）手绘动画视频**。

## 核心特点（v2.3.0）

- **一源双出双模引擎**：
  - **模式 A（交互 HTML）**：完全兼容 v2.2.1 零依赖纯 SVG 体系，支持点击 / 空格 / 方向键逐拍触发流畅动效、6 类基础组件 + 可选组件 ⑦（透明拆层轻视差）、`N` 键隐藏式演播触发词角标与 `scripts/qa_deck.mjs` 双视口质检。
  - **模式 B（HyperFrames 4K 视频）**：同一套 `renderScene(t)` 物理动画接入 GSAP 暂停时间轴，配合开源素材预处理脚本、内置纸质动效字幕与章节进度条（含 1+2 混拼 `--no-subtitles` 无字安全区开关）以及 `scripts/verify_video.py` 四步门禁，直出 4K MP4。
- **两层架构与可插拔风格卡（`styles/`）**：
  - 内置两张风格卡：[实验室方格纸经典风](styles/lab-grid-classic.md)（默认）与 [Freehand 手绘剧场风](styles/freehand-theatre.md)（可选，含物理拟人形变、机械传送带/活板门、和纸胶带/红图钉真机证据与纸质浮标字幕；**角色造型与道具每期按题材自由变化，不锁死固定 IP**）。
  - 未来扩展新视觉风格只需新增 `styles/<style>.md`，底层脚本与双模时钟 100% 复用（见 [styles/README.md](styles/README.md)）。
- **完整开源工具链（零私密路径 / 零绑定）**：
  - `scripts/prep_portrait.py`：普通视频或 `.screenstudio` 包人像预处理（可配镜像、裁切、柔光、磨皮锐化、FPS 与音频提取）。
  - `scripts/slice_retina.py`：高分录屏 Retina 无放大清晰切片，原生支持像素/归一化裁切、JSON 批量清单及 `cua-driver`（Computer Use）录制目录衔接。
  - `scripts/subset_cjk_font.py`：自动扫描 HTML / 模板 / 字幕 JSON 中出现的全部汉字，从系统字库或指定字体抽取轻量 `.otf` / `.woff2` 子集。
  - `scripts/build_hyperframes_subtitles.py`：直接消费 `oil-subtitle` 产出的 `subtitle-transcript.json` + `subtitle-chapters.json`，生成纸质动效字幕与同风格章节进度条，支持 `--no-subtitles` / `showSubtitles=false` 一键切换 1+2 混拼无字安全区模式。
  - `scripts/verify_video.py`：模式 B 四步验收（`hyperframes lint` 0 error → 关键帧抽图目视防遮挡 → 预览提示 → 真 4K `ffprobe` 与 `ffmpeg ebur128` 响度检查）。

## 目录结构

```text
explainer-notebook/
├── SKILL.md                                      # Skill 主指令（v2.3.0 双模架构、组件选型、工具链与双门禁）
├── styles/                                       # 可插拔风格卡层（新增风格只需加 1 份 .md）
│   ├── README.md                                 # 风格卡扩展与积木混搭说明
│   ├── lab-grid-classic.md                       # 风格卡 1：实验室方格纸经典讲解风（默认）
│   └── freehand-theatre.md                       # 风格卡 2：Freehand 手绘小剧场风（可选）
├── references/
│   ├── dual_mode_engine.md                       # 一源双出 SVG + GSAP 时钟规范、字幕模式与四步视频验收
│   ├── component_cheatsheet.md                   # 6 类标准组件 + 可选组件 ⑦（透明拆层轻视差）速查卡
│   ├── starter_template.html                     # 模式 A：16:9 整屏翻页、逐拍交互时钟与 N 键演播角标模板
│   ├── hyperframes_starter/                      # 模式 B：HyperFrames 4K 根合成、舞台与纸质字幕骨架
│   │   ├── hyperframes.json
│   │   ├── index.html
│   │   └── compositions/{stage.html, captions.html}
│   ├── vector_story_engine.md                    # 纯矢量连续变形 SVG 动画引擎与双模时钟桥接
│   ├── illustration_prompt_guide.md              # 可选纯白底无字手绘插画提示词规范
│   └── parallax_hero_guide.md                    # 可选透明拆层轻视差三阶路由与工艺备忘
└── scripts/
    ├── qa_deck.mjs                               # 模式 A 自动画面质检（双视口、碰撞/空白、视差容器与体积检查）
    ├── prepare_parallax_layers.py                # 组件 ⑦ 本地透明拆层（split）与真 RGBA 打包校验（pack）
    ├── prep_portrait.py                          # 通用人像预处理（支持普通视频与 .screenstudio 包）
    ├── slice_retina.py                           # Retina 真机清晰切片（不强行放大；支持 JSON 清单与 cua-driver）
    ├── subset_cjk_font.py                        # 中文字库按需自动子集化（输出轻量 .otf / .woff2）
    ├── build_hyperframes_subtitles.py            # 消费 oil-subtitle JSON 生成纸质动效字幕与章节进度条（含无字开关）
    └── verify_video.py                           # 模式 B 四步验收（lint -> 关键帧抽图 -> 预览 -> 4K + ebur128 响度）
```

## 快速安装

### 方式一：直接让 AI 安装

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

## 常用脚本命令速查

### 模式 A：单文件交互 HTML 质检与可选拆层

```bash
# 双视口自动画面质检（1440x810 + 1180x720）
node scripts/qa_deck.mjs ./deck.html --dual-viewport --out-dir ./qa-shots

# 可选组件 ⑦：透明视差图层本地切层 / 真 RGBA 校验打包
python3 scripts/prepare_parallax_layers.py split --input ./master_hero.png --out-dir ./layers --planes 3 --emit-data-uris
python3 scripts/prepare_parallax_layers.py pack  --input ./raw_layers --out-dir ./packed --width 880 --emit-data-uris
```

### 模式 B：HyperFrames 4K 动画视频流水线

```bash
# 1. 人像预处理（支持普通视频或 .screenstudio 工程包）
python3 scripts/prep_portrait.py \
  --input ./raw/demo.screenstudio --output ./project/assets/media/webcam.mp4 \
  --aspect 1:1 --size 720 --fps 30 --mirror \
  --extract-audio ./project/assets/media/voice.wav

# 2. Retina 真机清晰切片（不强行放大；支持 cua-driver 录制目录或 JSON 批量清单）
python3 scripts/slice_retina.py \
  --input ./raw/screen.mp4 --output ./project/assets/media/ui_slice.mp4 \
  --start 2.5 --duration 5.0 --crop 1262:788:120:96 --fps 30

# 3. 消费 oil-subtitle 产物生成内置纸质动效字幕 + 章节进度条
#    （纯工作流二模式；追加 --no-subtitles 即切换为 1+2 混拼无字安全区模式）
python3 scripts/build_hyperframes_subtitles.py \
  --transcript ./work/subtitle-transcript.json \
  --chapters ./work/subtitle-chapters.json \
  --style freehand-theatre \
  --out-html ./project/compositions/captions.html

# 4. 按工程实际字符抽取轻量中文字库子集
python3 scripts/subset_cjk_font.py \
  --scan ./project/index.html ./project/compositions ./work/subtitle-transcript.json \
  --family Hannotate --weight W7 \
  --output ./project/assets/fonts/HandBold.otf --css-family HandLocal --emit-css

# 5. 真 4K 渲染 + 四步门禁验收（lint -> 关键帧抽图 -> 4K 参数 -> ffmpeg ebur128 响度）
hyperframes render ./project --resolution 4k --quality delivery --fps 30 -o ./out/delivery_4k.mp4
python3 scripts/verify_video.py --project ./project --video ./out/delivery_4k.mp4 --at 1.0,4.5,8.0 --out-dir ./video-qa
```

## 开源协议

[MIT License](LICENSE) · Author: 横侓 ([@HenLuu](https://github.com/HenLuu))

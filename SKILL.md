---
name: explainer-notebook
description: 一源双出双模视觉讲解引擎（v2.3.0）：采用「通用开源底座 + 可插拔风格卡（styles/）」两层架构，同一套纯矢量手绘 SVG 与确定性时钟即可产出【模式 A】单文件离线交互 HTML 讲解网页（点击/空格/方向键逐拍动效、7 类标准组件、N 键演播触发词角标与双视口 qa_deck.mjs 质检）与【模式 B】HyperFrames 4K 手绘动画视频（消费 oil-subtitle 毫秒级时间轴与章节进度条、内置纸质浮标字幕与 1+2 混拼无字安全区开关、人像预处理、Retina 真机切片、中文字库按需子集化与四步视频质检门禁）。内置实验室方格纸经典风与 Freehand 手绘剧场风两张风格卡，主角造型与道具每期按题材自由变化。
---

# Explainer Notebook（双模手绘视觉讲解引擎 v2.3.0）

以 **「通用开源底座 + 可插拔风格卡（`styles/`）」** 两层架构，为论文精读、AI 工具实操、工作流拆解、科普对比与 4K 动画短片提供 **一源双出（Single-Source, Dual-Output）** 视觉生产能力：

- **模式 A（交互 HTML 讲解网页）**：100% 保留 v2.2.1 零依赖纯 SVG 单文件离线体系，支持鼠标点击 / 空格 / 方向键逐拍触发流畅动效、7 类标准组件（含可选透明拆层轻视差）、`N` 键隐藏式演播触发词角标与 `scripts/qa_deck.mjs` 双视口自动质检——适合日常讲解、独立分享与工作流一第一遍录屏操作。
- **模式 B（HyperFrames 4K 动画视频）**：同一套手绘 SVG 场景与物理动效积木由 GSAP 暂停时间轴驱动，直接消费 `oil-subtitle` 前半段定稿的 `subtitle-transcript.json` + `subtitle-chapters.json` 毫秒级时间轴，并配套人像预处理、Retina 真机切片、中文字库按需子集化、内置纸质浮标字幕/章节进度条（含 1+2 混拼 `--no-subtitles` 安全区开关）与 `scripts/verify_video.py` 四步门禁，一次性渲染真 4K（`3840×2160`, 30fps）MP4。

核心原则：**锁住工艺下限（笔触语言、确定性物理动效、清晰度与双模自动质检门禁），放开创意上限（风格卡自由选用或拆用积木，主角造型、视觉隐喻与道具每期按题材自由变化，不固定单一角色 IP）。**

---

## 1. 两层架构：通用底层 + 可插拔风格卡（`styles/`）

开工前先确定**输出模式（模式 A / 模式 B / 一源双出）**并选择一张**风格卡**（完整扩展说明见 [styles/README.md](styles/README.md)）：

| 层级 | 模块 | 说明 |
| :--- | :--- | :--- |
| **上层风格卡（按需插拔 / 积木混搭）** | [styles/lab-grid-classic.md](styles/lab-grid-classic.md) | **实验室方格纸经典讲解风**（默认）：纯白 `#ffffff` + 淡蓝方格线、利落墨线、高对比图表与对照页 |
| | [styles/freehand-theatre.md](styles/freehand-theatre.md) | **Freehand 手绘剧场风**（可选）：暖白格纸、物理弹性形变与 6fps 微颤、机械传送带/活板门、和纸胶带/红图钉真机证据、纸质浮标字幕（主角造型随题材自由设计） |
| **底层通用引擎（100% 复用）** | [references/dual_mode_engine.md](references/dual_mode_engine.md) | 一源双出 `renderScene(t)` + `createDualClock` / GSAP 时钟规范、素材脚本契约与四步视频质检 |
| | [references/component_cheatsheet.md](references/component_cheatsheet.md) | 6 类基础标准组件 + 可选组件 ⑦（透明拆层轻视差）版式与字数预算 |
| | [references/starter_template.html](references/starter_template.html) | 模式 A 16:9 整屏翻页、逐拍时钟与 `N` 键演播触发词角标底座 |
| | [references/hyperframes_starter/](references/hyperframes_starter/index.html) | 模式 B HyperFrames 根合成、舞台骨架与纸质字幕/章节进度条底座 |

- **默认启用与例外**：默认适用于所有视频配套讲解页、机制拆解网页与手绘动画视频；若用户当次明确指定其他视觉体系（如深色品牌官网风或纯幻灯片导出），按当次指定覆盖。

---

## 2. 按叙事职责选组件与媒介（模式 A / B 通用选型）

制作每一幕前，优先查阅 [component_cheatsheet.md](references/component_cheatsheet.md) 与当前选定的风格卡，按本页叙事职责选型并控制单屏信息密度：

| 叙事职责 | 推荐组件 / 积木 | 关键避坑提醒 |
| :--- | :--- | :--- |
| **旧痛点 vs 新方案、前后重构对比** | **① 左右反差对照页**（开放双栏 + 手绘虚线中缝，单栏 ≤ 60 字） | 避免给两栏套多层灰底圆角 SaaS 卡片；左右条目保持视觉平衡 |
| **机理演变、因果反转、流程改造、资源变化** | **② 纯矢量连续变形机理页**（零外框、`pathLength="1"` 自绘线条、物理状态联动，详见 [vector_story_engine.md](references/vector_story_engine.md)；可选配 `freehand-theatre` 传送带/活板门积木） | 避免拿静态 AI 大图切块弹窗或退化成纯文字框流程图；`renderScene(t)` 保持纯确定性 |
| **实时互动推演、参数变化、步进演示** | **③ 实时步骤模拟器页**（滑块 / 预设步骤按钮 + 实时计量条，严格容器作用域隔离） | 离页暂停并清理计时器；输入框聚焦时不劫持全局快捷键 |
| **实测基准对比、多维指标汇报** | **④ 动态生长手绘柱状图 + 学术三线表**（斜线 `hatch` / 点阵 `dots` / 主色实心 + 错峰生长） | `#rough` 滤镜仅限静态坐标轴与红圈，不挂在逐帧生长柱子上防掉帧 |
| **真实产品、论文原文、软件界面证据** | **⑤ 真机高清截图标注页**（模式 A 用百分比编号气泡；模式 B 可配 `scripts/slice_retina.py` 原生清晰切片 + `freehand-theatre` 和纸胶带/手绘红圈） | 保持原生可读尺寸、不强行放大防文字发糊；不给真图硬套伪手绘滤镜 |
| **方法论总结、可暂停截屏收藏模板** | **⑥ 高对比可收藏提示词卡**（墨线外框 + 结构化参数块 + 正文 ≥ 15px + 四周留白；或配红图钉便利贴） | 避免塞成 20 行 11px 密字墙，确保视频压缩后仍清晰可读 |
| **首屏 Hero 空间纵深 / 具象实物隐喻**（可选） | **⑦ 可选透明拆层轻视差页**（2–4 层真透明 WebP ≤ 150 KB + ≤ 24px 轻视差 + 前景 HTML/SVG HUD，见 [parallax_hero_guide.md](references/parallax_hero_guide.md)） | 仅作可选增强，不替代组件 ② 核心机理动画或改动组件 ⑤ 真机截图 |
| **可选具象氛围图**（非动态机理页） | 可参考 [illustration_prompt_guide.md](references/illustration_prompt_guide.md) 生成纯白底无字手绘插画 | 仅作静态辅助配图，图内严格零文字 |

---

## 3. 通用开源工艺底线（模式 A + 模式 B）

1. **一源双出确定性时钟**：同一核心动画优先写为纯函数 `renderScene(t)`——模式 A 由 [starter_template.html](references/starter_template.html) 内置 `createDualClock` 支持点击 / 空格 / 方向键平滑逐拍推进；模式 B 直接挂到 GSAP 暂停时间轴按帧步进（详见 [dual_mode_engine.md](references/dual_mode_engine.md)）。禁止在动画中混入 `Date.now()` 或未播种的 `Math.random()`。
2. **每页 `data-cue` 口播锚点 + `N` 键演播角标（模式 A）**：每页 `<section class="slide">` 写明简短 `data-cue`；角标默认隐藏，排练或录屏按 `N` 键切换显示/隐藏，切页自动同步，输入框聚焦时不误触发。
3. **开放纸面与清晰墨线**：主体内容与矢量动画直接在方格纸上呼吸；零黑话、独立可读，SVG 画布内优先用极简纯矢量图标替代依赖系统字体的彩色 Emoji。
4. **多页动画零串页、100% 离线自包含（模式 A）**：每页 DOM ID 全局唯一、事件按容器或专属 `data-*` 属性隔离；非激活页保持 `inert` / `visibility: hidden`；单文件 HTML 内联全部样式、脚本与图片，零外部 CDN。
5. **真机原生清晰度与中文字库子集化（模式 B）**：真机录屏统一用 `scripts/slice_retina.py` 按原生可读尺寸裁切（不强行放大）；自定义中文字体一律用 `scripts/subset_cjk_font.py` 按工程实际字符抽取轻量 `.otf` / `.woff2` 放入 `assets/fonts/`，避免超限或缺字。
6. **字幕双模式与底部安全区（模式 B）**：
   - **纯工作流二模式**：用 `scripts/build_hyperframes_subtitles.py` 直接消费 `oil-subtitle` 的 `subtitle-transcript.json` 与 `subtitle-chapters.json`，在唯一一遍 HyperFrames 4K 渲染中画入纸质动效字幕与同风格章节进度条。
   - **1+2 混拼模式**：传入 `--no-subtitles`（或在渲染时传 `--variables '{"showSubtitles":false}'`）关闭内置字幕与进度条，并确保主舞台核心内容留在 `y <= 910`（预留底部 `150px` 安全区），产出 4K 无字开场裸片供后续合流交 `oil-subtitle` 统一烧录。

---

## 4. 开源脚本工具箱（`scripts/`）与双模验收门禁

### 4.1 通用素材与字幕脚本

| 脚本 | 职责 | 典型用法 |
| :--- | :--- | :--- |
| `scripts/prepare_parallax_layers.py` | 组件 ⑦ 本地透明拆层（`split`）与真 RGBA 打包校验（`pack`） | `python3 scripts/prepare_parallax_layers.py pack --input ./raw_layers --out-dir ./packed --emit-data-uris` |
| `scripts/prep_portrait.py` | 人像轨预处理（支持普通视频或 `.screenstudio` 包目录，参数化镜像/裁切/柔光/磨皮锐化/FPS 与音频提取） | `python3 scripts/prep_portrait.py -i ./raw.screenstudio -o ./assets/media/webcam.mp4 --aspect 1:1 --size 720 --fps 30 --mirror` |
| `scripts/slice_retina.py` | 高分录屏 Retina 无放大清晰切片（支持像素/归一化裁切、JSON 批量清单与 `cua-driver` 录制目录衔接） | `python3 scripts/slice_retina.py -i ./capture.mp4 -o ./assets/media/ui.mp4 --start 2.0 --duration 5.0 --crop 1260:780:140:100` |
| `scripts/subset_cjk_font.py` | 扫描 HTML / 模板 / JSON 字幕用到汉字，自动探测系统字库（或 `--font`）抽取轻量 `.otf` / `.woff2` | `python3 scripts/subset_cjk_font.py --scan ./project ./subtitle-transcript.json --family Hannotate --weight W7 -o ./project/assets/fonts/HandBold.otf` |
| `scripts/build_hyperframes_subtitles.py` | 消费 `oil-subtitle` `subtitle-transcript.json` + `subtitle-chapters.json`，生成纸质动效字幕与章节进度条子合成（支持 `--no-subtitles` 与 `--pip-schedule`） | `python3 scripts/build_hyperframes_subtitles.py --transcript ./subtitle-transcript.json --chapters ./subtitle-chapters.json --style freehand-theatre --out-html ./project/compositions/captions.html` |

### 4.2 模式 A 自动验收门禁（`scripts/qa_deck.mjs`）

完成单文件交互 HTML 后，跑双视口质检（标准 `1440×810` + 窄屏/侧栏 `1180×720`）：

```bash
node scripts/qa_deck.mjs path/to/deck.html --dual-viewport --out-dir /tmp/deck-qa
```

- **红灯阻断（退出码非 0）**：16:9 纵横向溢出、关键元素重叠碰撞（`[overlap]`）、破图、外链 HTTP(S) CDN、控制台/页面报错、重复 DOM ID、多页按钮串页、视差容器图层缺失或内部裁切溢出。
- **黄灯提示（不阻断）**：单屏文字密度、中部异常大块空白（`[dead_void]`）、内联 `data:image/` 总字节预算（`[inline_image_budget]`，默认 300 KB）。
- 清零全部红灯项并逐张目视抽查 `slide-XX-mid.png` / `slide-XX-end.png` 后正式交付。

### 4.3 模式 B 四步自动验收门禁（`scripts/verify_video.py`）

完成 HyperFrames 工程后，严格按四步闭环验收：

1. **Step 1 · 零错误 Lint**：`hyperframes lint --json <project>` 确认 `errorCount == 0`；
2. **Step 2 · 关键帧抽图目视防遮挡**：`hyperframes snapshot` 导出关键时刻 PNG，实际查看确认字幕、PiP 人像、章节条、真机切片与主角零遮挡；
3. **Step 3 · 15 秒核心预览**：先以 `--quality draft` 预览核心片段踩点节奏，确认无误再跑全片 4K；
4. **Step 4 · 真 4K `delivery` 渲染与响度核验**：
   ```bash
   hyperframes render ./project --resolution 4k --quality delivery --fps 30 -o ./out/delivery_4k.mp4

   python3 scripts/verify_video.py \
     --project ./project \
     --video ./out/delivery_4k.mp4 \
     --at 1.0,4.5,8.0,11.5 \
     --out-dir /tmp/video-qa
   ```
   确认输出 `3840×2160`、`30 fps`、`ffmpeg ebur128` 综合响度合格且关键帧目视通过后正式交付。

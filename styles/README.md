# 可插拔风格卡目录（Pluggable Style Cards · v2.3.0）

Explainer Notebook 采用 **「通用开源底层引擎（80% 复用）+ 上层可插拔风格卡（`styles/`）」** 两层架构：

- **通用底层引擎（所有风格 100% 共享）**：
  - 一源双出时钟契约（`references/dual_mode_engine.md`：模式 A 点击/空格/方向键交互 HTML ↔ 模式 B HyperFrames + GSAP 4K 视频）；
  - 全部开源预处理与质检脚本（`scripts/qa_deck.mjs`、`scripts/prepare_parallax_layers.py`、`scripts/prep_portrait.py`、`scripts/slice_retina.py`、`scripts/subset_cjk_font.py`、`scripts/build_hyperframes_subtitles.py`、`scripts/verify_video.py`）；
  - `oil-subtitle` 毫秒级字幕与章节进度条消费管线及 1+2 混拼底部安全区开关。
- **上层风格卡（按题材选用或按积木自由混搭）**：
  - 风格卡只负责「纸面底纹、色彩词法、字体气质、机关与道具积木、镜头与运镜习惯」，不绑定底层脚本，也不锁死每期的角色 IP。

## 内置风格卡一览

| 风格卡 | 文件 | 视觉特征 | 优先适用场景 |
| :--- | :--- | :--- | :--- |
| **实验室方格纸经典讲解风**（默认） | [lab-grid-classic.md](lab-grid-classic.md) | 纯白底 `#ffffff` + `26px` 淡蓝方格线、利落黑墨线、荧光黄高光、高信息密度对比与图表 | 论文精读、工具与架构拆解、实测柱状图/三线表、日常交互演示与第一遍录屏 |
| **Freehand 手绘小剧场风**（可选） | [freehand-theatre.md](freehand-theatre.md) | 暖白纸 `#fdfcf8` + 淡蓝格纸、6fps 微颤手绘墨线、物理弹性形变、机械传送带/活板门机关、和纸胶带/红图钉真机证据、纸质浮标字幕 | 开场吸睛动画、机制一镜到底演示、4K 故事化科普与工具实测短片 |

> **积木按需拆用**：两张风格卡不必非此即彼。例如可以在 `lab-grid-classic` 主体页面里，单页借用 `freehand-theatre` 的「和纸胶带真机贴纸」或「红图钉便利贴」组件；也可以在 `freehand-theatre` 4K 视频结尾切入 `lab-grid-classic` 的斜线柱状图与提示词卡。

## 如何新增一张自定义风格卡

未来扩展新视觉体系（例如「黑板粉笔风」「蓝图工程制图风」「编辑部胶片笔记风」）时，无需修改底层任何脚本或时钟引擎，只需新增 1 份 `styles/<style-name>.md`，按以下 5 个小节编写即可直接接入双模引擎：

1. **视觉词法（Color & Surface Tokens）**：画布底色/底纹、主墨色、次灰、主强调色、警示/通过色、字体建议与字号层级。
2. **线型与质感规范**：描边粗细、圆头/方头、是否启用确定性 6fps Line Boil 或静默平滑线条。
3. **标志性组件与可选积木**：列出 3–5 个该风格独有的视觉构件（含 CSS / SVG 骨架片段与可调参数）。
4. **角色与道具自由度说明**：说明如何按当期题材自由替换主体形象与道具，不绑死单一 IP。
5. **双模适配建议**：说明在模式 A（交互 HTML）与模式 B（HyperFrames 4K，含底部 `150px` 安全区与字幕搭配）下的布局建议。

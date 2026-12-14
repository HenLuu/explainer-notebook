# 可选透明拆层轻视差制作指南（Parallax Hero Guide v2.2.1）

> **定位声明（纯可选增强）**：Explainer Notebook 的默认主线依然是 **100% 零依赖纯 SVG 矢量讲解体系（v2.1）**。即便没有图像生成环境，开源用户也可零依赖完整跑通全部 6 类基础组件与自动质检流程。本指南仅作为 **组件 ⑦（首屏具象透明拆层轻视差页）** 的可选扩展，在确实需要立体景深感的首屏或具象实物隐喻页时按需启用。

## 1. 适用边界与四条红线

| 场景类型 | 是否适用组件 ⑦ | 原因与替代方案 |
| :--- | :---: | :--- |
| **首屏 Hero 具象开篇 / 空间纵深隐喻页**（如工作台、架构立体分层、实验装置） | 适用 | 2–4 层透明插画配合 ≤ 24px 轻视差与前景锐利 HTML/SVG 数字 HUD，立住第一眼辨识度 |
| **机理演变、因果反转、流程合并、资源变化** | **严禁使用** | 必须用 **组件 ② 纯矢量连续变形机理页**（[vector_story_engine.md](vector_story_engine.md)），禁止用静态拆层图假装机理动画 |
| **真实产品界面、论文原文、终端输出证据** | **严禁使用** | 必须用 **组件 ⑤ 真机高清截图一屏汇总标注页**，不改动、不二次生成真图 |
| **内联 MP4 / WebM 视频背景** | **严禁使用** | 单文件体积失控、跨环境编解码与自动播放不稳定，违背单文件轻量离线原则 |

四条不可越过的工艺红线：
1. **层数与体积上限**：单页控制在 **2–4 层**透明 WebP（推荐 3 层：`L1` 远景 / `L2` 主体中景 / `L3` 近景漂浮物），各层 WebP 合计建议 **≤ 150 KB**；单份 HTML 所有内联 `data:image/` 总预算默认 **≤ 300 KB**（超出由 `scripts/qa_deck.mjs` 触发黄灯告警）。
2. **位移克制防录屏晕眩**：单层视差最大位移严格控制在 **≤ 24 px**（推荐远景 `6–8 px`、中景 `12–14 px`、近景 `18–22 px`），支持 `prefers-reduced-motion: reduce` 自动静止，离开当前页自动 `cancelAnimationFrame`。
3. **文字与数字永不进栅格图**：所有标题、图注、实时指标 HUD 一律由前景锐利 HTML / SVG 渲染，拆层图片内严格零文字、零数字。
4. **真透明零白边**：每层必须是真 `RGBA`（背景 `alpha == 0`），严禁拿纯白底图靠 `mix-blend-mode: multiply` 硬混或留下一圈白边糊掉 `#e3ebf6` 淡蓝方格线。

---

## 2. 三阶拆层路由（省额度 + 防 503）

遵循「先定 1 张主图 → 按遮挡复杂度选零成本本地切层或模型直出 RGBA → 统一本地质检打包」三步走，避免盲目反复生图消耗额度或触发服务端限流。

### Step 1：先生成 1 张白底分景深主图

使用下方「白底分景深主图 Prompt 模板」生成 **1 张 16:9 横幅主图**：
- 纯平 `#FFFFFF` 白色背景，无灰影、无渐变、无摄影虚化；
- 统一粗黑闭合手绘墨线（约 `2.5–3 px` 圆头）+ 明快马克笔平涂；
- 严格零文字、零字母、零数字；
- **关键构图要求**：有意识地让远景（`L1`）、主体中景（`L2`）与近景物件（`L3`）之间保留清晰空间间距或明确层次，便于后续无损拆层。

### Step 2：按遮挡复杂度分流拆层

肉眼检查 Step 1 主图后，按元素遮挡程度二选一：

#### 路径 A：本地零成本快速切层（默认优先，适用于基本无重叠或仅轻微分隔的简图）

如果远/中/近景元素之间彼此分离、没有大面积前后互相挡住，直接运行内置本地脚本（仅依赖 `Pillow` + `numpy`，零 API 费用，典型耗时约 **0.5 秒**）：

```bash
python3 scripts/prepare_parallax_layers.py split \
  --input ./master_hero.png \
  --out-dir ./layers_out \
  --planes 3 \
  --width 880 \
  --quality 86 \
  --emit-data-uris
```

脚本会自动执行：
1. 四角连通洪泛去纯白底（闭合黑线内部的白色填充不受影响，可调 `--white-threshold`，默认 `242`）；
2. 外缘 1px 抗锯齿白边消除（防止叠回淡蓝方格纸后泛白圈）；
3. 连通域提取与空间自动分组（或用 `--groups "1,2;3;4"` 按编号分组 / `--groups "0,0,0.35,1;0.35,0,0.7,1;0.7,0,1,1"` 按归一化坐标框分组）；
4. 共享紧边界框统一裁切缩放，产出 `L1..LN.png`、`L1..LN.webp`、`qa_layers_composite.png`（蓝格纸回叠校验图）与 `manifest.json`。

#### 路径 B：模型原生 RGBA 拆层（仅用于大面积前后遮挡 / 复杂叠层场景）

当近景与中景/远景存在大面积交错遮挡、无法靠连通域直接切开时，以 Step 1 主图为参考图，逐层提取真透明 PNG 并由模型自动补全被遮挡的背景区域：

- **调用优先级**：优先使用宿主内置图像生成通道；若遇到 HTTP `503`、服务满载或限流，自动降级为支持原生 RGBA PNG 输出的 CLI 通道：
  ```bash
  gemini-api image \
    -m gemini-nano-banana-3 \
    --output-mime-type image/png \
    -i ./master_hero.png \
    -o ./raw_layers/L1.png \
    "<填入下方单层原生 RGBA 提取 Prompt>"
  ```
- **防风控并发纪律**：单批并发提取 **≤ 3 路**（例如一次只并排跑 `L1`、`L2`、`L3`），切忌一次性高并发轰炸同一接口。
- **反退化检查**：每次出图后不要直接内联，必须进入 Step 3 由脚本硬校验真 Alpha 通道，防止模型悄悄回退成不透明白底或画上假灰白棋盘格。

### Step 3：统一质检、对齐裁切与透明 WebP 打包

无论来自路径 B 的模型输出，还是手工微调后的透明 PNG，全部交给 `pack` 子命令统一校验与压缩：

```bash
python3 scripts/prepare_parallax_layers.py pack \
  --input ./raw_layers \
  --out-dir ./packed_layers \
  --pad 16 \
  --width 880 \
  --quality 86 \
  --emit-data-uris
```

`pack` 会严格执行以下门禁：
1. **真透明硬校验**：逐张检查图像是否含 Alpha 通道且 `alpha == 0` 占比 ≥ `5%`（可调 `--min-transparent-ratio`）；若发现 `RGB` 无透明通道或近似全不透明图，直接报错退出（非零退出码），彻底杜绝“假透明白底”混入页面。
2. **共享紧边界框对齐**：计算全部图层的联合紧边界框并加上统一 `--pad` 留白，确保所有图层裁切与缩放到完全一致的画布尺寸，前端 `position: absolute` 叠放时像素级严丝合缝。
3. **体积预算提示**：输出每层与总计 WebP 体积（KB），超过 `--budget-kb`（默认 `150` KB）给出降宽或降质提示。
4. **蓝格纸回叠目检**：自动生成 `qa_layers_composite.png`（将全部透明层按顺序叠回 `#ffffff` + `26px` `#e3ebf6` 实验室方格纸），肉眼核查确认无白边、无错位、无伪棋盘格后，再取 `manifest.json` 中的 `data_uri` 填入组件 ⑦ 骨架。

---

## 3. 通用 Prompt 模板

### 模板 A：白底分景深主图 Prompt 模板（Step 1）

按题材替换花括号 `{...}` 内容，保留末尾硬约束：

```text
Create a clean 16:9 horizontal editorial technical illustration in a modern hand-drawn lab-notebook vector ink style:
- Pure solid flat #FFFFFF white background, zero drop shadows, zero paper texture, zero gradients, zero photorealism.
- Uniform bold closed rounded black ink outlines (~3px feel) with crisp bright flat marker fills (sky cyan #57D9F5, canary yellow #FFE666, mint green #67D98B, coral red #F25767, warm gold #F7C948, cobalt accent #3A78FF).
- Compose the scene with 3 clearly separated depth planes and generous clean white spacing between objects so each plane can be cleanly isolated for subtle parallax motion:
  1. FAR BACKGROUND PLANE (upper/back, lighter muted fills): {远景元素，例如 floating dotted cloud outlines, distant paper grid arches, or soft geometric lab instruments}.
  2. MIDGROUND HERO PLANE (center anchor, bold crisp contrast): {主体核心实物隐喻，例如 an open mechanical workbench, a central modular pipeline box, or a clean optical bench}.
  3. FOREGROUND ACCENT PLANE (lower corners / front edges, crisp small accents): {近景小物件，例如 floating index cards, small gears, magnifying glass, or gold tokens positioned away from the center subject}.

STRICT NEGATIVE CONSTRAINTS:
- ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS, NO LABELS anywhere in the image.
- NO borders, NO frames, NO UI cards, NO gray background shading, NO checkerboard pattern.
- Keep all black outlines cleanly closed against the pure #FFFFFF background.
```

### 模板 B：单层原生 RGBA 提取 Prompt 模板（Step 2 路径 B）

逐层调用时，将 Step 1 主图作为参考图传入，仅修改目标层描述（分别跑 `L1`、`L2`、`L3`）：

```text
Using the attached 16:9 master illustration as the exact spatial reference, extract ONLY the {目标层名称，例如: FAR BACKGROUND LAYER (L1) / MIDGROUND HERO LAYER (L2) / FOREGROUND ACCENT LAYER (L3)} containing ONLY {该层应保留的具体元素列表}:

- Output a TRUE transparent RGBA PNG where every pixel outside the extracted elements has alpha = 0 (completely transparent background).
- LOCK the exact 16:9 canvas coordinates, scale, perspective, line weight, and flat marker colors of the attached master image so all extracted layers align pixel-for-pixel when stacked.
- If another layer originally overlapped parts of this layer, cleanly inpaint and complete the occluded outlines and flat fills in the exact same hand-drawn ink style.
- Remove every object belonging to other depth planes completely.

STRICT NEGATIVE CONSTRAINTS:
- DO NOT render a white background, DO NOT render a green screen or solid colored backdrop, and DO NOT draw a fake gray-and-white checkerboard pattern.
- ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS anywhere in the output.
- Do not shift, zoom, crop, or re-center the composition relative to the 16:9 reference image.
```

---

## 4. 接入页面、工艺备忘与交付验收

### 实操工艺备忘（抠底去灰影与光效防溢出）

- **白底立体物件抠底去灰影**：处理白色或浅色立体物件（如设备外壳、纸页、模型主体）时，推荐采用边缘泛洪抠底保住白色主体内部，同时裁除原图烘焙的灰底阴影，改由前端 CSS `filter: drop-shadow(...)` 实时渲染柔和投影，可避免透明层叠在淡蓝方格纸上出现白边或硬灰块。
- **舞台扫光等装饰层收敛边界**：若在视差舞台内叠加扫光、反光条等装饰光效，建议将装饰层约束在容器 `inset: 0` 内，通过 `background-position` 或 `clip-path` 驱动位移动画（而非把超宽子元素移出容器边界），既能保留通透光效，又能避免触发视差容器内部溢出告警。

### 接入与验收步骤

1. **套用标准骨架**：在 [component_cheatsheet.md](component_cheatsheet.md#7-首屏具象透明拆层轻视差页可选增强) 中复制 **组件 ⑦** 骨架，将 `manifest.json` 的各层 `data_uri` 填入 `<img class="px-layer" data-depth="...">`，在前景叠放锐利 HTML/SVG 指标 HUD。
2. **接入翻页器生命周期**：在主翻页器 `triggerSlide(idx)` 中调用 `pxStage.setActive(idx === heroSlideIdx)`，确保离页立即停止 `requestAnimationFrame`。
3. **运行自动化质检**：
   ```bash
   node scripts/qa_deck.mjs path/to/deck.html --dual-viewport --max-inline-image-kb 300 --out-dir /tmp/deck-qa
   ```
   确认双视口（`1440×810` 与 `1180×720`）下 `[data-parallax-stage]` / `.px-stage-wrap` 图层完整、无容器内部裁切溢出且无元素碰撞（0 红灯），并核查 `inline_image_budget` / `dead_void` 提示与各视口中段/终态截图效果。

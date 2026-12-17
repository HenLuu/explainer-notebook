# 一源双出双模时钟引擎规范（Dual-Mode Engine v2.3.0）

Explainer Notebook v2.3.0 将底层视觉引擎升级为 **「一源双出（Single-Source, Dual-Output）」**：同一套纯矢量手绘 SVG 场景、物理形变函数与配色词法，只需切换时钟驱动器即可产出两种成品：

| 输出模式 | 目标场景 | 驱动时钟 | 交付物 | 自动质检门禁 |
| :--- | :--- | :--- | :--- | :--- |
| **模式 A：交互 HTML 讲解页** | 日常讲解、独立链接分享、第一遍录屏操作（工作流一） | 零依赖点击 / 空格 / 方向键逐拍推进（`createDualClock` / `makeStoryPlayer`） | 单文件离线 `.html`（零外部 CDN、零破图） | `node scripts/qa_deck.mjs --dual-viewport` |
| **模式 B：HyperFrames 4K 动画视频** | 毫秒级对口播的 4K 高清动画成片（工作流二 / 1+2 混拼开场） | GSAP 暂停时间轴（`gsap.timeline({ paused: true })`）按帧步进 | HyperFrames 工程 + 真 4K（`3840×2160`, 30fps）MP4 | `python3 scripts/verify_video.py`（四步验收） |

---

## 1. 一源双出核心契约：纯函数 `renderScene(t)`

无论产出模式 A 还是模式 B，核心视觉场景都建议写成 **纯确定性函数 `renderScene(t)`**：

- **输入**：唯一标量时间 `t`（单位：秒，从 `0` 到 `duration`），不读取 `Date.now()`、不调用未播种的 `Math.random()`、不依赖 CSS `@keyframes` 或 `setInterval`。
- **输出**：更新 SVG 元素的 `transform`、`d`、`stroke-dashoffset`、`opacity` 等属性。
- **线条微颤（Line Boil）**：若风格卡启用手绘纸感微颤，使用确定性阶跃 `Math.floor(t * 6) % 2`（6fps 交替），保证同一时间点在任意机器、任意分辨率渲染完全一致。

### 模式 A 挂载（单文件交互 HTML，零外部依赖）

在 `references/starter_template.html` 中，每页可声明节拍数组 `beats: [{ t: 1.8, label: "① 触发" }, ...]`：
- 观众或主讲人点击画布、按 **空格（Space）**、按 **方向键（`→` / `←`）** 或点击下方节拍按钮时，时钟从当前 `t` 平滑插值（`cubic easeInOut`）过渡到下一拍落位点 `beats[k].t`，并在动作完全落位后静止停帧；
- 当本页全部节拍播放完毕再按 `→` / 空格，自动翻入下一页；按 `R` 重播本页第一拍；按 `N` 切换隐藏式口播触发词角标。

```js
// 模式 A：节拍交互时钟（零外部依赖，已内置于 references/starter_template.html）
const clock = createDualClock({
  beats: [0.6, 3.2, 6.4, 9.8], // 与口播节奏一致的关键停帧秒数
  transitionMs: 650,
  onRender: (t) => renderScene(t),
});
// 点击画布或按 Space / ArrowRight -> clock.nextBeat()
```

### 模式 B 挂载（HyperFrames 4K 视频工程，GSAP 确定性驱动）

同一份 SVG 标记与 `renderScene(t)` 直接放入 HyperFrames 子合成（如 `compositions/stage.html`），由暂停的 GSAP 时间轴线性驱动：

```js
// 模式 B：HyperFrames GSAP 确定性时间轴（见 references/hyperframes_starter/compositions/stage.html）
const tl = gsap.timeline({ paused: true });
const clock = { t: 0 };

tl.to(clock, {
  t: DURATION,
  duration: DURATION,
  ease: "none",
  onUpdate: () => renderScene(clock.t),
}, 0);

// 离散事件（道具进场、画外音同步高光、镜头平移）直接挂在口播毫秒级时间戳上
tl.to("#callout-badge", { opacity: 1, y: 0, duration: 0.35, ease: "back.out(1.4)" }, 3.20);

window.__timelines["stage"] = tl;
renderScene(0);
tl.seek(0);
```

> **HyperFrames 关键契约避坑**：
> 1. 初始状态统一在时间轴外通过 `gsap.set(...)` 设置；避免在 `.clip` 根容器上直接 tween `display` / `visibility` / `autoAlpha`（改作用于子元素）；
> 2. 不要把 CSS `transform` 与 GSAP `transform` 混写在同一节点；
> 3. `<video>` 默认带 `muted playsinline`（声音统一由独立 `<audio id="...">` 轨混音，确保每个 `<audio>` 都有稳定 `id`）；
> 4. 所有本地资源路径使用相对路径 `assets/...`（不带前导 `/`）；自定义中文字体必须通过 `scripts/subset_cjk_font.py` 子集化后经 `@font-face` 引入 `assets/fonts/`。

---

## 2. 通用开源素材流水线（所有风格 100% 复用）

开工模式 B 前，按需组合以下 4 个零私有依赖开源脚本：

### 2.1 人像轨预处理（`scripts/prep_portrait.py`）
支持普通视频（`.mp4` / `.mov`）或直接传入 `.screenstudio` 工程包目录（自动定位包内摄像头录屏）：

```bash
python3 scripts/prep_portrait.py \
  --input ./raw/demo.screenstudio \
  --output ./project/assets/media/webcam.mp4 \
  --aspect 1:1 --crop-scale 0.88 --offset-y -0.04 \
  --size 720 --fps 30 --mirror \
  --brightness 0.04 --gamma 1.06 --smooth 0.25 --sharpen 0.25 \
  --extract-audio ./project/assets/media/voice.wav
```

### 2.2 Retina 真机证据切片（`scripts/slice_retina.py`）
保持原生可读尺寸，**默认绝不强行放大**（杜绝文字发糊）；支持单切片、JSON 批量清单，以及与 `cua-driver`（Computer Use）录屏目录直接衔接：

```bash
# 方式 A：单切片提取（像素裁切或归一化裁切）
python3 scripts/slice_retina.py \
  --input ./raw/screen_capture.mp4 \
  --output ./project/assets/media/ui_slice.mp4 \
  --start 4.2 --duration 5.0 --crop 1262:788:120:96 --fps 30

# 方式 B：直接消费 cua-driver 录制目录（含 session.json + recording.mp4 + turn-NNNNN/action.json）
python3 scripts/slice_retina.py \
  --input ./cua_trajectory_dir \
  --cua-turns 2-5 --cua-pad 0.4 \
  --crop-norm 0.08,0.10,0.84,0.78 \
  --output ./project/assets/media/cua_evidence.mp4

# 方式 C：批量 JSON 清单（slices.json）
python3 scripts/slice_retina.py --manifest ./slices.json --out-dir ./project/assets/media
```

`slices.json` 清单格式示例（适合由 `cua-driver` 或分镜规划产出后批处理）：
```json
{
  "input": "./cua_trajectory_dir",
  "slices": [
    { "name": "panel_scan.mp4", "start": 1.5, "duration": 4.0, "crop": "1260:780:160:110", "fps": 30 },
    { "name": "result_frame.webp", "start": 5.2, "crop_norm": [0.1, 0.12, 0.8, 0.76], "format": "webp" }
  ]
}
```

### 2.3 中文字库按需子集化（`scripts/subset_cjk_font.py`）
渲染前扫描整个工程的 HTML / 模板 / 字幕 JSON 中出现的全部汉字与常用标点，自动从系统字库（或 `--font` 指定文件）抽取几十到两百 KB 的轻量 `.otf`（或 `.woff2`）放入 `assets/fonts/`，避免中文缺字与超大字库拖慢或撑爆内联上限：

```bash
python3 scripts/subset_cjk_font.py \
  --scan ./project/index.html ./project/compositions ./work/subtitle-transcript.json \
  --family Hannotate --weight W7 \
  --output ./project/assets/fonts/HandBold.otf \
  --css-family HandLocal --emit-css
```

### 2.4 字幕与章节进度条生成（`scripts/build_hyperframes_subtitles.py`）
直接消费 `oil-subtitle` 前半段产出的真实 JSON 文件：

- **`subtitle-transcript.json`**（兼容 `oil-subtitle` `prepare_subtitles.py` 输出）：
  ```json
  {
    "schema_version": 1,
    "subtitle_mode": "zh",
    "duration": 14.0,
    "language": "zh",
    "segments": [
      { "start": 0.15, "end": 3.40, "text": "用统一时间轴驱动 ==网页与 4K 视频==" }
    ]
  }
  ```
- **`subtitle-chapters.json`**（兼容 `oil-subtitle` `prepare_subtitles.py` 输出）：
  ```json
  {
    "schema_version": 1,
    "enabled": true,
    "progress_requested": true,
    "min_progress_duration": 180.0,
    "duration": 14.0,
    "chapters": [
      { "index": 1, "title": "问题拆解", "start": 0.0, "end": 6.5, "start_segment_id": 0 },
      { "index": 2, "title": "方案实测", "start": 6.5, "end": 14.0, "start_segment_id": 2 }
    ]
  }
  ```

#### 两种成片模式切换

1. **纯工作流二模式（一次 HyperFrames 4K 渲染直接成片）**：
   ```bash
   python3 scripts/build_hyperframes_subtitles.py \
     --transcript ./work/subtitle-transcript.json \
     --chapters ./work/subtitle-chapters.json \
     --style freehand-theatre \
     --out-html ./project/compositions/captions.html \
     --out-json ./project/assets/subtitles.json
   ```
   纸质浮标动效字幕与同风格章节进度条在唯一一遍 4K 渲染中直接画入成片。

2. **1+2 混拼模式开关（输出 4K 无字裸片，底部预留安全区交 `oil-subtitle` 统一烧录）**：
   - 构建期开关：传入 `--no-subtitles`（并可配 `--safe-bottom 150`，默认在 1080p 逻辑画布底部留出 `150px` 干净无遮挡带）；
   - 或运行期覆盖：在 `hyperframes render` 时传入 `--variables '{"showSubtitles":false}'`，无需改代码即可秒切无字裸片！

---

## 3. 模式 B 四步自动质检门禁（`scripts/verify_video.py`）

每次交付模式 B 4K 视频前，建议严格执行四步闭环验收：

1. **Step 1 · 零错误静态校验**：`hyperframes lint --json <project>` 确认 `errorCount == 0`。
2. **Step 2 · 关键帧抽图目视防遮挡**：`hyperframes snapshot <project> --at <t1,t2,...> --out <dir>`，实际打开关键帧确认字幕、PiP 头像、章节进度条、真机切片与主角无遮挡撞车。
3. **Step 3 · 15 秒核心预览**：先以 `--quality draft` 快速渲染核心片段预览口播踩点与运动节奏，确认无误再跑全片 4K。
4. **Step 4 · 真 4K `delivery` 渲染与音频响度核验**：
   ```bash
   # 渲染真 4K（3840x2160, 30fps）
   hyperframes render ./project --resolution 4k --quality delivery --fps 30 -o ./out/delivery_4k.mp4

   # 一键运行四步校验（lint + 关键帧抽图 + 4K 分辨率/帧率 + ffmpeg ebur128 响度）
   python3 scripts/verify_video.py \
     --project ./project \
     --video ./out/delivery_4k.mp4 \
     --at 1.0,4.5,8.0,11.5 \
     --out-dir ./qa-out
   ```
   - 分辨率须为 `3840×2160`，帧率 `30 fps`（允许按需通过 `--expect-width/height/fps` 调整）；
   - `ffmpeg ebur128` 综合响度（Integrated Loudness）建议落在 `-18.0` 至 `-13.0 LUFS`（硬门禁区间 `-22.0` 至 `-11.5 LUFS`），真峰值（True Peak）建议 `≤ -0.5 dBFS`。

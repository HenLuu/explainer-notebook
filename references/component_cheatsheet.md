# 实验室方格纸标准组件速查卡（Component Cheatsheet v2.3.0）

本速查卡沉淀 6 类基础标准讲解页 + 1 类可选增强组件（透明拆层轻视差页）的标准版式、字数预算、可直接套用的 HTML / CSS / JS 骨架与常见坑点。制作新页面时，**先按本页叙事职责选组件并套用规范骨架，再结合风格卡（[styles/README.md](../styles/README.md)）与双模时钟（[dual_mode_engine.md](dual_mode_engine.md)）在「可扩展创意位」上做每期专属的隐喻与视觉变化**——兼顾稳定交付下限与创意上限。

> 所有骨架默认复用 [starter_template.html](starter_template.html) 的 CSS 变量（`--bg`、`--grid`、`--ink`、`--muted`、`--hair`、`--accent`、`--fh`、`--fhbar`、`--hl`、`--hand`、`--ui`、`--mono`）与开放方格纸底纹，**零外部 CDN、零冗余灰底卡片套娃**。

## 快速选型矩阵

| # | 组件类型 | 适用叙事职责 | 单屏字数预算（不含空白） | 关键防呆红线 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | **左右反差对照页** | 旧痛点 vs 新方案、重构前后对比 | ≤ 160 字（单栏 ≤ 60 字） | 开放双栏 + 手绘中缝虚线，不套双层灰卡片 |
| 2 | **纯矢量连续变形机理页** | 因果反转、资源变化、流程合并 | ≤ 110 字（画布标签 ≤ 8 个） | 必须按专属 `data-s{N}p` 隔离事件；停帧须动作落位 |
| 3 | **实时步骤模拟器页** | 参数联动、队列/上下文变化、步进演示 | ≤ 140 字（控件 ≤ 4 个） | 容器作用域隔离 + 离页自动复位/停计时器 |
| 4 | **动态生长手绘柱状图 + 三线表** | 实测数据对比、消融实验、多维指标 | 图 ≤ 6 柱；表 ≤ 5 行 × 5 列 | `#rough` 仅挂静态坐标轴，严禁挂生长柱子 |
| 5 | **真机高清截图一屏汇总标注页** | 真实产品/终端/论文原图证据标注 | ≤ 150 字（标注气泡 2–4 个） | 百分比定位气泡防 16:9 缩放偏移；原图不加假手绘滤镜 |
| 6 | **高对比可收藏提示词卡** | 方法论清单、可复用提示词/命令模板 | ≤ 180 字（正文 ≥ 15px） | 保留 ≥ 15% 四周留白，禁止塞成 11px 密字墙 |
| 7 | **首屏具象透明拆层轻视差页**（可选增强） | 首屏 Hero 空间纵深、具象实物隐喻 | ≤ 90 字（2–4 层 WebP ≤ 150 KB） | 位移 ≤ 24px、离页停 `rAF`；绝不替代组件 ② 机理动画与组件 ⑤ 真机截图 |

> **实操页数柔性参考（可选）**：中段以真机实操或录屏演示为主的视频，可优先参考精简 **2 页结构**（**P1** 同页多拍轻动效总览 + **P2** 一屏速查收藏页），按实际口播节奏灵活增减页数与组件搭配；以上仅作可选参考，题材需要完整展开机理或数据时照常自由组合。

---

## 1. 左右反差对照页

### 适用叙事场景
痛点拆解、传统做法 vs 重构做法、错误配置 vs 规范写法、慢路径 vs 快路径。

### 版式与密度预算
- **结构**：顶部荧光黄高光标题 + 中央开放双栏（左红调痛点 / 右绿或蓝调新方案，中间用一条手绘虚线隔开，不套厚重灰底阴影框）+ 底部一句话收束结论。
- **字数红线**：每栏最多 **3–4 条要点**，每条 ≤ 18 字；单栏总字数 ≤ 60 字；全页可见正文 ≤ 160 字。
- **强调色分配**：左栏警示红 `#c81e32` + 淡红底徽标 `#fff0f2`；右栏通过绿 `#16794a` + 淡绿底徽标 `#eaf9f0`（或钴蓝 `#1842b8` + `#eef5ff`），小字对比度 ≥ 4.5:1。

### 骨架片段（HTML + CSS）

```html
<style>
.cmp-grid{
  width:min(1080px,100%);display:grid;grid-template-columns:1fr 2px 1fr;gap:28px;align-items:stretch;margin-top:8px;
}
.cmp-divider{border-left:2.5px dashed #b9c2cf;height:100%;align-self:stretch}
.cmp-col{padding:10px 8px;display:flex;flex-direction:column;gap:14px}
.cmp-tag{
  display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:4px 12px;
  border-radius:99px;font-family:var(--hand);font-size:18px;font-weight:700;border:2px solid currentColor;
}
.cmp-tag.bad{color:#c81e32;background:#fff0f2}
.cmp-tag.good{color:#16794a;background:#eaf9f0}
.cmp-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px}
.cmp-list li{
  display:grid;grid-template-columns:22px 1fr;gap:8px;align-items:start;
  font-size:17px;line-height:1.45;color:var(--ink);
}
.cmp-list .mark{font-weight:800;font-family:var(--mono)}
.cmp-col.bad .mark{color:#c81e32}
.cmp-col.good .mark{color:#16794a}
.cmp-foot{
  margin-top:18px;padding:8px 18px;border-top:2px solid var(--ink);border-bottom:2px solid var(--ink);
  font-family:var(--hand);font-size:21px;font-weight:700;text-align:center;
}
</style>

<section class="slide" id="slide-compare" data-cue="说到「旧流程为什么越来越慢」→ 切本页">
  <div class="slide-inner">
    <h2><span>从串行阻塞到增量缓存</span></h2>
    <div class="cmp-grid">
      <div class="cmp-col bad">
        <span class="cmp-tag bad">旧做法 · 每次全量重算</span>
        <ul class="cmp-list">
          <li><span class="mark">×</span><span>改动一行配置，全量任务从头跑完</span></li>
          <li><span class="mark">×</span><span>中间产物无复用，磁盘与内存重复抖动</span></li>
          <li><span class="mark">×</span><span>平均等待 42 秒，调试反馈链路断裂</span></li>
        </ul>
      </div>
      <div class="cmp-divider" aria-hidden="true"></div>
      <div class="cmp-col good">
        <span class="cmp-tag good">新方案 · 内容哈希增量构建</span>
        <ul class="cmp-list">
          <li><span class="mark">✓</span><span>仅重算哈希变化的最小依赖子图</span></li>
          <li><span class="mark">✓</span><span>未变更模块直接命中本地只读缓存</span></li>
          <li><span class="mark">✓</span><span>平均响应 1.8 秒，保持连续思考节奏</span></li>
        </ul>
      </div>
    </div>
    <p class="cmp-foot">核心差异：不靠堆硬件提速，而是把「重复计算」从关键路径里彻底拿掉</p>
  </div>
</section>
```

### 常见排版坑点
- 左右两栏条目长度失衡（左边 5 行、右边 2 行），导致视觉失重或底部结论被挤出 `100vh`。
- 给左右两栏套厚重灰色圆角卡片 + 阴影，破坏实验室方格纸的呼吸感。

### 可扩展创意位
- 在每栏上方各加一枚 `240×90` 极简矢量简笔画隐喻（如左栏“打结管道”、右栏“直通快车道”）。
- 把中央虚线换成手绘箭头或天平支点，强化转换方向感。

---

## 2. 纯矢量连续变形机理页

### 适用叙事场景
机制演变、因果反转、资源压缩、模块合并、状态跃迁（配合 [vector_story_engine.md](vector_story_engine.md)）。

### 版式与密度预算
- **画布**：单块内联 `<svg class="story-svg" viewBox="0 0 960 390">`，高度上限 `max-height: 52vh`，直接铺在方格纸上。
- **字数红线**：画布内矢量标签 ≤ 8 处（每处 ≤ 10 字）；底部主字幕 `.cap` ≤ 26 字，副说明 `.csub` ≤ 42 字；步骤停帧按钮 3–5 枚。
- **动效参数**：主周期 `durMs: 8500–11500`，每个节拍在 `hold` 附近放慢至 `0.24×`，线条自绘统一用 `pathLength="1"` + `.dr`。

### 骨架片段（HTML + JS）

```html
<section class="slide" id="slide-morph" data-cue="说到「三步看懂缓存命中如何绕开慢查询」→ 切本页">
  <div class="slide-inner">
    <h2><span>请求如何绕开慢路径？</span></h2>
    <svg class="story-svg" viewBox="0 0 960 380" role="img" aria-label="缓存命中路径变形示意图">
      <!-- 固定节点：客户端、缓存层、主数据库 -->
      <rect class="box2 fill-sky" x="70" y="145" width="140" height="86" rx="14"/>
      <text class="lbl" x="140" y="196" text-anchor="middle" font-size="22">Client</text>

      <rect id="m2Cache" class="box2 fill-ok" x="410" y="145" width="150" height="86" rx="14"/>
      <text class="lbl ok" x="485" y="196" text-anchor="middle" font-size="22">Hot Cache</text>

      <rect id="m2Db" class="box2 fill-bad" x="740" y="145" width="150" height="86" rx="14"/>
      <text class="lbl cage" x="815" y="196" text-anchor="middle" font-size="22">Cold DB</text>

      <!-- 慢路径（红）与快路径（绿），用 pathLength="1" 逐笔自绘 -->
      <path id="m2SlowPath" class="pen2 cg dr" pathLength="1" d="M210 188 L410 188 M560 188 L740 188"/>
      <path id="m2FastPath" class="pen2 ok dr" pathLength="1" d="M210 170 Q310 110 410 170 M410 208 Q310 268 210 208"/>

      <!-- 移动数据包（圆角小块） -->
      <g id="m2Packet" transform="translate(220 188)">
        <rect class="box2 fill-note" x="-20" y="-14" width="40" height="28" rx="8"/>
      </g>
      <text id="m2Badge" class="lbl ok" x="485" y="122" text-anchor="middle" font-size="20" opacity="0">HIT · 1.2 ms</text>
    </svg>

    <div class="capw">
      <p class="cap" id="m2Cap"></p>
      <p class="csub" id="m2Sub"></p>
    </div>
    <div class="dots" id="m2Dots"><i></i><i></i><i></i></div>
    <div class="story-ctl">
      <button class="btn-play" id="m2Play" type="button">⏸ 暂停循环</button>
      <button class="btn-step" type="button" data-s2p="0.16">① 穿透冷库</button>
      <button class="btn-step" type="button" data-s2p="0.54">② 写入热缓存</button>
      <button class="btn-step" type="button" data-s2p="0.92">③ 毫秒级折返</button>
    </div>
  </div>
</section>
```

```js
// 严格按专属属性 data-s2p 绑定，并在主翻页器 triggerSlide(idx) 中调用 m2Player.setActive(idx === 1)
const m2Player = makeStoryPlayer({
  capId: 'm2Cap', subId: 'm2Sub', stepsId: 'm2Dots', playBtnId: 'm2Play',
  stepAttr: 'data-s2p', durMs: 9200,
  beats: [
    { hold: 0.16, title: '首次查询穿透到底层冷库', sub: '缓存未命中，请求必须跨越整条链路，耗时约 180 ms' },
    { hold: 0.54, title: '回包顺手在中间层留下热副本', sub: '只多一次轻量内存写，无需修改业务查询语句' },
    { hold: 0.92, title: '后续请求在缓存层直接折返', sub: '冷库压力清零，端到端响应压到 1.2 ms', highlight: true }
  ],
  renderFn(p) {
    const t1 = out3(seg(p, 0.02, 0.28));
    const t2 = out3(seg(p, 0.36, 0.62));
    const t3 = out3(seg(p, 0.68, 0.90));
    drawStr($id('m2SlowPath'), t1);
    drawStr($id('m2FastPath'), t3);
    setOp($id('m2Badge'), seg(p, 0.76, 0.86));
    setOp($id('m2Db'), 1 - 0.55 * t3);
    const px = p < 0.36 ? 220 + 500 * t1 : p < 0.68 ? 720 - 235 * t2 : 220 + 190 * Math.sin(Math.PI * t3);
    $id('m2Packet').setAttribute('transform', `translate(${rn(px)} 188)`);
    return p < 0.36 ? 0 : p < 0.68 ? 1 : 2;
  }
});
```

### 常见排版坑点
- 停帧按钮值 `data-s2p` 落在半过渡区间，导致停帧时标签还是 `opacity: 0.4` 或线段只画了一半。
- 多个机理页混用全局 `document.querySelectorAll('.btn-step')`，点第 4 页按钮把第 2 页状态改坏。
- 在 SVG `<text>` 中塞彩色系统 Emoji，跨平台渲染错位。

### 可扩展创意位
- 把数据包换成旋转齿轮、挤压弹簧、剪刀裁剪块或带表情的 `setModelRig` 主角。
- 为每个节拍替换配色主题（冷蓝 / 森林绿 / 暖橙），避免整套演示同质化。

---

## 3. 实时步骤模拟器页

### 适用叙事场景
动态展示参数变化对结果的影响（如上下文窗口占比、批处理吞吐、并发排队、压缩率切换），供主讲人边讲边点或拖滑块。

### 版式与密度预算
- **结构**：顶部标题 + 中央可视化状态画布（进度条 / 仪表 / 节点图）+ 底部紧凑控制条（≤ 4 个预设按钮或 1 枚滑块 + 2–3 个实时数字读数）。
- **字数红线**：全页可见正文 ≤ 140 字；每个状态读数卡片只留「标签 + 数值 + 单位」，不写使用说明书。
- **隔离红线**：全部 DOM 查询限定在 `slideEl.querySelector(...)` 内；离开本页时清理所有 `setInterval` / `requestAnimationFrame`；输入框聚焦时不触发翻页快捷键。

### 骨架片段（HTML + CSS + JS）

```html
<style>
.sim-stage{width:min(920px,100%);display:flex;flex-direction:column;gap:18px;margin-top:8px}
.sim-meter{height:44px;border:2.5px solid var(--ink);border-radius:12px;background:#fff;padding:4px;display:flex;gap:4px}
.sim-seg{height:100%;border-radius:7px;transition:width .35s cubic-bezier(.22,.8,.25,1);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;overflow:hidden;white-space:nowrap}
.sim-seg.sys{background:#eef5ff;color:#1842b8;border:1.5px solid #1842b8}
.sim-seg.ctx{background:#fff0f2;color:#c81e32;border:1.5px solid #c81e32}
.sim-seg.free{background:#eaf9f0;color:#16794a;border:1.5px dashed #16794a;flex:1}
.sim-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.sim-stat{border-top:2px solid var(--ink);padding-top:8px}
.sim-stat .k{font-size:13px;color:var(--muted)}
.sim-stat .v{font-family:var(--mono);font-size:26px;font-weight:700;color:var(--ink)}
.sim-ctl{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}
.sim-ctl input[type="range"]{width:220px;accent-color:var(--ink)}
</style>

<section class="slide" id="slide-sim" data-cue="说到「现场拖动滑块看冗余占比如何挤爆窗口」→ 切本页">
  <div class="slide-inner">
    <h2><span>实时模拟：上下文预算挤压</span></h2>
    <div class="sim-stage" data-sim-root="ctxBudget">
      <div class="sim-meter">
        <div class="sim-seg sys" data-part="sys" style="width:15%">系统规则</div>
        <div class="sim-seg ctx" data-part="ctx" style="width:55%">历史冗余</div>
        <div class="sim-seg free" data-part="free">可用推理空间</div>
      </div>
      <div class="sim-stats">
        <div class="sim-stat"><div class="k">保留历史轮数</div><div class="v" data-out="turns">12 轮</div></div>
        <div class="sim-stat"><div class="k">冗余占比</div><div class="v" data-out="used">70%</div></div>
        <div class="sim-stat"><div class="k">剩余可用空间</div><div class="v" data-out="left">30%</div></div>
      </div>
      <div class="sim-ctl">
        <button class="btn-step" type="button" data-sim-preset="16">未清理（16 轮）</button>
        <button class="btn-step" type="button" data-sim-preset="8">摘要压缩（8 轮）</button>
        <button class="btn-step" type="button" data-sim-preset="3">只留真源（3 轮）</button>
        <input type="range" min="1" max="18" value="12" aria-label="历史轮数">
      </div>
    </div>
  </div>
</section>
```

```js
(function initCtxSim() {
  const root = document.querySelector('[data-sim-root="ctxBudget"]');
  if (!root) return;
  const slider = root.querySelector('input[type="range"]');
  const presets = Array.from(root.querySelectorAll('[data-sim-preset]'));
  const segCtx = root.querySelector('[data-part="ctx"]');
  const outTurns = root.querySelector('[data-out="turns"]');
  const outUsed = root.querySelector('[data-out="used"]');
  const outLeft = root.querySelector('[data-out="left"]');

  function apply(turns) {
    const t = Math.max(1, Math.min(18, Number(turns)));
    const ctxPct = Math.min(78, Math.round(t * 4.3));
    const used = 15 + ctxPct;
    const left = Math.max(7, 100 - used);
    slider.value = String(t);
    segCtx.style.width = ctxPct + '%';
    outTurns.textContent = t + ' 轮';
    outUsed.textContent = used + '%';
    outLeft.textContent = left + '%';
    presets.forEach(b => b.classList.toggle('now', Number(b.dataset.simPreset) === t));
  }
  slider.addEventListener('input', () => apply(slider.value));
  presets.forEach(b => b.addEventListener('click', () => apply(b.dataset.simPreset)));
  apply(12);
})();
```

### 常见排版坑点
- 用全局变量或裸 `.btn-step` 绑事件，导致点击其他页步骤按钮时把本页状态改写。
- 模拟器自带定时器但未接入翻页器 `setActive(false)` 停表，切页后后台持续占用 CPU 或修改 DOM。

### 可扩展创意位
- 增加「双轨计时竞速」按钮，一键同时启动旧路径与新路径进度条直观对比耗时。
- 用可点击的文本划线折叠（点一段冗余规则即划掉并塌缩高度）替代纯进度条。

---

## 4. 动态生长手绘柱状图 + 三线表

### 适用叙事场景
基准评测对比、消融实验、耗时/成本/准确率实测汇报。

### 版式与密度预算
- **布局**：推荐左图右表（`grid-template-columns: 1.15fr 1fr`）或单图/单表居中；柱状图 ≤ 6 根柱子，学术三线表 ≤ 5 行 × 5 列。
- **字数红线**：图注与表注各 ≤ 35 字，指标必须写明口径与单位（禁止只写“提升 30%”不写测了什么）。
- **性能铁律**：`<filter id="rough">` **仅允许**挂在静态坐标轴 `.axis` 上，**严禁**挂在动态缩放的 `<rect>` 柱子上，防止切页生长动画掉帧。

### 骨架片段（HTML + CSS）

```html
<style>
.data-split{width:min(1120px,100%);display:grid;grid-template-columns:1.1fr 1fr;gap:32px;align-items:center;margin-top:8px}
.data-note{font-size:13.5px;color:var(--muted);margin:10px 0 0;text-align:center}
</style>

<section class="slide" id="slide-data" data-cue="说到「看实测数据：延迟降到原来的四分之一」→ 切本页">
  <div class="slide-inner">
    <h2><span>实测吞吐与延迟对比（P95）</span></h2>
    <div class="data-split">
      <div class="chart">
        <svg viewBox="0 0 460 280" role="img" aria-label="四种方案吞吐量手绘柱状图">
          <!-- 仅坐标轴使用 #rough，柱子不使用滤镜 -->
          <path class="axis" d="M52 24 L52 232 L436 232"/>
          <rect class="bv" x="88"  y="156" width="54" height="76"/>
          <rect class="b4" x="174" y="128" width="54" height="104"/>
          <rect class="bv" x="260" y="96"  width="54" height="136"/>
          <rect class="bf" x="346" y="48"  width="54" height="184"/>
          <text class="lbl" x="115" y="148" text-anchor="middle" font-size="14">120</text>
          <text class="lbl" x="201" y="120" text-anchor="middle" font-size="14">165</text>
          <text class="lbl" x="287" y="88"  text-anchor="middle" font-size="14">215</text>
          <text class="lbl red" x="373" y="40" text-anchor="middle" font-size="16">292</text>
          <text class="lbl g" x="115" y="254" text-anchor="middle" font-size="13">Baseline</text>
          <text class="lbl g" x="201" y="254" text-anchor="middle" font-size="13">Batch</text>
          <text class="lbl g" x="287" y="254" text-anchor="middle" font-size="13">Pool</text>
          <text class="lbl"   x="373" y="254" text-anchor="middle" font-size="13">Ours</text>
        </svg>
      </div>
      <div>
        <table>
          <thead>
            <tr><th>方案</th><th class="num">吞吐 (req/s)</th><th class="num">P95 (ms)</th><th class="num">内存 (MB)</th></tr>
          </thead>
          <tbody>
            <tr><td>Baseline</td><td class="num">120</td><td class="num">184</td><td class="num">410</td></tr>
            <tr><td>Batch</td><td class="num">165</td><td class="num">142</td><td class="num">395</td></tr>
            <tr><td>Pool</td><td class="num">215</td><td class="num">96</td><td class="num">340</td></tr>
            <tr class="us"><td>Ours</td><td class="num">292</td><td class="num">46</td><td class="num">268</td></tr>
          </tbody>
        </table>
        <p class="data-note">口径：单机 8 核压测 60 秒均值，越低越优列已标注单位</p>
      </div>
    </div>
  </div>
</section>
```

> 翻页触发动效已内置于 [starter_template.html](starter_template.html) 的 `triggerSlide(idx)`（切入该页自动为 `.chart svg` 加上 `.down` 再于下一帧移除，并按柱序号错峰 `65ms` 生长）。

### 常见排版坑点
- 表格列数过多导致 `white-space: nowrap` 把容器撑出右边界，触发横向溢出。
- 柱顶数字与顶部标题撞车，或忘记在 `viewBox` 顶部留 `36px` 以上余量。

### 可扩展创意位
- 遇到某根柱子远超其他项时，加手绘折断双斜线（broken-axis）与柱顶差值括号（`+2.4×`）。
- 给不同对比组切换 `url(#hatch)` 斜线、`url(#dots)` 点阵与主色实心填充，黑白打印也清晰可辨。

---

## 5. 真机高清截图一屏汇总标注页

### 适用叙事场景
展示论文原文片段、软件真实界面、终端输出或产品实拍证据，并用编号气泡高亮关键部位。

### 版式与密度预算
- **原图规范**：源图宽 `1600–2200px`，压缩为高质量 WebP（90–92）并以 `data:image/webp;base64,...` 内联；**严禁**对真机截图套伪手绘滤镜或外链 URL。
- **防裁切上限**：单图高度锁在 `max-height: 54vh`，用 `aspect-ratio` 容器包紧图片，编号气泡采用百分比 `left/top` 定位，保证 `1280×720` 与 `1440×810` 下不错位、不撑破 `100vh`。
- **标注红线**：每页 **2–4 个编号气泡**，右侧/底部每条图注 ≤ 24 字，全页总字数 ≤ 150 字。

### 骨架片段（HTML + CSS）

```html
<style>
.proof-wrap{width:min(1140px,100%);display:grid;grid-template-columns:1.55fr 1fr;gap:26px;align-items:center;margin-top:8px}
.proof-frame{
  position:relative;width:100%;border:2.5px solid var(--ink);border-radius:10px;
  background:#fff;overflow:hidden;box-shadow:5px 5px 0 rgba(29,33,41,.12);
}
.proof-frame img{display:block;width:100%;height:auto;max-height:54vh;object-fit:contain}
.proof-pin{
  position:absolute;transform:translate(-50%,-50%);width:28px;height:28px;border-radius:50%;
  background:var(--accent);color:#fff;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.22);
  font-family:var(--mono);font-size:13px;font-weight:800;display:grid;place-items:center;
}
.proof-notes{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:14px}
.proof-notes li{display:grid;grid-template-columns:28px 1fr;gap:10px;align-items:start;font-size:16px;line-height:1.45}
.proof-num{
  width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;
  font-family:var(--mono);font-size:12px;font-weight:700;display:grid;place-items:center;margin-top:2px;
}
</style>

<section class="slide" id="slide-proof" data-cue="说到「看真实运行界面上的三个关键位置」→ 切本页">
  <div class="slide-inner">
    <h2><span>真实界面证据与三处关键位</span></h2>
    <div class="proof-wrap">
      <div class="proof-frame">
        <!-- 替换为真实高清 WebP/PNG 的 Base64 data URI -->
        <img src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 680'><rect width='1200' height='680' fill='%23f7f9fc'/><rect x='40' y='40' width='1120' height='70' rx='10' fill='%23e3ebf6'/><rect x='40' y='140' width='520' height='480' rx='10' fill='%23ffffff' stroke='%231d2129' stroke-width='3'/><rect x='600' y='140' width='560' height='480' rx='10' fill='%23ffffff' stroke='%231d2129' stroke-width='3'/></svg>" alt="真实运行界面示例">
        <span class="proof-pin" style="left:16%;top:11%">1</span>
        <span class="proof-pin" style="left:28%;top:52%">2</span>
        <span class="proof-pin" style="left:72%;top:48%">3</span>
      </div>
      <ol class="proof-notes">
        <li><span class="proof-num">1</span><span>顶部状态栏显示当前缓存命中率与分支标识</span></li>
        <li><span class="proof-num">2</span><span>左侧任务树仅高亮变更节点，未改模块保持灰显</span></li>
        <li><span class="proof-num">3</span><span>右侧输出面板实时给出构建耗时与校验状态</span></li>
      </ol>
    </div>
  </div>
</section>
```

### 常见排版坑点
- 用固定像素 `left: 420px; top: 190px` 放标注气泡，换到 `1280×720` 视口就彻底漂移。
- 图片过高且用 `object-fit: cover` 强行裁掉关键菜单或报错行。

### 可扩展创意位
- 给单页做「前后双图并排对照」，每张图只放 1–2 个红/绿气泡直接点出差异。
- 用鼠标悬停对应列表项时给同编号 `.proof-pin` 加一圈脉冲高亮，方便录屏讲解指读。

---

## 6. 高对比可收藏提示词卡

### 适用叙事场景
片尾总结、可直接抄走的方法论清单、结构化 Prompt 模板、命令行速查卡（面向观众暂停截屏收藏）。

### 版式与密度预算
- **视觉特征**：高对比纯白实验室卡片 + 清晰 `2.5px` 墨线外框 + 利落硬边投影（`5px 5px 0 var(--ink)`），四周保留至少 **15% 呼吸留白**。
- **字号与可读性**：卡片内参数正文 **≥ 15px**，等宽代码块 **≥ 14px**，`line-height ≥ 1.55`，卡片内总行数控制在 **8–10 行** 以内，全页可见正文 ≤ 180 字。

### 骨架片段（HTML + CSS + JS）

```html
<style>
.prompt-card{
  width:min(860px,100%);background:#fff;border:2.5px solid var(--ink);border-radius:14px;
  box-shadow:6px 6px 0 var(--ink);overflow:hidden;margin-top:6px;
}
.prompt-head{
  display:flex;align-items:center;justify-content:space-between;padding:12px 20px;
  background:#fff6bf;border-bottom:2px solid var(--ink);
}
.prompt-title{font-family:var(--hand);font-size:22px;font-weight:700;margin:0}
.prompt-copy{
  border:2px solid var(--ink);background:#fff;color:var(--ink);border-radius:99px;
  padding:4px 12px;font-size:12.5px;font-weight:700;cursor:pointer;
}
.prompt-body{padding:18px 22px;display:flex;flex-direction:column;gap:12px}
.prompt-row{display:grid;grid-template-columns:96px 1fr;gap:12px;align-items:baseline;font-size:15.5px;line-height:1.55}
.prompt-k{
  font-family:var(--mono);font-size:12.5px;font-weight:700;color:#1842b8;
  background:#eef5ff;border:1.5px solid #1842b8;border-radius:6px;padding:2px 8px;text-align:center;
}
.prompt-v{font-family:var(--mono);font-size:14.5px;color:var(--ink)}
</style>

<section class="slide" id="slide-prompt" data-cue="说到「这张模板建议暂停截图收藏」→ 切本页">
  <div class="slide-inner">
    <h2><span>可收藏模板：技术方案审阅提示词</span></h2>
    <div class="prompt-card" data-copy-card>
      <div class="prompt-head">
        <p class="prompt-title">三段式结构化审阅卡</p>
        <button class="prompt-copy" type="button" data-copy-btn>复制文本</button>
      </div>
      <div class="prompt-body" data-copy-source>
        <div class="prompt-row"><span class="prompt-k">ROLE</span><span class="prompt-v">扮演资深系统架构师，仅基于给定材料做事实核查与风险评审</span></div>
        <div class="prompt-row"><span class="prompt-k">CHECKLIST</span><span class="prompt-v">依次检查：边界条件、失败回退路径、可观测指标与性能瓶颈</span></div>
        <div class="prompt-row"><span class="prompt-k">CONSTRAINT</span><span class="prompt-v">禁止编造未出现的数据；无依据的推测必须显式标注「待验证」</span></div>
        <div class="prompt-row"><span class="prompt-k">OUTPUT</span><span class="prompt-v">输出「3 条阻断风险 + 最小改动方案 + 验收命令」三段清单</span></div>
      </div>
    </div>
  </div>
</section>
```

```js
document.querySelectorAll('[data-copy-card]').forEach(card => {
  const btn = card.querySelector('[data-copy-btn]');
  const src = card.querySelector('[data-copy-source]');
  if (!btn || !src) return;
  btn.addEventListener('click', () => {
    const text = src.innerText.trim();
    const done = () => {
      btn.textContent = '已复制';
      setTimeout(() => { btn.textContent = '复制文本'; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {});
    }
  });
});
```

### 常见排版坑点
- 往卡片里塞 20 行 11px 小字，视频平台压缩后完全糊成一片，失去“截屏收藏”价值。
- 卡片外再套外层卡片或铺满整屏，没有留白边框，观感逼仄。

### 可扩展创意位
- 把 `ROLE / CHECKLIST / CONSTRAINT / OUTPUT` 替换成命令卡（`INSTALL / RUN / VERIFY`）或公式参数卡。
- 顶部色带按题材切换为浅青 `#dff6ff`、薄荷绿 `#eaf9f0` 或荧光黄 `#fff6bf`。

---

## 7. 首屏具象透明拆层轻视差页（可选增强）

### 适用叙事场景
需要立体空间感的首屏 Hero 开篇、具象实物隐喻或三层结构直观呈现（配合 [parallax_hero_guide.md](parallax_hero_guide.md) 与 `scripts/prepare_parallax_layers.py` 制备透明层）。**仅作可选增强**：绝不替代组件 ②（纯矢量连续变形机理页），不碰组件 ⑤（真机截图证据页），严禁内联 MP4 视频。

### 版式与体积预算
- **图层与体积**：2–4 层真透明 WebP（推荐 `L1` 远景 / `L2` 主体 / `L3` 近景），各层合计建议 **≤ 150 KB**，整份单文件内联 `data:image/` 总量建议 **≤ 300 KB**；通过 `scripts/prepare_parallax_layers.py` 统一共享边界框裁切缩放，保证各层 1:1 对齐。
- **视差与性能红线**：单层最大位移严格限制在 **≤ 24 px**（防止录屏晕眩与边缘裁切），图层在 `.px-stage-wrap` 内预留 `24 px` 安全内边距；`prefers-reduced-motion: reduce` 自动静止；离开当前页自动 `cancelAnimationFrame` 停帧。
- **前景信息**：所有标题与指标由锐利 HTML/SVG 前景 HUD 渲染（图片内零文字），全页可见正文 ≤ 90 字，可选 2–3 枚叙事节拍按钮实现按层退场/点亮联动。

### 骨架片段（HTML + CSS + JS）

```html
<style>
.px-stage-wrap{position:relative;width:min(920px,100%);aspect-ratio:16/9;max-height:54vh;overflow:hidden}
.px-layer{
  position:absolute;inset:24px;width:calc(100% - 48px);height:calc(100% - 48px);
  object-fit:contain;pointer-events:none;will-change:transform;transition:opacity .35s ease,filter .35s ease;
}
.px-layer.dim{opacity:.22;filter:saturate(.35)}
.px-hud{
  position:absolute;right:20px;bottom:16px;display:flex;align-items:center;gap:10px;
  padding:6px 12px;background:rgba(255,255,255,.92);border:2px solid var(--ink);border-radius:10px;
  font-family:var(--mono);font-size:13px;font-variant-numeric:tabular-nums;
}
.px-hud strong{color:var(--accent);font-size:16px}
</style>

<section class="slide active" id="slide-hero" data-cue="说到「先用一张立体透视图看清三层结构」→ 开屏展示">
  <div class="slide-inner">
    <h1>三层透视：<em>核心引擎</em>如何拆解</h1>
    <div class="px-stage-wrap" data-parallax-stage="hero">
      <!-- 由 scripts/prepare_parallax_layers.py 产出的透明 WebP Base64 data URI -->
      <img class="px-layer" data-layer="L1" data-depth="6"  src="data:image/webp;base64,..." alt="远景背景层">
      <img class="px-layer" data-layer="L2" data-depth="12" src="data:image/webp;base64,..." alt="主体中景层">
      <img class="px-layer" data-layer="L3" data-depth="20" src="data:image/webp;base64,..." alt="近景细节层">
      <div class="px-hud"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4" fill="#16794a"/></svg><span>端到端延迟</span><strong data-px-metric>1.8 ms</strong></div>
    </div>
    <div class="story-ctl" data-px-ctl="hero">
      <button class="btn-step now" type="button" data-px-beat="all">全景</button>
      <button class="btn-step" type="button" data-px-beat="L2">聚焦主体</button>
      <button class="btn-step" type="button" data-px-beat="L3">点亮近景</button>
    </div>
  </div>
</section>
```

```js
// 在主翻页器 triggerSlide(idx) 中调用 heroStage.setActive(idx === 0)
const heroStage = (function initParallax(name) {
  const stage = document.querySelector(`[data-parallax-stage="${name}"]`);
  if (!stage) return { setActive() {} };
  const layers = Array.from(stage.querySelectorAll('.px-layer'));
  const btns = Array.from(document.querySelectorAll(`[data-px-ctl="${name}"] [data-px-beat]`));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tx = 0, ty = 0, cx = 0, cy = 0, lastMove = 0, rafId = 0, active = false;

  stage.addEventListener('pointermove', e => {
    const r = stage.getBoundingClientRect();
    tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
    ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    lastMove = performance.now();
  });
  stage.addEventListener('pointerleave', () => { tx = 0; ty = 0; lastMove = 0; });
  btns.forEach(b => b.addEventListener('click', () => {
    const focus = b.dataset.pxBeat;
    btns.forEach(x => x.classList.toggle('now', x === b));
    layers.forEach(el => el.classList.toggle('dim', focus !== 'all' && el.dataset.layer !== focus));
  }));

  function tick(now) {
    if (!active) return;
    const idle = now - lastMove > 2200;
    const gx = idle ? Math.sin(now * 0.0011) * 0.35 : tx;
    const gy = idle ? Math.cos(now * 0.00085) * 0.25 : ty;
    cx += (gx - cx) * 0.09; cy += (gy - cy) * 0.09;
    layers.forEach(el => {
      const d = Math.max(-24, Math.min(24, Number(el.dataset.depth) || 0));
      el.style.transform = `translate3d(${(cx * d).toFixed(1)}px,${(cy * d).toFixed(1)}px,0)`;
    });
    rafId = requestAnimationFrame(tick);
  }
  return {
    setActive(on) {
      active = Boolean(on) && !reduced;
      cancelAnimationFrame(rafId);
      if (active) rafId = requestAnimationFrame(tick);
      else layers.forEach(el => { el.style.transform = 'translate3d(0,0,0)'; });
    }
  };
})('hero');
```

### 工艺实操备忘
- **白底立体物件抠底去灰影**：处理白色或浅色立体物件时，推荐采用边缘泛洪抠底保住白色主体内部，并裁除原图烘焙的灰底阴影，改由 CSS `filter: drop-shadow(...)` 实时渲染投影，避免透明层叠在方格纸上出现白边或硬灰块。
- **舞台扫光等装饰层收敛边界**：在舞台内叠加扫光、反光条等装饰光效时，建议将装饰层约束在容器 `inset: 0` 内，用 `background-position` 或 `clip-path` 驱动动画（而非把超宽子元素移出容器边界），有助于避免触发视差容器内部溢出告警。

### 常见排版坑点
- 图层未预留 `24 px` 安全内边距直接用 `inset: 0` + 过大位移（> 24 px），在 `overflow: hidden` 容器内造成边缘裁切或触发 `qa_deck.mjs` 视差溢出红灯。
- 模型拆层回退成不透明白底未跑 `prepare_parallax_layers.py pack` 拦截，导致白块盖住淡蓝方格线。
- 忘记在 `triggerSlide(idx)` 中停掉非激活页的 `rAF`，多页切换后后台持续空转掉帧。

### 可扩展创意位
- 将 `.px-hud` 扩展为 2–3 枚极简矢量指示灯（状态点 + 关键数值），切换 `data-px-beat` 节拍时联动更新数字读数。
- 在最顶层叠加一条 `pathLength="1"` 手绘标注引线 SVG，用纯矢量箭头指向中景关键结构。

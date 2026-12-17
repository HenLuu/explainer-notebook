# 纯矢量连续变形手绘动画底座（Vector Story Engine）

本参考提供一份已在真实 16:9 演示页中跑通、零依赖、60fps 顺滑运行的纯矢量手绘动画轻量底座。**用来省掉重复造动画轮子的时间，把精力留在每期独有的创意隐喻、道具与物理动作设计上。**

## 1. 统一手绘墨线 CSS（直接铺在方格纸上，无外框）

```css
.story-svg {
  width: min(1080px, 100%);
  height: auto;
  max-height: 55vh;
  display: block;
  margin: 0 auto;
  overflow: visible;
}
.story-svg .pen2 {
  fill: none;
  stroke: #1d2129;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.story-svg .box2 {
  fill: #ffffff;
  stroke: #1d2129;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.story-svg .face {
  fill: none;
  stroke: #1d2129;
  stroke-width: 2.6;
  stroke-linecap: round;
}
.story-svg .eye { fill: #1d2129; }
.story-svg .hand { fill: #ffffff; stroke: #1d2129; stroke-width: 2.4; }
.story-svg .lbl { font-family: var(--hand); fill: #1d2129; font-weight: 700; }
.story-svg .lbl.g { fill: #5a606c; font-weight: 600; }
.story-svg .lbl.cage { fill: #c81e32; }
.story-svg .lbl.ok { fill: #16794a; }
.story-svg .lbl.blu { fill: #1842b8; }
.story-svg .lbl.red { fill: url(#fhp); } /* 彩虹渐变高亮字，可按题材换单色 */
.story-svg .pen2.cg { stroke: #c81e32; }
.story-svg .pen2.ok { stroke: #16794a; }
.story-svg .pen2.blu { stroke: #1842b8; }
.story-svg .pen2.red { stroke: url(#fhp); }
.story-svg .dr { stroke-dasharray: 1; stroke-dashoffset: 1; } /* 配合 pathLength="1" 自绘 */

/* 克制的淡彩手绘填充 */
.story-svg .fill-note  { fill: #fff6bf; }
.story-svg .fill-bad   { fill: #fff0f2; }
.story-svg .fill-ok    { fill: #eaf9f0; }
.story-svg .fill-sky   { fill: #eef5ff; }
.story-svg .fill-coin  { fill: #ffd84d; }
```

> 渐变笔 `<linearGradient id="fhp">` 放在页面顶部的隐藏 `<svg><defs>` 中，可按每期主题色替换为钴蓝渐变、森林绿渐变或暖橙渐变，不必每期都用彩虹色。

## 2. 轻量缓动、自绘线条与作用域隔离播放器

```js
const $id = id => document.getElementById(id);
const cl = v => v < 0 ? 0 : v > 1 ? 1 : v;
const seg = (p, a, b) => cl((p - a) / (b - a));
const ease = t => t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2) / 2;
const out3 = t => 1 - Math.pow(1 - t, 3);
const back = t => { const c = 2.70158; return 1 + c*Math.pow(t-1,3) + 1.70158*Math.pow(t-1,2); };
const bell = t => Math.sin(Math.PI * t);
const rn = v => (Math.round(v * 10) / 10);
const setOp = (el, v) => { if (el) el.style.opacity = cl(v).toFixed(3); };
// 关键：所有需要“一笔一笔画出来”的路径在 SVG 里加 pathLength="1" 与 class="dr"
const drawStr = (el, t) => { if (el) el.style.strokeDashoffset = (1 - cl(t)).toFixed(3); };

/**
 * 连续时间轴故事播放器：
 * - 自动循环，并在 beats[i].hold 附近自动放慢 4 倍留出阅读停顿
 * - 严格按 stepAttr（例如 data-s2p / data-s4p）隔离作用域，绝不与其他页按钮串页
 */
function makeStoryPlayer(cfg) {
  const { capId, subId, stepsId, playBtnId, stepAttr, durMs, beats, renderFn } = cfg;
  const cap = $id(capId), sub = $id(subId);
  const stepsEl = $id(stepsId), playBtn = $id(playBtnId);
  const btns = Array.from(document.querySelectorAll('[' + stepAttr + ']'));
  let p = 0.02, playing = true, active = false, lastT = 0, lastK = -1, rafId = 0;

  function updateCap(k) {
    btns.forEach((b, idx) => b.classList.toggle('now', idx === k));
    if (stepsEl) {
      Array.from(stepsEl.children).forEach((d, i) => {
        d.className = i === k ? 'now' : i < k ? 'on' : '';
      });
    }
    if (k !== lastK) {
      lastK = k;
      if (cap && sub && beats[k]) {
        cap.className = 'cap' + (beats[k].highlight ? ' f' : '');
        cap.innerHTML = beats[k].title;
        sub.textContent = beats[k].sub;
      }
    }
  }
  function drawAt(val) {
    p = val;
    updateCap(renderFn(p));
  }
  function tick(now) {
    if (!active) { rafId = 0; return; }
    if (playing) {
      if (!lastT) lastT = now;
      const dt = Math.min(50, now - lastT);
      lastT = now;
      let speed = 1 / durMs;
      for (let i = 0; i < beats.length; i++) {
        if (Math.abs(p - beats[i].hold) < 0.032) { speed *= 0.24; break; }
      }
      p += dt * speed;
      if (p > 1.04) p = 0.01;
      drawAt(Math.min(1, p));
    } else {
      lastT = now;
    }
    rafId = requestAnimationFrame(tick);
  }
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      playing = !playing;
      playBtn.textContent = playing ? '⏸ 暂停循环' : '▶ 自动循环';
      lastT = 0;
      if (playing && active && !rafId) rafId = requestAnimationFrame(tick);
    });
  }
  btns.forEach(b => b.addEventListener('click', () => {
    playing = false;
    if (playBtn) playBtn.textContent = '▶ 自动循环';
    drawAt(parseFloat(b.getAttribute(stepAttr)));
  }));
  drawAt(0.02);
  return {
    setActive(on) {
      active = on;
      if (on) {
        playing = true;
        if (playBtn) playBtn.textContent = '⏸ 暂停循环';
        p = 0.01; lastT = 0; lastK = -1;
        drawAt(0.01);
        if (!rafId) rafId = requestAnimationFrame(tick);
      } else if (rafId) {
        cancelAnimationFrame(rafId); rafId = 0;
      }
    },
    jump(val) {
      playing = false;
      if (playBtn) playBtn.textContent = '▶ 自动循环';
      drawAt(val);
    }
  };
}
```

## 3. 开箱默认主角骨骼（可自由替换外形）

下面这套参数化骨骼驱动一个圆角小方块角色（物理压扁/弹起、眉头皱起/舒展、嘴角弧度、冒汗滴落、二次贝塞尔手臂追随目标手部坐标）。**讲 AI 模型或智能体时可直接开箱用；讲其他题材时，完全可以按相同思路自由换成齿轮、天平、卡片树、终端窗口、小快递箱等自创矢量主体。**

```js
function setModelRig(pfx, cfg) {
  const { cx, gy, w, h, m, b, rot = 0, sweat = 0, sweatY = 0, hl, hr } = cfg;
  const g = $id(pfx + 'ModelG') || $id(pfx + 'Model');
  const body = $id(pfx + 'Body');
  if (!g || !body) return;
  g.setAttribute('transform', `translate(${rn(cx)} ${rn(gy)}) rotate(${rot.toFixed(1)})`);
  body.setAttribute('x', rn(-w/2)); body.setAttribute('y', rn(-h));
  body.setAttribute('width', rn(w)); body.setAttribute('height', rn(h));
  body.setAttribute('rx', rn(Math.min(w, h) * 0.17));

  const sc = w / 124;
  const ex = 16*sc, er = 4.3*sc, ey = -h*0.63, mw = 13*sc, my = ey + 17*sc;
  const eyeL = $id(pfx + 'EyeL'), eyeR = $id(pfx + 'EyeR');
  if (eyeL) { eyeL.setAttribute('cx', rn(-ex)); eyeL.setAttribute('cy', rn(ey)); eyeL.setAttribute('r', rn(er)); }
  if (eyeR) { eyeR.setAttribute('cx', rn(ex));  eyeR.setAttribute('cy', rn(ey)); eyeR.setAttribute('r', rn(er)); }
  const browL = $id(pfx + 'BrowL'), browR = $id(pfx + 'BrowR');
  if (browL) { browL.setAttribute('d', `M${rn(-(ex+er+3))} ${rn(ey-er-4)} L${rn(-(ex-er-1))} ${rn(ey-er-4-4.5*b)}`); setOp(browL, Math.min(1, b*1.6)); }
  if (browR) { browR.setAttribute('d', `M${rn(ex+er+3)} ${rn(ey-er-4)} L${rn(ex-er-1)} ${rn(ey-er-4-4.5*b)}`); setOp(browR, Math.min(1, b*1.6)); }
  const mouth = $id(pfx + 'Mouth');
  if (mouth) mouth.setAttribute('d', `M${rn(-mw)} ${rn(my)} Q0 ${rn(my + m*mw*0.95)} ${rn(mw)} ${rn(my)}`);
  const nm = $id(pfx + 'Name');
  if (nm) nm.setAttribute('y', rn(-h * 0.14));
  const sw = $id(pfx + 'Sweat');
  if (sw) { sw.setAttribute('transform', `translate(${rn(w/2 + 9)} ${rn(-h*0.84 + sweatY)})`); setOp(sw, sweat); }

  const armL = $id(pfx + 'ArmL'), handL = $id(pfx + 'HandL');
  if (armL && handL && hl) {
    const sx = cx - w/2, sy = gy - h*0.56;
    armL.setAttribute('d', `M${rn(sx)} ${rn(sy)} Q${rn((sx+hl[0])*0.5-10)} ${rn((sy+hl[1])*0.5+8)} ${rn(hl[0])} ${rn(hl[1])}`);
    handL.setAttribute('cx', rn(hl[0])); handL.setAttribute('cy', rn(hl[1]));
  }
  const armR = $id(pfx + 'ArmR'), handR = $id(pfx + 'HandR');
  if (armR && handR && hr) {
    const sx = cx + w/2, sy = gy - h*0.56;
    armR.setAttribute('d', `M${rn(sx)} ${rn(sy)} Q${rn((sx+hr[0])*0.5+10)} ${rn((sy+hr[1])*0.5+8)} ${rn(hr[0])} ${rn(hr[1])}`);
    handR.setAttribute('cx', rn(hr[0])); handR.setAttribute('cy', rn(hr[1]));
  }
}
```

## 4. 创意构图与四条避坑清单

- **让物理变化本身讲故事**：不要让图标原地淡入淡出。优先设计因果动作——例如重物砸下时主角高度 `h` 压扁、重物旋转飞散后 `back()` 弹簧回弹；多个工具图标沿轨道收敛合体成 1 个窗口；剪刀剪掉红色过期块后，剩余绿色块平滑左移收紧并腾出大片干净空间；仪表盘指针随操作从红区摆到绿区。
- **停帧时间点必须落在动作完全落位之后**：点击步骤按钮跳到 `data-*p` 时，该拍的关键结论文字、红叉或绿勾必须已经达到 `opacity = 1` 且 `drawStr = 1`（绝不停在半透明或只画了一半的叉号上）。
- **退场元素彻底清零，不留鬼影**：被剪掉或扫飞的旧块要淡到 `opacity: 0`，避免在底部标题或容器边框旁留下浅红残影。
- **SVG 禁用系统彩色 Emoji，严格隔离按钮选择器**：车票、相机、剪刀、秒表等小物件统一用 2–4 条矢量 `<path>` / `<rect>` / `<circle>` 绘制；多页共用 `.btn-step` 样式时，每页 JS 只能查自己专属属性（如 `.btn-step[data-s2p]`），严禁全局 `querySelectorAll('.btn-step')`。

## 5. 一源双出时钟桥接（v2.3.0：网页交互 ↔ HyperFrames 4K 视频）

`renderFn(p)` / `renderScene(t)` 本质上是纯粹的确定性时间函数，因此同一段矢量物理动画无需重写，即可同时驱动两种模式（完整规范见 [dual_mode_engine.md](dual_mode_engine.md)）：

- **模式 A（交互 HTML）**：接入 [starter_template.html](starter_template.html) 内置的 `createDualClock({ beats, onRender })`（支持点击画布 / 空格 / 方向键逐拍推进），或沿用上方 `makeStoryPlayer` 自动循环 + 步骤按钮。
- **模式 B（HyperFrames 4K 视频）**：将同一个 `renderScene(t)` 放进子合成 `<template>`，用暂停的 GSAP 时间轴线性推进 `clock.t`：
  ```js
  const tl = gsap.timeline({ paused: true });
  const clock = { t: 0 };
  tl.to(clock, { t: DURATION, duration: DURATION, ease: "none", onUpdate: () => renderScene(clock.t) }, 0);
  window.__timelines["stage-layer"] = tl;
  renderScene(0);
  tl.seek(0);
  ```
- 若需手绘纸感线条微颤（Line Boil），采用确定性 `Math.floor(t * 6) % 2` 替代随机抖动，确保 HyperFrames 多核并发逐帧渲染时画面完全一致。

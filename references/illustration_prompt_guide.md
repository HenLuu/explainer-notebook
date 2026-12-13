# 可选同画风手绘氛围插画生图规范（仅用于非机理静态配图）

> **适用边界（v2 更新）**：凡涉及**机理演变、因果对比、流程改造或资源变化**，默认优先采用 [vector_story_engine.md](vector_story_engine.md) 制作纯矢量连续变形 SVG 动画，**严禁**拿本指南生成的静态大图切成区块假装动画。本指南仅用于确实需要具象生活场景、氛围配图或单张静态概念隐喻插画时的可选辅助生图（优先 `image-generator`，失败或指定 4K 时走 `gemini-api`），且主角与隐喻按当期题材自由设计，不必每期固定使用小机器人。

## 1. 视觉 DNA（不可偏离）

- **纯白底画布**：严格纯平 `#FFFFFF` 白色背景，无灰色阴影块、无渐变底纹、无写实摄影质感，无缝贴合白色方格纸。
- **线条与色彩**：粗黑圆润手绘/矢量描边（约 2.5–3px 圆头），搭配高辨识度明快马克笔平涂填充：
  - 天空青 `#57D9F5`（终端窗口、放大镜、剪刀、高效执行）
  - 柠檬黄 `#FFE666`（极简便利贴、高亮要点）
  - 暖金币 `#F7C948`（费用/耗时对比：高堆金币 vs 2 枚金币）
  - 珊瑚红 `#F25767`（错误叉号 `✗`、超限红线、痛点警示）
  - 薄荷绿 `#67D98B`（通过勾号 `✓`、健康状态）
- **固定主角与实物隐喻**：
  - **小机器人主角**：圆角白色小方头 + 小天线 + 发光青色眼睛；过载时画 `> <` 冒汗晕眩，解放后画 `^ ^` 微笑配金色闪光星。
  - **典型直观隐喻**：
    - 臃肿规则 = 摇摇欲坠的厚文件堆；极简说明 = 一张干净的黄色便利贴；
    - 零碎插件 = 挤满 9 宫格的小灰图标；统一入口 = 1 个带秒表的 `>_` 终端窗口；
    - 清理冗余 = 青色剪刀把灰色 `[×]` 记忆块剪掉；
    - 费用对比 = 12–18 枚高堆金币 + 红叉 vs 2 枚金币 + 绿勾。
- **严格零文字红线**：生成图内 **严禁出现任何中英文单词、字母或数字**（避免 AI 乱码），所有标题、数字与双栏说明一律用矢量 HTML 渲染在图片上方/下方。

## 2. 标准 Prompt 模板（按场景替换括号内容）

```text
Generate a wide 2.4:1 horizontal editorial technical illustration strictly matching the clean modern hand-drawn vector icon style of Microsoft Research's Freehand paper (pure solid #FFFFFF white background, bold clean rounded black outlines, bright flat marker fills in sky cyan #57D9F5, canary yellow #FFE666, mint green #67D98B, coral red #F25767, warm gold #F7C948):

Layout: Clean left-to-right comparison separated by a vertical light gray dashed divider line down the middle:
- LEFT HALF ({旧做法/痛点隐喻}): A cute small white rounded-square robot character with a tiny antenna, looking dizzy and sweating with "> <" eyes, next to {具象旧做法物件，如 towering messy stack of thick paper folders / cluttered 3x3 icon grid / tall stack of 12 gold coins}, ending with a bold coral-red "X" mark.
- RIGHT HALF ({新做法/解法隐喻}): The same cute small robot character smiling happily with "^ ^" eyes and golden sparkle stars around its head, using {具象新做法物件，如 one clean canary-yellow sticky note / cyan terminal window / cyan scissors trimming paper}, ending with a tiny stack of 2 gold coins and a bold mint-green checkmark icon.

STRICT NEGATIVE CONSTRAINTS:
- ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS anywhere in the image.
- Pure flat #FFFFFF white background, no shadows, no gradients, no photorealism.
```

## 3. 入库与验收

- 肉眼用 `read_file` 验收生成图：确认无乱码文字、白底纯净、左右隐喻一目了然。
- 用 Pillow 压缩至宽 `1600–2000px`、质量 `90–92` 的 WebP 后 Base64 内联进单文件 HTML。

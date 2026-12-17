#!/usr/bin/env python3
"""
Explainer Notebook — HyperFrames Paper-Pill Subtitles & Chapter Progress Generator (v2.3.0)

Consumes real `oil-subtitle` artifacts:
  - `subtitle-transcript.json`:
      { "schema_version": 1, "duration": 34.0, "segments": [{"start": 0.12, "end": 0.92, "text": "..."}] }
  - `subtitle-chapters.json` (optional):
      { "schema_version": 1, "enabled": true, "duration": 34.0,
        "chapters": [{"index": 1, "title": "...", "start": 0.0, "end": 12.7, "start_segment_id": 0}] }

Generates:
  1. A ready-to-mount HyperFrames `<template>` sub-composition (`compositions/captions.html`)
     with paper-pill animated subtitles and a matching paper-style chapter progress bar.
  2. An optional normalized JSON manifest (`--out-json`) describing segments, chapters,
     PiP avoidance zones, and bottom safe-area reservation.

Two Workflow Modes:
  - Pure Workflow 2 (default): renders paper subtitles + chapter progress bar in the single
    HyperFrames 4K pass.
  - 1+2 Hybrid Mode (`--no-subtitles`): disables bottom subtitles and chapter bar (also
    toggleable at runtime via HyperFrames variable `showSubtitles=false`) and records
    `bottomSafeHeight` (default 150px on 1080p) so downstream `oil-subtitle` burning has a
    guaranteed clean bottom band.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from typing import Any


STYLE_TOKENS: dict[str, dict[str, str]] = {
    "lab-grid-classic": {
        "pill_bg": "rgba(255, 255, 255, 0.95)",
        "pill_border": "#1d2129",
        "text_color": "#1d2129",
        "em_bg": "#ffe872",
        "red_color": "#c81e32",
        "bar_bg": "rgba(255, 255, 255, 0.92)",
        "bar_fill": "#1842b8",
        "bar_active_bg": "#eef5ff",
        "bar_active_text": "#1842b8",
        "bar_muted_text": "#5a606c",
    },
    "freehand-theatre": {
        "pill_bg": "rgba(253, 252, 248, 0.96)",
        "pill_border": "#1d2129",
        "text_color": "#1d2129",
        "em_bg": "#ffe872",
        "red_color": "#c81e32",
        "bar_bg": "rgba(253, 252, 248, 0.94)",
        "bar_fill": "#ea580c",
        "bar_active_bg": "#fff7ed",
        "bar_active_text": "#c2410c",
        "bar_muted_text": "#5a606c",
    },
}


def fail(msg: str, code: int = 1) -> None:
    print(f"[build_hyperframes_subtitles] Error: {msg}", file=sys.stderr)
    raise SystemExit(code)


def load_transcript(path: Path) -> tuple[list[dict[str, Any]], float]:
    if not path.exists():
        fail(f"Transcript file not found: {path}")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        raw_segments = raw
        declared_dur = 0.0
    elif isinstance(raw, dict):
        raw_segments = raw.get("segments") or []
        declared_dur = float(raw.get("duration") or 0.0)
    else:
        fail("Transcript JSON must be an object with 'segments' or a JSON array.")

    segments: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_segments):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "").strip()
        start = float(item.get("start", 0.0))
        end = float(item.get("end", start))
        if not text or end <= start:
            continue
        seg: dict[str, Any] = {
            "id": f"cap-{idx + 1}",
            "index": idx + 1,
            "start": round(start, 3),
            "end": round(end, 3),
            "text": text,
        }
        if isinstance(item.get("highlights"), list):
            seg["highlights"] = [str(x) for x in item["highlights"] if str(x).strip()]
        if isinstance(item.get("alerts"), list):
            seg["alerts"] = [str(x) for x in item["alerts"] if str(x).strip()]
        if item.get("zone"):
            seg["zone"] = str(item["zone"])
        segments.append(seg)

    if not segments:
        fail(f"No valid timed segments found in {path}")

    inferred_dur = max(declared_dur, max(s["end"] for s in segments))
    return segments, round(inferred_dur, 3)


def load_chapters(
    path: Path | None,
    duration: float,
    *,
    force_chapters: bool,
    disable_chapters: bool,
) -> tuple[list[dict[str, Any]], bool]:
    if disable_chapters or path is None:
        return [], False
    if not path.exists():
        fail(f"Chapters file not found: {path}")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        enabled = bool(raw)
        raw_chapters = raw
    elif isinstance(raw, dict):
        raw_chapters = raw.get("chapters") or []
        enabled = bool(raw.get("enabled", bool(raw_chapters)))
        if force_chapters and raw_chapters:
            enabled = True
    else:
        fail("Chapters JSON must be an object with 'chapters' or a JSON array.")

    if not enabled or not raw_chapters:
        return [], False

    chapters: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_chapters):
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        start = 0.0 if idx == 0 else float(item.get("start", 0.0))
        end = float(item.get("end", duration))
        if not title or end <= start:
            continue
        chapters.append(
            {
                "index": int(item.get("index", idx + 1)),
                "title": title,
                "start": round(start, 3),
                "end": round(min(duration, end) if idx + 1 < len(raw_chapters) else max(duration, end), 3),
            }
        )
    if chapters:
        chapters[-1]["end"] = round(max(duration, chapters[-1]["end"]), 3)
    return chapters, bool(chapters)


def load_pip_schedule(path: Path | None) -> list[dict[str, Any]]:
    """
    Optional JSON specifying PiP talking-head location over time so subtitle pills
    never collide with the PiP bubble:
      [{"start": 0, "end": 23.6, "zone": "left"}, {"start": 23.6, "end": 34.0, "zone": "right"}]
    Valid zones: "full" (centered), "left" (PiP at bottom-right), "right" (PiP at bottom-left).
    """
    if path is None:
        return []
    if not path.exists():
        fail(f"PiP schedule file not found: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        fail("PiP schedule JSON must be an array of {start, end, zone} objects.")
    return data


def resolve_zone(seg: dict[str, Any], pip_schedule: list[dict[str, Any]]) -> str:
    if seg.get("zone") in ("full", "left", "right"):
        return str(seg["zone"])
    mid = (seg["start"] + seg["end"]) * 0.5
    for rule in pip_schedule:
        s = float(rule.get("start", 0.0))
        e = float(rule.get("end", 1e9))
        if s <= mid < e and rule.get("zone") in ("full", "left", "right"):
            return str(rule["zone"])
    return "full"


def format_caption_html(seg: dict[str, Any]) -> str:
    """Escape text safely and render inline ==em== / !!red!! markers or explicit highlight lists."""
    text = seg["text"]
    # Support optional inline markup ==highlight== and !!alert!! before escaping
    tokens: list[tuple[str, str]] = []
    pattern = re.compile(r"(==[^=]+==|!![^!]+!!)")
    pos = 0
    for m in pattern.finditer(text):
        if m.start() > pos:
            tokens.append(("plain", text[pos : m.start()]))
        raw_tok = m.group(0)
        if raw_tok.startswith("=="):
            tokens.append(("em", raw_tok[2:-2]))
        else:
            tokens.append(("red", raw_tok[2:-2]))
        pos = m.end()
    if pos < len(text):
        tokens.append(("plain", text[pos:]))

    out_parts: list[str] = []
    highlights = seg.get("highlights") or []
    alerts = seg.get("alerts") or []

    for kind, chunk in tokens:
        escaped = html.escape(chunk)
        if kind == "em":
            out_parts.append(f'<span class="cap-em">{escaped}</span>')
        elif kind == "red":
            out_parts.append(f'<span class="cap-red">{escaped}</span>')
        else:
            rendered = escaped
            for h in highlights:
                eh = html.escape(h)
                if eh:
                    rendered = rendered.replace(eh, f'<span class="cap-em">{eh}</span>')
            for a in alerts:
                ea = html.escape(a)
                if ea:
                    rendered = rendered.replace(ea, f'<span class="cap-red">{ea}</span>')
            out_parts.append(rendered)
    return "".join(out_parts)


def render_captions_template(
    *,
    composition_id: str,
    width: int,
    height: int,
    duration: float,
    segments: list[dict[str, Any]],
    chapters: list[dict[str, Any]],
    show_subtitles: bool,
    show_chapters: bool,
    safe_bottom: int,
    style_name: str,
    font_family: str,
    font_css: str,
) -> str:
    tok = STYLE_TOKENS[style_name]
    has_chapters_ui = show_subtitles and show_chapters and len(chapters) >= 2
    cap_bottom = 66 if has_chapters_ui else 42

    # Group rendered caption elements by horizontal zone
    zone_divs: dict[str, list[str]] = {"full": [], "left": [], "right": []}
    for seg in segments:
        z = seg["zone"]
        markup = format_caption_html(seg)
        zone_divs[z].append(f'        <div id="{seg["id"]}" class="cap-line">{markup}</div>')

    zones_html_parts: list[str] = []
    if show_subtitles:
        for z in ("full", "left", "right"):
            if zone_divs[z]:
                inner = "\n".join(zone_divs[z])
                zones_html_parts.append(f'      <div class="cap-zone cap-{z}">\n{inner}\n      </div>')
    zones_html = "\n".join(zones_html_parts)

    # Render paper-style chapter progress bar HTML
    chapters_html = ""
    if has_chapters_ui:
        ch_items: list[str] = []
        for idx, ch in enumerate(chapters):
            flex_w = max(0.05, (ch["end"] - ch["start"]) / max(duration, 0.001))
            ch_items.append(
                f'        <div id="ch-seg-{idx + 1}" class="ch-seg" style="flex:{flex_w:.4f}">'
                f'<span class="ch-dot"></span>'
                f'<span class="ch-title">{html.escape(ch["title"])}</span>'
                f"</div>"
            )
        ch_joined = "\n".join(ch_items)
        chapters_html = f"""
      <div id="chapter-bar" class="chapter-bar" data-layout-allow-caption-zone>
        <div class="ch-track">
          <div id="ch-progress-fill" class="ch-progress-fill"></div>
        </div>
        <div class="ch-labels">
{ch_joined}
        </div>
      </div>"""

    cues_json = json.dumps(
        [{"id": f"#{s['id']}", "s": s["start"], "e": s["end"]} for s in segments],
        ensure_ascii=False,
    )
    chapters_json = json.dumps(
        [
            {"id": f"#ch-seg-{i + 1}", "s": c["start"], "e": c["end"]}
            for i, c in enumerate(chapters)
        ],
        ensure_ascii=False,
    )

    hidden_attr = ' data-subtitles-enabled="true"' if show_subtitles else ' data-subtitles-enabled="false"'

    return f"""<template>
  <style>
{font_css.rstrip()}
    #root {{
      position: absolute;
      inset: 0;
      font-family: {font_family};
      pointer-events: none;
    }}

    #cap-shell {{
      position: absolute;
      inset: 0;
      pointer-events: none;
    }}

    #cap-wrap {{
      position: absolute;
      left: 0;
      right: 0;
      bottom: {cap_bottom}px;
      height: 76px;
    }}

    .cap-zone {{
      position: absolute;
      bottom: 0;
      height: 76px;
      display: flex;
      align-items: center;
      justify-content: center;
    }}

    /* Full-width centered zone (no PiP conflict) */
    .cap-full {{ left: 96px; right: 96px; }}
    /* PiP at bottom-right -> captions center cleanly in left-center lane */
    .cap-left {{ left: 64px; width: 1496px; }}
    /* PiP at bottom-left -> captions center cleanly in right-center lane */
    .cap-right {{ left: 360px; width: 1496px; }}

    .cap-line {{
      position: absolute;
      padding: 12px 30px;
      border-radius: 16px;
      background: {tok['pill_bg']};
      border: 2.5px solid {tok['pill_border']};
      color: {tok['text_color']};
      font-size: 32px;
      font-weight: 700;
      letter-spacing: 0.02em;
      line-height: 1.25;
      white-space: nowrap;
      box-shadow: 0 10px 24px rgba(29, 33, 41, 0.12);
      opacity: 0;
    }}

    .cap-em {{
      background: {tok['em_bg']};
      padding: 1px 8px;
      border-radius: 6px;
      color: {tok['text_color']};
    }}

    .cap-red {{
      color: {tok['red_color']};
    }}

    /* Paper-Style Chapter Progress Bar */
    .chapter-bar {{
      position: absolute;
      left: 64px;
      right: 64px;
      bottom: 14px;
      height: 38px;
      background: {tok['bar_bg']};
      border: 2px solid {tok['pill_border']};
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 6px 14px rgba(29, 33, 41, 0.09);
      display: flex;
      flex-direction: column;
    }}

    .ch-track {{
      position: relative;
      height: 6px;
      width: 100%;
      background: rgba(29, 33, 41, 0.1);
      border-bottom: 1.5px solid rgba(29, 33, 41, 0.18);
    }}

    .ch-progress-fill {{
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 100%;
      background: {tok['bar_fill']};
      transform-origin: 0% 50%;
    }}

    .ch-labels {{
      flex: 1;
      display: flex;
      align-items: stretch;
    }}

    .ch-seg {{
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 0 10px;
      border-right: 1.5px dashed rgba(29, 33, 41, 0.25);
      color: {tok['bar_muted_text']};
      font-size: 17px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
    }}

    .ch-seg:last-child {{
      border-right: none;
    }}

    .ch-dot {{
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: rgba(29, 33, 41, 0.28);
      flex: none;
    }}

    .ch-title {{
      overflow: hidden;
      text-overflow: ellipsis;
    }}
  </style>

  <div
    id="root"
    data-composition-id="{html.escape(composition_id)}"
    data-width="{width}"
    data-height="{height}"
    data-safe-bottom="{safe_bottom}"{hidden_attr}
  >
    <div id="cap-shell" class="clip" data-start="0" data-duration="{duration:.3f}" data-track-index="0" data-layout-allow-caption-zone>
      <div id="cap-wrap">
{zones_html}
      </div>{chapters_html}
    </div>
  </div>

  <script>
    const tl = gsap.timeline({{ paused: true }});
    const SHOW_SUBTITLES_DEFAULT = {str(show_subtitles).lower()};
    const SHOW_CHAPTERS_DEFAULT = {str(has_chapters_ui).lower()};
    const DURATION = {duration:.3f};
    const ACTIVE_BG = "{tok['bar_active_bg']}";
    const ACTIVE_COLOR = "{tok['bar_active_text']}";
    const MUTED_COLOR = "{tok['bar_muted_text']}";
    const BAR_FILL = "{tok['bar_fill']}";

    const vars = window.__compositionVariables || {{}};
    const showSubtitles = vars.showSubtitles !== undefined ? Boolean(vars.showSubtitles) : SHOW_SUBTITLES_DEFAULT;
    const showChapters = vars.showChapters !== undefined ? Boolean(vars.showChapters) : SHOW_CHAPTERS_DEFAULT;

    const cues = {cues_json};
    const chapters = {chapters_json};

    if (!showSubtitles) {{
      gsap.set("#cap-wrap", {{ opacity: 0 }});
      if (document.getElementById("chapter-bar")) {{
        gsap.set("#chapter-bar", {{ opacity: 0 }});
      }}
    }} else {{
      cues.forEach((c) => {{
        const el = document.querySelector(c.id);
        if (!el) return;
        gsap.set(el, {{ opacity: 0, y: 10 }});
        tl.to(el, {{ opacity: 1, y: 0, duration: 0.14, ease: "power2.out" }}, c.s);
        tl.to(el, {{ opacity: 0, y: -6, duration: 0.12, ease: "power2.in" }}, Math.max(c.s + 0.18, c.e - 0.12));
      }});

      const barEl = document.getElementById("chapter-bar");
      const fillEl = document.getElementById("ch-progress-fill");
      if (barEl && !showChapters) {{
        gsap.set(barEl, {{ opacity: 0 }});
      }} else if (barEl && fillEl && chapters.length > 0) {{
        gsap.set(fillEl, {{ scaleX: 0 }});
        tl.to(fillEl, {{ scaleX: 1, duration: DURATION, ease: "none" }}, 0);
        chapters.forEach((ch) => {{
          const segEl = document.querySelector(ch.id);
          if (!segEl) return;
          const dotEl = segEl.querySelector(".ch-dot");
          tl.set(segEl, {{ backgroundColor: ACTIVE_BG, color: ACTIVE_COLOR }}, ch.s);
          if (dotEl) tl.set(dotEl, {{ backgroundColor: BAR_FILL }}, ch.s);
          if (ch.e < DURATION - 0.05) {{
            tl.set(segEl, {{ backgroundColor: "transparent", color: MUTED_COLOR }}, ch.e);
            if (dotEl) tl.set(dotEl, {{ backgroundColor: "rgba(29, 33, 41, 0.28)" }}, ch.e);
          }}
        }});
      }}
    }}

    window.__timelines["{composition_id}"] = tl;
    tl.seek(0);
  </script>
</template>
"""


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description=(
            "Build HyperFrames paper-pill animated subtitles + matching chapter progress bar "
            "from `oil-subtitle` subtitle-transcript.json & subtitle-chapters.json."
        ),
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("--transcript", type=Path, required=True, help="Path to oil-subtitle `subtitle-transcript.json`.")
    p.add_argument("--chapters", type=Path, default=None, help="Optional path to oil-subtitle `subtitle-chapters.json`.")
    p.add_argument("--out-html", type=Path, required=True, help="Output HyperFrames sub-composition HTML path (e.g. compositions/captions.html).")
    p.add_argument("--out-json", type=Path, default=None, help="Optional normalized JSON output path for stage/tooling reuse.")
    p.add_argument("--pip-schedule", type=Path, default=None, help="Optional JSON array of {start, end, zone} for PiP collision avoidance.")
    p.add_argument("--composition-id", default="captions-layer", help="HyperFrames data-composition-id.")
    p.add_argument("--duration", type=float, default=None, help="Explicit composition duration in seconds (default: inferred from transcript).")
    p.add_argument("--width", type=int, default=1920, help="Logical composition width.")
    p.add_argument("--height", type=int, default=1080, help="Logical composition height.")
    p.add_argument(
        "--subtitles",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Render bottom subtitles & chapter bar. Pass --no-subtitles for 1+2 hybrid bare-video mode with bottom safe area reserved.",
    )
    p.add_argument(
        "--chapters-bar",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Render matching chapter progress bar when chapters are available. Pass --no-chapters-bar to hide.",
    )
    p.add_argument(
        "--force-chapters",
        action="store_true",
        help="Render chapters even if `subtitle-chapters.json` has enabled=false (e.g. short videos with manual chapters).",
    )
    p.add_argument("--safe-bottom", type=int, default=150, help="Reserved bottom safe-zone height in logical px (on 1080p) for subtitles/hybrid burn.")
    p.add_argument("--style", choices=sorted(STYLE_TOKENS.keys()), default="freehand-theatre", help="Visual token preset matching styles/*.md.")
    p.add_argument("--font-family", default='"PingFangLocal", "HandLocal", sans-serif', help="CSS font-family stack for captions.")
    p.add_argument("--font-css", type=Path, default=None, help="Optional CSS file containing @font-face declarations to inline into <style>.")
    p.add_argument("--json", action="store_true", help="Emit JSON summary to stdout.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    segments, inferred_dur = load_transcript(args.transcript)
    duration = round(args.duration, 3) if args.duration is not None else inferred_dur
    chapters, chapters_enabled = load_chapters(
        args.chapters,
        duration,
        force_chapters=args.force_chapters,
        disable_chapters=(not args.chapters_bar) or (not args.subtitles),
    )
    pip_schedule = load_pip_schedule(args.pip_schedule)
    for seg in segments:
        seg["zone"] = resolve_zone(seg, pip_schedule)

    font_css = ""
    if args.font_css:
        if not args.font_css.exists():
            fail(f"--font-css file not found: {args.font_css}")
        font_css = args.font_css.read_text(encoding="utf-8")

    html_out = render_captions_template(
        composition_id=args.composition_id,
        width=args.width,
        height=args.height,
        duration=duration,
        segments=segments,
        chapters=chapters,
        show_subtitles=args.subtitles,
        show_chapters=chapters_enabled,
        safe_bottom=args.safe_bottom,
        style_name=args.style,
        font_family=args.font_family,
        font_css=font_css,
    )

    args.out_html.parent.mkdir(parents=True, exist_ok=True)
    args.out_html.write_text(html_out, encoding="utf-8")

    normalized = {
        "schema_version": 1,
        "composition_id": args.composition_id,
        "mode": "all-in-one" if args.subtitles else "hybrid-bare-safe-zone",
        "showSubtitles": args.subtitles,
        "showChapters": chapters_enabled,
        "bottomSafeHeight": args.safe_bottom,
        "duration": duration,
        "width": args.width,
        "height": args.height,
        "style": args.style,
        "segment_count": len(segments),
        "chapter_count": len(chapters),
        "segments": segments,
        "chapters": chapters,
    }
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(
            json.dumps(normalized, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    summary = {
        "ok": True,
        "mode": normalized["mode"],
        "out_html": str(args.out_html),
        "out_json": str(args.out_json) if args.out_json else None,
        "duration": duration,
        "segments": len(segments),
        "chapters": len(chapters),
        "showSubtitles": args.subtitles,
        "showChapters": chapters_enabled,
        "bottomSafeHeight": args.safe_bottom,
    }
    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        print(
            f"[build_hyperframes_subtitles] OK ({summary['mode']}): {args.out_html} "
            f"(segments={len(segments)}, chapters={len(chapters)}, safe_bottom={args.safe_bottom}px)"
        )


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Explainer Notebook — Retina Screen-Recording Slicer (v2.3.0)

Extracts clean, sharp, non-upscaled UI evidence clips or stills from high-DPI
screen recordings (or directly from a `cua-driver` recorded trajectory folder).

Design principles:
  - Preserves native readable UI size by default — NEVER forces upscaling that
    causes blurry text (optional --max-width / --max-height only caps down).
  - Supports exact pixel crops (`W:H:X:Y`), normalized crops (`x,y,w,h` in 0..1),
    start/end/duration trims, MP4/MOV/WebM/PNG/WebP output, and JSON batch manifests.
  - Native `cua-driver` handoff: pass a `cua-driver` recording directory containing
    `session.json` + `recording.mp4` + `turn-NNNNN/action.json`, and optionally
    slice around specific turn ranges (`--cua-turns 2-5 --pad 0.5`).

Requirements:
  - Python 3.9+
  - ffmpeg & ffprobe in PATH
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

STILL_FORMATS = {"png", "webp"}
VIDEO_FORMATS = {"mp4", "mov", "webm"}


def fail(msg: str, code: int = 1) -> None:
    print(f"[slice_retina] Error: {msg}", file=sys.stderr)
    raise SystemExit(code)


def check_binary(name: str) -> None:
    if not shutil.which(name):
        fail(f"Required binary '{name}' not found in PATH. Please install FFmpeg.")


def parse_timestamp(val: str | float | int | None) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    raw = str(val).strip()
    if not raw:
        return None
    if ":" not in raw:
        return float(raw)
    parts = [float(p) for p in raw.split(":")]
    if len(parts) == 2:
        return parts[0] * 60.0 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]
    fail(f"Invalid timestamp '{raw}'")
    return None


def parse_fps(raw: str | None) -> float:
    if not raw or raw == "0/0":
        return 0.0
    if "/" in raw:
        n, d = raw.split("/", 1)
        return float(n) / float(d) if float(d) else 0.0
    return float(raw)


def probe_video(path: Path) -> dict[str, Any]:
    res = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate:format=duration",
            "-of",
            "json",
            str(path),
        ],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        fail(f"ffprobe failed on {path}: {res.stderr.strip()}")
    data = json.loads(res.stdout)
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not v:
        fail(f"No video stream found in {path}")
    fps = parse_fps(v.get("avg_frame_rate")) or parse_fps(v.get("r_frame_rate"))
    return {
        "path": str(path),
        "width": int(v["width"]),
        "height": int(v["height"]),
        "codec": v.get("codec_name", ""),
        "fps": round(fps, 3),
        "duration": round(float((data.get("format") or {}).get("duration") or 0.0), 3),
    }


def parse_iso_unix_ms(iso_str: str) -> float:
    s = iso_str.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    return dt.datetime.fromisoformat(s).timestamp() * 1000.0


def inspect_cua_recording(cua_dir: Path) -> dict[str, Any]:
    """Read `session.json` and `turn-NNNNN/action.json` from a cua-driver recording folder."""
    session_path = cua_dir / "session.json"
    video_path = cua_dir / "recording.mp4"
    if not video_path.exists():
        mp4s = sorted(cua_dir.glob("*.mp4"))
        if mp4s:
            video_path = mp4s[0]
        else:
            fail(f"No recording.mp4 found in cua-driver directory: {cua_dir}")

    started_ms: float | None = None
    session_data: dict[str, Any] = {}
    if session_path.exists():
        session_data = json.loads(session_path.read_text(encoding="utf-8"))
        raw_ms = session_data.get("started_at_unix_ms") or session_data.get("started_at_monotonic_ms")
        if raw_ms is not None:
            started_ms = float(raw_ms)

    turns: list[dict[str, Any]] = []
    for turn_dir in sorted(cua_dir.glob("turn-*")):
        action_file = turn_dir / "action.json"
        if not action_file.exists():
            continue
        try:
            turn_num = int(turn_dir.name.split("-", 1)[1])
        except ValueError:
            continue
        action = json.loads(action_file.read_text(encoding="utf-8"))
        rel_sec: float | None = None
        ts = action.get("timestamp") or action.get("started_at")
        if ts and started_ms is not None:
            try:
                rel_sec = max(0.0, (parse_iso_unix_ms(str(ts)) - started_ms) / 1000.0)
            except ValueError:
                rel_sec = None
        turns.append(
            {
                "turn": turn_num,
                "tool": action.get("tool") or action.get("tool_name"),
                "relative_sec": round(rel_sec, 3) if rel_sec is not None else None,
            }
        )
    return {
        "cua_dir": str(cua_dir),
        "video": video_path,
        "session": session_data,
        "turns": turns,
    }


def make_even(n: int) -> int:
    return max(2, n - (n % 2))


def resolve_crop(
    src_w: int,
    src_h: int,
    crop_str: str | None,
    crop_norm: list[float] | str | None,
    ensure_even: bool,
) -> tuple[int, int, int, int] | None:
    if crop_str and crop_norm:
        fail("Pass either --crop or --crop-norm, not both.")
    if crop_str:
        parts = [int(round(float(p.strip()))) for p in crop_str.split(":")]
        if len(parts) == 2:
            cw, ch = parts
            cx, cy = (src_w - cw) // 2, (src_h - ch) // 2
        elif len(parts) == 4:
            cw, ch, cx, cy = parts
        else:
            fail(f"Invalid --crop '{crop_str}'. Expected W:H or W:H:X:Y.")
    elif crop_norm is not None:
        if isinstance(crop_norm, str):
            vals = [float(p.strip()) for p in crop_norm.replace(":", ",").split(",")]
        else:
            vals = [float(v) for v in crop_norm]
        if len(vals) != 4:
            fail("Invalid --crop-norm. Expected 4 floats: x,y,w,h in 0..1.")
        nx, ny, nw, nh = vals
        cx = int(round(nx * src_w))
        cy = int(round(ny * src_h))
        cw = int(round(nw * src_w))
        ch = int(round(nh * src_h))
    else:
        return None

    cw = min(src_w, max(2, cw))
    ch = min(src_h, max(2, ch))
    if ensure_even:
        cw = make_even(cw)
        ch = make_even(ch)
    cx = max(0, min(src_w - cw, cx))
    cy = max(0, min(src_h - ch, cy))
    return (cw, ch, cx, cy)


def infer_format(output_path: Path, explicit_fmt: str | None) -> str:
    fmt = (explicit_fmt or output_path.suffix.lstrip(".")).lower()
    if fmt not in (VIDEO_FORMATS | STILL_FORMATS):
        fail(f"Unsupported output format '{fmt}'. Supported: mp4, mov, webm, png, webp.")
    return fmt


def run_single_slice(
    *,
    src_video: Path,
    src_info: dict[str, Any],
    output_path: Path,
    start: float | None,
    end: float | None,
    duration: float | None,
    crop_str: str | None,
    crop_norm: list[float] | str | None,
    max_width: int | None,
    max_height: int | None,
    fps: float | None,
    fmt: str,
    crf: int,
    lossless: bool,
    keep_audio: bool,
    overwrite: bool,
    dry_run: bool,
) -> dict[str, Any]:
    if end is not None and duration is not None:
        fail("Pass either --end or --duration, not both.")
    if end is not None:
        s0 = start or 0.0
        if end <= s0:
            fail(f"--end ({end}) must be greater than --start ({s0})")
        duration = end - s0

    is_still = fmt in STILL_FORMATS
    crop_rect = resolve_crop(src_info["width"], src_info["height"], crop_str, crop_norm, ensure_even=not is_still)

    eff_w = crop_rect[0] if crop_rect else src_info["width"]
    eff_h = crop_rect[1] if crop_rect else src_info["height"]

    filters: list[str] = []
    if crop_rect is not None:
        cw, ch, cx, cy = crop_rect
        filters.append(f"crop={cw}:{ch}:{cx}:{cy}")

    # Never upscale! Only downscale if cropped region exceeds explicit max bounds.
    scale_needed = False
    target_w, target_h = eff_w, eff_h
    if max_width and target_w > max_width:
        ratio = max_width / target_w
        target_w = max_width
        target_h = int(round(target_h * ratio))
        scale_needed = True
    if max_height and target_h > max_height:
        ratio = max_height / target_h
        target_h = max_height
        target_w = int(round(target_w * ratio))
        scale_needed = True

    if scale_needed:
        if not is_still:
            target_w = make_even(target_w)
            target_h = make_even(target_h)
        filters.append(f"scale={target_w}:{target_h}:flags=lanczos")
    elif not is_still and (eff_w % 2 != 0 or eff_h % 2 != 0):
        # Ensure yuv420p even dimensions without upscaling (trim 1px)
        filters.append(f"crop={make_even(eff_w)}:{make_even(eff_h)}:0:0")

    if not is_still and fps and fps > 0:
        filters.append(f"fps={fps}")

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y" if overwrite else "-n"]
    if start is not None:
        cmd += ["-ss", f"{start:.3f}"]
    cmd += ["-i", str(src_video)]
    if not is_still and duration is not None:
        cmd += ["-t", f"{duration:.3f}"]
    if filters:
        cmd += ["-vf", ",".join(filters)]

    if is_still:
        cmd += ["-frames:v", "1"]
        if fmt == "webp":
            cmd += ["-c:v", "libwebp", "-quality", "92"]
    else:
        if fmt == "webm":
            cmd += ["-c:v", "libvpx-vp9", "-crf", str(0 if lossless else crf), "-b:v", "0", "-pix_fmt", "yuv420p"]
        else:
            gop = max(1, int(round(fps or src_info["fps"] or 30)))
            cmd += [
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                str(0 if lossless else crf),
                "-g",
                str(gop),
                "-keyint_min",
                str(gop),
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
            ]
        if keep_audio:
            cmd += ["-c:a", "aac", "-b:a", "192k"]
        else:
            cmd += ["-an"]

    cmd.append(str(output_path))

    entry: dict[str, Any] = {
        "input": str(src_video),
        "output": str(output_path),
        "format": fmt,
        "start": start,
        "duration": round(duration, 3) if duration is not None else None,
        "crop_rect": (
            {"w": crop_rect[0], "h": crop_rect[1], "x": crop_rect[2], "y": crop_rect[3]}
            if crop_rect
            else None
        ),
        "upscaled": False,
        "filters": filters,
        "command": cmd,
    }

    if not dry_run:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            fail(f"ffmpeg slice failed for {output_path}:\n{proc.stderr.strip()}")
        entry["size_kb"] = round(output_path.stat().st_size / 1024, 1)
        if not is_still:
            entry["probe"] = probe_video(output_path)
            entry["upscaled"] = (
                entry["probe"]["width"] > eff_w or entry["probe"]["height"] > eff_h
            )
    return entry


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description=(
            "Extract crisp, non-upscaled Retina UI slices from screen recordings "
            "or `cua-driver` trajectory folders."
        ),
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("-i", "--input", type=Path, default=None, help="Source video file OR cua-driver recording folder.")
    p.add_argument("-o", "--output", type=Path, default=None, help="Output file path (single-slice mode).")
    p.add_argument("--manifest", type=Path, default=None, help="JSON slice manifest for batch extraction.")
    p.add_argument("--out-dir", type=Path, default=None, help="Output directory when using --manifest.")
    p.add_argument("--cua-turns", default=None, help="Optional turn range (e.g. '2-5') when --input is a cua-driver folder.")
    p.add_argument("--cua-pad", type=float, default=0.5, help="Padding in seconds around --cua-turns timestamps.")
    p.add_argument("--start", default=None, help="Start time (seconds or HH:MM:SS.mmm).")
    p.add_argument("--end", default=None, help="End time (seconds or HH:MM:SS.mmm).")
    p.add_argument("--duration", default=None, help="Clip duration in seconds.")
    p.add_argument("--crop", default=None, help="Pixel crop 'W:H' or 'W:H:X:Y' (keeps native Retina crispness).")
    p.add_argument("--crop-norm", default=None, help="Normalized crop 'x,y,w,h' in 0..1 (e.g. '0.1,0.1,0.8,0.8').")
    p.add_argument("--max-width", type=int, default=None, help="Optional downscale width ceiling (never upscales).")
    p.add_argument("--max-height", type=int, default=None, help="Optional downscale height ceiling (never upscales).")
    p.add_argument("--fps", type=float, default=None, help="Optional output FPS (omit to keep source FPS).")
    p.add_argument("--format", default=None, choices=sorted(VIDEO_FORMATS | STILL_FORMATS), help="Output format override.")
    p.add_argument("--crf", type=int, default=14, help="Video CRF quality (lower is sharper; 12-16 recommended for UI text).")
    p.add_argument("--lossless", action="store_true", help="Use lossless video encoding (CRF 0).")
    p.add_argument("--keep-audio", action=argparse.BooleanOptionalAction, default=False, help="Keep audio in sliced video.")
    p.add_argument("--overwrite", action=argparse.BooleanOptionalAction, default=True, help="Overwrite existing output.")
    p.add_argument("--dry-run", action="store_true", help="Print planned commands without encoding.")
    p.add_argument("--json", action="store_true", help="Emit JSON report to stdout.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    check_binary("ffmpeg")
    check_binary("ffprobe")

    results: list[dict[str, Any]] = []
    cua_meta: dict[str, Any] | None = None

    if args.manifest:
        if not args.manifest.exists():
            fail(f"Manifest not found: {args.manifest}")
        raw_manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        if isinstance(raw_manifest, list):
            default_input = args.input
            slices = raw_manifest
        elif isinstance(raw_manifest, dict):
            default_input = args.input or (
                Path(raw_manifest["input"]) if raw_manifest.get("input") else None
            )
            slices = raw_manifest.get("slices") or []
        else:
            fail("Manifest must be a JSON array or an object with a 'slices' array.")

        if not slices:
            fail("Manifest contains no slices.")
        out_dir = args.out_dir or args.manifest.parent

        probe_cache: dict[Path, dict[str, Any]] = {}
        for idx, item in enumerate(slices):
            src_raw = item.get("input") or default_input
            if not src_raw:
                fail(f"Slice #{idx + 1} has no 'input' and no top-level --input was provided.")
            src_path = Path(src_raw)
            if src_path.is_dir():
                src_path = inspect_cua_recording(src_path)["video"]
            if src_path not in probe_cache:
                probe_cache[src_path] = probe_video(src_path)
            name = item.get("output") or item.get("name") or f"slice_{idx + 1:02d}.{item.get('format', 'mp4')}"
            out_path = Path(name) if Path(name).is_absolute() else (out_dir / name)
            fmt = infer_format(out_path, item.get("format") or args.format)
            res = run_single_slice(
                src_video=src_path,
                src_info=probe_cache[src_path],
                output_path=out_path,
                start=parse_timestamp(item.get("start")),
                end=parse_timestamp(item.get("end")),
                duration=parse_timestamp(item.get("duration")),
                crop_str=item.get("crop"),
                crop_norm=item.get("crop_norm"),
                max_width=item.get("max_width", args.max_width),
                max_height=item.get("max_height", args.max_height),
                fps=item.get("fps", args.fps),
                fmt=fmt,
                crf=int(item.get("crf", args.crf)),
                lossless=bool(item.get("lossless", args.lossless)),
                keep_audio=bool(item.get("keep_audio", args.keep_audio)),
                overwrite=args.overwrite,
                dry_run=args.dry_run,
            )
            results.append(res)
    else:
        if not args.input or not args.output:
            fail("Single-slice mode requires both --input and --output (or pass --manifest).")
        src_path = args.input
        start_val = parse_timestamp(args.start)
        end_val = parse_timestamp(args.end)
        dur_val = parse_timestamp(args.duration)

        if src_path.is_dir():
            cua_meta = inspect_cua_recording(src_path)
            src_path = cua_meta["video"]
            if args.cua_turns and start_val is None and end_val is None and dur_val is None:
                t_parts = [int(x.strip()) for x in args.cua_turns.split("-", 1)]
                t_lo = t_parts[0]
                t_hi = t_parts[1] if len(t_parts) > 1 else t_lo
                matched = [
                    t["relative_sec"]
                    for t in cua_meta["turns"]
                    if t_lo <= t["turn"] <= t_hi and t["relative_sec"] is not None
                ]
                if not matched:
                    fail(f"No timestamped turns found in range {args.cua_turns} under {args.input}")
                start_val = max(0.0, min(matched) - args.cua_pad)
                end_val = max(matched) + args.cua_pad

        src_info = probe_video(src_path)
        fmt = infer_format(args.output, args.format)
        res = run_single_slice(
            src_video=src_path,
            src_info=src_info,
            output_path=args.output,
            start=start_val,
            end=end_val,
            duration=dur_val,
            crop_str=args.crop,
            crop_norm=args.crop_norm,
            max_width=args.max_width,
            max_height=args.max_height,
            fps=args.fps,
            fmt=fmt,
            crf=args.crf,
            lossless=args.lossless,
            keep_audio=args.keep_audio,
            overwrite=args.overwrite,
            dry_run=args.dry_run,
        )
        results.append(res)

    payload: dict[str, Any] = {
        "ok": True,
        "count": len(results),
        "slices": results,
    }
    if cua_meta:
        payload["cua_turns_detected"] = len(cua_meta["turns"])

    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        for r in results:
            probe = r.get("probe")
            dim_note = f"{probe['width']}x{probe['height']} @ {probe['fps']}fps, {probe['duration']}s" if probe else r["format"]
            print(f"[slice_retina] OK: {r['output']} ({dim_note}, {r.get('size_kb', 0)} KB, upscaled={r['upscaled']})")


if __name__ == "__main__":
    main()

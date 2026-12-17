#!/usr/bin/env python3
"""
Explainer Notebook — Mode B HyperFrames 4-Step Video QA Gate (v2.3.0)

Automates the 4-step Mode B acceptance workflow:
  Step 1: `hyperframes lint --json` -> 0 errors gate
  Step 2: `hyperframes snapshot` -> keyframe PNG export for visual anti-occlusion review
  Step 3: Optional 15s core preview render / check command
  Step 4: True 4K `delivery` MP4 probe (resolution, FPS, codec, duration) +
          `ffmpeg -af ebur128=peak=true` integrated loudness & true-peak check

Requirements:
  - Python 3.9+
  - `hyperframes` CLI (for Steps 1-3)
  - `ffmpeg` & `ffprobe` (for Step 4)
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any


def fail(msg: str, code: int = 1) -> None:
    print(f"[verify_video] Error: {msg}", file=sys.stderr)
    raise SystemExit(code)


def parse_fps(raw: str | None) -> float:
    if not raw or raw == "0/0":
        return 0.0
    if "/" in raw:
        n, d = raw.split("/", 1)
        return float(n) / float(d) if float(d) else 0.0
    return float(raw)


def find_hyperframes_bin(explicit: str | None) -> list[str]:
    if explicit:
        return [explicit]
    hf = shutil.which("hyperframes")
    if hf:
        return [hf]
    npx = shutil.which("npx")
    if npx:
        return [npx, "hyperframes"]
    fail("Neither 'hyperframes' nor 'npx' found in PATH.")
    return []


def run_step1_lint(hf_cmd: list[str], project_dir: Path) -> dict[str, Any]:
    cmd = hf_cmd + ["lint", "--json", str(project_dir)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    raw = proc.stdout.strip()
    try:
        data = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        return {
            "passed": False,
            "errorCount": 1,
            "warningCount": 0,
            "raw_stdout": raw[-800:],
            "raw_stderr": proc.stderr.strip()[-800:],
        }
    err_count = int(data.get("errorCount", 0 if data.get("ok") else 1))
    warn_count = int(data.get("warningCount", 0))
    return {
        "passed": err_count == 0 and bool(data.get("ok", err_count == 0)),
        "errorCount": err_count,
        "warningCount": warn_count,
        "findings": data.get("findings") or [],
        "filesScanned": data.get("filesScanned"),
    }


def run_step2_snapshots(
    hf_cmd: list[str],
    project_dir: Path,
    out_dir: Path,
    at_list: str | None,
    frames: int,
) -> dict[str, Any]:
    snap_dir = out_dir / "snapshots"
    snap_dir.mkdir(parents=True, exist_ok=True)
    cmd = hf_cmd + ["snapshot", str(project_dir), "--out", str(snap_dir), "--json"]
    if at_list:
        cmd += ["--at", at_list]
    else:
        cmd += ["--frames", str(frames)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    pngs = sorted(str(p) for p in snap_dir.glob("*.png"))
    jpgs = sorted(str(p) for p in snap_dir.glob("*.jpg"))
    return {
        "passed": proc.returncode == 0 and len(pngs) > 0,
        "command": cmd,
        "out_dir": str(snap_dir),
        "images": pngs + jpgs,
        "count": len(pngs),
        "stderr": proc.stderr.strip()[-500:] if proc.returncode != 0 else "",
    }


def probe_video_streams(video_path: Path) -> dict[str, Any]:
    if not shutil.which("ffprobe"):
        fail("ffprobe not found in PATH.")
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,sample_rate,channels:format=duration,size,bit_rate",
            "-of",
            "json",
            str(video_path),
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        fail(f"ffprobe failed on {video_path}: {proc.stderr.strip()}")
    data = json.loads(proc.stdout)
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    fmt = data.get("format") or {}
    if not v:
        fail(f"No video stream found in {video_path}")
    fps = parse_fps(v.get("avg_frame_rate")) or parse_fps(v.get("r_frame_rate"))
    return {
        "path": str(video_path),
        "width": int(v["width"]),
        "height": int(v["height"]),
        "video_codec": v.get("codec_name", ""),
        "fps": round(fps, 3),
        "duration": round(float(fmt.get("duration") or 0.0), 3),
        "size_mb": round(int(fmt.get("size") or video_path.stat().st_size) / (1024 * 1024), 2),
        "has_audio": a is not None,
        "audio_codec": a.get("codec_name") if a else None,
        "audio_sample_rate": int(a["sample_rate"]) if a and a.get("sample_rate") else None,
        "audio_channels": int(a["channels"]) if a and a.get("channels") else None,
    }


def measure_ebur128(video_path: Path) -> dict[str, Any]:
    if not shutil.which("ffmpeg"):
        fail("ffmpeg not found in PATH.")
    proc = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-i",
            str(video_path),
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
    )
    stderr = proc.stderr
    # Extract the Summary block values
    summary_idx = stderr.rfind("Summary:")
    block = stderr[summary_idx:] if summary_idx != -1 else stderr

    m_i = re.search(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", block)
    m_lra = re.search(r"LRA:\s*(-?\d+(?:\.\d+)?)\s*LU", block)
    m_peak = re.search(r"Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS", block)
    return {
        "integrated_lufs": float(m_i.group(1)) if m_i else None,
        "lra_lu": float(m_lra.group(1)) if m_lra else None,
        "true_peak_dbfs": float(m_peak.group(1)) if m_peak else None,
        "ok": proc.returncode == 0 and m_i is not None,
    }


def run_step4_delivery_check(
    video_path: Path,
    *,
    expect_width: int,
    expect_height: int,
    expect_fps: float,
    lufs_min: float,
    lufs_max: float,
    max_peak_dbfs: float,
    check_audio: bool,
) -> dict[str, Any]:
    if not video_path.exists():
        fail(f"Rendered video not found: {video_path}")
    probe = probe_video_streams(video_path)
    errors: list[str] = []
    warnings: list[str] = []

    if probe["width"] != expect_width or probe["height"] != expect_height:
        errors.append(
            f"Resolution mismatch: got {probe['width']}x{probe['height']}, expected {expect_width}x{expect_height}"
        )
    if abs(probe["fps"] - expect_fps) > 0.2:
        errors.append(f"FPS mismatch: got {probe['fps']}, expected {expect_fps}")
    if probe["duration"] <= 0:
        errors.append("Video duration is 0s")

    loudness: dict[str, Any] | None = None
    if check_audio:
        if not probe["has_audio"]:
            errors.append("No audio stream found (pass --no-audio-check for intentionally silent clips)")
        else:
            loudness = measure_ebur128(video_path)
            if not loudness["ok"] or loudness["integrated_lufs"] is None:
                errors.append("ffmpeg ebur128 failed to measure integrated loudness")
            else:
                i_val = loudness["integrated_lufs"]
                if i_val < lufs_min or i_val > lufs_max:
                    errors.append(
                        f"Integrated loudness {i_val:.1f} LUFS outside allowed range [{lufs_min:.1f}, {lufs_max:.1f}] LUFS"
                    )
                elif i_val < -18.0 or i_val > -13.0:
                    warnings.append(
                        f"Integrated loudness {i_val:.1f} LUFS is outside ideal web target [-18.0, -13.0] LUFS"
                    )
                tp = loudness["true_peak_dbfs"]
                if tp is not None and tp > max_peak_dbfs:
                    warnings.append(
                        f"True peak {tp:.1f} dBFS exceeds recommended ceiling {max_peak_dbfs:.1f} dBFS"
                    )

    return {
        "passed": len(errors) == 0,
        "probe": probe,
        "loudness": loudness,
        "errors": errors,
        "warnings": warnings,
    }


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Run the 4-step Mode B HyperFrames QA gate (lint -> snapshots -> preview -> 4K delivery + ebur128).",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("--project", type=Path, default=None, help="HyperFrames project directory (required for Steps 1-3).")
    p.add_argument("--video", type=Path, default=None, help="Rendered delivery MP4 to verify in Step 4.")
    p.add_argument("--out-dir", type=Path, default=Path("/tmp/explainer-video-qa"), help="Directory for snapshot PNGs and QA report.")
    p.add_argument("--at", default=None, help="Comma-separated timestamps in seconds for Step 2 snapshots (e.g. '1.0,4.5,8.0').")
    p.add_argument("--frames", type=int, default=6, help="Number of evenly spaced keyframes if --at is omitted.")
    p.add_argument("--hyperframes-bin", default=None, help="Optional explicit path to hyperframes executable.")
    p.add_argument("--skip-lint", action="store_true", help="Skip Step 1 (hyperframes lint).")
    p.add_argument("--skip-snapshots", action="store_true", help="Skip Step 2 (hyperframes snapshot).")
    p.add_argument("--expect-width", type=int, default=3840, help="Expected delivery video width.")
    p.add_argument("--expect-height", type=int, default=2160, help="Expected delivery video height.")
    p.add_argument("--expect-fps", type=float, default=30.0, help="Expected delivery video FPS.")
    p.add_argument("--lufs-min", type=float, default=-22.0, help="Minimum acceptable integrated loudness (LUFS).")
    p.add_argument("--lufs-max", type=float, default=-11.5, help="Maximum acceptable integrated loudness (LUFS).")
    p.add_argument("--max-peak-dbfs", type=float, default=-0.5, help="Recommended true peak ceiling (dBFS).")
    p.add_argument("--no-audio-check", action="store_true", help="Skip audio stream & ebur128 loudness checks.")
    p.add_argument("--json", action="store_true", help="Emit structured JSON report to stdout.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    if not args.project and not args.video:
        fail("Provide --project <dir> and/or --video <delivery.mp4>.")

    report: dict[str, Any] = {
        "ok": True,
        "steps": {},
    }

    hf_cmd: list[str] | None = None
    if args.project:
        if not args.project.exists():
            fail(f"Project directory not found: {args.project}")
        hf_cmd = find_hyperframes_bin(args.hyperframes_bin)

        if not args.skip_lint:
            s1 = run_step1_lint(hf_cmd, args.project)
            report["steps"]["step1_lint"] = s1
            if not s1["passed"]:
                report["ok"] = False

        if not args.skip_snapshots:
            s2 = run_step2_snapshots(hf_cmd, args.project, args.out_dir, args.at, args.frames)
            report["steps"]["step2_snapshots"] = s2
            if not s2["passed"]:
                report["ok"] = False

        # Step 3 recommendation command (15s core preview)
        report["steps"]["step3_preview_hint"] = {
            "command": f"hyperframes render {args.project} --quality draft --fps 30 -o {args.out_dir / 'preview_draft.mp4'}",
            "delivery_4k_command": f"hyperframes render {args.project} --resolution 4k --quality delivery --fps 30 -o {args.out_dir / 'delivery_4k.mp4'}",
        }

    if args.video:
        s4 = run_step4_delivery_check(
            args.video,
            expect_width=args.expect_width,
            expect_height=args.expect_height,
            expect_fps=args.expect_fps,
            lufs_min=args.lufs_min,
            lufs_max=args.lufs_max,
            max_peak_dbfs=args.max_peak_dbfs,
            check_audio=not args.no_audio_check,
        )
        report["steps"]["step4_delivery"] = s4
        if not s4["passed"]:
            report["ok"] = False

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        status = "PASS" if report["ok"] else "FAIL"
        print(f"[verify_video] Overall: {status}")
        if "step1_lint" in report["steps"]:
            s1 = report["steps"]["step1_lint"]
            print(f"  Step 1 (lint): {'PASS' if s1['passed'] else 'FAIL'} (errors={s1['errorCount']}, warnings={s1['warningCount']})")
        if "step2_snapshots" in report["steps"]:
            s2 = report["steps"]["step2_snapshots"]
            print(f"  Step 2 (snapshots): {'PASS' if s2['passed'] else 'FAIL'} ({s2['count']} PNGs -> {s2['out_dir']})")
        if "step4_delivery" in report["steps"]:
            s4 = report["steps"]["step4_delivery"]
            p = s4["probe"]
            print(
                f"  Step 4 (delivery): {'PASS' if s4['passed'] else 'FAIL'} "
                f"({p['width']}x{p['height']} @ {p['fps']}fps, {p['duration']}s, {p['size_mb']} MB)"
            )
            if s4.get("loudness"):
                ld = s4["loudness"]
                print(
                    f"    Loudness (ebur128): I={ld['integrated_lufs']} LUFS, "
                    f"LRA={ld['lra_lu']} LU, TruePeak={ld['true_peak_dbfs']} dBFS"
                )
            for w in s4["warnings"]:
                print(f"    [WARN] {w}")
            for e in s4["errors"]:
                print(f"    [FAIL] {e}")

    raise SystemExit(0 if report["ok"] else 1)


if __name__ == "__main__":
    main()

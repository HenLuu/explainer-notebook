#!/usr/bin/env python3
"""
Explainer Notebook — Universal Portrait / Talking-Head Preprocessor (v2.3.0)

Extracts and polishes a talking-head video track from either a standard video
file (MP4/MOV/MKV/WebM) or a `.screenstudio` project bundle directory.

Features:
  - Auto-locates camera video inside `.screenstudio` bundles (configurable glob)
  - Optional horizontal mirror flip (--mirror / --no-mirror)
  - Configurable aspect or explicit crop (--crop W:H:X:Y or --aspect 1:1 + --crop-scale + --offset-x/y)
  - Soft lighting lift, gentle edge-preserving smoothing & subtle sharpening (--no-enhance to bypass)
  - Clean H.264 MP4 output at configurable FPS / resolution, plus optional WAV audio extraction

Requirements:
  - Python 3.9+
  - ffmpeg & ffprobe in PATH
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v", ".mkv", ".webm"}


def fail(msg: str, code: int = 1) -> None:
    print(f"[prep_portrait] Error: {msg}", file=sys.stderr)
    raise SystemExit(code)


def check_binary(name: str) -> str:
    found = shutil.which(name)
    if not found:
        fail(f"Required binary '{name}' not found in PATH. Please install FFmpeg.")
    return found


def parse_fps(raw: str | None) -> float:
    if not raw or raw == "0/0":
        return 0.0
    if "/" in raw:
        num, den = raw.split("/", 1)
        d = float(den)
        return float(num) / d if d != 0 else 0.0
    return float(raw)


def probe_video(path: Path) -> dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate:format=duration,size",
        "-of",
        "json",
        str(path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        fail(f"ffprobe failed on {path}: {res.stderr.strip()}")
    data = json.loads(res.stdout)
    streams = data.get("streams") or []
    vstream = next((s for s in streams if s.get("codec_type") == "video"), None)
    astream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not vstream:
        fail(f"No video stream found in {path}")
    fmt = data.get("format") or {}
    fps = parse_fps(vstream.get("avg_frame_rate")) or parse_fps(vstream.get("r_frame_rate"))
    return {
        "path": str(path),
        "width": int(vstream["width"]),
        "height": int(vstream["height"]),
        "codec": vstream.get("codec_name", ""),
        "fps": round(fps, 3),
        "duration": round(float(fmt.get("duration") or 0.0), 3),
        "has_audio": astream is not None,
    }


def resolve_input_video(input_path: Path, camera_glob: str | None = None) -> tuple[Path, str]:
    """Resolve a direct video file or locate the camera video inside a .screenstudio bundle."""
    if not input_path.exists():
        fail(f"Input path does not exist: {input_path}")
    if input_path.is_file():
        return input_path, "file"

    if not input_path.is_dir():
        fail(f"Unsupported input path: {input_path}")

    # Directory input (e.g. `.screenstudio` project bundle)
    candidates: list[Path] = []
    if camera_glob:
        candidates = sorted(
            p for p in input_path.glob(camera_glob) if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS
        )
    else:
        all_videos = sorted(
            p for p in input_path.rglob("*") if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS
        )
        # Prioritize camera/webcam filenames (common in .screenstudio bundles)
        camera_matches = [
            p
            for p in all_videos
            if any(tok in p.name.lower() for tok in ("camera", "webcam", "face", "portrait"))
            and not any(tok in p.name.lower() for tok in ("proxy", "thumb", "preview"))
        ]
        if camera_matches:
            candidates = camera_matches
        else:
            # Exclude obvious display/screen recordings if there is a single remaining video
            non_screen = [
                p
                for p in all_videos
                if not any(tok in p.name.lower() for tok in ("screen", "display", "desktop", "proxy", "thumb"))
            ]
            candidates = non_screen or all_videos

    if not candidates:
        fail(
            f"No camera video found inside directory '{input_path}'. "
            "Pass --camera-glob (e.g. 'recording/*camera*.mp4') or pass the video file directly."
        )

    # Prefer the largest candidate (full-res original over lightweight previews)
    chosen = max(candidates, key=lambda p: p.stat().st_size)
    return chosen, "screenstudio_bundle"


def parse_aspect(raw: str) -> tuple[int, int] | None:
    val = raw.strip().lower()
    if val in ("none", "off", "keep", "original", ""):
        return None
    if ":" in val:
        a, b = val.split(":", 1)
        aw, ah = float(a), float(b)
    else:
        aw, ah = float(val), 1.0
    if aw <= 0 or ah <= 0:
        fail(f"Invalid --aspect value: {raw}")
    return (int(round(aw * 1000)), int(round(ah * 1000)))


def make_even(n: int) -> int:
    return max(2, n - (n % 2))


def compute_crop_rect(
    src_w: int,
    src_h: int,
    crop_spec: str | None,
    aspect_spec: str,
    crop_scale: float,
    offset_x: float,
    offset_y: float,
) -> tuple[int, int, int, int] | None:
    """Compute pixel crop (w, h, x, y) with even dimensions clamped inside source bounds."""
    if crop_spec:
        parts = [int(round(float(p.strip()))) for p in crop_spec.split(":")]
        if len(parts) == 2:
            cw, ch = parts
            cx = (src_w - cw) // 2
            cy = (src_h - ch) // 2
        elif len(parts) == 4:
            cw, ch, cx, cy = parts
        else:
            fail(f"Invalid --crop format '{crop_spec}'. Use W:H or W:H:X:Y.")
        cw = make_even(min(cw, src_w))
        ch = make_even(min(ch, src_h))
        cx = max(0, min(src_w - cw, cx))
        cy = max(0, min(src_h - ch, cy))
        return (cw, ch, cx, cy)

    aspect = parse_aspect(aspect_spec)
    if aspect is None and abs(crop_scale - 1.0) < 1e-6:
        return None

    if not (0.25 <= crop_scale <= 1.0):
        fail(f"--crop-scale must be between 0.25 and 1.0 (got {crop_scale})")

    if aspect is not None:
        target_ratio = aspect[0] / aspect[1]
        src_ratio = src_w / src_h
        if src_ratio > target_ratio:
            base_h = src_h
            base_w = int(round(src_h * target_ratio))
        else:
            base_w = src_w
            base_h = int(round(src_w / target_ratio))
    else:
        base_w, base_h = src_w, src_h

    cw = make_even(min(src_w, int(round(base_w * crop_scale))))
    ch = make_even(min(src_h, int(round(base_h * crop_scale))))

    center_x = src_w * (0.5 + offset_x)
    center_y = src_h * (0.5 + offset_y)
    cx = int(round(center_x - cw / 2))
    cy = int(round(center_y - ch / 2))
    cx = max(0, min(src_w - cw, cx))
    cy = max(0, min(src_h - ch, cy))
    return (cw, ch, cx, cy)


def build_filter_chain(
    args: argparse.Namespace,
    crop_rect: tuple[int, int, int, int] | None,
) -> list[str]:
    filters: list[str] = []

    if args.mirror:
        filters.append("hflip")

    if crop_rect is not None:
        cw, ch, cx, cy = crop_rect
        filters.append(f"crop={cw}:{ch}:{cx}:{cy}")

    # Optional target resolution (maintains even pixel dimensions; does not stretch if only one dim given)
    if args.size:
        s = make_even(args.size)
        filters.append(f"scale={s}:{s}:flags=lanczos")
    elif args.width or args.height:
        tw = make_even(args.width) if args.width else -2
        th = make_even(args.height) if args.height else -2
        filters.append(f"scale={tw}:{th}:flags=lanczos")

    if not args.no_enhance:
        # Soft-light brightness/contrast/gamma/saturation lift
        eq_parts = []
        if abs(args.brightness) > 1e-4:
            eq_parts.append(f"brightness={args.brightness:.3f}")
        if abs(args.contrast - 1.0) > 1e-4:
            eq_parts.append(f"contrast={args.contrast:.3f}")
        if abs(args.gamma - 1.0) > 1e-4:
            eq_parts.append(f"gamma={args.gamma:.3f}")
        if abs(args.saturation - 1.0) > 1e-4:
            eq_parts.append(f"saturation={args.saturation:.3f}")
        if eq_parts:
            filters.append("eq=" + ":".join(eq_parts))

        # Edge-preserving gentle skin smoothing (hqdn3d scales cleanly with strength 0..1)
        if args.smooth > 0:
            s = max(0.0, min(1.0, args.smooth))
            luma_s = round(1.2 + s * 4.8, 2)
            chroma_s = round(1.5 + s * 5.0, 2)
            luma_t = round(2.0 + s * 5.0, 2)
            chroma_t = round(2.5 + s * 5.5, 2)
            filters.append(f"hqdn3d={luma_s}:{chroma_s}:{luma_t}:{chroma_t}")

        # Gentle micro-contrast / eye & hair sharpness recovery after smoothing
        if args.sharpen > 0:
            sh = max(0.0, min(1.0, args.sharpen))
            amt = round(0.18 + sh * 0.72, 2)
            filters.append(f"unsharp=5:5:{amt}:3:3:0.0")

    if args.fps and args.fps > 0:
        filters.append(f"fps={args.fps}")

    return filters


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Preprocess a talking-head portrait video (or .screenstudio bundle) for Explainer Notebook / HyperFrames.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("-i", "--input", type=Path, required=True, help="Input video file or .screenstudio bundle directory.")
    p.add_argument("-o", "--output", type=Path, required=True, help="Output MP4 file path.")
    p.add_argument("--camera-glob", default=None, help="Optional glob inside a .screenstudio directory to locate the camera clip.")
    p.add_argument(
        "--mirror",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Horizontally mirror the portrait (useful when switching PiP side or fixing front-cam gaze).",
    )
    p.add_argument("--crop", default=None, help="Explicit pixel crop 'W:H' or 'W:H:X:Y'. Overrides --aspect.")
    p.add_argument("--aspect", default="1:1", help="Target crop aspect ratio (e.g. '1:1', '4:5', '16:9', or 'none' to keep source).")
    p.add_argument("--crop-scale", type=float, default=1.0, help="Tightness multiplier (0.25..1.0) inside the aspect box; <1.0 zooms in.")
    p.add_argument("--offset-x", type=float, default=0.0, help="Normalized horizontal center shift (-0.5..0.5) when using --aspect.")
    p.add_argument("--offset-y", type=float, default=0.0, help="Normalized vertical center shift (-0.5..0.5) when using --aspect.")
    p.add_argument("--size", type=int, default=None, help="Square output dimension in pixels (e.g. 720 for 720x720 circular PiP).")
    p.add_argument("--width", type=int, default=None, help="Target output width (maintains aspect if --height omitted).")
    p.add_argument("--height", type=int, default=None, help="Target output height (maintains aspect if --width omitted).")
    p.add_argument("--fps", type=float, default=30.0, help="Output frame rate (set 0 to preserve source FPS).")
    p.add_argument("--start", type=float, default=None, help="Optional trim start time in seconds.")
    p.add_argument("--duration", type=float, default=None, help="Optional trim duration in seconds.")
    p.add_argument("--brightness", type=float, default=0.04, help="Soft-light brightness lift (-0.5..0.5).")
    p.add_argument("--contrast", type=float, default=1.04, help="Gentle contrast multiplier (0.5..2.0).")
    p.add_argument("--gamma", type=float, default=1.06, help="Midtone gamma lift (0.5..2.0).")
    p.add_argument("--saturation", type=float, default=1.04, help="Color saturation multiplier (0.5..2.0).")
    p.add_argument("--smooth", type=float, default=0.25, help="Edge-preserving denoise/smoothing strength (0..1; 0 disables).")
    p.add_argument("--sharpen", type=float, default=0.25, help="Subtle detail sharpening strength (0..1; 0 disables).")
    p.add_argument("--no-enhance", action="store_true", help="Disable lighting, smoothing, and sharpening filters.")
    p.add_argument(
        "--keep-audio",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Keep audio track in output MP4 (default muted for HyperFrames PiP <video> tracks).",
    )
    p.add_argument("--extract-audio", type=Path, default=None, help="Optional path to also extract a 48kHz PCM WAV voice track.")
    p.add_argument("--crf", type=int, default=16, help="H.264 CRF quality (lower is sharper; 14-18 recommended).")
    p.add_argument("--preset", default="medium", help="x264 encoding preset (ultrafast..slow).")
    p.add_argument("--pix-fmt", default="yuv420p", help="Output pixel format.")
    p.add_argument("--overwrite", action=argparse.BooleanOptionalAction, default=True, help="Overwrite output file if it exists.")
    p.add_argument("--dry-run", action="store_true", help="Print planned ffmpeg command and metadata without running.")
    p.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary to stdout.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    check_binary("ffmpeg")
    check_binary("ffprobe")

    src_video, source_kind = resolve_input_video(args.input, args.camera_glob)
    src_info = probe_video(src_video)

    crop_rect = compute_crop_rect(
        src_info["width"],
        src_info["height"],
        args.crop,
        args.aspect,
        args.crop_scale,
        args.offset_x,
        args.offset_y,
    )
    filters = build_filter_chain(args, crop_rect)

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y" if args.overwrite else "-n"]
    if args.start is not None:
        cmd += ["-ss", f"{args.start:.3f}"]
    cmd += ["-i", str(src_video)]
    if args.duration is not None:
        cmd += ["-t", f"{args.duration:.3f}"]
    if filters:
        cmd += ["-vf", ",".join(filters)]

    gop = max(1, int(round(args.fps))) if args.fps and args.fps > 0 else 30
    cmd += [
        "-c:v",
        "libx264",
        "-preset",
        args.preset,
        "-crf",
        str(args.crf),
        "-g",
        str(gop),
        "-keyint_min",
        str(gop),
        "-pix_fmt",
        args.pix_fmt,
        "-movflags",
        "+faststart",
    ]
    if args.keep_audio and src_info["has_audio"]:
        cmd += ["-c:a", "aac", "-b:a", "192k"]
    else:
        cmd += ["-an"]
    cmd.append(str(args.output))

    audio_cmd: list[str] | None = None
    if args.extract_audio:
        if not src_info["has_audio"]:
            fail(f"--extract-audio requested, but source video has no audio stream: {src_video}")
        audio_cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y" if args.overwrite else "-n"]
        if args.start is not None:
            audio_cmd += ["-ss", f"{args.start:.3f}"]
        audio_cmd += ["-i", str(src_video)]
        if args.duration is not None:
            audio_cmd += ["-t", f"{args.duration:.3f}"]
        audio_cmd += ["-vn", "-acodec", "pcm_s16le", "-ar", "48000", "-ac", "2", str(args.extract_audio)]

    result: dict[str, Any] = {
        "source_kind": source_kind,
        "source": src_info,
        "crop_rect": (
            {"w": crop_rect[0], "h": crop_rect[1], "x": crop_rect[2], "y": crop_rect[3]}
            if crop_rect
            else None
        ),
        "filters": filters,
        "command": cmd,
        "audio_command": audio_cmd,
        "dry_run": args.dry_run,
    }

    if not args.dry_run:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            fail(f"ffmpeg portrait encode failed:\n{proc.stderr.strip()}")
        result["output"] = probe_video(args.output)
        result["output"]["size_kb"] = round(args.output.stat().st_size / 1024, 1)

        if audio_cmd and args.extract_audio:
            args.extract_audio.parent.mkdir(parents=True, exist_ok=True)
            aproc = subprocess.run(audio_cmd, capture_output=True, text=True)
            if aproc.returncode != 0:
                fail(f"ffmpeg audio extract failed:\n{aproc.stderr.strip()}")
            result["extracted_audio"] = {
                "path": str(args.extract_audio),
                "size_kb": round(args.extract_audio.stat().st_size / 1024, 1),
            }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        if args.dry_run:
            print("[prep_portrait] Dry-run command:")
            print("  " + " ".join(cmd))
        else:
            out = result["output"]
            print(
                f"[prep_portrait] OK: {src_video.name} ({src_info['width']}x{src_info['height']}) "
                f"-> {args.output} ({out['width']}x{out['height']} @ {out['fps']}fps, "
                f"{out['duration']}s, {out['size_kb']} KB)"
            )
            if crop_rect:
                print(f"  crop={crop_rect[0]}:{crop_rect[1]}:{crop_rect[2]}:{crop_rect[3]}, mirror={args.mirror}")


if __name__ == "__main__":
    main()

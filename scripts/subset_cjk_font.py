#!/usr/bin/env python3
"""
Explainer Notebook — On-Demand CJK Font Subsetter (v2.3.0)

Scans HTML templates, HyperFrames compositions, JSON subtitle files, or raw
text to collect every CJK character, symbol, and punctuation mark actually used,
then subsets a local system or user-supplied font (TTF/OTF/TTC) into a tiny
`.otf`, `.ttf`, or `.woff2` file suitable for HyperFrames `assets/fonts/` or
offline single-file embedding.

Requirements:
  - Python 3.9+
  - fontTools (`pip install fonttools`)
  - Optional: `brotli` (`pip install brotli`) when outputting `.woff2`
"""

from __future__ import annotations

import argparse
import html
import json
import os
import platform
import re
import sys
from pathlib import Path
from typing import Any

SCAN_EXTENSIONS = {".html", ".htm", ".json", ".js", ".mjs", ".css", ".svg", ".md", ".txt", ".srt"}

COMMON_PUNCT_AND_SYMBOLS = (
    " ，。！？；：、（）【】《》“”‘’—…·～¥￥%+-×÷=≠≈≤≥<>/"
    "①②③④⑤⑥⑦⑧⑨⑩✓✔✕✖✗✘→←↑↓⚡★☆•·|"
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"
)

DEFAULT_FAMILY_ORDER = [
    "HannotateSC",
    "Hannotate",
    "PingFangSC",
    "PingFang",
    "KaitiSC",
    "Kaiti",
    "SongtiSC",
    "HiraginoSansGB",
    "NotoSansCJKsc",
    "NotoSansSC",
    "SourceHanSansSC",
    "STHeiti",
    "MicrosoftYaHei",
    "SimHei",
]


def fail(msg: str, code: int = 1) -> None:
    print(f"[subset_cjk_font] Error: {msg}", file=sys.stderr)
    raise SystemExit(code)


def import_fonttools():
    try:
        from fontTools import subset as ft_subset
        from fontTools.ttLib import TTCollection, TTFont
        return TTFont, TTCollection, ft_subset
    except ImportError:
        fail(
            "Missing Python dependency 'fontTools'. Install it with:\n"
            "  python3 -m pip install fonttools\n"
            "  # Optional for .woff2 output:\n"
            "  python3 -m pip install brotli"
        )


def is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return (
        0x4E00 <= cp <= 0x9FFF
        or 0x3400 <= cp <= 0x4DBF
        or 0x3000 <= cp <= 0x303F
        or 0xFF00 <= cp <= 0xFFEF
        or 0x20000 <= cp <= 0x2A6DF
    )


def extract_text_from_file(path: Path) -> str:
    raw = path.read_text(encoding="utf-8", errors="ignore")
    ext = path.suffix.lower()
    if ext == ".json":
        try:
            obj = json.loads(raw)
            chunks: list[str] = []

            def walk(node: Any) -> None:
                if isinstance(node, str):
                    chunks.append(node)
                elif isinstance(node, list):
                    for item in node:
                        walk(item)
                elif isinstance(node, dict):
                    for v in node.values():
                        walk(v)

            walk(obj)
            return "\n".join(chunks)
        except json.JSONDecodeError:
            return raw
    if ext in (".html", ".htm", ".svg"):
        # Keep text nodes and string literals inside inline scripts (for dynamic captions/labels)
        return html.unescape(raw)
    return raw


def collect_characters(
    scan_paths: list[Path],
    extra_texts: list[str],
    include_ascii: bool,
    include_common_punct: bool,
) -> tuple[set[str], list[str]]:
    chars: set[str] = set()
    scanned_files: list[str] = []

    for sp in scan_paths:
        if not sp.exists():
            fail(f"Scan path does not exist: {sp}")
        files = (
            [sp]
            if sp.is_file()
            else sorted(p for p in sp.rglob("*") if p.is_file() and p.suffix.lower() in SCAN_EXTENSIONS)
        )
        for f in files:
            # Skip build caches or hidden dirs
            if any(part.startswith(".") for part in f.relative_to(sp.parent if sp.is_file() else sp).parts):
                continue
            txt = extract_text_from_file(f)
            chars.update(ch for ch in txt if ord(ch) >= 0x20)
            scanned_files.append(str(f))

    for t in extra_texts:
        chars.update(ch for ch in t if ord(ch) >= 0x20)

    if include_common_punct:
        chars.update(COMMON_PUNCT_AND_SYMBOLS)
    if include_ascii:
        chars.update(chr(c) for c in range(0x20, 0x7F))

    return chars, scanned_files


def system_font_search_roots() -> list[Path]:
    sys_name = platform.system()
    roots: list[Path] = []
    if sys_name == "Darwin":
        roots.extend(
            [
                Path("/System/Library/AssetsV2"),
                Path("/System/Library/Fonts"),
                Path("/System/Library/Fonts/Supplemental"),
                Path("/Library/Fonts"),
                Path.home() / "Library" / "Fonts",
            ]
        )
    elif sys_name == "Windows":
        windir = Path(os.environ.get("WINDIR", "C:\\Windows"))
        roots.extend(
            [
                windir / "Fonts",
                Path.home() / "AppData" / "Local" / "Microsoft" / "Windows" / "Fonts",
            ]
        )
    else:
        roots.extend(
            [
                Path("/usr/share/fonts"),
                Path("/usr/local/share/fonts"),
                Path.home() / ".local" / "share" / "fonts",
                Path.home() / ".fonts",
            ]
        )
    return [r for r in roots if r.exists()]


def norm_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def list_ttc_faces(font_path: Path, TTFont: Any, TTCollection: Any) -> list[dict[str, Any]]:
    ext = font_path.suffix.lower()
    faces: list[dict[str, Any]] = []
    try:
        if ext in (".ttc", ".otc"):
            ttc = TTCollection(str(font_path), lazy=True)
            for idx, f in enumerate(ttc.fonts):
                name_tbl = f["name"]
                faces.append(
                    {
                        "index": idx,
                        "ps": name_tbl.getDebugName(6) or "",
                        "family": name_tbl.getDebugName(1) or "",
                        "subfamily": name_tbl.getDebugName(2) or "",
                    }
                )
        else:
            f = TTFont(str(font_path), lazy=True)
            name_tbl = f["name"]
            faces.append(
                {
                    "index": 0,
                    "ps": name_tbl.getDebugName(6) or "",
                    "family": name_tbl.getDebugName(1) or "",
                    "subfamily": name_tbl.getDebugName(2) or "",
                }
            )
            f.close()
    except Exception:
        return []
    return faces


def pick_face_index(
    font_path: Path,
    family_hint: str | None,
    weight_hint: str | None,
    explicit_idx: int | None,
    TTFont: Any,
    TTCollection: Any,
) -> tuple[int, dict[str, Any]]:
    faces = list_ttc_faces(font_path, TTFont, TTCollection)
    if not faces:
        fail(f"Could not read any font faces from: {font_path}")
    if explicit_idx is not None:
        if not (0 <= explicit_idx < len(faces)):
            fail(f"--font-number {explicit_idx} out of range (0..{len(faces) - 1}) for {font_path}")
        return explicit_idx, faces[explicit_idx]

    fam_k = norm_key(family_hint or "")
    wt_k = norm_key(weight_hint or "")

    def score(face: dict[str, Any]) -> tuple[int, int, int, int]:
        ps_k = norm_key(face["ps"])
        full_k = norm_key(face["family"] + face["subfamily"] + face["ps"])
        sc_bonus = 2 if ("sc" in ps_k or "hans" in full_k or "gb" in full_k) else 0
        # Penalize HK/TC/MO when SC was not explicitly ruled out
        if any(tag in ps_k for tag in ("hk", "tc", "mo")) and not any(tag in fam_k for tag in ("hk", "tc", "mo")):
            sc_bonus -= 2
        fam_hit = 3 if (fam_k and (fam_k in ps_k or fam_k in full_k)) else 0
        wt_hit = 0
        if wt_k:
            if wt_k in ps_k or wt_k in norm_key(face["subfamily"]):
                wt_hit = 4
            elif wt_k in ("bold", "700", "w7") and any(w in ps_k for w in ("w7", "bold", "semibold")):
                wt_hit = 3
            elif wt_k in ("medium", "500", "w5") and any(w in ps_k for w in ("medium", "w5", "regular")):
                wt_hit = 3
            elif wt_k in ("regular", "400") and any(w in ps_k for w in ("regular", "w5", "normal")):
                wt_hit = 3
        return (fam_hit, wt_hit, sc_bonus, -face["index"])

    best = max(faces, key=score)
    return best["index"], best


def find_system_font(
    family_hint: str | None,
    weight_hint: str | None,
    TTFont: Any,
    TTCollection: Any,
) -> tuple[Path, int, dict[str, Any]]:
    roots = system_font_search_roots()
    candidates: list[Path] = []
    for root in roots:
        for ext in ("*.ttc", "*.otc", "*.otf", "*.ttf"):
            for p in root.rglob(ext):
                if p.is_file():
                    candidates.append(p)

    families_to_try = [family_hint] if family_hint else DEFAULT_FAMILY_ORDER
    for fam in families_to_try:
        fk = norm_key(fam or "")
        if not fk:
            continue
        # Quick filename match first (fast on macOS AssetsV2!)
        matched_paths = [p for p in candidates if fk in norm_key(p.stem) or norm_key(p.stem) in fk]
        # Handle SC suffix (e.g. "HannotateSC" -> "Hannotate.ttc")
        if not matched_paths and fk.endswith("sc"):
            base_fk = fk[:-2]
            matched_paths = [p for p in candidates if base_fk in norm_key(p.stem)]
        for mp in matched_paths:
            faces = list_ttc_faces(mp, TTFont, TTCollection)
            if faces:
                idx, face = pick_face_index(mp, fam, weight_hint, None, TTFont, TTCollection)
                return mp, idx, face

    fail(
        f"Could not auto-locate a CJK system font matching family='{family_hint or 'auto'}'. "
        "Please pass --font /path/to/font.(otf|ttf|ttc) explicitly."
    )


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Subset a CJK system/local font to only the characters used in your HTML/JSON/text sources.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument(
        "--scan",
        type=Path,
        nargs="*",
        default=[],
        help="File(s) or directory(ies) to scan for used characters (HTML, JSON, JS, CSS, SVG, MD, TXT).",
    )
    p.add_argument("--text", action="append", default=[], help="Extra literal text string(s) whose characters must be kept.")
    p.add_argument("--font", type=Path, default=None, help="Explicit path to source .otf/.ttf/.ttc font file.")
    p.add_argument("--family", default=None, help="Preferred system CJK font family hint (e.g. Hannotate, PingFang, Kaiti, NotoSansSC).")
    p.add_argument("--weight", default="Regular", help="Preferred face weight hint inside .ttc collections (e.g. Regular, Medium, Semibold, Bold, W5, W7).")
    p.add_argument("--font-number", type=int, default=None, help="Explicit face index inside a .ttc collection.")
    p.add_argument("-o", "--output", type=Path, required=True, help="Output subset font path (.otf, .ttf, or .woff2).")
    p.add_argument("--css-family", default="CustomCJK", help="Font family name used with --emit-css.")
    p.add_argument("--css-url", default=None, help="Optional relative URL for @font-face src in --emit-css.")
    p.add_argument("--emit-css", action="store_true", help="Print a ready-to-paste @font-face CSS block.")
    p.add_argument("--include-ascii", action=argparse.BooleanOptionalAction, default=True, help="Always include printable ASCII.")
    p.add_argument("--include-common-punct", action=argparse.BooleanOptionalAction, default=True, help="Always include common CJK punctuation & UI marks.")
    p.add_argument("--json", action="store_true", help="Emit JSON summary to stdout.")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    TTFont, TTCollection, ft_subset = import_fonttools()

    if not args.scan and not args.text:
        fail("Provide at least one --scan path or --text string.")

    chars, scanned_files = collect_characters(
        args.scan, args.text, args.include_ascii, args.include_common_punct
    )
    if not chars:
        fail("No characters collected to subset.")

    if args.font:
        if not args.font.exists():
            fail(f"Font file does not exist: {args.font}")
        src_font = args.font
        face_idx, face_meta = pick_face_index(
            src_font, args.family, args.weight, args.font_number, TTFont, TTCollection
        )
    else:
        src_font, face_idx, face_meta = find_system_font(
            args.family, args.weight, TTFont, TTCollection
        )

    out_ext = args.output.suffix.lower()
    if out_ext not in (".otf", ".ttf", ".woff2"):
        fail(f"Unsupported output extension '{out_ext}'. Use .otf, .ttf, or .woff2.")

    flavor = None
    if out_ext == ".woff2":
        try:
            import brotli  # noqa: F401
        except ImportError:
            fail(
                "Outputting .woff2 requires the 'brotli' Python package (`python3 -m pip install brotli`), "
                "or use `.otf` output which works with fontTools alone."
            )
        flavor = "woff2"

    # Load selected font face
    if src_font.suffix.lower() in (".ttc", ".otc"):
        font = TTFont(str(src_font), fontNumber=face_idx)
    else:
        font = TTFont(str(src_font))

    cmap = font.getBestCmap() or {}
    present_unicodes = [ord(ch) for ch in chars if ord(ch) in cmap]
    missing_cjk = sorted(ch for ch in chars if is_cjk(ch) and ord(ch) not in cmap)

    options = ft_subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.recalc_bounds = True
    options.recalc_timestamp = False
    options.flavor = flavor

    subsetter = ft_subset.Subsetter(options=options)
    subsetter.populate(unicodes=present_unicodes)
    subsetter.subset(font)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(args.output))
    font.close()

    size_kb = round(args.output.stat().st_size / 1024, 1)
    cjk_count = sum(1 for ch in chars if is_cjk(ch))
    css_url = args.css_url or f"assets/fonts/{args.output.name}"
    fmt_name = "woff2" if out_ext == ".woff2" else ("truetype" if out_ext == ".ttf" else "opentype")
    css_block = (
        f'@font-face {{\n'
        f'  font-family: "{args.css_family}";\n'
        f'  src: url("{css_url}") format("{fmt_name}");\n'
        f'  font-weight: 400;\n'
        f'  font-style: normal;\n'
        f'}}'
    )

    report = {
        "ok": True,
        "source_font": str(src_font),
        "face_index": face_idx,
        "face": face_meta,
        "output": str(args.output),
        "format": out_ext.lstrip("."),
        "size_kb": size_kb,
        "scanned_files": len(scanned_files),
        "total_chars_requested": len(chars),
        "cjk_chars_requested": cjk_count,
        "glyphs_kept": len(present_unicodes),
        "missing_cjk_count": len(missing_cjk),
        "missing_cjk_sample": "".join(missing_cjk[:20]),
        "css": css_block,
    }

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(
            f"[subset_cjk_font] OK: {face_meta['ps'] or src_font.name} (face #{face_idx}) "
            f"-> {args.output} ({size_kb} KB, {len(present_unicodes)} glyphs, {cjk_count} CJK)"
        )
        if missing_cjk:
            print(f"  [WARN] {len(missing_cjk)} CJK chars missing from font: {''.join(missing_cjk[:20])}")
        if args.emit_css:
            print("\n" + css_block)


if __name__ == "__main__":
    main()

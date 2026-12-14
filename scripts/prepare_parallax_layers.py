#!/usr/bin/env python3
"""
Explainer Notebook — Local Transparent Parallax Layer Splitter & Packer (v2.2)

Pure local utility (depends only on Pillow + numpy, zero external API calls):
  - `split`: Removes solid #FFFFFF background via corner flood-fill + 1px anti-alias
             de-fringing, extracts connected components, groups them into 2–4 parallax
             layers (automatic depth/spatial clustering or explicit `--groups`), and
             outputs aligned RGBA PNGs, transparent WebPs, a lab-grid composite QA image,
             and `manifest.json` (with optional Base64 data URIs).
  - `pack`:  Validates existing transparent RGBA PNG layers (failing fast if any image
             lacks an alpha channel or real transparent area), crops all layers to their
             shared tight bounding box (+ `--pad`), resizes uniformly to `--width`,
             compresses to transparent WebP, checks the total size budget, and outputs
             `qa_layers_composite.png` + `manifest.json`.
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
except ImportError as exc:
    sys.stderr.write(
        "[prepare_parallax_layers] Missing dependency: Pillow and numpy are required.\n"
        f"Install with: pip install Pillow numpy\nDetail: {exc}\n"
    )
    sys.exit(2)


GRID_BG_HEX = (255, 255, 255)
GRID_LINE_HEX = (227, 235, 246)  # #e3ebf6 — matches starter_template.html
GRID_STEP_PX = 26


@dataclass
class ComponentInfo:
    comp_id: int
    raw_label: int
    area: int
    bbox: tuple[int, int, int, int]  # (x0, y0, x1, y1), x1/y1 exclusive
    cx: float
    cy: float


def natural_sort_key(text: str) -> list[Any]:
    return [int(tok) if tok.isdigit() else tok.lower() for tok in re.split(r"(\d+)", text)]


def format_kb(num_bytes: int) -> float:
    return round(num_bytes / 1024.0, 2)


def encode_file_data_uri(path: Path, mime: str) -> str:
    raw = path.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{b64}"


def make_lab_grid_canvas(width: int, height: int, step: int = GRID_STEP_PX) -> Image.Image:
    """Create a white lab-grid paper canvas matching starter_template.html."""
    canvas = Image.new("RGBA", (width, height), (*GRID_BG_HEX, 255))
    draw = ImageDraw.Draw(canvas)
    line_rgba = (*GRID_LINE_HEX, 255)
    for x in range(0, width, step):
        draw.line([(x, 0), (x, height - 1)], fill=line_rgba, width=1)
    for y in range(0, height, step):
        draw.line([(0, y), (width - 1, y)], fill=line_rgba, width=1)
    return canvas


def build_qa_composite(layers: list[tuple[str, Image.Image]], out_path: Path) -> None:
    """Alpha-composite packed layers in order onto lab-grid paper for visual QA."""
    if not layers:
        raise ValueError("No layers available to composite.")
    width, height = layers[0][1].size
    canvas = make_lab_grid_canvas(width, height)
    for _name, img in layers:
        if img.size != (width, height):
            img = img.resize((width, height), Image.Resampling.LANCZOS)
        canvas = Image.alpha_composite(canvas, img.convert("RGBA"))
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)


def floodfill_border_rle(mask: np.ndarray) -> np.ndarray:
    """
    Fast 4-connected flood fill starting from all border True pixels of a boolean mask,
    using scanline run-length encoding + Union-Find (pure numpy + Python, Pillow-version-safe).
    """
    h, w = mask.shape
    parent: list[int] = []
    touches_border: list[bool] = []

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
                if touches_border[rb]:
                    touches_border[ra] = True
            else:
                parent[ra] = rb
                if touches_border[ra]:
                    touches_border[rb] = True

    row_runs: list[list[tuple[int, int, int]]] = []
    padded_row = np.zeros(w + 2, dtype=np.int8)

    for y in range(h):
        row = mask[y]
        if not np.any(row):
            row_runs.append([])
            continue
        padded_row[1:-1] = row.view(np.int8)
        diff = np.diff(padded_row)
        starts = np.flatnonzero(diff == 1)
        ends = np.flatnonzero(diff == -1)

        cur_runs: list[tuple[int, int, int]] = []
        is_edge_row = (y == 0) or (y == h - 1)
        for s, e in zip(starts.tolist(), ends.tolist()):
            rid = len(parent)
            parent.append(rid)
            touches_border.append(is_edge_row or s == 0 or e == w)
            cur_runs.append((s, e, rid))

        # 4-connected overlap with previous row: a0 < b1 and b0 < a1
        if y > 0 and row_runs[y - 1]:
            prev_runs = row_runs[y - 1]
            pi = 0
            plen = len(prev_runs)
            for s, e, rid in cur_runs:
                while pi < plen and prev_runs[pi][1] <= s:
                    pi += 1
                pj = pi
                while pj < plen and prev_runs[pj][0] < e:
                    union(rid, prev_runs[pj][2])
                    pj += 1
        row_runs.append(cur_runs)

    bg_mask = np.zeros((h, w), dtype=bool)
    for y, runs in enumerate(row_runs):
        for s, e, rid in runs:
            if touches_border[find(rid)]:
                bg_mask[y, s:e] = True
    return bg_mask


def remove_white_bg_floodfill(
    rgb_img: Image.Image,
    white_threshold: int = 242,
    chroma_tolerance: int = 18,
    defringe: bool = True,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Remove exterior pure-white background using border-connected flood fill,
    followed by 1px anti-alias de-fringing to eliminate white halos on blue grid lines.

    Returns:
      rgba: (H, W, 4) uint8 numpy array
      fg_mask: (H, W) bool numpy array (True = foreground)
    """
    rgb = np.asarray(rgb_img.convert("RGB"), dtype=np.uint8)
    h, w, _ = rgb.shape

    r = rgb[..., 0].astype(np.int16)
    g = rgb[..., 1].astype(np.int16)
    b = rgb[..., 2].astype(np.int16)
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    chroma = max_c - min_c

    is_white = (min_c >= white_threshold) & (chroma <= chroma_tolerance)
    bg_mask = floodfill_border_rle(is_white)
    fg_mask = ~bg_mask

    rgba = np.empty((h, w, 4), dtype=np.uint8)
    rgba[..., :3] = rgb
    rgba[..., 3] = np.where(fg_mask, 255, 0).astype(np.uint8)

    if defringe and np.any(bg_mask) and np.any(fg_mask):
        # 1px foreground ring directly touching exterior background
        bg_u8 = np.where(bg_mask, 255, 0).astype(np.uint8)
        bg_dilated = np.asarray(
            Image.fromarray(bg_u8).filter(ImageFilter.MaxFilter(3)), dtype=np.uint8
        ) > 0
        ring = bg_dilated & fg_mask

        if np.any(ring):
            ry, rx = np.nonzero(ring)
            rr = rgb[ry, rx, 0].astype(np.float32)
            rg = rgb[ry, rx, 1].astype(np.float32)
            rb = rgb[ry, rx, 2].astype(np.float32)
            lum = 0.299 * rr + 0.587 * rg + 0.114 * rb
            r_min = np.minimum(np.minimum(rr, rg), rb)
            r_max = np.maximum(np.maximum(rr, rg), rb)
            r_chroma = r_max - r_min

            # Only feather / decontaminate light halo pixels on the 1px outer ring.
            # Dark black outlines (lum <= 135) stay crisp and fully opaque.
            halo = (lum > 145.0) & ((r_chroma <= 35.0) | (r_min >= 195.0))
            if np.any(halo):
                hy = ry[halo]
                hx = rx[halo]
                hlum = lum[halo]
                hmin = r_min[halo]
                # Coverage falls off smoothly as pixel approaches pure white
                whitest = np.maximum(hlum, hmin)
                alpha_f = np.clip((float(white_threshold) - whitest) / max(1.0, float(white_threshold) - 135.0), 0.0, 1.0)
                # Strip near-white fringe pixels completely
                alpha_f = np.where(whitest >= float(white_threshold) - 10.0, 0.0, alpha_f)

                # Un-premultiply color against white background: c_clean = (c - (1-a)*255) / a
                safe_a = np.maximum(alpha_f, 0.08)[:, None]
                orig_c = rgb[hy, hx].astype(np.float32)
                clean_c = np.clip((orig_c - (1.0 - alpha_f[:, None]) * 255.0) / safe_a, 0.0, 255.0)
                rgba[hy, hx, :3] = np.where(alpha_f[:, None] > 0.01, clean_c, 0.0).astype(np.uint8)
                rgba[hy, hx, 3] = np.round(alpha_f * 255.0).astype(np.uint8)

        # Clean RGB on fully transparent pixels for better WebP compression
        transparent = rgba[..., 3] == 0
        rgba[transparent, :3] = 0
        fg_mask = rgba[..., 3] > 8

    return rgba, fg_mask


def connected_components_rle(fg_mask: np.ndarray, min_area: int = 48) -> tuple[np.ndarray, list[ComponentInfo]]:
    """
    Fast 8-connected components on a boolean mask using scanline run-length encoding
    + path-compressed Union-Find (pure numpy + Python, no scipy/cv2 required).
    """
    h, w = fg_mask.shape
    parent: list[int] = []

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    # Collect per-row runs: list of (x0, x1, run_id)
    row_runs: list[list[tuple[int, int, int]]] = []
    padded_row = np.zeros(w + 2, dtype=np.int8)

    for y in range(h):
        row = fg_mask[y]
        if not np.any(row):
            row_runs.append([])
            continue
        padded_row[1:-1] = row.view(np.int8)
        diff = np.diff(padded_row)
        starts = np.flatnonzero(diff == 1)
        ends = np.flatnonzero(diff == -1)

        cur_runs: list[tuple[int, int, int]] = []
        for s, e in zip(starts.tolist(), ends.tolist()):
            rid = len(parent)
            parent.append(rid)
            cur_runs.append((s, e, rid))

        # Merge overlapping runs with previous row (8-connectivity: a0 <= b1 and b0 <= a1)
        if y > 0 and row_runs[y - 1]:
            prev_runs = row_runs[y - 1]
            pi = 0
            plen = len(prev_runs)
            for s, e, rid in cur_runs:
                while pi < plen and prev_runs[pi][1] < s:
                    pi += 1
                pj = pi
                while pj < plen and prev_runs[pj][0] <= e:
                    union(rid, prev_runs[pj][2])
                    pj += 1
        row_runs.append(cur_runs)

    # Aggregate statistics per root label
    stats: dict[int, list[float]] = {}
    # [area, min_x, min_y, max_x, max_y, sum_x, sum_y]
    for y, runs in enumerate(row_runs):
        for s, e, rid in runs:
            root = find(rid)
            length = e - s
            # Sum of integer x in [s, e) = length * (s + e - 1) / 2
            sx = length * (s + e - 1) * 0.5
            sy = length * float(y)
            st = stats.get(root)
            if st is None:
                stats[root] = [float(length), float(s), float(y), float(e), float(y + 1), sx, sy]
            else:
                st[0] += length
                if s < st[1]:
                    st[1] = float(s)
                if y < st[2]:
                    st[2] = float(y)
                if e > st[3]:
                    st[3] = float(e)
                if y + 1 > st[4]:
                    st[4] = float(y + 1)
                st[5] += sx
                st[6] += sy

    # Filter by min_area and sort deterministically left-to-right, top-to-bottom
    kept_roots: list[tuple[int, list[float]]] = [
        (root, st) for root, st in stats.items() if int(st[0]) >= min_area
    ]
    kept_roots.sort(key=lambda item: (item[1][5] / item[1][0], item[1][6] / item[1][0], item[1][1], item[1][2]))

    root_to_cid: dict[int, int] = {}
    components: list[ComponentInfo] = []
    for idx, (root, st) in enumerate(kept_roots, start=1):
        root_to_cid[root] = idx
        area = int(st[0])
        components.append(
            ComponentInfo(
                comp_id=idx,
                raw_label=root,
                area=area,
                bbox=(int(st[1]), int(st[2]), int(st[3]), int(st[4])),
                cx=st[5] / area,
                cy=st[6] / area,
            )
        )

    labels = np.zeros((h, w), dtype=np.int32)
    for y, runs in enumerate(row_runs):
        for s, e, rid in runs:
            cid = root_to_cid.get(find(rid))
            if cid is not None:
                labels[y, s:e] = cid

    return labels, components


def parse_groups_spec(
    groups_spec: str,
    components: list[ComponentInfo],
    img_width: int,
    img_height: int,
) -> list[list[int]]:
    """
    Parse `--groups` specification into lists of 1-based component IDs.

    Supported formats (separated by ';'):
      1. Component ID lists / ranges: e.g. "1,2;3;4-6"
      2. Coordinate boxes (normalized 0..1 or pixels): e.g. "0,0,0.35,1;0.35,0,0.7,1;0.7,0,1,1"
         or prefixed with "box:": "box:0,0,0.5,1;box:0.5,0,1,1"
    """
    segments = [seg.strip() for seg in groups_spec.split(";") if seg.strip()]
    if not segments:
        raise ValueError("--groups cannot be empty.")

    valid_ids = {c.comp_id for c in components}

    # Detect box mode if segments start with "box:" or have 4 numeric values with dots/4-tuple
    def is_box_segment(seg: str) -> bool:
        if seg.lower().startswith("box:"):
            return True
        parts = [p.strip() for p in seg.split(",")]
        if len(parts) == 4:
            try:
                vals = [float(p) for p in parts]
                # Distinguish from 4 component IDs like "1,2,3,4" unless float/0-based or x0<x1 & y0<y1 with decimals
                has_decimal = any("." in p for p in parts)
                has_zero = any(v == 0.0 for v in vals)
                if has_decimal or has_zero:
                    return True
            except ValueError:
                return False
        return False

    if all(is_box_segment(seg) for seg in segments):
        boxes: list[tuple[float, float, float, float]] = []
        for seg in segments:
            raw = seg[4:].strip() if seg.lower().startswith("box:") else seg
            parts = [float(p.strip()) for p in raw.split(",")]
            if len(parts) != 4:
                raise ValueError(f"Invalid coordinate box in --groups: '{seg}' (expected x0,y0,x1,y1)")
            x0, y0, x1, y1 = parts
            # Normalized 0..1 coordinates -> convert to pixel space
            if max(abs(x0), abs(y0), abs(x1), abs(y1)) <= 1.0:
                x0, x1 = x0 * img_width, x1 * img_width
                y0, y1 = y0 * img_height, y1 * img_height
            if x1 <= x0 or y1 <= y0:
                raise ValueError(f"Invalid box bounds in --groups: '{seg}' (require x1 > x0 and y1 > y0)")
            boxes.append((x0, y0, x1, y1))

        assigned: list[list[int]] = [[] for _ in boxes]
        for comp in components:
            placed = False
            for idx, (bx0, by0, bx1, by1) in enumerate(boxes):
                if bx0 <= comp.cx <= bx1 and by0 <= comp.cy <= by1:
                    assigned[idx].append(comp.comp_id)
                    placed = True
                    break
            if not placed:
                # Fallback: assign to box with maximum intersection area (or nearest center)
                best_idx = 0
                best_score = -1.0
                cx0, cy0, cx1, cy1 = comp.bbox
                for idx, (bx0, by0, bx1, by1) in enumerate(boxes):
                    ix = max(0.0, min(cx1, bx1) - max(cx0, bx0))
                    iy = max(0.0, min(cy1, by1) - max(cy0, by0))
                    inter = ix * iy
                    if inter > best_score:
                        best_score = inter
                        best_idx = idx
                if best_score > 0:
                    assigned[best_idx].append(comp.comp_id)
                else:
                    # Nearest box center
                    dists = [
                        math.hypot(comp.cx - (bx0 + bx1) * 0.5, comp.cy - (by0 + by1) * 0.5)
                        for bx0, by0, bx1, by1 in boxes
                    ]
                    assigned[int(np.argmin(dists))].append(comp.comp_id)
        return [grp for grp in assigned if grp]

    # Component ID mode
    groups: list[list[int]] = []
    for seg in segments:
        ids: list[int] = []
        for token in seg.split(","):
            tok = token.strip()
            if not tok:
                continue
            if "-" in tok:
                a_s, b_s = tok.split("-", 1)
                a, b = int(a_s.strip()), int(b_s.strip())
                if a > b:
                    raise ValueError(f"Invalid range '{tok}' in --groups")
                for cid in range(a, b + 1):
                    if cid not in valid_ids:
                        raise ValueError(f"Component ID {cid} not found (available: 1..{len(components)})")
                    ids.append(cid)
            else:
                cid = int(tok)
                if cid not in valid_ids:
                    raise ValueError(f"Component ID {cid} not found (available: 1..{len(components)})")
                ids.append(cid)
        if ids:
            groups.append(sorted(set(ids)))
    if not groups:
        raise ValueError("--groups did not resolve to any components.")
    return groups


def auto_group_components(
    components: list[ComponentInfo],
    planes: int,
    img_width: int,
    img_height: int,
) -> tuple[list[list[int]], str]:
    """
    Automatically partition connected components into `N` parallax planes (L1..LN).

    Heuristic:
      - If vertical spread across components is significant (perspective depth: top = far L1,
        bottom = near LN), sort by depth proxy (0.65 * bottom_y + 0.35 * center_y).
      - Otherwise (objects aligned in a horizontal band), sort by horizontal centroid `cx`.
      - Partition into `N` groups at the `N - 1` largest gaps along the sorted axis.
    """
    n_comp = len(components)
    if n_comp == 0:
        raise ValueError("No foreground components detected. Try lowering --white-threshold or --min-area.")
    target_planes = max(1, min(planes, n_comp))
    if target_planes == 1:
        return [[c.comp_id for c in components]], "single-plane"

    ys = [c.cy / max(1, img_height) for c in components]
    xs = [c.cx / max(1, img_width) for c in components]
    y_spread = max(ys) - min(ys)
    x_spread = max(xs) - min(xs)

    if y_spread >= 0.18 and y_spread >= x_spread * 0.45:
        mode = "depth-vertical"
        scored = sorted(
            components,
            key=lambda c: (0.65 * (c.bbox[3] / max(1, img_height)) + 0.35 * (c.cy / max(1, img_height)), c.cx),
        )
        vals = [0.65 * (c.bbox[3] / max(1, img_height)) + 0.35 * (c.cy / max(1, img_height)) for c in scored]
    else:
        mode = "spatial-horizontal"
        scored = sorted(components, key=lambda c: (c.cx / max(1, img_width), c.cy))
        vals = [c.cx / max(1, img_width) for c in scored]

    # Pick the (target_planes - 1) largest consecutive gaps along the sorted axis
    gaps = [(vals[i + 1] - vals[i], i + 1) for i in range(n_comp - 1)]
    gaps.sort(key=lambda item: (-item[0], item[1]))
    split_points = sorted(idx for _gap, idx in gaps[: target_planes - 1])

    groups: list[list[int]] = []
    start = 0
    for sp in split_points:
        groups.append([c.comp_id for c in scored[start:sp]])
        start = sp
    groups.append([c.comp_id for c in scored[start:]])
    return groups, mode


def compute_shared_bbox(
    layer_arrays: list[np.ndarray],
    alpha_threshold: int = 8,
    pad: int = 16,
) -> tuple[int, int, int, int]:
    """Compute union tight bounding box across all RGBA layer arrays with padding."""
    h, w, _ = layer_arrays[0].shape
    union_mask = np.zeros((h, w), dtype=bool)
    for arr in layer_arrays:
        union_mask |= arr[..., 3] > alpha_threshold

    ys, xs = np.nonzero(union_mask)
    if ys.size == 0 or xs.size == 0:
        raise ValueError("All layers are completely transparent; cannot compute bounding box.")

    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(w, int(xs.max()) + 1 + pad)
    y1 = min(h, int(ys.max()) + 1 + pad)
    return (x0, y0, x1, y1)


def resize_dimensions(width: int, height: int, target_width: int, allow_upscale: bool = False) -> tuple[int, int]:
    if target_width <= 0:
        return width, height
    if width <= target_width and not allow_upscale:
        return width, height
    scale = target_width / float(width)
    new_h = max(1, int(round(height * scale)))
    return target_width, new_h


def analyze_alpha_stats(rgba_arr: np.ndarray) -> dict[str, float]:
    alpha = rgba_arr[..., 3]
    total = float(alpha.size)
    zero_ratio = float(np.count_nonzero(alpha == 0)) / total
    semi_ratio = float(np.count_nonzero((alpha > 0) & (alpha < 255))) / total
    opaque_ratio = float(np.count_nonzero(alpha == 255)) / total
    return {
        "transparent_ratio": round(zero_ratio, 4),
        "semi_transparent_ratio": round(semi_ratio, 4),
        "opaque_ratio": round(opaque_ratio, 4),
    }


def save_layer_outputs(
    layer_names: list[str],
    layer_arrays: list[np.ndarray],
    out_dir: Path,
    pad: int,
    target_width: int,
    quality: int,
    budget_kb: float,
    emit_data_uris: bool,
    save_png: bool,
    allow_upscale: bool = False,
    extra_meta: dict[str, Any] | None = None,
    layer_extras: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Crop layers to shared tight bbox, scale uniformly, export WebP (+ optional PNG), QA image, and manifest."""
    out_dir.mkdir(parents=True, exist_ok=True)
    orig_h, orig_w, _ = layer_arrays[0].shape
    bbox = compute_shared_bbox(layer_arrays, pad=pad)
    x0, y0, x1, y1 = bbox
    crop_w, crop_h = x1 - x0, y1 - y0
    out_w, out_h = resize_dimensions(crop_w, crop_h, target_width, allow_upscale=allow_upscale)

    packed_images: list[tuple[str, Image.Image]] = []
    layer_records: list[dict[str, Any]] = []
    total_webp_bytes = 0
    total_png_bytes = 0

    for idx, (name, arr) in enumerate(zip(layer_names, layer_arrays)):
        cropped = arr[y0:y1, x0:x1]
        img = Image.fromarray(cropped)
        if (out_w, out_h) != (crop_w, crop_h):
            img = img.resize((out_w, out_h), Image.Resampling.LANCZOS)

        out_arr = np.asarray(img, dtype=np.uint8)
        alpha_stats = analyze_alpha_stats(out_arr)

        webp_path = out_dir / f"{name}.webp"
        img.save(webp_path, format="WEBP", quality=quality, method=6)
        webp_bytes = webp_path.stat().st_size
        total_webp_bytes += webp_bytes

        rec: dict[str, Any] = {
            "name": name,
            "webp_file": webp_path.name,
            "webp_bytes": webp_bytes,
            "webp_kb": format_kb(webp_bytes),
            "width": out_w,
            "height": out_h,
            **alpha_stats,
        }

        if save_png:
            png_path = out_dir / f"{name}.png"
            img.save(png_path, format="PNG", optimize=True)
            png_bytes = png_path.stat().st_size
            total_png_bytes += png_bytes
            rec["png_file"] = png_path.name
            rec["png_bytes"] = png_bytes
            rec["png_kb"] = format_kb(png_bytes)

        if emit_data_uris:
            rec["data_uri"] = encode_file_data_uri(webp_path, "image/webp")
            rec["data_uri_bytes"] = len(rec["data_uri"].encode("ascii"))

        if layer_extras and idx < len(layer_extras):
            rec.update(layer_extras[idx])

        packed_images.append((name, img))
        layer_records.append(rec)

    qa_path = out_dir / "qa_layers_composite.png"
    build_qa_composite(packed_images, qa_path)

    total_webp_kb = format_kb(total_webp_bytes)
    within_budget = total_webp_kb <= budget_kb

    manifest: dict[str, Any] = {
        "schema_version": "2.2",
        "source_canvas": {"width": orig_w, "height": orig_h},
        "shared_crop_bbox": {"x0": x0, "y0": y0, "x1": x1, "y1": y1, "pad": pad},
        "output_canvas": {"width": out_w, "height": out_h},
        "webp_quality": quality,
        "layer_count": len(layer_records),
        "total_webp_bytes": total_webp_bytes,
        "total_webp_kb": total_webp_kb,
        "budget_kb": budget_kb,
        "within_budget": within_budget,
        "qa_composite_file": qa_path.name,
        "layers": layer_records,
    }
    if save_png:
        manifest["total_png_bytes"] = total_png_bytes
        manifest["total_png_kb"] = format_kb(total_png_bytes)
    if extra_meta:
        manifest.update(extra_meta)

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def cmd_split(args: argparse.Namespace) -> int:
    input_path = Path(args.input).resolve()
    if not input_path.is_file():
        sys.stderr.write(f"[split] Error: input image not found: {input_path}\n")
        return 2

    out_dir = Path(args.out_dir).resolve() if args.out_dir else input_path.parent / f"{input_path.stem}_layers"

    with Image.open(input_path) as raw_img:
        # Composite over pure white if input already has alpha, so white flood-fill behaves uniformly
        if raw_img.mode in ("RGBA", "LA") or "transparency" in raw_img.info:
            rgba_in = raw_img.convert("RGBA")
            white_bg = Image.new("RGBA", rgba_in.size, (255, 255, 255, 255))
            rgb_img = Image.alpha_composite(white_bg, rgba_in).convert("RGB")
        else:
            rgb_img = raw_img.convert("RGB")

    w, h = rgb_img.size
    rgba, fg_mask = remove_white_bg_floodfill(
        rgb_img,
        white_threshold=args.white_threshold,
        chroma_tolerance=args.chroma_tolerance,
        defringe=not args.no_defringe,
    )

    min_area = args.min_area if args.min_area is not None else max(32, int(w * h * 0.0002))
    labels, components = connected_components_rle(fg_mask, min_area=min_area)
    if not components:
        sys.stderr.write(
            "[split] Error: no foreground components found after white background removal. "
            "Check --white-threshold or --min-area.\n"
        )
        return 1

    if args.groups:
        groups = parse_groups_spec(args.groups, components, w, h)
        grouping_mode = "custom"
    else:
        groups, grouping_mode = auto_group_components(components, args.planes, w, h)

    layer_names: list[str] = []
    layer_arrays: list[np.ndarray] = []
    layer_extras: list[dict[str, Any]] = []
    comp_map = {c.comp_id: c for c in components}

    for idx, comp_ids in enumerate(groups, start=1):
        name = f"L{idx}"
        mask = np.isin(labels, comp_ids)
        layer_arr = np.zeros_like(rgba)
        layer_arr[mask] = rgba[mask]
        layer_names.append(name)
        layer_arrays.append(layer_arr)
        layer_extras.append(
            {
                "component_ids": comp_ids,
                "component_count": len(comp_ids),
                "component_area_px": sum(comp_map[cid].area for cid in comp_ids),
            }
        )

    manifest = save_layer_outputs(
        layer_names=layer_names,
        layer_arrays=layer_arrays,
        out_dir=out_dir,
        pad=args.pad,
        target_width=args.width,
        quality=args.quality,
        budget_kb=args.budget_kb,
        emit_data_uris=args.emit_data_uris,
        save_png=True,
        allow_upscale=args.allow_upscale,
        extra_meta={
            "command": "split",
            "input_file": input_path.name,
            "white_threshold": args.white_threshold,
            "grouping_mode": grouping_mode,
            "detected_components": [
                {
                    "id": c.comp_id,
                    "area_px": c.area,
                    "bbox": list(c.bbox),
                    "centroid": [round(c.cx, 1), round(c.cy, 1)],
                }
                for c in components
            ],
        },
        layer_extras=layer_extras,
    )

    print(f"[split] Source: {input_path.name} ({w}x{h}) -> {manifest['layer_count']} layers ({grouping_mode})")
    print(f"[split] Output: {out_dir} | Canvas: {manifest['output_canvas']['width']}x{manifest['output_canvas']['height']}")
    for layer in manifest["layers"]:
        print(
            f"  - {layer['name']}: {layer['webp_kb']:.2f} KB WebP / {layer['png_kb']:.2f} KB PNG "
            f"| alpha==0: {layer['transparent_ratio'] * 100:.1f}% | components={layer['component_ids']}"
        )
    budget_tag = "OK" if manifest["within_budget"] else "OVER BUDGET"
    print(
        f"[split] Total WebP: {manifest['total_webp_kb']:.2f} KB / {manifest['budget_kb']:.0f} KB [{budget_tag}] "
        f"| QA: {manifest['qa_composite_file']}"
    )
    if not manifest["within_budget"]:
        print(
            f"[WARN] Total WebP size ({manifest['total_webp_kb']:.2f} KB) exceeds recommended budget "
            f"({manifest['budget_kb']:.0f} KB). Consider lowering --width or --quality."
        )
    if args.strict_budget and not manifest["within_budget"]:
        return 1
    return 0


def resolve_pack_inputs(inputs: Iterable[str]) -> list[Path]:
    files: list[Path] = []
    for raw in inputs:
        p = Path(raw).resolve()
        if p.is_dir():
            pngs = sorted(
                (
                    child
                    for child in p.iterdir()
                    if child.is_file()
                    and child.suffix.lower() in (".png", ".webp")
                    and not child.name.startswith(".")
                    and not child.name.lower().startswith("qa_")
                ),
                key=lambda child: natural_sort_key(child.name),
            )
            files.extend(pngs)
        elif p.is_file():
            files.append(p)
        else:
            raise FileNotFoundError(f"Input path not found: {p}")
    return files


def cmd_pack(args: argparse.Namespace) -> int:
    try:
        files = resolve_pack_inputs(args.input)
    except FileNotFoundError as exc:
        sys.stderr.write(f"[pack] Error: {exc}\n")
        return 2

    if not files:
        sys.stderr.write("[pack] Error: no PNG/WebP layer files found in --input.\n")
        return 2

    out_dir = Path(args.out_dir).resolve() if args.out_dir else files[0].parent / "packed_layers"

    layer_names: list[str] = []
    layer_arrays: list[np.ndarray] = []
    layer_extras: list[dict[str, Any]] = []
    validation_errors: list[str] = []
    ref_size: tuple[int, int] | None = None

    for idx, fpath in enumerate(files, start=1):
        with Image.open(fpath) as img:
            orig_mode = img.mode
            has_alpha_channel = ("A" in orig_mode) or ("transparency" in img.info)
            if not has_alpha_channel:
                validation_errors.append(
                    f"{fpath.name}: mode={orig_mode} has no alpha channel (expected true RGBA transparent PNG; "
                    "the image generator likely fell back to an opaque white background)."
                )
                if not args.allow_opaque:
                    continue

            rgba_img = img.convert("RGBA")
            if ref_size is None:
                ref_size = rgba_img.size
            elif rgba_img.size != ref_size:
                # Check aspect ratio compatibility before normalizing to reference size
                r0 = ref_size[0] / float(ref_size[1])
                r1 = rgba_img.size[0] / float(rgba_img.size[1])
                if abs(r0 - r1) > 0.05:
                    validation_errors.append(
                        f"{fpath.name}: aspect ratio mismatch ({rgba_img.size[0]}x{rgba_img.size[1]} vs "
                        f"reference {ref_size[0]}x{ref_size[1]})."
                    )
                    continue
                sys.stderr.write(
                    f"[WARN] {fpath.name}: resized from {rgba_img.size[0]}x{rgba_img.size[1]} "
                    f"to match reference {ref_size[0]}x{ref_size[1]}.\n"
                )
                rgba_img = rgba_img.resize(ref_size, Image.Resampling.LANCZOS)

            arr = np.asarray(rgba_img, dtype=np.uint8)
            stats = analyze_alpha_stats(arr)
            if stats["transparent_ratio"] < args.min_transparent_ratio:
                validation_errors.append(
                    f"{fpath.name}: alpha==0 ratio is {stats['transparent_ratio'] * 100:.2f}% "
                    f"(below minimum {args.min_transparent_ratio * 100:.1f}%); image appears opaque."
                )
                if not args.allow_opaque:
                    continue

            stem = fpath.stem if args.keep_names else f"L{idx}"
            layer_names.append(stem)
            layer_arrays.append(arr)
            layer_extras.append(
                {
                    "source_file": fpath.name,
                    "source_mode": orig_mode,
                    "source_transparent_ratio": stats["transparent_ratio"],
                }
            )

    if validation_errors and not args.allow_opaque:
        sys.stderr.write("[pack] Transparency validation FAILED:\n")
        for err in validation_errors:
            sys.stderr.write(f"  - [FAIL] {err}\n")
        return 1
    elif validation_errors:
        for err in validation_errors:
            sys.stderr.write(f"  - [WARN] {err}\n")

    if not layer_arrays:
        sys.stderr.write("[pack] Error: no valid layers left to pack.\n")
        return 1

    manifest = save_layer_outputs(
        layer_names=layer_names,
        layer_arrays=layer_arrays,
        out_dir=out_dir,
        pad=args.pad,
        target_width=args.width,
        quality=args.quality,
        budget_kb=args.budget_kb,
        emit_data_uris=args.emit_data_uris,
        save_png=args.save_png,
        allow_upscale=args.allow_upscale,
        extra_meta={
            "command": "pack",
            "min_transparent_ratio": args.min_transparent_ratio,
            "validation_warnings": validation_errors,
        },
        layer_extras=layer_extras,
    )

    print(
        f"[pack] Packed {manifest['layer_count']} RGBA layers -> {out_dir} "
        f"(Canvas: {manifest['output_canvas']['width']}x{manifest['output_canvas']['height']})"
    )
    for layer in manifest["layers"]:
        print(
            f"  - {layer['name']} ({layer['source_file']}): {layer['webp_kb']:.2f} KB WebP "
            f"| alpha==0: {layer['transparent_ratio'] * 100:.1f}%"
        )
    budget_tag = "OK" if manifest["within_budget"] else "OVER BUDGET"
    print(
        f"[pack] Total WebP: {manifest['total_webp_kb']:.2f} KB / {manifest['budget_kb']:.0f} KB [{budget_tag}] "
        f"| QA: {manifest['qa_composite_file']}"
    )
    if not manifest["within_budget"]:
        print(
            f"[WARN] Total WebP size ({manifest['total_webp_kb']:.2f} KB) exceeds recommended budget "
            f"({manifest['budget_kb']:.0f} KB). Consider lowering --width or --quality."
        )
    if args.strict_budget and not manifest["within_budget"]:
        return 1
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="prepare_parallax_layers.py",
        description=(
            "Local transparent parallax layer splitter & WebP packer for Explainer Notebook (v2.2). "
            "Requires only Pillow and numpy."
        ),
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # --- split ---
    p_split = sub.add_parser(
        "split",
        help="Split a pure-white-background ink illustration into aligned RGBA PNG + WebP layers.",
    )
    p_split.add_argument("--input", "-i", required=True, help="Path to pure #FFFFFF background master PNG/WebP/JPG.")
    p_split.add_argument("--out-dir", "-o", help="Output directory (default: <input_stem>_layers).")
    p_split.add_argument(
        "--white-threshold",
        type=int,
        default=242,
        help="RGB threshold (0-255) for corner flood-fill white background removal (default: 242).",
    )
    p_split.add_argument(
        "--chroma-tolerance",
        type=int,
        default=18,
        help="Max RGB channel spread considered neutral white background (default: 18).",
    )
    p_split.add_argument(
        "--no-defringe",
        action="store_true",
        help="Disable 1px anti-alias white halo removal along outer edges.",
    )
    p_split.add_argument(
        "--planes",
        type=int,
        default=3,
        help="Target layer count for automatic spatial clustering when --groups is omitted (default: 3).",
    )
    p_split.add_argument(
        "--groups",
        help=(
            "Optional manual grouping separated by ';': either 1-based component IDs "
            "(e.g. '1,2;3;4') or coordinate boxes x0,y0,x1,y1 in 0..1 or pixels "
            "(e.g. '0,0,0.35,1;0.35,0,0.7,1;0.7,0,1,1')."
        ),
    )
    p_split.add_argument(
        "--min-area",
        type=int,
        default=None,
        help="Minimum connected-component pixel area to keep (default: auto 0.02%% of image area, min 32px).",
    )
    p_split.add_argument("--pad", type=int, default=16, help="Shared crop bounding-box padding in px (default: 16).")
    p_split.add_argument(
        "--width",
        type=int,
        default=880,
        help="Target output width in px (0 keeps native cropped width; default: 880).",
    )
    p_split.add_argument("--quality", type=int, default=86, help="WebP quality 1-100 (default: 86).")
    p_split.add_argument(
        "--budget-kb",
        type=float,
        default=150.0,
        help="Recommended total WebP budget in KB across all layers (default: 150).",
    )
    p_split.add_argument(
        "--emit-data-uris",
        action="store_true",
        help="Embed Base64 data:image/webp URIs for every layer inside manifest.json.",
    )
    p_split.add_argument("--allow-upscale", action="store_true", help="Allow upscaling if cropped width < --width.")
    p_split.add_argument("--strict-budget", action="store_true", help="Exit non-zero if total WebP exceeds --budget-kb.")
    p_split.set_defaults(func=cmd_split)

    # --- pack ---
    p_pack = sub.add_parser(
        "pack",
        help="Validate existing RGBA transparent PNGs, align-crop to shared bbox, and pack into WebP layers.",
    )
    p_pack.add_argument(
        "--input",
        "-i",
        nargs="+",
        required=True,
        help="Directory of transparent PNG layers or explicit list of layer files (L1.png L2.png ...).",
    )
    p_pack.add_argument("--out-dir", "-o", help="Output directory (default: <input_dir>/packed_layers).")
    p_pack.add_argument("--pad", type=int, default=16, help="Shared tight bounding-box padding in px (default: 16).")
    p_pack.add_argument(
        "--width",
        type=int,
        default=880,
        help="Target output width in px (0 keeps native cropped width; default: 880).",
    )
    p_pack.add_argument("--quality", type=int, default=86, help="WebP quality 1-100 (default: 86).")
    p_pack.add_argument(
        "--min-transparent-ratio",
        type=float,
        default=0.05,
        help="Minimum fraction of fully transparent (alpha==0) pixels required per layer (default: 0.05).",
    )
    p_pack.add_argument(
        "--budget-kb",
        type=float,
        default=150.0,
        help="Recommended total WebP budget in KB across all layers (default: 150).",
    )
    p_pack.add_argument(
        "--emit-data-uris",
        action="store_true",
        help="Embed Base64 data:image/webp URIs for every layer inside manifest.json.",
    )
    p_pack.add_argument("--save-png", action="store_true", help="Also write cropped/resized RGBA PNG files alongside WebP.")
    p_pack.add_argument("--keep-names", action="store_true", help="Preserve original filename stems instead of renaming to L1..LN.")
    p_pack.add_argument("--allow-opaque", action="store_true", help="Warn instead of failing when an input lacks real transparency.")
    p_pack.add_argument("--allow-upscale", action="store_true", help="Allow upscaling if cropped width < --width.")
    p_pack.add_argument("--strict-budget", action="store_true", help="Exit non-zero if total WebP exceeds --budget-kb.")
    p_pack.set_defaults(func=cmd_pack)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())

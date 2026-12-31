#!/usr/bin/env python3
"""
Standardizes raw generated packshot images into exact 1024x1024 RGBA WEBP assets
with genuine alpha transparency using rembg + Pillow, and validates every asset.
"""
from __future__ import annotations

import json
import sys
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
from rembg import new_session, remove

CANVAS_SIZE = 1024
OCCUPANCY_RATIO = 0.78  # Product occupies ~78% of max dimension (75-80% spec)
MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB backend upload limit
TARGET_MIN_KB = 100
TARGET_MAX_KB = 300


def trim_and_place(rgba: Image.Image) -> Image.Image:
    arr = np.array(rgba)
    alpha = arr[:, :, 3]
    # Ignore faint alpha speckles when computing tight bounding box
    mask = alpha > 16
    if not mask.any():
        raise ValueError("Background removal produced a fully transparent image.")
    ys, xs = np.where(mask)
    top, bottom = int(ys.min()), int(ys.max()) + 1
    left, right = int(xs.min()), int(xs.max()) + 1

    # Small safety pad to preserve anti-aliased edge
    pad = 4
    top = max(0, top - pad)
    left = max(0, left - pad)
    bottom = min(rgba.height, bottom + pad)
    right = min(rgba.width, right + pad)

    cropped = rgba.crop((left, top, right, bottom))
    cw, ch = cropped.size
    target_max = int(round(CANVAS_SIZE * OCCUPANCY_RATIO))
    scale = target_max / max(cw, ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))

    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (CANVAS_SIZE, CANVAS_SIZE), (0, 0, 0, 0))
    offset_x = (CANVAS_SIZE - nw) // 2
    offset_y = (CANVAS_SIZE - nh) // 2
    canvas.paste(resized, (offset_x, offset_y), resized)
    return canvas


def encode_webp_optimized(canvas: Image.Image, out_path: Path) -> tuple[int, int]:
    """
    Encode RGBA WEBP aiming for quality 80-85 (100-300 KB where achievable),
    falling back safely to keep file strictly under 5 MB.
    """
    best_bytes = None
    best_q = 84
    for q in (84, 82, 80, 86, 88, 76, 72):
        buf = BytesIO()
        canvas.save(buf, format="WEBP", quality=q, method=6, alpha_quality=92)
        data = buf.getvalue()
        size_kb = len(data) / 1024
        if TARGET_MIN_KB <= size_kb <= TARGET_MAX_KB and q in (80, 82, 84):
            best_bytes = data
            best_q = q
            break
        if best_bytes is None:
            best_bytes = data
            best_q = q
        elif len(data) <= MAX_FILE_BYTES and TARGET_MIN_KB <= size_kb <= TARGET_MAX_KB:
            best_bytes = data
            best_q = q
            break
        elif len(data) < len(best_bytes) and len(best_bytes) > TARGET_MAX_KB * 1024:
            best_bytes = data
            best_q = q
    assert best_bytes is not None
    if len(best_bytes) > MAX_FILE_BYTES:
        raise ValueError(f"Encoded WEBP exceeds 5 MB limit ({len(best_bytes)} bytes).")
    out_path.write_bytes(best_bytes)
    return len(best_bytes), best_q


def validate_webp(path: Path) -> dict[str, Any]:
    raw = path.read_bytes()
    with Image.open(BytesIO(raw)) as img:
        img.load()
        fmt = img.format
        mode = img.mode
        w, h = img.size
        rgba = img.convert("RGBA")
        arr = np.array(rgba)
        alpha = arr[:, :, 3]
        corners = [
            int(alpha[0, 0]),
            int(alpha[0, -1]),
            int(alpha[-1, 0]),
            int(alpha[-1, -1]),
        ]
        transparent_ratio = float((alpha < 10).mean())
        opaque_ratio = float((alpha > 200).mean())
        ys, xs = np.where(alpha > 16)
        bbox_occ = (
            max(int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)) / CANVAS_SIZE
            if len(xs) > 0
            else 0.0
        )

    valid = (
        fmt == "WEBP"
        and (w, h) == (CANVAS_SIZE, CANVAS_SIZE)
        and "A" in mode
        and all(c == 0 for c in corners)
        and transparent_ratio >= 0.20
        and opaque_ratio >= 0.10
        and len(raw) <= MAX_FILE_BYTES
    )
    return {
        "file": str(path.name),
        "valid": valid,
        "format": fmt,
        "mimeType": "image/webp" if fmt == "WEBP" else f"image/{(fmt or 'unknown').lower()}",
        "mode": mode,
        "width": w,
        "height": h,
        "bytes": len(raw),
        "sizeKb": round(len(raw) / 1024, 1),
        "cornerAlphas": corners,
        "transparentRatio": round(transparent_ratio, 3),
        "opaqueRatio": round(opaque_ratio, 3),
        "occupancyRatio": round(bbox_occ, 3),
    }


def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: standardize-catalog-images.py <raw_dir> <out_dir> [sku1 sku2 ...]", file=sys.stderr)
        return 2
    raw_dir = Path(sys.argv[1])
    out_dir = Path(sys.argv[2])
    only_skus = set(sys.argv[3:])
    out_dir.mkdir(parents=True, exist_ok=True)

    # Use compact u2netp model (4.5 MB) with fallback to border-connected matte if needed
    session = new_session("u2netp")
    results: list[dict[str, Any]] = []

    raw_files = sorted(
        p for p in raw_dir.iterdir() if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    )
    for raw_path in raw_files:
        sku = raw_path.stem
        if only_skus and sku not in only_skus:
            continue
        out_path = out_dir / f"{sku}.webp"
        try:
            with Image.open(raw_path) as src:
                src_rgba = src.convert("RGBA")
            cutout = remove(src_rgba, session=session)
            if not isinstance(cutout, Image.Image):
                cutout = Image.open(BytesIO(cutout)).convert("RGBA")
            canvas = trim_and_place(cutout.convert("RGBA"))
            size_bytes, used_q = encode_webp_optimized(canvas, out_path)
            stats = validate_webp(out_path)
            stats["quality"] = used_q
            stats["source"] = raw_path.name
            results.append(stats)
            status = "OK" if stats["valid"] else "CHECK"
            print(
                f"[{status}] {sku}.webp {stats['width']}x{stats['height']} {stats['mode']} "
                f"{stats['sizeKb']}KB q={used_q} trans={stats['transparentRatio']} occ={stats['occupancyRatio']}"
            )
        except Exception as exc:
            results.append({"sku": sku, "file": f"{sku}.webp", "valid": False, "error": str(exc)})
            print(f"[FAIL] {sku}: {exc}", file=sys.stderr)

    report_path = out_dir / "_validation.json"
    existing: dict[str, Any] = {}
    if report_path.exists():
        try:
            old = json.loads(report_path.read_text(encoding="utf-8"))
            if isinstance(old, list):
                existing = {r.get("file"): r for r in old if isinstance(r, dict) and r.get("file")}
        except Exception:
            existing = {}
    for r in results:
        existing[r["file"]] = r
    merged = sorted(existing.values(), key=lambda x: x.get("file", ""))
    report_path.write_text(json.dumps(merged, indent=2), encoding="utf-8")

    failures = [r for r in results if not r.get("valid")]
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())

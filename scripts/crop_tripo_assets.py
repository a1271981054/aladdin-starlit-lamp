#!/usr/bin/env python3
"""Auto-crop generated multi-view sheets into Tripo P2.0 / v3.1 ready square PNGs,
extract edge-to-edge Persian carpet UV texture, and stage scene backdrops."""

from pathlib import Path
import shutil
from PIL import Image, ImageOps

SRC_ASSETS = Path("/Users/zlearn/.gemini/antigravity/brain/14fff2cb-195a-4db9-ab28-a28d1b2f8148/assets")
PROJECT_ROOT = Path(__file__).resolve().parent.parent
TRIPO_DIR = PROJECT_ROOT / "assets_for_tripo"
PUBLIC_TEX = PROJECT_ROOT / "public" / "textures"
PUBLIC_SCENES = PROJECT_ROOT / "public" / "scenes"


def is_ink(rgb: tuple[int, int, int], threshold: int = 26) -> bool:
    r, g, b = rgb
    return (255 - min(r, g, b)) > threshold


def find_x_segments(img: Image.Image, expected_count: int) -> list[tuple[int, int]]:
    w, h = img.size
    px = img.load()
    min_col_hits = max(10, int(h * 0.015))
    occupied = []
    for x in range(w):
        hits = 0
        for y in range(0, h, 2):
            if is_ink(px[x, y]):
                hits += 1
                if hits >= min_col_hits // 2:
                    break
        occupied.append(hits >= min_col_hits // 2)

    segments: list[tuple[int, int]] = []
    in_seg = False
    start = 0
    for x, occ in enumerate(occupied):
        if occ and not in_seg:
            in_seg = True
            start = x
        elif not occ and in_seg:
            # Look ahead 18px to bridge tiny internal white gaps (e.g. between arm & sleeve)
            if any(occupied[x : min(w, x + 18)]):
                continue
            in_seg = False
            if x - start >= 45:
                segments.append((start, x))
    if in_seg and w - start >= 45:
        segments.append((start, w))

    if len(segments) != expected_count:
        raise RuntimeError(
            f"Expected {expected_count} segments, found {len(segments)}: {segments}"
        )
    return segments


def tight_y_bounds(img: Image.Image, x0: int, x1: int) -> tuple[int, int]:
    _, h = img.size
    px = img.load()
    min_row_hits = 4
    y_top, y_bot = h, 0
    for y in range(h):
        hits = 0
        for x in range(x0, x1, 2):
            if is_ink(px[x, y]):
                hits += 1
                if hits >= min_row_hits:
                    y_top = min(y_top, y)
                    y_bot = max(y_bot, y)
                    break
    return max(0, y_top - 8), min(h, y_bot + 8)


def place_on_square(crop: Image.Image, size: int = 1024, margin_ratio: float = 0.08) -> Image.Image:
    canvas = Image.new("RGB", (size, size), (255, 255, 255))
    avail = int(size * (1.0 - 2 * margin_ratio))
    cw, ch = crop.size
    scale = min(avail / cw, avail / ch)
    nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas.paste(resized, (ox, oy))
    return canvas


def crop_carpet_uv(seg_img: Image.Image) -> Image.Image:
    """Crop tightly inside the 4 corner tassels so the Persian pattern fills UV 0..1."""
    w, h = seg_img.size
    px = seg_img.load()

    col_ratios = []
    for x in range(w):
        hits = sum(1 for y in range(0, h, 2) if is_ink(px[x, y], 30))
        col_ratios.append(hits / (h / 2))

    row_ratios = []
    for y in range(h):
        hits = sum(1 for x in range(0, w, 2) if is_ink(px[x, y], 30))
        row_ratios.append(hits / (w / 2))

    xs = [i for i, r in enumerate(col_ratios) if r > 0.42]
    ys = [i for i, r in enumerate(row_ratios) if r > 0.42]
    if not xs or not ys:
        return seg_img
    # Shave 4px inward to keep clean edge-to-edge woven border
    x0, x1 = min(xs) + 4, max(xs) - 4
    y0, y1 = min(ys) + 4, max(ys) - 4
    return seg_img.crop((x0, y0, x1, y1))


def process_character_sheet(src_name: str, out_folder: str, labels: list[str], mirror_fourth: bool = False) -> None:
    img = Image.open(SRC_ASSETS / src_name).convert("RGB")
    segs = find_x_segments(img, len(labels))
    dest = TRIPO_DIR / out_folder
    dest.mkdir(parents=True, exist_ok=True)

    saved_crops: list[Image.Image] = []
    for (x0, x1), label in zip(segs, labels):
        y0, y1 = tight_y_bounds(img, max(0, x0 - 8), min(img.width, x1 + 8))
        crop = img.crop((max(0, x0 - 8), y0, min(img.width, x1 + 8), y1))
        sq = place_on_square(crop)
        saved_crops.append(sq)
        out_path = dest / f"{label}.png"
        sq.save(out_path, "PNG")
        print(f"[OK] {out_path.relative_to(PROJECT_ROOT)} ({sq.size[0]}x{sq.size[1]})")

    if mirror_fourth and len(saved_crops) >= 3:
        mirrored = ImageOps.mirror(saved_crops[2])
        out_path = dest / "left_mirrored.png"
        mirrored.save(out_path, "PNG")
        print(f"[OK] {out_path.relative_to(PROJECT_ROOT)} (mirrored from right view)")


def process_props_sheet() -> None:
    img = Image.open(SRC_ASSETS / "props_reference.jpg").convert("RGB")
    segs = find_x_segments(img, 3)
    dest = TRIPO_DIR / "props"
    dest.mkdir(parents=True, exist_ok=True)
    PUBLIC_TEX.mkdir(parents=True, exist_ok=True)

    names = ["oil_lamp", "magic_ring", "flying_carpet_uv"]
    for idx, ((x0, x1), name) in enumerate(zip(segs, names)):
        pad = 10
        cx0, cx1 = max(0, x0 - pad), min(img.width, x1 + pad)
        y0, y1 = tight_y_bounds(img, cx0, cx1)
        crop = img.crop((cx0, y0, cx1, y1))
        if idx < 2:
            out_img = place_on_square(crop)
            out_path = dest / f"{name}.png"
            out_img.save(out_path, "PNG")
            print(f"[OK] {out_path.relative_to(PROJECT_ROOT)} ({out_img.size[0]}x{out_img.size[1]})")
        else:
            uv_img = crop_carpet_uv(crop).resize((1024, 1536), Image.Resampling.LANCZOS)
            out_path = dest / f"{name}.png"
            uv_img.save(out_path, "PNG")
            pub_path = PUBLIC_TEX / "flying_carpet_uv.png"
            shutil.copy2(out_path, pub_path)
            print(f"[OK] {out_path.relative_to(PROJECT_ROOT)} -> {pub_path.relative_to(PROJECT_ROOT)} ({uv_img.size[0]}x{uv_img.size[1]})")


def stage_scene_backdrops() -> None:
    PUBLIC_SCENES.mkdir(parents=True, exist_ok=True)
    for src in sorted(SRC_ASSETS.glob("scene_ch*.jpg")):
        dst = PUBLIC_SCENES / src.name
        shutil.copy2(src, dst)
        print(f"[OK] staged {dst.relative_to(PROJECT_ROOT)}")


def main() -> None:
    process_character_sheet("aladdin_turnaround.jpg", "aladdin", ["front", "back", "right", "left"])
    process_character_sheet("genie_reference.jpg", "genie", ["front", "three_quarter", "side"])
    process_character_sheet("princess_turnaround.jpg", "princess", ["front", "back", "right", "right_dup"], mirror_fourth=True)
    process_character_sheet("magician_turnaround.jpg", "magician", ["front", "back", "right", "right_dup"], mirror_fourth=True)
    process_props_sheet()
    stage_scene_backdrops()


if __name__ == "__main__":
    main()

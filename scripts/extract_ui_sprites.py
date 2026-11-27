#!/usr/bin/env python3
"""
Extract crisp RGBA mobile UI sprites from chroma-green sprite sheets using pure PIL.
Performs green-background matting, soft edge feathering, and green-spill desaturation.
"""
import os
from PIL import Image

BASE_DIR = "/Users/zlearn/Documents/ChatGPT/AI自媒体/aladdin-starlit-lamp"
RAW_DIR = os.path.join(BASE_DIR, "raw_2d")
OUT_DIR = os.path.join(BASE_DIR, "public", "ui")


def chroma_key_rgba(img: Image.Image) -> Image.Image:
    """Convert chroma-green (#00FF00) background pixels to clean alpha with spill suppression."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    src = rgba.load()
    out = Image.new("RGBA", (w, h))
    dst = out.load()

    for y in range(h):
        for x in range(w):
            r, g, b, _ = src[x, y]
            # How strongly does green exceed red and blue?
            greenness = g - max(r, b)
            # Protect bright gold/yellow (r high), turquoise/teal (b high), and white highlights
            if g > 115 and greenness > 48:
                alpha = 0
            elif g > 90 and greenness > 20:
                # Smooth edge feathering between 20..48 greenness
                t = (48 - greenness) / 28.0
                alpha = max(0, min(255, int(t * 255)))
            else:
                alpha = 255

            if alpha == 0:
                dst[x, y] = (0, 0, 0, 0)
            elif alpha < 255 or greenness > 12:
                # Remove green spill cast onto edge pixels
                cap = max(r, b)
                ng = min(g, cap) if greenness > 12 else g
                dst[x, y] = (r, ng, b, alpha)
            else:
                dst[x, y] = (r, g, b, 255)
    return out


def tight_crop_and_save(cell_rgba: Image.Image, out_path: str, square_size: int | None = 256, pad: int = 8) -> None:
    """Crop tightly around non-transparent pixels and save clean PNG."""
    bbox = cell_rgba.getbbox()
    if not bbox:
        raise RuntimeError(f"Empty sprite when cropping for {out_path}")
    cropped = cell_rgba.crop(bbox)
    cw, ch = cropped.size
    if square_size is not None:
        side = max(cw, ch) + pad * 2
        canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        canvas.paste(cropped, ((side - cw) // 2, (side - ch) // 2))
        final = canvas.resize((square_size, square_size), Image.Resampling.LANCZOS)
    else:
        canvas = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
        canvas.paste(cropped, (pad, pad))
        final = canvas
    final.save(out_path, "PNG")
    print(f"Saved {os.path.basename(out_path)} -> {final.size}")


def process_controls_sheet() -> None:
    sheet = Image.open(os.path.join(RAW_DIR, "ui_controls_sheet.jpg"))
    w, h = sheet.size
    grid = [
        ("joy_ring.png", 0, 0),
        ("joy_knob.png", 1, 0),
        ("btn_jump.png", 2, 0),
        ("btn_carpet.png", 0, 1),
        ("btn_interact.png", 1, 1),
        ("btn_map.png", 2, 1),
    ]
    cw = w // 3
    ch = h // 2
    for name, col, row in grid:
        cell = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
        rgba = chroma_key_rgba(cell)
        tight_crop_and_save(rgba, os.path.join(OUT_DIR, name), square_size=256, pad=10)


def process_frames_sheet() -> None:
    sheet = Image.open(os.path.join(RAW_DIR, "ui_frames_sheet.jpg"))
    w, h = sheet.size
    # Top 50%: wide dialogue banner frame
    top_cell = sheet.crop((0, 0, w, int(h * 0.50)))
    top_rgba = chroma_key_rgba(top_cell)
    # Trim to 1024px wide proportionally
    bbox = top_rgba.getbbox()
    if not bbox:
        raise RuntimeError("Empty dialogue_frame")
    cropped = top_rgba.crop(bbox)
    tw, th = cropped.size
    target_w = 960
    target_h = max(64, int(round(th * (target_w / tw))))
    resized_banner = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
    resized_banner.save(os.path.join(OUT_DIR, "dialogue_frame.png"), "PNG")
    print(f"Saved dialogue_frame.png -> {resized_banner.size}")

    # Bottom 50%: 3 square icon badges
    bot_y0 = int(h * 0.50)
    cw = w // 3
    badges = [
        ("icon_star.png", 0),
        ("icon_lamp.png", 1),
        ("icon_ring.png", 2),
    ]
    for name, col in badges:
        cell = sheet.crop((col * cw, bot_y0, (col + 1) * cw, h))
        rgba = chroma_key_rgba(cell)
        tight_crop_and_save(rgba, os.path.join(OUT_DIR, name), square_size=256, pad=10)


def process_extra_sheet() -> None:
    sheet = Image.open(os.path.join(RAW_DIR, "ui_extra_sheet.jpg"))
    w, h = sheet.size
    cw = w // 2
    ch = h // 2

    square_cells = [
        ("btn_sprint.png", 0, 0),
        ("btn_quests.png", 1, 0),
        ("minimap_frame.png", 0, 1),
    ]
    for name, col, row in square_cells:
        cell = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
        rgba = chroma_key_rgba(cell)
        tight_crop_and_save(rgba, os.path.join(OUT_DIR, name), square_size=256, pad=10)

    banner_cell = sheet.crop((cw, ch, w, h))
    banner_rgba = chroma_key_rgba(banner_cell)
    bbox = banner_rgba.getbbox()
    if not bbox:
        raise RuntimeError("Empty quest_banner")
    cropped = banner_rgba.crop(bbox)
    tw, th = cropped.size
    target_w = 640
    target_h = max(64, int(round(th * (target_w / tw))))
    resized = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
    resized.save(os.path.join(OUT_DIR, "quest_banner.png"), "PNG")
    print(f"Saved quest_banner.png -> {resized.size}")


from collections import deque

def black_floodfill_rgba(img: Image.Image, black_thresh: int = 34, feather_thresh: int = 60) -> Image.Image:
    """Flood-fill remove outer pitch-black (#000000) background while preserving dark sapphire interiors."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    src = rgba.load()
    visited = bytearray(w * h)
    outer_bg = bytearray(w * h)
    q = deque()

    def is_black(r: int, g: int, b: int) -> bool:
        return max(r, g, b) <= black_thresh and (max(r, g, b) - min(r, g, b)) <= 16

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = src[x, y]
            if is_black(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    outer_bg[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = src[x, y]
            if is_black(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    outer_bg[idx] = 1
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    visited[nidx] = 1
                    r, g, b, _ = src[nx, ny]
                    if is_black(r, g, b):
                        outer_bg[nidx] = 1
                        q.append((nx, ny))

    # Build feather distance halo (2px) from outer background for crisp anti-aliased borders
    out = Image.new("RGBA", (w, h))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if outer_bg[idx]:
                dst[x, y] = (0, 0, 0, 0)
            else:
                r, g, b, _ = src[x, y]
                lum = max(r, g, b)
                near_bg = False
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and outer_bg[ny * w + nx]:
                        near_bg = True
                        break
                if near_bg and lum < feather_thresh:
                    a = max(0, min(255, int(((lum - black_thresh * 0.4) / max(1, feather_thresh - black_thresh * 0.4)) * 255)))
                    dst[x, y] = (r, g, b, a)
                else:
                    dst[x, y] = (r, g, b, 255)
    return out


def process_title_logo() -> None:
    path = os.path.join(RAW_DIR, "title_logo_raw.jpg")
    if not os.path.exists(path):
        return
    img = Image.open(path)
    rgba = black_floodfill_rgba(img, black_thresh=28, feather_thresh=52)
    bbox = rgba.getbbox()
    if not bbox:
        raise RuntimeError("Empty title_logo")
    cropped = rgba.crop(bbox)
    tw, th = cropped.size
    target_w = 1024
    target_h = max(120, int(round(th * (target_w / tw))))
    resized = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
    resized.save(os.path.join(OUT_DIR, "title_logo.png"), "PNG")
    print(f"Saved title_logo.png -> {resized.size}")


def process_plates_sheet() -> None:
    path = os.path.join(RAW_DIR, "ui_plates_sheet.jpg")
    if not os.path.exists(path):
        return
    sheet = Image.open(path)
    w, h = sheet.size
    # Coordinates calibrated against ui_plates_sheet.jpg to exclude helper label text cleanly:
    bands = [
        ("quest_ribbon_wide.png", (0, int(h * 0.045), w, int(h * 0.255)), 920),
        ("btn_start_plate.png", (int(w * 0.28), int(h * 0.30), int(w * 0.72), int(h * 0.60)), 520),
        ("btn_continue_plate.png", (int(w * 0.28), int(h * 0.64), int(w * 0.72), int(h * 0.94)), 520),
    ]
    for name, box, target_w in bands:
        crop = sheet.crop(box)
        rgba = black_floodfill_rgba(crop, black_thresh=30, feather_thresh=56)
        bbox = rgba.getbbox()
        if not bbox:
            raise RuntimeError(f"Empty {name}")
        tight = rgba.crop(bbox)
        tw, th = tight.size
        target_h = max(48, int(round(th * (target_w / tw))))
        resized = tight.resize((target_w, target_h), Image.Resampling.LANCZOS)
        resized.save(os.path.join(OUT_DIR, name), "PNG")
        print(f"Saved {name} -> {resized.size}")


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    process_controls_sheet()
    process_frames_sheet()
    process_extra_sheet()
    process_title_logo()
    process_plates_sheet()
    print("All UI sprites extracted successfully!")

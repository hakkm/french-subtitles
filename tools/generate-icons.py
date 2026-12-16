#!/usr/bin/env python3
"""Generate crisp Scene Capture extension icons (16, 32, 48, 128 px PNG)."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "extension" / "icons"

ACCENT = (40, 86, 70, 255)        # #285646 — matches options.css --accent
ACCENT_DARK = (25, 63, 51, 255)   # #193f33 — matches options.css --accent-hover
FG = (248, 248, 245, 255)         # #f8f8f5 — warm paper white
SUB_MUTED = (228, 237, 230, 255)  # #e4ede6 — matches options.css --accent-tint


def draw_icon(size: int, cws_padding: bool = False) -> Image.Image:
    scale = 8
    S = size * scale
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # CWS 128x128 icon guideline: 96x96 artwork centered with 16px margin
    margin = int(round(S * (16 / 128))) if cws_padding else int(round(S * 0.06))
    box = [margin, margin, S - margin, S - margin]
    badge_w = box[2] - box[0]
    radius = int(round(badge_w * 0.22))

    if cws_padding:
        # Subtle soft shadow per CWS icon guidance
        shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        dy = int(round(S * 0.015))
        sd.rounded_rectangle(
            [box[0], box[1] + dy, box[2], box[3] + dy],
            radius=radius,
            fill=(16, 32, 26, 56),
        )
        shadow = shadow.filter(ImageFilter.GaussianBlur(radius=int(round(S * 0.022))))
        img = Image.alpha_composite(img, shadow)
        draw = ImageDraw.Draw(img)

    # Rounded square badge
    draw.rounded_rectangle(box, radius=radius, fill=ACCENT)

    # Subtle bottom-edge depth rim
    rim_h = max(scale, int(round(badge_w * 0.03)))
    draw.rounded_rectangle(
        [box[0], box[1], box[2], box[3]],
        radius=radius,
        outline=ACCENT_DARK,
        width=max(1, int(round(badge_w * 0.02))),
    )

    # Inner video frame matching options.html SVG (aspect 28x20 inside badge)
    cx = (box[0] + box[2]) / 2
    cy = (box[1] + box[3]) / 2
    fw = badge_w * (0.72 if size >= 32 else 0.78)
    fh = fw * (20 / 28)
    fx0, fy0 = cx - fw / 2, cy - fh / 2
    fx1, fy1 = cx + fw / 2, cy + fh / 2

    stroke = max(scale, int(round(fw * (0.095 if size <= 16 else 0.08))))
    fr = int(round(fw * 0.14))
    draw.rounded_rectangle([fx0, fy0, fx1, fy1], radius=fr, outline=FG, width=stroke)

    # Two subtitle lines inside lower half of frame (matching options.html SVG)
    # Line 1: split into two segments (left + right) like speech captions
    y1 = fy0 + fh * 0.56
    y2 = fy0 + fh * 0.76
    bar_h = max(scale, int(round(fw * (0.105 if size <= 16 else 0.082))))
    br = bar_h // 2

    # First subtitle line: two crisp segments
    l1_a0 = fx0 + fw * 0.18
    l1_a1 = fx0 + fw * 0.44
    l1_b0 = fx0 + fw * 0.52
    l1_b1 = fx0 + fw * 0.82
    draw.rounded_rectangle([l1_a0, y1 - bar_h / 2, l1_a1, y1 + bar_h / 2], radius=br, fill=FG)
    draw.rounded_rectangle([l1_b0, y1 - bar_h / 2, l1_b1, y1 + bar_h / 2], radius=br, fill=FG)

    # Second subtitle line: centered single segment
    l2_0 = fx0 + fw * 0.27
    l2_1 = fx0 + fw * 0.73
    draw.rounded_rectangle([l2_0, y2 - bar_h / 2, l2_1, y2 + bar_h / 2], radius=br, fill=SUB_MUTED)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    for size in (16, 32, 48):
        draw_icon(size, cws_padding=False).save(ICONS_DIR / f"icon-{size}.png", format="PNG")
    draw_icon(128, cws_padding=True).save(ICONS_DIR / "icon-128.png", format="PNG")
    print(f"Generated icons in {ICONS_DIR}")


if __name__ == "__main__":
    main()

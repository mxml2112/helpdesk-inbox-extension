"""Draws the extension icon PNGs.

Pillow cannot render SVG, so this script draws the same shapes as
extension/icons/icon.svg (a 128 x 128 drawing) at eight times the target size
and scales down for clean edges.

Usage: python tools/make_icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ICONS = Path(__file__).resolve().parent.parent / "extension" / "icons"
SIZES = (16, 32, 48, 128)
SUPERSAMPLE = 8

BACKGROUND = "#17424d"
ACCENT = "#ff8a3d"
WHITE = "#ffffff"
MUTED = "#8fb0b8"

# (x, y, width, height, radius, colour) and (cx, cy, r, colour) on the 128 grid.
BARS = (
    (50, 33, 54, 14, 7, WHITE),
    (50, 57, 54, 14, 7, MUTED),
    (50, 81, 40, 14, 7, MUTED),
)
DOTS = (
    (31, 40, 10, ACCENT),
    (31, 64, 6, MUTED),
    (31, 88, 6, MUTED),
)


def draw(size: int) -> Image.Image:
    scale = size * SUPERSAMPLE / 128
    canvas = size * SUPERSAMPLE
    image = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    pen = ImageDraw.Draw(image)

    pen.rounded_rectangle((0, 0, canvas - 1, canvas - 1), radius=28 * scale, fill=BACKGROUND)
    for x, y, width, height, radius, colour in BARS:
        box = (x * scale, y * scale, (x + width) * scale, (y + height) * scale)
        pen.rounded_rectangle(box, radius=radius * scale, fill=colour)
    for cx, cy, r, colour in DOTS:
        box = ((cx - r) * scale, (cy - r) * scale, (cx + r) * scale, (cy + r) * scale)
        pen.ellipse(box, fill=colour)

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    ICONS.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        target = ICONS / f"icon-{size}.png"
        draw(size).save(target, optimize=True)
        print(f"wrote {target.relative_to(ICONS.parent.parent).as_posix()}")


if __name__ == "__main__":
    main()

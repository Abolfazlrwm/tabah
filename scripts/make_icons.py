#!/usr/bin/env python3
"""TABAH! icon generator — renders the pixel mascot to crisp PNG icons.

Mirrors src/components/Mascot.tsx pixel maps (body + happy face) so the
icon matches the in-product character. Nearest-neighbor upscale keeps
the pixel-art look at every size.
"""

from PIL import Image, ImageDraw

SIZE = 16

BODY = [
    "................",
    "...oo......oo...",
    "..obbo....obbo..",
    "..obbbboobbbbo..",
    ".obbbbbbbbbbbbo.",
    ".obllbbbbbbblbo.",
    ".obbbbbbbbbbbbo.",
    ".obbbbbbbbbbbbo.",
    ".obbbbbbbbbbbbo.",
    ".obbbbbbbbbbbbo.",
    ".obbbbbbbbbbbbo.",
    ".obbbbbbbbbbbbo.",
    "..obbbbbbbbbbo..",
    "..obbbbbbbbbbo..",
    "...oobbbbbboo...",
    "....oooooooo....",
]

# happy face overlays (x, y, color-key) — white arcs read best on purple
EYES = [
    (4, 7, "w"), (5, 6, "w"), (3, 7, "w"),
    (11, 7, "w"), (10, 6, "w"), (12, 7, "w"),
]
MOUTH = [(7, 9, "m"), (8, 9, "m"), (6, 10, "m"), (9, 10, "m")]
CHEEKS = [(3, 9, "p"), (12, 9, "p")]

PALETTE = {
    "o": (76, 29, 149),    # outline
    "b": (139, 92, 246),   # body
    "l": (167, 139, 250),  # highlight
    "k": (30, 27, 75),     # eyes
    "m": (76, 29, 149),    # mouth
    "p": (236, 72, 153),   # cheeks
    "w": (245, 243, 255),
    "s": (251, 191, 36),
}

BG = (13, 13, 21, 255)
BG_EDGE = (30, 26, 48, 255)


def build_grid():
    grid = [[None] * SIZE for _ in range(SIZE)]
    for y, line in enumerate(BODY):
        for x, ch in enumerate(line):
            grid[y][x] = ch if ch != "." else None
    for overlay in (EYES, MOUTH, CHEEKS):
        for x, y, c in overlay:
            grid[y][x] = c
    return grid


def render(size: int, rounded: bool) -> Image.Image:
    icon = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(icon)
    # rounded-square background with a subtle vertical gradient
    pad = max(1, size // 32)
    if rounded:
        draw.rounded_rectangle(
            [pad, pad, size - 1 - pad, size - 1 - pad],
            radius=max(2, size // 5),
            fill=BG,
            outline=BG_EDGE,
            width=max(1, size // 64),
        )
        # top gradient wash
        overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        for i in range(size):
            alpha = max(0, int(28 * (1 - i / size)))
            od.line([(pad, i), (size - 1 - pad, i)], fill=(124, 58, 237, alpha))
        icon = Image.alpha_composite(icon, overlay)
        draw = ImageDraw.Draw(icon)
    else:
        draw.rectangle([0, 0, size - 1, size - 1], fill=BG)

    grid = build_grid()
    # mascot occupies the middle ~11px band, upscaled to icon size
    scale = size / 16.0
    px = max(1, round(scale))
    ox = int((size - 16 * px) / 2)
    oy = int((size - 16 * px) / 2)
    for y in range(SIZE):
        for x in range(SIZE):
            ch = grid[y][x]
            if ch:
                color = PALETTE[ch] + (255,)
                x0 = ox + x * px
                y0 = oy + y * px
                draw.rectangle([x0, y0, x0 + px - 1, y0 + px - 1], fill=color)
    return icon


def main():
    import os

    out_dir = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
    out_dir = os.path.abspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    for size, rounded in ((16, False), (32, False), (48, True), (128, True)):
        img = render(size, rounded)
        path = os.path.join(out_dir, f"icon{size}.png")
        img.save(path)
        print(f"wrote {path} ({os.path.getsize(path)} bytes)")


if __name__ == "__main__":
    main()

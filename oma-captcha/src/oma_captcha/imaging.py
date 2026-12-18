"""Image helpers: crop the screen to a challenge, cut tiles, and label tiles with numbers a model can name."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw, ImageFont

from .browser import Box


def load(png: bytes) -> Image.Image:
    return Image.open(io.BytesIO(png)).convert("RGB")


def to_png(image: Image.Image) -> bytes:
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def to_jpeg(image: Image.Image, quality: int = 88) -> bytes:
    out = io.BytesIO()
    image.convert("RGB").save(out, format="JPEG", quality=quality)
    return out.getvalue()


def scale_of(screen: Image.Image, viewport_width: float) -> float:
    """Screenshot pixels per CSS pixel (the device pixel ratio the screenshot was taken at)."""
    return screen.width / viewport_width if viewport_width else 1.0


def crop(screen: Image.Image, box: Box, scale: float = 1.0, pad: float = 0.0) -> Image.Image:
    left = max(0, int((box.x - pad) * scale))
    top = max(0, int((box.y - pad) * scale))
    right = min(screen.width, int((box.x + box.width + pad) * scale))
    bottom = min(screen.height, int((box.y + box.height + pad) * scale))
    return screen.crop((left, top, right, bottom))


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def numbered(image: Image.Image, cells: list[Box], origin: Box, scale: float = 1.0) -> Image.Image:
    """Draw each cell's number (1..n) in its corner so a model can answer with cell numbers."""
    marked = image.copy()
    draw = ImageDraw.Draw(marked)
    size = max(14, int(min(c.width for c in cells) * scale / 5)) if cells else 16
    font = _font(size)
    for number, cell in enumerate(cells, start=1):
        x = (cell.x - origin.x) * scale + 3
        y = (cell.y - origin.y) * scale + 3
        label = str(number)
        draw.rectangle((x - 2, y - 2, x + size * 0.65 * len(label) + 4, y + size + 4), fill=(255, 255, 255))
        draw.text((x, y), label, fill=(220, 0, 0), font=font)
        draw.rectangle(((cell.x - origin.x) * scale, (cell.y - origin.y) * scale,
                        (cell.x - origin.x + cell.width) * scale - 1, (cell.y - origin.y + cell.height) * scale - 1),
                       outline=(255, 0, 0), width=2)
    return marked


def grid_cells(box: Box, rows: int, cols: int) -> list[Box]:
    width, height = box.width / cols, box.height / rows
    return [Box(box.x + c * width, box.y + r * height, width, height) for r in range(rows) for c in range(cols)]


def ruler(image: Image.Image, step: int = 100) -> Image.Image:
    """Faint tick marks every 10% along the edges with 0..1000 labels, to help a model give coordinates."""
    marked = image.copy()
    draw = ImageDraw.Draw(marked)
    font = _font(max(10, image.width // 60))
    for i in range(0, 1001, step):
        x = int(image.width * i / 1000)
        y = int(image.height * i / 1000)
        draw.line((x, 0, x, 8), fill=(255, 0, 0), width=1)
        draw.line((0, y, 8, y), fill=(255, 0, 0), width=1)
        if 0 < i < 1000:
            draw.text((x + 2, 9), str(i), fill=(255, 0, 0), font=font)
            draw.text((10, y - 6), str(i), fill=(255, 0, 0), font=font)
    return marked

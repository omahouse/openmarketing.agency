"""Shared by the grid puzzles: read what to look for from the instruction, and classify tiles one by one."""

from __future__ import annotations

import re

from .. import imaging
from ..browser import Box
from ..engine import Context

_TARGET = re.compile(r"(?:images?|squares?|pictures?|photos?)\s+(?:with|containing|of|that (?:show|contain|have))\s+(?:an?\s+|the\s+)?"
                     r"(.+?)(?:\s*(?:\.|click|if there are none|once there are none|$))", re.I)
_CLICK = re.compile(r"(?:click|select|tap)\s+(?:on\s+)?(?:each|every|all|the)?\s*(?:image|picture)?s?\s*"
                    r"(?:containing|with|of|showing)\s+(?:an?\s+|the\s+)?(.+?)(?:\.|$)", re.I)


def target_of(instruction: str) -> str:
    text = re.sub(r"\s+", " ", instruction or "").strip()
    for pattern in (_TARGET, _CLICK):
        match = pattern.search(text)
        if match:
            return match.group(1).strip(" .,:;")
    return text[:120]


def tile_boxes(items: list[dict]) -> list[Box]:
    boxes = []
    for item in items:
        box = Box.of(item.get("box"))
        if box is not None and item.get("visible", True):
            boxes.append(box)
    return boxes


def classify_tiles(ctx: Context, target: str, tiles: list[Box], name: str) -> list[int]:
    """0-based indexes of the tiles that show the target, asked as one multi-image question."""
    if ctx.vision is None or not tiles:
        return []
    screen, scale = ctx.screen()
    crops = [imaging.crop(screen, tile, scale) for tile in tiles]
    origin = Box(min(t.x for t in tiles), min(t.y for t in tiles),
                 max(t.x + t.width for t in tiles) - min(t.x for t in tiles),
                 max(t.y + t.height for t in tiles) - min(t.y for t in tiles))
    ctx.save(name, imaging.numbered(imaging.crop(screen, origin, scale), tiles, origin, scale))
    numbers = ctx.vision.matching_tiles(target, [imaging.to_jpeg(crop) for crop in crops])
    return [n - 1 for n in numbers]


def classify_cells(ctx: Context, target: str, tiles: list[Box], name: str) -> list[int]:
    """For one picture split into cells (reCAPTCHA 4x4): ask about the whole picture with numbered cells."""
    if ctx.vision is None or not tiles:
        return []
    screen, scale = ctx.screen()
    origin = Box(min(t.x for t in tiles), min(t.y for t in tiles),
                 max(t.x + t.width for t in tiles) - min(t.x for t in tiles),
                 max(t.y + t.height for t in tiles) - min(t.y for t in tiles))
    picture = imaging.numbered(imaging.crop(screen, origin, scale), tiles, origin, scale)
    ctx.save(name, picture)
    return [n - 1 for n in ctx.vision.matching_cells(target, imaging.to_jpeg(picture), len(tiles))]

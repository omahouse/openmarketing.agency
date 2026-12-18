"""Offline readers: distorted-text OCR and slider-gap matching (ddddocr), plus human-like pointer paths."""

from __future__ import annotations

import io
import math
import random
from functools import lru_cache

import numpy as np
from PIL import Image


@lru_cache(maxsize=1)
def _ocr():
    import ddddocr

    return ddddocr.DdddOcr(show_ad=False)


def read_text(image: bytes) -> str:
    """The characters of a text CAPTCHA image, or "" when nothing readable came out."""
    text = _ocr().classification(image)
    return "".join(ch for ch in str(text) if ch.isalnum())


def gap_from_piece(piece: bytes, background: bytes) -> int | None:
    """Left edge (in background-image pixels) where the piece's opaque part fits.

    The piece is trimmed to its opaque part (ddddocr's matcher drops transparency, which shifts its answer by the
    margin), then matched against the background on edges (the hole's outline) and on grey levels (its content); the
    more confident of the two wins."""
    import cv2

    shape = Image.open(io.BytesIO(piece)).convert("RGBA")
    bbox = shape.getchannel("A").getbbox()
    if not bbox:
        return None
    shape = shape.crop(bbox)
    template = np.asarray(shape.convert("L"), dtype=np.uint8)
    scene = np.asarray(Image.open(io.BytesIO(background)).convert("L"), dtype=np.uint8)
    if template.shape[0] > scene.shape[0] or template.shape[1] > scene.shape[1]:
        return None
    mask = (np.asarray(shape.getchannel("A")) > 0).astype(np.uint8) * 255
    best: tuple[float, int] | None = None
    for left, right in ((cv2.Canny(scene, 80, 200), cv2.Canny(template, 80, 200)), (scene, template)):
        result = cv2.matchTemplate(left, right, cv2.TM_CCOEFF_NORMED,
                                   mask=None if right is not template else mask)
        result = np.nan_to_num(result, nan=-1.0, posinf=-1.0, neginf=-1.0)
        _low, score, _low_at, (x, _y) = cv2.minMaxLoc(result)
        if best is None or score > best[0]:
            best = (float(score), int(x))
    return best[1] if best and best[0] > 0.15 else None


def gap_from_shadow(background: bytes, start: int = 0) -> int | None:
    """Without a piece image: the hole is a band of columns that differ from the picture around them (its shadow
    or light overlay). Returns the band's left edge, right of `start` (pixels)."""
    image = Image.open(io.BytesIO(background)).convert("L")
    pixels = np.asarray(image, dtype=np.float32)
    width = pixels.shape[1]
    if width < 40:
        return None
    columns = pixels.mean(axis=0)
    kernel = np.ones(25) / 25
    local = np.convolve(np.pad(columns, 12, mode="edge"), kernel, mode="valid")
    deviation = np.abs(columns - np.median(columns))
    begin = max(start + 5, int(width * 0.12))
    threshold = max(8.0, float(np.percentile(deviation[begin:], 75)) * 1.5) if begin < width else 8.0
    run = 0
    for x in range(begin, width):
        if deviation[x] > threshold:
            run += 1
            if run >= 12:
                return x - run + 1
        else:
            run = 0
    # No clear band: the sharpest brightness step right of start.
    steps = np.abs(np.diff(local))
    return int(begin + np.argmax(steps[begin:])) if begin < steps.size else None


def drag_path(start: tuple[float, float], distance: float, *, seed: int | None = None) -> list[dict]:
    """Mouse steps for dragging a slider `distance` px to the right like a hand: quick start, slow finish, a small
    overshoot corrected back, slight vertical wobble and uneven timing."""
    rng = random.Random(seed)
    x0, y0 = start
    steps: list[dict] = [{"type": "move", "x": x0, "y": y0, "steps": 6}, {"type": "wait", "ms": rng.randint(120, 260)},
                         {"type": "down"}, {"type": "wait", "ms": rng.randint(80, 160)}]
    overshoot = rng.uniform(3, 7) if distance > 40 else 0
    total = distance + overshoot
    count = max(12, int(abs(total) / 6))
    for i in range(1, count + 1):
        t = i / count
        eased = 1 - (1 - t) ** 3                       # ease-out cubic
        x = x0 + total * eased
        y = y0 + math.sin(t * math.pi) * rng.uniform(-2.5, 2.5)
        steps.append({"type": "move", "x": round(x, 1), "y": round(y, 1), "steps": 1})
        steps.append({"type": "wait", "ms": rng.randint(8, 22) if t < 0.7 else rng.randint(18, 45)})
    if overshoot:
        steps.append({"type": "wait", "ms": rng.randint(90, 180)})
        steps.append({"type": "move", "x": round(x0 + distance, 1), "y": round(y0 + rng.uniform(-1, 1), 1), "steps": 4})
    steps += [{"type": "wait", "ms": rng.randint(120, 260)}, {"type": "up"}]
    return steps

"""Captions that are already in the recording's picture, during one clip. Used by render.py.

burned(source, ranges, size) -> [y0, y1] in source pixels, or None.

A line of letters is a row of many thin strokes, brighter (or darker) than what is around them. A caption stands still for a moment, then
all of it changes at once, and the next one stands on the same lines. A hand moves all the time, a shelf or a logo never changes, a
table edge is one stroke, and a title that comes once is there for one moment only.
"""
import subprocess

import cv2
import numpy as np

FPS, WIDE, THIN = 4, 960, 7
STROKES = 8                                      # so many letters stand beside each other in the shortest usual caption


def strokes(on):
    """The number of separate strokes in each row."""
    return (on[:, 1:] & ~on[:, :-1]).sum(1)


def band_of(M, h, top):
    """The rows of a caption band in these stroke pictures (time, row, column), or None."""
    M = M & ~(M.mean(0) > 0.75)                                     # there nearly all the time: a logo, a sign on the wall
    n = len(M); lit = np.zeros((n, M.shape[1]), bool); seen = [None] * n
    for i in range(n - 1):
        both = M[i] & M[i + 1]; c = strokes(both); ever = (M[i] | M[i + 1]).sum(1)
        lit[i] = (c >= STROKES) & (both.sum(1) >= 0.7 * ever); seen[i] = both      # these strokes stand still
    share = lit.mean(0); rows = np.where(share >= 0.35)[0]
    if len(rows) < 0.01 * h:
        return None
    g = max(np.split(rows, np.where(np.diff(rows) > 0.04 * h)[0] + 1), key=lambda r: share[r].sum())
    if len(g) < 0.01 * h or g[-1] - g[0] > 0.2 * h:
        return None
    changes, last, middle = 0, None, []
    for i in range(n - 1):
        if lit[i, g].mean() < 0.4:
            continue
        now = seen[i][g[0]:g[-1] + 1]; x = np.where(now.any(0))[0]; middle.append((x[0] + x[-1]) / 2 / now.shape[1])
        if last is None or (now & last).sum() < 0.5 * min(now.sum(), last.sum()):
            changes += 1; last = now
    if changes < max(4, n / FPS / 6) or abs(np.median(middle) - 0.5) > 0.06:      # other words at least every six seconds, in the middle
        return None
    pad = 0.4 * (g[-1] - g[0]) + 0.012 * h                          # the letters reach past these rows, and many captions stand on a box
    return max(0.0, (g[0] + top - pad) / h), min(1.0, (g[-1] + top + pad) / h)


def burned(source, ranges, size, part=0.55):
    """ranges: [[from, to], ...] of the clip, in seconds. part: the lower part of the picture that is searched."""
    W0, H0 = size; w = min(WIDE, W0) // 2 * 2; h = round(H0 * w / W0 / 2) * 2; top = int(h * (1 - part)) // 2 * 2; g = []
    for a, b in ranges:
        if b - a >= 0.5:
            raw = subprocess.run(["ffmpeg", "-v", "fatal", "-ss", f"{a:.3f}", "-i", str(source), "-t", f"{b - a:.3f}", "-vf",
                                  f"fps={FPS},scale={w}:{h}:flags=area,crop={w}:{h - top}:0:{top}", "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
            g.append(np.frombuffer(raw, np.uint8).reshape(-1, h - top, w))
    g = np.concatenate(g) if g else np.zeros((0, 2, 2), np.uint8)
    if len(g) < 4 * FPS:
        return None
    thin = cv2.getStructuringElement(cv2.MORPH_RECT, (THIN, THIN))
    for half in (1, 2):                                             # small letters, then large ones
        f = g if half == 1 else np.stack([cv2.resize(x, (w // 2, (h - top) // 2), interpolation=cv2.INTER_AREA) for x in g])
        for op in (cv2.MORPH_TOPHAT, cv2.MORPH_BLACKHAT):
            r = band_of(np.stack([cv2.morphologyEx(x, op, thin) > 80 for x in f]), h // half, top // half)
            if r:
                return [int(r[0] * H0), int(r[1] * H0)]
    return None

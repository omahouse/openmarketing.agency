"""The picture work for a shared screen in a 9:16 clip: find the camera picture in its corner, take it out of the screen,
find the part of the recording worth showing, and plan the zooms. render.py uses it. No model runs here."""
import subprocess

import cv2
import numpy as np

GS = 2                                          # samples are half size
ZOOMS = (1.0, 1.3, 1.45, 1.6, 1.75, 1.95)       # 1.0 is the whole screen
MIN_VIEW = 760                                  # source pixels across: closer than this looks soft
CUT_MAX = 0.02                                  # a zoomed view may cut words on at most this share of its left and right edges
START_WHOLE = 2.0                               # seconds at the start with the whole screen, so the viewer knows where they are
MOVE, MOVE_AT_SHOT = 4.5, 2.5                   # what a change of view costs: a zoom must pay for itself over a few seconds
HOLD = 2.5                                      # the shortest time that a view stays, in seconds
EASE = 0.8                                      # seconds for a zoom in or out


def samples(source, ranges, size, fps=2):
    """[(source time, grey half-size picture)] over the kept ranges."""
    gw, gh = size[0] // GS, size[1] // GS; out = []
    for a, b in ranges:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-i", source, "-t", f"{b - a:.3f}", "-vf",
                              f"fps={fps},scale={gw}:{gh},format=gray", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
        out += [(min(a + i / fps, b), np.frombuffer(raw, np.uint8, gw * gh, i * gw * gh).reshape(gh, gw)) for i in range(len(raw) // (gw * gh))]
    return out


def spread(source, duration, size, n=36):
    """n full-size grey pictures spread over the whole recording."""
    out = []
    for t in np.linspace(0.04 * duration, 0.96 * duration, n):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", source, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                             capture_output=True).stdout
        if len(raw) == size[0] * size[1]:
            out.append(np.frombuffer(raw, np.uint8).reshape(size[1], size[0]))
    return out


def camera_window(pictures, face, size):
    """The whole camera picture around a face that sits in a corner of the screen: (x, y, w, h) in source pixels.

    The screen changes, the speaker moves, but the border of the camera picture stays in one place for the whole recording.
    So count for every pixel how often it lies on an edge, and take the rectangle around the face whose four sides do so most."""
    K = 4; W_, H_ = size[0] // K, size[1] // K; fx, fy, fw, fh = [v / K for v in face]
    down = [cv2.resize(g, (W_, H_), interpolation=cv2.INTER_AREA).astype(np.int16) for g in pictures]
    col = np.zeros((H_, W_), np.float32); row = np.zeros((H_, W_), np.float32)
    for g in down:
        col[:, 1:] += cv2.dilate((np.abs(np.diff(g, axis=1)) > 5).astype(np.uint8), np.ones((1, 3), np.uint8)); row[1:] += cv2.dilate((np.abs(np.diff(g, axis=0)) > 5).astype(np.uint8), np.ones((3, 1), np.uint8))
    col /= len(down); row /= len(down); col[:, :2] = col[:, -2:] = 0.7; row[:2] = row[-2:] = 0.7          # the edge of the recording is a border too
    C_ = np.vstack([np.zeros((1, W_), np.float32), np.cumsum(col, 0)]); R_ = np.hstack([np.zeros((H_, 1), np.float32), np.cumsum(row, 1)])

    def steps(lo, hi, top):
        lo, hi = int(max(0, lo)), int(min(top, hi)); return np.arange(lo, max(hi, lo + 1) + 1, max(1, (hi - lo) // 44)).clip(0, top)
    x0 = steps(fx - 2.6 * fw, fx - 0.1 * fw, W_ - 1); x1 = steps(fx + 1.1 * fw, fx + 3.6 * fw, W_ - 1)
    y0 = steps(fy - 1.6 * fh, fy - 0.12 * fh, H_ - 1); y1 = steps(fy + 1.1 * fh, fy + 2.6 * fh, H_ - 1)
    m = 0.12                                    # corners may be round: leave them out of each side
    Y0, Y1 = np.meshgrid(y0, y1, indexing="ij"); ya, yb = (Y0 + m * (Y1 - Y0)).astype(int), (Y1 - m * (Y1 - Y0)).astype(int)
    X0, X1 = np.meshgrid(x0, x1, indexing="ij"); xa, xb = (X0 + m * (X1 - X0)).astype(int), (X1 - m * (X1 - X0)).astype(int)
    left = (C_[yb][:, :, x0] - C_[ya][:, :, x0]) / np.maximum(1, yb - ya)[..., None]; right = (C_[yb][:, :, x1] - C_[ya][:, :, x1]) / np.maximum(1, yb - ya)[..., None]
    top = np.stack([(R_[y][xb] - R_[y][xa]) / np.maximum(1, xb - xa) for y in y0]); bot = np.stack([(R_[y][xb] - R_[y][xa]) / np.maximum(1, xb - xa) for y in y1])
    four = [left[:, :, :, None], right[:, :, None, :], top[:, None], bot[None, :]]                          # each is (y0, y1, x0, x1)
    size_ = (Y1 - Y0)[:, :, None, None] * (X1 - X0)[None, None].astype(np.float32) / max(1.0, fw * fh)      # shoulders and shelves also have still edges: they lie inside, so the larger wins a tie
    score = sum(four) / 4 + np.minimum(np.minimum(four[0], four[1]), np.minimum(four[2], four[3])) + 0.12 * np.log2(size_.clip(1, 14))
    i, j, k, n = np.unravel_index(int(np.argmax(score)), score.shape); weakest = min(float(np.broadcast_to(f, score.shape)[i, j, k, n]) for f in four)
    if weakest < 0.3:                           # no border to see: a camera picture is about three faces wide
        fx, fy, fw, fh = face; x, w = max(0, fx - fw), 3 * fw; y, h = max(0, fy - 0.6 * fh), 2.2 * fh
        return int(x), int(y), int(min(w, size[0] - x)), int(min(h, size[1] - y)), round(weakest, 2)
    x, y, r, b = int(x0[k]) * K, int(y0[i]) * K, int(x1[n]) * K, int(y1[j]) * K
    return x, y, min(r, size[0]) - x, min(b, size[1]) - y, round(weakest, 2)


def plain_around(S, box, size, pad=44):
    """True when the screen around the camera picture is one calm colour, so painting the picture over leaves no mark."""
    x, y, w, h = [v // GS for v in box]; p = pad // GS; H_, W_ = size[1] // GS, size[0] // GS; good = 0
    for _, g in S:
        x0, y0, x1, y1 = max(0, x - p), max(0, y - p), min(W_ - 1, x + w + p), min(H_ - 1, y + h + p)
        line = np.concatenate(([g[y0:y1, x0]] if x - p > 2 else []) + ([g[y0:y1, x1]] if x + w + p < W_ - 2 else [])
                              + ([g[y0, x0:x1]] if y - p > 2 else []) + ([g[y1, x0:x1]] if y + h + p < H_ - 2 else []) or [np.zeros(1)])
        good += np.percentile(line, 96) - np.percentile(line, 4) < 16
    return good >= 0.95 * len(S)


class WithoutCamera:
    """Paints over the camera picture in the screen with the colours around it, so the speaker is not seen twice."""

    def __init__(self, box, size, pad=44):
        x, y, w, h = box; self.x0, self.y0 = max(0, x - pad), max(0, y - pad); self.x1, self.y1 = min(size[0], x + w + pad), min(size[1], y + h + pad)
        self.size = size; w, h = self.x1 - self.x0, self.y1 - self.y0
        d = {"l": np.arange(w)[None, :].repeat(h, 0) + 1.0, "r": np.arange(w)[::-1][None, :].repeat(h, 0) + 1.0,
             "t": np.arange(h)[:, None].repeat(w, 1) + 1.0, "b": np.arange(h)[::-1][:, None].repeat(w, 1) + 1.0}
        free = {"l": self.x0 > 2, "r": self.x1 < size[0] - 2, "t": self.y0 > 2, "b": self.y1 < size[1] - 2}
        self.w = {k: (1 / v ** 1.5).astype(np.float32)[..., None] for k, v in d.items() if free[k]}
        self.sum = sum(self.w.values())

    def __call__(self, frame):
        f = frame.copy(); x0, y0, x1, y1 = self.x0, self.y0, self.x1, self.y1; k = 41
        line = {"l": lambda: cv2.blur(f[y0:y1, x0 - 2:x0 - 1], (1, k)), "r": lambda: cv2.blur(f[y0:y1, x1 + 1:x1 + 2], (1, k)),
                "t": lambda: cv2.blur(f[y0 - 2:y0 - 1, x0:x1], (k, 1)), "b": lambda: cv2.blur(f[y1 + 1:y1 + 2, x0:x1], (k, 1))}
        f[y0:y1, x0:x1] = (sum(w * line[k_]().astype(np.float32) for k_, w in self.w.items()) / self.sum).clip(0, 255).astype(np.uint8)
        return f


def edge_maps(grey):
    g = grey.astype(np.int16); gx = np.zeros_like(g); gx[:, 1:] = np.abs(np.diff(g, axis=1)); gy = np.zeros_like(g); gy[1:] = np.abs(np.diff(g, axis=0))
    near_x = cv2.dilate((gx > 28).astype(np.uint8), np.ones((1, 7), np.uint8)); near_y = cv2.dilate((gy > 28).astype(np.uint8), np.ones((7, 1), np.uint8))
    ink = cv2.integral(((gx > 28) | (gy > 28)).astype(np.uint8)).astype(np.float64)
    return (np.vstack([np.zeros((1, g.shape[1])), np.cumsum(near_x, 0)]), np.hstack([np.zeros((g.shape[0], 1)), np.cumsum(near_y, 1)]), ink)


def cuts(M, V, area):
    """For every view: the share of its left and right edges, and of its top and bottom edges, that run through words or lines."""
    cx, cy, ink = M; X, Y, CW, CH = V.T; ax, ay, aw, ah = area; h, w = ink.shape[0] - 1, ink.shape[1] - 1
    xa, xb = X // GS, np.minimum((X + CW) // GS, w - 1); ya, yb = Y // GS, np.minimum((Y + CH) // GS, h - 1)
    hh, ww = (yb - ya).clip(1), (xb - xa).clip(1)
    left = np.where(X > ax, (cx[yb, xa] - cx[ya, xa]) / hh, 0); right = np.where(X + CW < ax + aw, (cx[yb, xb] - cx[ya, xb]) / hh, 0)
    top = np.where(Y > ay, (cy[ya, xb] - cy[ya, xa]) / ww, 0); bot = np.where(Y + CH < ay + ah, (cy[yb, xb] - cy[yb, xa]) / ww, 0)
    kept = (ink[yb, xb] - ink[ya, xb] - ink[yb, xa] + ink[ya, xa]) / max(1.0, ink[-1, -1])
    return np.maximum(left, right), np.maximum(top, bot), kept


def ink_share(ink, area):
    """The share of all words and lines in the picture that lies inside the area."""
    x, y, w, h = [v // GS for v in area]; h, w = min(h, ink.shape[0] - 1 - y), min(w, ink.shape[1] - 1 - x)
    return (ink[y + h, x + w] - ink[y, x + w] - ink[y + h, x] + ink[y, x]) / max(1.0, ink[-1, -1])


def area_of(S, stage, band, size):
    """The part of the recording to show: without burned-in captions, and without empty borders when no word is lost."""
    W_, H_ = size; base = (0, 0, W_, int(band[0]) - 6 if band and band[0] > 0.7 * H_ else H_)
    if stage:
        x, y, w, h = stage; h = min(y + h, base[3]) - y
        if w >= 0.5 * W_ and h >= 0.5 * base[3]:
            m = 14; out = (max(0, x - m), max(0, y - m)); test = (*out, min(W_, x + w + m) - out[0], min(base[3], y + h + m) - out[1])      # just outside: the frame line itself is no loss
            lost = [cuts(edge_maps(g), np.array([test], np.int64), base) for _, g in S[:: max(1, len(S) // 12)]]
            if np.mean([max(a_[0], b_[0]) for a_, b_, _ in lost]) <= 0.04 and np.mean([k_[0] for _, _, k_ in lost]) >= 0.6:
                base = (x, y, w, h)
    x, y, w, h = base
    if w / h > 2.0:                              # too flat: give height back
        h = min(H_ if not band else int(band[0]) - 6, int(w / 2.0)); y = max(0, min(y, (H_ if not band else int(band[0]) - 6) - h))
    if w / h < 1.25:
        nw = min(W_, int(h * 1.25)); x = max(0, min(x - (nw - w) // 2, W_ - nw)); w = nw
    return tuple(int(v) // 2 * 2 for v in (x, y, w, h))


def views(area):
    ax, ay, aw, ah = area; out = [(ax, ay, aw, ah)]
    for z in ZOOMS[1:]:
        cw = int(aw / z); ch = int(cw * ah / aw)
        if cw < MIN_VIEW:
            continue
        for x in sorted({*range(ax, ax + aw - cw + 1, 32), ax + aw - cw}):
            for y in sorted({*range(ay, ay + ah - ch + 1, 32), ay + ah - ch}):
                out.append((x, y, cw, ch))
    return np.array(out, np.int64)


def attention(times, activity, moved, area):
    """[(box, weight)] per sample: what changes now counts most, then the last thing that changed; a change of nearly the
    whole screen clears it, because then the whole screen is the thing to see."""
    ax, ay, aw, ah = area; out, last, since = [], None, 0.0
    for t in times:
        bs = [b for (tt, b), m in zip(activity, moved) if b and m >= 0.0012 and t - 0.5 <= tt <= t + 1.5]
        if bs:
            x0 = max(ax, min(b[0] for b in bs)); y0 = max(ay, min(b[1] for b in bs))
            x1 = min(ax + aw, max(b[0] + b[2] for b in bs)); y1 = min(ay + ah, max(b[1] + b[3] for b in bs))
            if x1 - x0 < 8 or y1 - y0 < 8:
                out.append((last, 1.5 if last else 0.0)); continue
            if x1 - x0 > 0.72 * aw or y1 - y0 > 0.85 * ah:
                last = None; out.append((None, 0.0)); continue
            last = (x0, y0, x1 - x0, y1 - y0); since = t; out.append((last, 4.0)); continue
        if last and t - since > 6:
            last = None
        out.append((last, 2.0 if last else 0.0))
    return out


def plan(S, area, activity, moved, shots, out_time, camera=None, stage=None, keep=0.45):
    """The held views in order: [(output time, view, snap)]. The cheapest plan over the whole clip, whole screen first.
    camera: the small camera picture when it is still in the screen and the speaker is shown apart: a zoom never shows a part
    of it, the clip starts on the largest view without it, and later the whole screen gives way to such a view when that costs little.
    keep: the share of all words that a zoom must hold while nothing happens on the screen (high for slides: the speaker talks about the whole slide)."""
    V = views(area); ax, ay, aw, ah = area; zoomed = V[:, 2] < aw; costs = []
    looks = attention([t for t, _ in S], activity, moved or [1.0] * len(activity), area)
    for i, ((t, grey), (box, weight)) in enumerate(zip(S, looks)):
        maps = edge_maps(grey); side, flat, kept = cuts(maps, V, area)
        cost = 2.5 * V[:, 2] / aw - 0.7 * kept + 4.0 * side + 3.0 * flat + np.where(zoomed & (side > CUT_MAX), 6.0, 0.0)
        if box:
            bx, by, bw, bh = box; X, Y, CW, CH = V.T
            ov = (np.minimum(X + CW, bx + bw) - np.maximum(X, bx)).clip(0) * (np.minimum(Y + CH, by + bh) - np.maximum(Y, by)).clip(0)
            cost = cost + weight * (1 - ov / max(1, bw * bh)) + 0.8 * weight * (CW / aw - 0.5)      # something happens here: closer is better
        else:                                   # nothing happens: come closer only when hardly anything is left out (a still slide stays whole)
            cost = cost + np.where(zoomed & (kept < keep * ink_share(maps[2], area)), 6.0, 0.0)
        if stage:                               # the bars and the decoration around a shared screen are not worth a look
            sx, sy, sw, sh = stage; X, Y, CW, CH = V.T
            ov = (np.minimum(X + CW, sx + sw + 24) - np.maximum(X, sx - 24)).clip(0) * (np.minimum(Y + CH, sy + sh + 24) - np.maximum(Y, sy - 24)).clip(0)
            cost = cost + np.where(zoomed, 6.0 * (0.8 - ov / (CW * CH)).clip(0), 0.0)
        hit = np.zeros(len(V), bool)
        if camera:                              # the speaker would be seen twice
            cx, cy, cw, ch = camera; X, Y, CW, CH = V.T
            hit = (np.minimum(X + CW, cx + cw + 12) > np.maximum(X, cx - 12)) & (np.minimum(Y + CH, cy + ch + 12) > np.maximum(Y, cy - 12))
            cost = cost + np.where(zoomed & hit, 9.0, np.where(hit, 1.5, 0.0))
        if out_time(t) < START_WHOLE:           # the start shows where we are: the whole screen, or the most of it without the camera
            cost = cost + (np.where(hit, 50.0, 4.0 * (aw / V[:, 2] - 1)) if hit.any() and not hit.all() else np.where(zoomed, 50.0, 0.0))
        costs.append(cost)
    shot_at = [None] + [next((x for x in shots if S[i - 1][0] < x <= S[i][0]), None) for i in range(1, len(S))]
    best, back = costs[0].copy(), []
    for i in range(1, len(S)):
        j = int(np.argmin(best)); via = best[j] + (MOVE if shot_at[i] is None else MOVE_AT_SHOT); stay = best <= via
        back.append(np.where(stay, np.arange(len(V)), j)); best = np.where(stay, best, via) + costs[i]
    path = [int(np.argmin(best))]
    for bk in reversed(back):
        path.append(int(bk[path[-1]]))
    path.reverse()
    while True:                                 # a view shorter than HOLD looks nervous: the view before or after it takes its place
        edges = [0] + [i for i in range(1, len(path)) if path[i] != path[i - 1]] + [len(path)]
        runs = [(a, b) for a, b in zip(edges, edges[1:]) if b - a < HOLD * 2 and a > 0]
        if not runs:
            break
        a, b = min(runs, key=lambda r: r[1] - r[0]); near = [path[a - 1]] + ([path[b]] if b < len(path) else [])
        path[a:b] = [min(near, key=lambda v: sum(c[v] for c in costs[a:b]))] * (b - a)
    keys = []
    for i, j in enumerate(path):
        if not keys or j != keys[-1][0]:
            keys.append((j, i))
    return [(0.0 if n == 0 else out_time(shot_at[i] if shot_at[i] is not None else S[i][0]), tuple(float(v) for v in V[j]), n == 0 or shot_at[i] is not None)
            for n, (j, i) in enumerate(keys)]


def held(keys, hold=HOLD * 0.8):
    """Keys at least hold seconds apart in the clip (a wait that plays fast puts source seconds close together)."""
    out = [keys[0]]
    for t, view, snap in keys[1:]:
        if snap or t - out[-1][0] >= hold:
            out.append((t, view, snap))
        else:
            out[-1] = (out[-1][0], view, out[-1][2])
    return [k for i, k in enumerate(out) if i == 0 or k[1] != out[i - 1][1]]


def zoom_path(keys, n, fps):
    """One view per output frame: a view holds still, and a change eases in and out. At a hard cut of the recording it jumps."""
    path, at, src = [], 0, keys[0][1]
    for k in range(n):
        t = k / fps
        while at + 1 < len(keys) and keys[at + 1][0] <= t:
            at += 1; src = path[-1] if path else keys[at][1]
        t0, dst, snap = keys[at]; u = 1.0 if snap else min(1.0, (t - t0) / EASE); u = u * u * (3 - 2 * u)
        path.append(tuple(a + (b - a) * u for a, b in zip(src, dst)))
    return path

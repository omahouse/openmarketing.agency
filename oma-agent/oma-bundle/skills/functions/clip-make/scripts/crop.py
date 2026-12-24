"""The window on people: which part of a wide picture fills the phone screen. Used by render.py and other video kits.

path, about = follow_face(source, faces, shots, src_times, size, first, last, closer=[2.4, 9.1])      # one box (x, y, w, h) per frame
picture = window(frame, path[k], 1080, 1920)
faces: [(second, (x, y, w, h) or None), ...] in source pixels, from analyze.py.
"""
import subprocess
from statistics import median

import cv2
import numpy as np

from letters import END

W, H, FPS = 1080, 1920, 30
CLOSER, HOLD = 1.13, 2.4                        # how much closer every second sentence comes, and the shortest time between changes
SUBJECT = 0.012                                 # a face this large (share of the picture) is the subject, not a small camera picture
SOFTEST = 5.4                                   # people are enlarged at most this many times: a 360p recording still fills the phone screen
SOFT = 2.9                                      # above this the picture is soft already, so the window does not come closer as well


def window(frame, box, w, h):
    """The box of the frame, resized to w x h, with a light sharpening that gives back what the enlargement takes."""
    x0, y0, cw, ch = box
    M = np.float32([[w / cw, 0, -x0 * w / cw], [0, h / ch, -y0 * h / ch]])
    pic = cv2.warpAffine(frame, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return cv2.addWeighted(pic, 1.35, cv2.GaussianBlur(pic, (0, 0), 2.2), -0.35, 0)


def shrink(frame, box, w, h):
    """The box of the screen, resized to w x h. Made smaller, it is softened first, so thin letters do not flicker."""
    x0, y0, cw, ch = box; r = cw / w
    if r > 1.05 and all(float(v).is_integer() for v in box):
        return cv2.resize(frame[int(y0):int(y0 + ch), int(x0):int(x0 + cw)], (w, h), interpolation=cv2.INTER_AREA)
    if r > 1.05:
        x1, y1 = int(max(0, x0 - 4)), int(max(0, y0 - 4)); frame = cv2.GaussianBlur(frame[y1:int(y0 + ch) + 5, x1:int(x0 + cw) + 5], (0, 0), 0.38 * r); x0, y0 = x0 - x1, y0 - y1
    M = np.float32([[w / cw, 0, -x0 * w / cw], [0, h / ch, -y0 * h / ch]])
    return cv2.warpAffine(frame, M, (w, h), flags=cv2.INTER_CUBIC if r < 1 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def nearer(box, on=True, f=1.3):
    """The same window 1.3 times nearer, the eyes kept high: a "close" beat."""
    if not on:
        return box
    x, y, w, h = box; w2, h2 = w / f, h / f
    return x + (w - w2) / 2, y + (h - h2) * 0.3, w2, h2


def half_box(box, size):
    """The speaker for the lower half of the phone screen: the same window, wide, with room over the head for the caption."""
    x, y, w, h = box; w2 = min(size[0], h * 0.76 * W / (H // 2)); h2 = w2 * (H // 2) / W
    return min(max(0, x + w / 2 - w2 / 2), size[0] - w2), min(max(0, y - 0.02 * h), size[1] - h2), w2, h2


def picture(source, faces, lo, hi, size):
    """The speaker's own picture in this shot: cut off at straight lines that run along the whole window (a frame, a bar), from corner to
    corner. A lamp, a shelf or the edge of a table is a straight line too, but it ends before the corner."""
    SRC_W, SRC_H = size
    here = [b for t, b in faces if b and lo <= t <= hi and b[2] * b[3] >= SUBJECT * SRC_W * SRC_H]
    if not here:
        return 0, 0, SRC_W, SRC_H
    fx, fy, fw, fh = np.median(np.array(here), axis=0)
    ts = np.linspace(lo + 0.15 * (hi - lo), hi - 0.15 * (hi - lo), 5); acc = []
    for tt in ts:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{tt:.3f}", "-i", source, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                             capture_output=True).stdout
        if len(raw) >= SRC_W * SRC_H and len(raw) % SRC_W == 0:         # size can end above the recording's own captions
            acc.append(np.frombuffer(raw, np.uint8).reshape(-1, SRC_W)[:SRC_H].astype(np.float32))
    if not acc:
        return 0, 0, SRC_W, SRC_H
    g = np.mean(acc, axis=0); step = 3
    xa, xb = int(max(0, fx - 0.5 * fw)), int(min(SRC_W, fx + 1.5 * fw)); ya, yb = int(max(0, fy - 0.4 * fh)), int(min(SRC_H, fy + 1.6 * fh))      # longer than the face: large letters beside it are no frame
    rows_ = (np.abs(g[step:, xa:xb] - g[:-step, xa:xb]) > 7).mean(axis=1); cols_ = (np.abs(g[ya:yb, step:] - g[ya:yb, :-step]) > 7).mean(axis=0)
    top = [i for i in np.where(rows_ > 0.9)[0] if i < fy - 0.05 * fh]; bot = [i for i in np.where(rows_ > 0.9)[0] if i > fy + fh * 1.05]
    lef = [i for i in np.where(cols_ > 0.9)[0] if i < fx - 0.05 * fw]; rig = [i for i in np.where(cols_ > 0.9)[0] if i > fx + fw * 1.05]
    X0, X1, Y0, Y1 = max(lef) if lef else 0, min(rig) if rig else SRC_W, max(top) if top else 0, min(bot) if bot else SRC_H
    whole_row = lambda i: (np.abs(g[step:, X0:X1] - g[:-step, X0:X1])[max(0, i - 2):i + 3] > 7).any(axis=0).mean() >= 0.9
    whole_col = lambda i: (np.abs(g[Y0:Y1, step:] - g[Y0:Y1, :-step])[:, max(0, i - 2):i + 3] > 7).any(axis=1).mean() >= 0.9
    y0 = int(Y0) + step + 3 if top and whole_row(Y0) else 0; y1 = int(Y1) - 3 if bot and whole_row(Y1) else SRC_H
    x0 = int(X0) + step + 3 if lef and whole_col(X0) else 0; x1 = int(X1) - 3 if rig and whole_col(X1) else SRC_W
    return x0, y0, x1, y1


def lean(path, src_times, faces, shots, near, size):
    """Per frame: how far the window must move sideways, so that the speaker's face stays whole inside it. 0 nearly always: only for a
    speaker who leans over or gets up. near: per frame, how many times nearer the window comes later (a "close" beat)."""
    out = np.zeros(len(path)); seen = [(t, b) for t, b in faces if b and b[2] * b[3] >= SUBJECT * size[0] * size[1]]
    if not seen:
        return out
    ts = np.array([t for t, _ in seen]); marks = [0.0] + list(shots) + [1e9]; k = 0
    shot = np.searchsorted(marks, np.array(src_times) + 1e-6, side="right") - 1; order_ = np.diff(np.array(src_times), prepend=src_times[0]) < -0.5
    while k < len(path):
        j = k + 1
        while j < len(path) and shot[j] == shot[k] and not order_[j]:
            j += 1
        lo, hi = marks[shot[k]], marks[shot[k] + 1]; here = [i for i in range(len(seen)) if lo <= ts[i] <= hi and src_times[k] - 1 <= ts[i] <= src_times[j - 1] + 1]
        if len(here) >= 3:                       # one sample alone never moves the window: at a camera cut it can show the next shot
            calm = lambda c: [median(seen[i][1][c] for i in here[min(max(0, n - 1), len(here) - 3):][:3]) for n in range(len(here))]
            t_ = np.array(src_times[k:j]); f = [np.interp(t_, ts[here], calm(c)) for c in (0, 2)]
            v = np.array([path[i][2] / near[i] for i in range(k, j)]); c = np.array([path[i][0] + path[i][2] / 2 for i in range(k, j)])
            left, right = f[0] - 0.12 * f[1], f[0] + 1.12 * f[1]; need = np.where(right - left >= v, (left + right) / 2 - c, np.maximum(0, right - c - v / 2) + np.minimum(0, left - c + v / 2))
            if (np.abs(need) > 0.05 * v).sum() >= 9:          # for a third of a second or longer
                n = j - k; wide = [need[max(0, i - 14):i + 15] for i in range(n)]; reach = np.array([w.max() if w.max() > -w.min() else w.min() for w in wide])
                g_ = np.exp(-0.5 * (np.arange(-24, 25) / 8) ** 2); out[k:j] = np.convolve(np.pad(reach, 24, mode="edge"), g_ / g_.sum(), mode="valid")
        k = j
    return out


def content(pictures):
    """The part (x, y, w, h) of a drawing that is not empty ground, from some grey pictures of it; None when the picture has no plain ground."""
    g = np.stack(pictures).astype(np.int16); H0, W0 = g.shape[1:]; m = max(2, W0 // 60)
    rim = np.concatenate([g[:, :, :m].ravel(), g[:, :, -m:].ravel()]); ground = int(np.median(rim))
    if (np.abs(rim - ground) > 10).mean() > 0.02:
        return None
    on = (np.abs(g - ground) > 24).any(0); xs, ys = np.where(on.sum(0) > 1)[0], np.where(on.sum(1) > 1)[0]
    return (int(xs[0]), int(ys[0]), int(xs[-1] - xs[0] + 1), int(ys[-1] - ys[0] + 1)) if len(xs) and len(ys) else None


def closer_at(words, duration):
    """Output times where the window changes size: the start of a sentence, HOLD seconds or more after the last change."""
    out, last = [], 0.0
    for a, b in zip(words, words[1:]):
        if END.search(a["w"]) and b["os"] - last >= HOLD and duration - b["os"] >= 1.2:
            out.append(b["os"] - 0.04); last = b["os"]
    return out


def far_height(face_h, size):
    """How much of the picture's height is shown when a person is seen from further away: the head and the body, never softer than SOFT."""
    return min(size[1], size[0] * H / W, max(face_h / 0.125, H / SOFT))


def glide(here, lo, hi, calm):
    """The path of a speaker who walks fast: the places of the face, smoothed over calm seconds. The end is known, so the window never lags."""
    ts, xs = zip(*here); grid = np.arange(lo, hi + 0.1, 0.1); at = np.interp(grid, ts, xs)
    return lambda t: float(np.average(at, weights=np.exp(-0.5 * ((grid - min(max(t, lo), hi)) / calm) ** 2)))


def follow_face(source, faces, shots, src_times, size, first, last, closer=(), far=()):
    """One window per frame on the one speaker, and what the captions and the hook need to know about it: the height of the brow and
    the chin on the phone screen in every shot (and the second the shot starts from), the number of camera cuts, and how many times the picture is enlarged.
    Inside a shot the window stands still on the middle of the face's places. It follows only a speaker who walks.
    far: the shots (from, to) where the one person is seen from further away: the head and the body are shown."""
    SRC_W, SRC_H = size; BIG = SUBJECT * SRC_W * SRC_H; path, brow, chin, begin, cuts = [], [], [], [], 0
    VA = W / H; edges = [0.0] + [x for x in shots] + [1e9]; cur = last_shot = None
    seen = [(t, b) for t, b in faces if b and (b[2] * b[3] >= BIG or any(a <= t <= z for a, z in far))]; cx_at = [(t, b[0] + b[2] / 2) for t, b in seen]
    for k, t in enumerate(src_times):
        n_shot = next(i for i in range(len(edges) - 1) if edges[i] <= t < edges[i + 1])
        new = n_shot != last_shot
        if new:
            lo, hi = max(edges[n_shot], first), min(edges[n_shot + 1], last)
            fb_ = [b for t_, b in seen if lo <= t_ <= hi]; away = bool(fb_) and any(a <= (lo + hi) / 2 <= z for a, z in far)
            px0, py0, px1, py1 = (0, 0, SRC_W, SRC_H) if away else picture(source, faces, lo, hi, size); ch = min(py1 - py0, (px1 - px0) / VA)
            if away:
                fy_, fh_ = np.median(np.array(fb_), axis=0)[[1, 3]]; ch = far_height(fh_, size); py0 = min(max(0, fy_ - 0.16 * ch), SRC_H - ch)
            cw = ch * VA; top_y = float(py0)
            xs = [x for tt, x in cx_at if lo + 0.1 <= tt <= hi - 0.1] or [x for tt, x in cx_at if lo - 0.6 <= tt <= hi + 0.6] or [cur or SRC_W / 2]
            here = [(tt, x) for tt, x in cx_at if lo <= tt <= hi]; wide_ = float(np.median([b[2] for b in fb_])) if fb_ else 0.0; tight = wide_ > 0.62 * cw
            mid_, walk = float(np.median(xs)), (np.percentile(xs, 92) - np.percentile(xs, 8)) > (max(0.12 * cw, cw - 1.15 * wide_) if tight else 0.3 * cw)
            fast = glide(here, lo, hi, 0.25 if tight else 0.4) if walk and len(here) > 2 and max(abs(np.interp(tt + 1, *zip(*here)) - x) for tt, x in here) > 0.35 * cw else None
            cuts += 1 if last_shot is not None else 0; last_shot = n_shot; cur = mid_ if not walk or not here else here[0][1]
            fy_, fh_ = np.median(np.array(fb_), axis=0)[[1, 3]] if fb_ else (py0 + 0.3 * ch, 0.3 * ch)
            mid_y = fy_ + fh_ / 2
            chin.append((mid_y + CLOSER * fh_ / 2 - top_y) * H / ch); brow.append((mid_y - CLOSER * 0.36 * fh_ - top_y) * H / ch); begin.append(lo)
        if fast:
            cur = fast(t)
        elif walk and not new:
            near = [x for tt, x in here if abs(tt - t) <= 0.8]
            if near and abs(np.mean(near) - cur) > 0.08 * cw:
                cur += max(-14.0, min(14.0, (np.mean(near) - cur) * 0.06))
        z = CLOSER if not tight and sum(1 for x in closer if x <= k / FPS) % 2 else 1.0
        w_, h_ = cw / z, ch / z
        path.append((min(max(cur, px0 + w_ / 2), px1 - w_ / 2) - w_ / 2, mid_y - (mid_y - top_y) / z, w_, h_))   # the eyes keep their height
    return path, {"brow": brow, "chin": chin, "from": begin, "cuts": cuts, "enlarged": H / min(p[3] for p in path) * 1.0}


def person(duo, i, w, h):
    """The window on person i of two for a tile of w x h. A small head comes closer, so both people look the same size."""
    (px, py, pw, ph), (fx, fy, fw, fh) = duo["panels"][i], duo["faces"][i]; asp = w / h; ch = min(ph, pw / asp)
    if fh < 0.42 * ch:
        ch = max(fh / 0.42, 0.6 * ch)
    cw = ch * asp
    return min(max(fx + fw / 2 - cw / 2, px), px + pw - cw), min(max(fy + fh * 0.5 - ch * 0.5, py), py + ph - ch), cw, ch


def shot_kinds(people, shots, first, last, size, alone=None):
    """The camera shots between first and last: [{"from", "to", "kind", "duo"}, ...]. people: [(second, [large faces]), ...] and
    alone: [(second, face), ...] from analyze.py. one: a person to fill the phone screen ("far": seen from further away). two: two people, shown one over the other. whole: a drawing, a wide view, or nobody."""
    W0, H0 = size; edges = [first] + [t for t in shots if first < t < last] + [last]; out = []
    for lo, hi in zip(edges, edges[1:]):
        here = [f for t, f in people if lo + 0.05 <= t <= hi - 0.05] or [f for t, f in people if lo - 0.5 <= t <= hi + 0.5]
        big = lambda f: [b for b in f if b[2] * b[3] >= SUBJECT * W0 * H0]
        pairs = [sorted(f[:2], key=lambda b: b[0]) for f in here if len(f) >= 2 and big(f) and f[1][2] * f[1][3] >= 0.35 * f[0][2] * f[0][3]]
        n = max(1, len(here)); shot = {"from": lo, "to": hi, "kind": "whole"}
        if len(pairs) >= 0.5 * n:
            a, b = ([median(p[i][j] for p in pairs) for j in range(4)] for i in (0, 1)); line = (a[0] + a[2] + b[0]) / 2
            if b[0] > a[0] + a[2]:                     # side by side: each has the part of the picture up to the middle between them
                shot.update(kind="two", duo={"faces": [a, b], "panels": [[0, 0, line, H0], [line, 0, W0 - line, H0]]})
        if shot["kind"] == "whole" and sum(1 for f in here if big(f)) >= 0.5 * n:
            shot["kind"] = "one"
        if shot["kind"] == "whole" and alone:
            far = [b for t, b in alone if lo + 0.05 <= t <= hi - 0.05]; near = sum(1 for f in here if len(big(f)) == 1)
            if far and len(far) + near >= 0.5 * n and median(b[3] for b in far) * H / far_height(median(b[3] for b in far), size) >= 110:
                shot.update(kind="one", far=True)
        out.append(shot)
    return out


def shot_of_frames(source, ranges, speed, src_times, kinds, fps=FPS):
    """The number of the camera shot of every output frame. The times of camera changes can be a frame off, and one frame of a new
    picture in the old window is a visible flash, so each change is moved to the frame where the picture really changes."""
    edges = [s["from"] for s in kinds[1:]]; shot = [sum(1 for e in edges if t >= e - 1e-6) for t in src_times]; k0 = 0
    for (a, b), sp in zip(ranges, speed):
        n = min(int(round((b - a) / sp * fps)), len(src_times) - k0)
        if any(shot[k] != shot[k - 1] for k in range(k0 + 1, k0 + n)):
            raw = subprocess.run(["ffmpeg", "-v", "fatal", "-ss", f"{a:.3f}", "-i", source, "-t", f"{b - a + 0.2:.3f}", "-vf", f"fps={fps / sp:.4f},scale=64:36",
                                  "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
            g = np.frombuffer(raw, np.uint8).reshape(-1, 36, 64).astype(np.int16); diff = np.abs(np.diff(g, axis=0)).mean(axis=(1, 2)) if len(g) > 1 else np.zeros(0)
            nominal = shot[k0:k0 + n]
            for i in [i for i in range(1, n) if nominal[i] != nominal[i - 1]]:
                near = range(max(1, i - 4), min(len(diff), i + 4) + 1); j = max(near, key=lambda x: diff[x - 1]) if near else i
                if diff[j - 1] > 6:
                    for x in range(min(i, j), max(i, j)):
                        shot[k0 + x] = nominal[i - 1] if j > i else nominal[i]
        k0 += n
    return shot


def both_box(shot, size):
    """The lower half of the phone screen for a shot that has no single speaker: two people together, or the middle of the picture."""
    w = min(size[0], size[1] * W / (H // 2)); mid = sum(f[0] + f[2] / 2 for f in shot["duo"]["faces"]) / 2 if shot.get("duo") else size[0] / 2
    return min(max(0, mid - w / 2), size[0] - w), 0, w, w * (H // 2) / W

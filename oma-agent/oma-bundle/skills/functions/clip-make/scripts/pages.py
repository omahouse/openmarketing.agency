"""A page, a picture or a film that the makers of a show lay over a corner of the picture while people talk about it.

An upright window on the speaker cuts such a page in two. analyze.py finds it and writes `pages` into the layout file:
[{"from", "to", "box": [x, y, w, h]}]. render.py then shows the whole page above and the speaker below.

usage: python -I pages.py <recording> <layout.json>        # adds `pages` to a layout file that was made before
"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

PW = 480                                           # pages are looked for in a small grey picture of this width


def steps(g, d=2):
    """How much the brightness changes from left to right and from top to bottom, at every pixel."""
    g = g.astype(np.int16); H, W = g.shape
    dx = np.zeros((H, W), np.uint8); dy = np.zeros((H, W), np.uint8)
    dx[:, d:] = np.minimum(np.abs(g[:, d:] - g[:, :-d]), 255); dy[d:] = np.minimum(np.abs(g[d:] - g[:-d]), 255)
    return dx, dy


def lines(change, limit, length, upright):
    """Straight lines of at least this length: [(place, from, to)]."""
    m = change > limit; m = m.T if upright else m; full = m.sum(axis=1); out = []
    for i in np.flatnonzero(full >= 0.8 * length):                             # few rows have so many steps: only those are looked at
        if full[i] < full[max(0, i - 2):i + 3].max():
            continue                                                            # the strongest of the rows beside each other
        at = np.flatnonzero(m[i]); cut = np.flatnonzero(np.diff(at) > 6); a, b = np.r_[at[0], at[cut + 1]], np.r_[at[cut], at[-1]] + 1      # gaps up to 5 pixels
        j = int((b - a).argmax())
        if b[j] - a[j] >= length:
            out.append((int(i), int(a[j]), int(b[j])))
    return out


def corner_page(g):
    """Two long straight edges that meet, and the page between them and a corner of the picture: (x, y, w, h), or None."""
    H, W = g.shape; dx, dy = steps(g); best = None
    strong_h = lines(dy, 12, int(0.2 * W), False); strong_v = lines(dx, 12, int(0.2 * H), True)
    if not strong_h and not strong_v:
        return None
    pairs = [(v, h) for v in (lines(dx, 4, int(0.2 * H), True) if strong_h else []) for h in strong_h] + [(v, h) for v in strong_v for h in (lines(dy, 4, int(0.2 * W), False) if strong_v else [])]
    for (x, v0, v1), (y, h0, h1) in pairs:
        if not 0.04 * W < x < 0.96 * W or not 0.04 * H < y < 0.96 * H:
            continue
        right, low = h1 - x > x - h0, v1 - y > y - v0                          # the page lies right of the upright line, below the level line
        if abs((h0 if right else h1) - x) > 7 or abs((v0 if low else v1) - y) > 7:
            continue
        if (W - h1 if right else h0) > 0.1 * W or (H - v1 if low else v0) > 0.1 * H:
            continue                                                            # it does not reach the border of the picture
        w, h = W - x if right else x, H - y if low else y
        if 0.06 < w * h / (W * H) < 0.55 and 0.8 < w / h < 3.2 and (best is None or w * h > best[2] * best[3]):
            best = (int(x if right else 0), int(y if low else 0), int(w), int(h))
    return best


def place(source, size, duration):
    """Where this show lays its pages: [x, y, w, h], or None. Looks at one picture in 2 seconds; in a recording over 15 minutes only at key frames, so three hours take seconds.
    A show has one place for them. A page that is there most of the time is a part of the room or of the frame."""
    h = round(size[1] * PW / size[0] / 2) * 2; part = max(60.0, duration / 6)

    def look(a):
        raw = subprocess.run(["ffmpeg", "-v", "fatal", "-skip_frame", "nokey" if duration > 900 else "default", "-ss", f"{a:.2f}", "-t", f"{part:.2f}", "-i", source, "-vf", f"select='isnan(prev_selected_t)+gte(t-prev_selected_t,2)',scale={PW}:{h}:flags=area,format=gray", "-fps_mode", "passthrough", "-f", "rawvideo", "-"], capture_output=True).stdout
        out = []
        for g in np.frombuffer(raw, np.uint8)[:len(raw) // (PW * h) * PW * h].reshape(-1, h, PW):
            g = cv2.GaussianBlur(g, (3, 3), 0); b = corner_page(g)
            if b:
                dx, dy = steps(g); x, y, w, t = b; b = (b, dx[y + 4:y + t - 4].mean(axis=0), dy[:, x + 4:x + w - 4].mean(axis=1))
            out.append(b)
        return out
    with ThreadPoolExecutor(6) as ex:
        all_ = sum(ex.map(look, np.arange(0, duration, part)), [])
    seen = [s for s in all_ if s]; near = lambda a, b: all(abs(p - q) <= 3 for p, q in zip(a, b))
    if not seen:
        return None
    best = max({s[0] for s in seen}, key=lambda b: sum(near(b, s[0]) for s in seen)); group = [s for s in seen if near(best, s[0])]
    if len(group) < 4 or len(group) > 0.6 * len(all_):
        return None
    x, y, w, t = [int(np.median([s[0][i] for s in group])) for i in range(4)]; col, row = np.mean([s[1] for s in group], axis=0), np.mean([s[2] for s in group], axis=0); m, n = round(0.1 * PW), round(0.1 * h); x1, y1 = x + w, y + t
    # The far sides: the strongest line in the last tenth before the border.
    if x == 0 and col[2:m].max() > 3 * np.median(col): x = 1 + int(col[2:m].argmax())
    if x1 == PW and col[-m:-1].max() > 3 * np.median(col): x1 = PW - m + int(col[-m:-1].argmax()) - 1
    if y == 0 and row[2:n].max() > 3 * np.median(row): y = 1 + int(row[2:n].argmax())
    if y1 == h and row[-n:-1].max() > 3 * np.median(row): y1 = h - n + int(row[-n:-1].argmax()) - 1
    return [round(v * size[0] / PW) for v in (x, y, x1 - x, y1 - y)]


def runs(times, box, faces, step=0.5):
    """The samples with the page, as [{"from", "to", "box"}]. One sample without it does not end a page. faces: [[time, box or None], ...];
    an advertisement with a rough ground has steps at the same places, but nobody is in it."""
    out = []
    for t in times:
        if out and t - out[-1]["to"] <= 2 * step + 0.01:
            out[-1]["to"] = t + step
        else:
            out.append({"from": t, "to": t + step, "box": box})
    return [r for r in out if r["to"] - r["from"] >= 1.5 and any(b for t, b in faces if r["from"] - 2 <= t <= r["to"] + 2)]


def is_on(gray, box, size):
    """The page is in this picture: a straight step along each of its sides. gray: any width."""
    if gray.shape[1] != PW:
        gray = cv2.resize(gray, (PW, round(gray.shape[0] * PW / gray.shape[1])), interpolation=cv2.INTER_AREA)
    k = PW / size[0]; x, y, w, h = [v * k for v in box]; H, W = gray.shape; dx, dy = steps(cv2.GaussianBlur(gray, (3, 3), 0))
    r = slice(int(y + 0.08 * h), int(y + 0.92 * h)); c = slice(int(x + 0.08 * w), int(x + 0.92 * w))
    side = lambda m, v: (m[:, min(max(0, round(v) - 2), m.shape[1] - 5):][:, :6].max(axis=1) > 3).mean()
    sides = [side(dx[r], v) for v in (x, x + w) if 0.01 * W < v < 0.99 * W] + [side(dy[:, c].T, v) for v in (y, y + h) if 0.01 * H < v < 0.99 * H]
    return len(sides) >= 2 and min(sides) > 0.7


def exact(source, page, size, fps=30):
    """The first and the last picture with the page: a sample is up to half a second away from them."""
    def reads(a, b):
        h = round(size[1] * PW / size[0] / 2) * 2; a = max(0, a)
        raw = subprocess.run(["ffmpeg", "-v", "fatal", "-ss", f"{a:.3f}", "-i", source, "-t", f"{b - a:.3f}", "-vf", f"fps={fps},scale={PW}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"], capture_output=True).stdout
        return [(a + i / fps, is_on(f, page["box"], size)) for i, f in enumerate(np.frombuffer(raw, np.uint8)[:len(raw) // (PW * h) * PW * h].reshape(-1, h, PW))]
    t0, t1 = page["from"], page["to"]
    for t, on in reversed(reads(t0 - 1.2, t0 + 0.1)):
        if not on:
            break
        t0 = t
    for t, on in reads(t1 - 0.6, t1 + 1.2):
        if not on:
            break
        t1 = t + 1 / fps
    return t0, t1


def above_or_beside(box, face_x, face_y, w, h, size, face_h=0.0):
    """A window of w x h without the page and with the speaker's face near its middle: the largest one that has it there.
    face_h: the height of the face. When the page begins higher than the chin, the window goes down to under the chin, so that no mouth
    is cut; a corner of the page is then in it, a third of its height at most (without_corner takes it out)."""
    W, H = size; m = 0.007 * W; x, y, bw, bh = box[0] - m, box[1] - m, box[2] + 2 * m, box[3] + 2 * m; best = None      # with a small margin: no line of the page stays
    chin = face_y + 0.5 * face_h; low = max(y, min(H, chin + 0.22 * face_h)) if face_h else y; low = low if low - y <= 0.33 * low else y
    for x0, y0, x1, y1 in ((0, 0, W, low), (0, y + bh, W, H), (0, 0, x, H), (x + bw, 0, W, H)):
        if not (x0 <= face_x <= x1 and y0 <= face_y <= y1):
            continue
        hh = min(y1 - y0, (x1 - x0) * h / w, 0.85 * H); ww = hh * w / h
        b = (min(max(x0, face_x - ww / 2), x1 - ww), min(max(y0, face_y - 0.55 * hh), y1 - hh), ww, hh); off = abs(b[0] + ww / 2 - face_x) / ww
        if best is None or (off < 0.15, hh if off < 0.15 else -off) > best[0]:
            best = ((off < 0.15, hh if off < 0.15 else -off), b)
    return best and best[1]


def corner(box, view, size):
    """The part of the page (x, y, w, h) that a window from above_or_beside still shows, or None."""
    m = 0.007 * size[0]; x0, y0 = max(box[0] - m, view[0]), max(box[1] - m, view[1]); x1, y1 = min(box[0] + box[2] + m, view[0] + view[2]), min(box[1] + box[3] + m, view[1] + view[3])
    return [int(x0), int(y0), int(np.ceil(x1 - x0)), int(np.ceil(y1 - y0))] if x1 - x0 > 2 and y1 - y0 > 2 else None


def without_corner(frame, part):
    """The frame with that corner of the page gone: the colours that stand around it go on into it, out of focus and a little darker."""
    x, y, w, h = part; H, W = frame.shape[:2]; k = 12; grow = round(0.012 * H); small = cv2.resize(frame, (W // k, H // k), interpolation=cv2.INTER_AREA)
    hole = np.zeros(small.shape[:2], np.uint8); hole[max(0, (y - grow) // k):, max(0, (x - grow) // k):(x + w + grow) // k + 1] = 255
    fill = cv2.GaussianBlur(cv2.inpaint(small, hole, 4, cv2.INPAINT_TELEA), (0, 0), 3)
    y0, x0, x1 = max(0, y - 3 * grow), max(0, x - 3 * grow), min(W, x + w + 3 * grow); mask = np.zeros((H - y0, x1 - x0), np.float32); mask[max(0, y - grow) - y0:, max(0, x - grow) - x0:min(W, x + w + grow) - x0] = 1
    mask = cv2.GaussianBlur(mask, (0, 0), grow, borderType=cv2.BORDER_REPLICATE)[..., None]; down = np.clip((np.arange(y0, H) - y) / max(1, h), 0, 1)[:, None, None]
    soft = cv2.resize(fill, (W, H), interpolation=cv2.INTER_CUBIC)[y0:, x0:x1].astype(np.float32) * (0.80 - 0.30 * down)
    out = frame.copy(); out[y0:, x0:x1] = (out[y0:, x0:x1] * (1 - mask) + soft * mask).clip(0, 255).astype(np.uint8)
    return out


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, file = sys.argv[1:]; L = json.load(open(file)); step = 1 / L.get("fps", 2.0); D = L["duration"]; h = round(L["size"][1] * PW / L["size"][0] / 2) * 2; part = 600
    box = place(src, L["size"], D); print("place:", box)

    def one(a):
        p = subprocess.Popen(["ffmpeg", "-v", "fatal", "-ss", str(a), "-t", str(part), "-i", src, "-vf", f"fps={1 / step}:round=up,scale={PW}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"], stdout=subprocess.PIPE); on, i = [], 0
        while len(buf := p.stdout.read(PW * h)) == PW * h:
            if is_on(np.frombuffer(buf, np.uint8).reshape(h, PW), box, L["size"]):
                on.append(a + i * step)
            i += 1
        return on
    with ThreadPoolExecutor(4) as ex:
        L["pages"] = runs(sum(ex.map(one, range(0, int(D) + 1, part)), []), box, L["faces"], step) if box else []
    json.dump(L, open(file, "w"))
    print(f"{len(L['pages'])} times a page lies over the picture, {sum(p['to'] - p['from'] for p in L['pages']):.0f} s together")

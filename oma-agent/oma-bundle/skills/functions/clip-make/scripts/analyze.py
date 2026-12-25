"""Read a long source video once and write what the clip steps need to know about its picture.

usage: python -I analyze.py <source.mp4> <out.layout.json> [--fps 2]

Output (times in seconds, boxes as [x, y, w, h] in source pixels):
  size, duration, fps
  facecam       the face-cam overlay when the video is a screen or slides with one small camera picture, else null
  facecam_zone  the same with room for shoulders and arms: never shown in the screen card
  head          share of samples with a large face (a talking head, or an interview that cuts between speakers), 0..1
  duo           two people on screen together: {"share", "faces": [box, box], "panels": [box, box]}, left or top first, else null
  stage         the part of the frame that ever changes: a slide or a shared screen without the frame and bars around it
  shots         shot edges from PySceneDetect (content detector)
  faces         [[t, box or null], ...]: the largest face per sample
  pairs         [t, ...]: samples where both people of the duo are in view
  alone         [[t, box], ...]: the face of one person who is seen from further away (on a stage, in a room) with nobody else in view, and who moves
  activity      [[t, box or null], ...]: where the picture changed since the sample before (face cam and caption band left out)
  moved         the share of the picture that changed, per sample
  caption_band  [y0, y1] when a screen recording has burned-in captions, else null

Frames are read one by one and never kept, so a two-hour recording needs no more memory than a short one.
"""
import argparse, json, subprocess, sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pages import is_on, place, runs  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--fps", type=float, default=2.0)
a = ap.parse_args()

MODEL = Path(__file__).with_name("models") / "face_detection_yunet_2023mar.onnx"
probe = json.loads(subprocess.run(
    ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,sample_aspect_ratio:stream_side_data=rotation:format=duration",
     "-of", "json", a.src], capture_output=True, text=True, check=True).stdout)
W, H = probe["streams"][0]["width"], probe["streams"][0]["height"]
if any(abs(int(d.get("rotation") or 0)) % 180 == 90 for d in probe["streams"][0].get("side_data_list") or []):      # filmed with an upright phone: stored lying down
    W, H = H, W
sar = [int(x) for x in probe["streams"][0].get("sample_aspect_ratio", "1:1").split(":") if x.isdigit()]
if len(sar) == 2 and all(sar) and abs(sar[0] / sar[1] - 1) > 0.02:          # a difference below 2% is a rounding of the size: nobody sees it
    sys.exit("this recording has pixels that are not square. Convert it once: ffmpeg -i <source> -vf scale=iw*sar:ih,setsar=1 -c:a copy <new source>, and use that file in every step")
DUR = float(probe["format"]["duration"])
SW = 960; SH = round(H * SW / W / 2) * 2          # analysis size
k = W / SW                                         # analysis px -> source px
LARGE = 0.012 * SW * SH                            # a face this big fills a picture; a smaller one is a face cam

det = cv2.FaceDetectorYN.create(str(MODEL), "", (SW, SH), 0.7, 0.3, 50)
proc = subprocess.Popen(["ffmpeg", "-v", "error", "-i", a.src, "-vf", f"fps={a.fps}:round=up,scale={SW}:{SH}",      # round=up: the frame of that second (without it, one from 0.25 s later)
                         "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
size = SW * SH * 3
times, found_all, parts = [], [], []
y_lo = int(SH * 0.62)                              # burned-in captions are looked for below this row
heat = np.zeros((SH, SW), np.float32)              # how often each pixel changes
mean = np.zeros((SH, SW), np.float32)              # the average picture: people blur in it, the edges of their windows do not
grad_sum = np.zeros((SH - y_lo, SW), np.float32); grad_diff = np.zeros_like(grad_sum)
prev = prev_grad = None; page, page_at = place(a.src, (W, H), DUR), []      # a page that the show lays over a corner while people talk about it
while True:
    buf = proc.stdout.read(size)
    if len(buf) < size:
        break
    frame = np.frombuffer(buf, np.uint8).reshape(SH, SW, 3)
    times.append(round(len(times) / a.fps, 2))
    _, found = det.detect(frame)
    found_all.append(sorted(([float(v) for v in r[:4]] for r in found), key=lambda b: -b[2] * b[3])[:6] if found is not None else [])
    gray = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    if page and is_on(gray, page, (W, H)):
        page_at.append(times[-1])
    grad = cv2.morphologyEx(gray[y_lo:], cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).astype(np.float32)
    grad_sum += grad; mean += gray
    boxes = []
    if prev is not None:
        changed = (cv2.absdiff(gray, prev) > 22).astype(np.uint8)
        heat += changed; grad_diff += np.abs(grad - prev_grad)
        n, _, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(changed, np.ones((9, 9), np.uint8)))
        boxes = sorted(([int(v) for v in s] for s in stats[1:] if s[4] > 0.0006 * SW * SH), key=lambda s: -s[4])[:40]
    parts.append(boxes); prev, prev_grad = gray, grad
proc.wait()
n_s = len(times)
if not n_s:
    sys.exit("no frames read")
faces = [b[0] if b else None for b in found_all]
src = lambda b: [round(v * k) for v in b]
mid = lambda b: (b[0] + b[2] / 2, b[1] + b[3] / 2)


def largest_part(mask, x0, y0, x1, y1):
    """The bounding box of the largest connected area of a mask inside a window, or None."""
    m = cv2.morphologyEx(mask[y0:y1, x0:x1].astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    n, _, s, _ = cv2.connectedComponentsWithStats(m)
    if n < 2:
        return None
    b = max(s[1:], key=lambda r: r[2] * r[3])
    return [int(b[0]) + x0, int(b[1]) + y0, int(b[2]), int(b[3])]


# One large face, or two large faces that keep their places.
head = sum(1 for b in faces if b and b[2] * b[3] >= LARGE) / n_s
pair_at = [i for i, f in enumerate(found_all) if len(f) >= 2 and f[1][2] * f[1][3] >= max(0.6 * LARGE, 0.3 * f[0][2] * f[0][3])]
duo, pairs = None, []
if len(pair_at) >= 0.15 * n_s and len(pair_at) >= 20:
    c = np.array([[mid(b) for b in found_all[i][:2]] for i in pair_at])
    spread = np.median(np.abs(c[:, 0] - c[:, 1]), axis=0); axis = 0 if spread[0] >= spread[1] else 1
    order = np.argsort(c[:, :, axis], axis=1)
    first = np.array([found_all[i][o[0]] for i, o in zip(pair_at, order)]); second = np.array([found_all[i][o[1]] for i, o in zip(pair_at, order)])
    A, B = np.median(first, axis=0), np.median(second, axis=0)
    near = lambda b, m: abs(mid(b)[0] - mid(m)[0]) < 0.8 * m[2] and abs(mid(b)[1] - mid(m)[1]) < 0.8 * m[3]
    good = [i for i, p, q in zip(pair_at, first, second) if near(p, A) and near(q, B)]
    if len(good) >= 0.7 * len(pair_at):
        cut = int((mid(A)[axis] + mid(B)[axis]) / 2); hot = heat > 0.004 * n_s
        win = [(0, 0, cut, SH), (cut, 0, SW, SH)] if axis == 0 else [(0, 0, SW, cut), (0, cut, SW, SH)]
        # The edge between the two windows is the strongest straight line in the average picture between the two faces.
        m = mean / n_s if axis == 0 else mean.T / n_s; far = int(0.12 * m.shape[1])
        rows = slice(int(min(A[1 - axis], B[1 - axis])), int(max(A[1 - axis] + A[3 - axis], B[1 - axis] + B[3 - axis])))
        line = np.abs(np.diff(m[rows, cut - far:cut + far], axis=1)).mean(axis=0); strong = np.where(line >= 0.5 * line.max())[0] + cut - far
        if line.max() >= 4:
            end_a, start_b = int(strong.min()) - 2, int(strong.max()) + 4
            win = [(0, 0, end_a, SH), (start_b, 0, SW, SH)] if axis == 0 else [(0, 0, SW, end_a), (0, start_b, SW, SH)]
        panels = []
        for face, (x0, y0, x1, y1) in zip((A, B), win):
            # The person's own picture: the area around the face that ever changes, inside its half of the frame.
            p = largest_part(hot, x0, y0, x1, y1) or [x0, y0, x1 - x0, y1 - y0]
            lx, ty = int(max(x0, min(p[0], face[0]))), int(max(y0, min(p[1], face[1])))
            rx, by = int(min(x1, max(p[0] + p[2], face[0] + face[2]))), int(min(y1, max(p[1] + p[3], face[1] + face[3])))
            panels.append([lx, ty, rx - lx, by - ty])
        duo = {"share": round(len(good) / n_s, 2), "faces": [src(A), src(B)], "panels": [src(p) for p in panels]}
        pairs = [times[i] for i in good]

# Face cam: one small face that stays in one place, where no large face is.
facecam = None
small = [b for b in faces if b and b[2] * b[3] < LARGE]
if not duo and len(small) >= 0.25 * n_s:
    cx, cy = np.median([mid(b)[0] for b in small]), np.median([mid(b)[1] for b in small])
    near_b = [b for b in small if abs(mid(b)[0] - cx) < 0.06 * SW and abs(mid(b)[1] - cy) < 0.08 * SH]
    if len(near_b) >= 0.6 * len(small):
        fw = np.median([b[2] for b in near_b]); fh = np.median([b[3] for b in near_b])
        bw = min(SW, fw * 2.6); bh = min(SH, fh * 2.4)   # the picture around the face is about 2.6 face widths wide
        facecam = src((max(0, min(SW - bw, cx - bw / 2)), max(0, min(SH - bh, cy - bh / 2)), bw, bh))

# Burned-in captions: a band in the lower part with strong edges that change all the time. Only on screens:
# under a talking head, a moving chin or hand looks the same.
caption_band = None
if head < 0.5 and not duo:
    mask = np.ones(grad_sum.shape, bool)
    if facecam:
        fx, fy, fw_, fh_ = [v / k for v in facecam]
        mask[max(0, int(fy) - y_lo):max(0, int(fy + fh_) - y_lo), int(fx):int(fx + fw_)] = False
    width = np.maximum(mask.sum(axis=1), 1)
    hot_rows = np.where((((grad_diff / max(1, n_s - 1)) * mask).sum(axis=1) / width > 3.0) & (((grad_sum / n_s) * mask).sum(axis=1) / width > 12.0))[0]
    if len(hot_rows) >= 8:
        runs, start = [], hot_rows[0]              # the longest run of hot rows
        for r0, r1 in zip(hot_rows, hot_rows[1:]):
            if r1 - r0 > 3:
                runs.append((start, r0)); start = r1
        runs.append((start, hot_rows[-1]))
        s, e = max(runs, key=lambda r: r[1] - r[0])
        if 8 <= e - s <= SH * 0.18:
            pad = 4 + 0.6 * (e - s)                # letters reach past the rows that change most
            caption_band = [round((s + y_lo - pad) * k), min(H, round((e + y_lo + pad) * k))]

# Where the picture changed, without the face cam (shoulders and arms reach past the face box) and the captions.
zone = None
if facecam:
    fx, fy, fw_, fh_ = facecam
    x0, y0 = max(0, fx - 0.3 * fw_), max(0, fy - 0.12 * fh_); x1, y1 = min(W, fx + 1.3 * fw_), min(H, fy + 1.45 * fh_)
    zone = [round(x0), round(y0), round(x1 - x0), round(y1 - y0)]


def ignored(b):
    for z in ([zone] if zone else []) + ([[0, caption_band[0], W, caption_band[1] - caption_band[0]]] if caption_band else []):
        z = [v / k for v in z]
        ox = min(b[0] + b[2], z[0] + z[2]) - max(b[0], z[0]); oy = min(b[1] + b[3], z[1] + z[3]) - max(b[1], z[1])
        if ox > 0 and oy > 0 and ox * oy >= 0.5 * b[2] * b[3]:
            return True
    return False


activity, moved = [], []
for t, boxes in zip(times, parts):
    keep = [b for b in boxes if not ignored(b)]
    if not keep:
        activity.append([t, None]); moved.append(0.0); continue
    x0 = min(b[0] for b in keep); y0 = min(b[1] for b in keep)
    x1 = max(b[0] + b[2] for b in keep); y1 = max(b[1] + b[3] for b in keep)
    activity.append([t, src((x0, y0, x1 - x0, y1 - y0))]); moved.append(round(sum(b[4] for b in keep) / (SW * SH), 4))

# Stage: the slide or the shared screen inside its frame. Slides change rarely, so two changes are enough there;
# on a busy screen a pixel must change a tenth as often as the busiest ones, so an intro does not widen it.
stage = None
if head < 0.5 and not duo:
    hot = heat >= max(2.0, 0.1 * float(np.percentile(heat, 99.5)))
    if zone:
        zx, zy, zw, zh = [int(v / k) for v in zone]; hot[max(0, zy):zy + zh, max(0, zx):zx + zw] = False
    p = largest_part(hot, 0, 0, SW, SH)
    if p and p[2] * p[3] >= 0.2 * SW * SH:
        stage = src(p)

# One person seen from further away: one face, nobody else of a like size, and something moves where the body is (a photo on a slide stands still).
alone = []
for t, found, boxes in zip(times, found_all, parts) if not facecam and not duo else []:
    if found and found[0][2] * found[0][3] < LARGE and found[0][3] >= 0.035 * SH and not (len(found) > 1 and found[1][2] * found[1][3] >= 0.25 * found[0][2] * found[0][3]):
        x, y, w, h = found[0]; bx0, bx1, by0, by1 = x - 1.5 * w, x + 2.5 * w, y - 0.5 * h, y + 7 * h
        if any(min(bx1, b[0] + b[2]) > max(bx0, b[0]) and min(by1, b[1] + b[3]) > max(by0, b[1]) for b in boxes):
            alone.append([t, src(found[0])])

from scenedetect import ContentDetector, detect  # noqa: E402
shots = [round(s.seconds if hasattr(s, "seconds") else s.get_seconds(), 2) for s, _ in detect(a.src, ContentDetector(threshold=27.0))][1:]

pages = runs(page_at, page, list(zip(times, faces)), 1 / a.fps) if head >= 0.3 and not duo and not facecam else []
json.dump({
    "source": Path(a.src).name, "size": [W, H], "duration": round(DUR, 2), "fps": a.fps,
    "facecam": facecam, "facecam_zone": zone, "head": round(head, 2), "duo": duo, "stage": stage,
    "caption_band": caption_band, "pages": pages, "shots": shots, "faces": [[t, src(b) if b else None] for t, b in zip(times, faces)],
    "people": [[t, [src(b) for b in found[:3] if b[2] * b[3] >= 0.6 * LARGE]] for t, found in zip(times, found_all)],      # every large face, the largest first
    "pairs": pairs, "alone": alone, "activity": activity, "moved": moved,
}, open(a.out, "w"))
print(f"{a.src}: facecam={facecam} head={head:.2f} duo={duo} stage={stage} captions={caption_band} shots={len(shots)} samples={n_s}")
big = 0.012 * W * H
share = 1.0 if duo else sum(1 for b in faces if b and src(b)[2] * src(b)[3] >= big) / max(1, len(faces))
rest = "the screen with the speaker cut out large below it" if facecam else "the whole picture in the middle, with zooms"
print(f"people fill the picture for about {share * DUR / 60:.0f} of {DUR / 60:.0f} minutes: those clips fill the phone screen; the other minutes show {rest}")

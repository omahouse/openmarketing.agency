"""Who speaks when two people are in the picture. No model: mouths teach voices, and voices decide.

1. In short samples over the whole recording, the moving mouth says who speaks. The head's own movement is taken out first.
2. Those samples teach a small comparison of the two voices (their loudness in 40 bands of pitch). Two people nearly always
   differ in voice, microphone and room.
3. In the clip the voice decides, so a listener who nods or laughs does not take the picture.
When the voices cannot be told apart, the mouths decide alone.
"""
import subprocess

import cv2
import numpy as np

FPS, SR, HOP = 12, 16000, 160


def _mouths(source, start, length, faces, size):
    W, H = size
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-i", source, "-t", f"{length:.3f}", "-vf", f"fps={FPS}",
                          "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
    before, out = None, []
    while len(buf := p.stdout.read(W * H)) == W * H:
        g = np.frombuffer(buf, np.uint8).reshape(H, W); now = []
        for x, y, w, h in faces:
            f = g[max(0, int(y - .1 * h)):int(y + 1.15 * h), max(0, int(x - .1 * w)):int(x + 1.1 * w)]
            now.append(cv2.resize(f, (80, 100), interpolation=cv2.INTER_AREA).astype(np.float32))
        row = []
        for a, b in zip(now, before or now):
            (dx, dy), _ = cv2.phaseCorrelate(b[8:58, 8:72], a[8:58, 8:72])          # the head's movement, from the eyes and the forehead
            dx, dy = (dx, dy) if abs(dx) < 8 and abs(dy) < 8 else (0.0, 0.0)
            d = np.abs(a - cv2.warpAffine(b, np.float32([[1, 0, dx], [0, 1, dy]]), (80, 100), borderMode=cv2.BORDER_REPLICATE))
            row.append(max(0.0, float((d[58:90, 18:62].mean() - d[10:50, 18:62].mean()) / (a[58:90, 18:62].std() + 8))))
        out.append(row); before = now
    p.wait()
    return np.array(out or [[0.0] * len(faces)])


def _bands():
    """40 triangular bands, narrow for low pitch and wide for high pitch."""
    mel = lambda f: 2595 * np.log10(1 + f / 700); at = 700 * (10 ** (np.linspace(mel(80), mel(7600), 42) / 2595) - 1)
    f = np.fft.rfftfreq(400, 1 / SR); return np.stack([np.clip(np.minimum((f - a) / (b - a), (c - f) / (c - b)), 0, None) for a, b, c in zip(at, at[1:], at[2:])])


def _voice(source, start, length):
    """100 times a second: loudness, and the 40 bands relative to it."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0, start):.3f}", "-t", f"{length + 0.1:.3f}", "-i", source, "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True).stdout
    x = np.frombuffer(raw, np.float32); n = max(1, (len(x) - 400) // HOP); x = np.pad(x, (0, max(0, 400 + HOP - len(x))))
    power = np.abs(np.fft.rfft(x[np.arange(400)[None] + HOP * np.arange(n)[:, None]] * np.hanning(400))) ** 2
    band = np.log(power @ _bands().T + 1e-9); loud = band.mean(1)
    return loud, band - loud[:, None]


def _print(loud, band, t, width):
    """The voice around second t: the mean and the spread of its bands over the loud moments; None when it is quiet."""
    i = slice(max(0, int((t - width / 2) * 100)), int((t + width / 2) * 100)); l, b = loud[i], band[i]; ok = l > np.percentile(loud, 90) - 5
    return np.concatenate([b[ok].mean(0), b[ok].std(0)]) if ok.sum() >= 25 else None


def speaking(source, ranges, faces, size, duration, hold=1.5, log=print):
    """One list per range: the number of the person who speaks, FPS times a second. A change lasts at least `hold` seconds."""
    marks = np.linspace(0.05, 0.95, 36) * duration; moves = [_mouths(source, t, 4, faces, size) for t in marks]
    level = np.maximum(np.percentile(np.concatenate(moves), 88, axis=0), 0.01)           # each person's own speaking level
    X, d = [], []
    for t, m in zip(marks, moves):
        loud, band = _voice(source, t, 4)
        for c in (1.0, 3.0):
            v = _print(loud, band, c, 2.0)
            if v is not None:
                part = (m[int((c - 1) * FPS):int((c + 1) * FPS)] / level).mean(0); X.append(v); d.append(part[1] - part[0])
    X, d = np.array(X), np.array(d); teach = None
    sure = np.abs(d) > np.percentile(np.abs(d), 35) if len(d) >= 20 else np.zeros(len(d), bool)

    def learn(X, y):
        mu = [X[y == s].mean(0) for s in (0, 1)]; C = sum(np.cov(X[y == s].T) * (y == s).sum() for s in (0, 1)) / len(y)
        w = np.linalg.solve(C + np.eye(len(C)) * (0.3 * np.trace(C) / len(C)), mu[1] - mu[0]); mid = w @ (mu[0] + mu[1]) / 2
        return lambda v: (v @ w - mid) / (w @ (mu[1] - mu[0]) / 2)

    y = (d > 0).astype(int)
    if min((y[sure] == 0).sum(), (y[sure] == 1).sum(), 99) >= 5:
        Xs, ys = X[sure], y[sure]
        right = np.mean([(learn(np.delete(Xs, i, 0), np.delete(ys, i))(Xs[i]) > 0) == ys[i] for i in range(len(ys))])      # each sample tested without itself
        if right >= 0.8:
            first = learn(Xs, ys); agree = (first(Xs) > 0) == ys; teach = learn(Xs[agree], ys[agree]) if min((ys[agree] == 0).sum(), (ys[agree] == 1).sum()) >= 4 else first
        log(f"who speaks: mouth and voice agree on {right:.0%} of {len(ys)} samples, " + ("the voice decides" if teach else "the mouth decides"))
    out, side = [], None
    for a, b in ranges:
        n = max(1, int(round((b - a) * FPS))); score = np.zeros(n)                        # below 0: person 0, above 0: person 1
        if teach:
            pad = min(a, 1.5); loud, band = _voice(source, a - pad, b - a + pad + 1.5)
            for i in range(n):
                v = _print(loud, band, pad + i / FPS, 1.3); score[i] = np.clip(teach(v), -2, 2) if v is not None else 0
            score = np.convolve(np.pad(score, 4, mode="edge"), np.ones(9) / 9, "valid")[:n]
        else:
            m = _mouths(source, a, b - a, faces, size) / level; s = m[:, 1] - m[:, 0]; w = int(1.5 * FPS)
            s = np.convolve(np.pad(s, w // 2, mode="edge"), np.ones(w) / w, "valid"); score[:min(n, len(s))] = s[:n]; score *= 2
        side = int(score[:2 * FPS].mean() > 0) if side is None else side; line, since = [], 99.0
        for v in score:
            since += 1 / FPS
            if int(v > 0) != side and abs(v) > 0.3 and since >= hold:
                side, since = int(v > 0), 0.0
            line.append(side)
        out.append(line)
    return out

#!/usr/bin/env python3
"""ui_sounds.py: synthesise the launch film's interface sounds, one family, so they belong together.

    python3 -I scripts/ui_sounds.py OUT_DIR

Writes OUT_DIR/<name>.wav (48 kHz, mono, 16-bit) and OUT_DIR/ui-sounds.json ({name: {src, leadMs, durS}}), where
leadMs is the silence before the sound's hit, so a cue lands its transient on the frame. Made from code (no recording,
no licence to credit), the same on every run, stdlib only.

  click      a soft UI press: a short bright tick on a small rounded body          (a cursor's click, a button)
  key1..4    one key of a quiet laptop keyboard, four variants                     (typing, one per character)
  scroll     a light wheel notch                                                    (scrolling, one per notch)
  tick       a dry counter tick                                                     (a number counting, a list row)
  pop        a short rising pluck                                                   (a chip or row arriving, a toggle)
  whoosh     a soft pass of air, peak at 0.22 s, mostly under 2.4 kHz               (a section leaving, a big move)
  success    two soft bell notes                                                    (a real result: saved, done)
  riser      a 1.6 s build that ends on its peak                                    (into the one big reveal)
  impact     a low thump with a short top                                           (the big reveal, the end card)
"""
import json
import math
import os
import random
import struct
import sys
import wave

SR = 48000


def write(path, x):
    peak = max(1e-9, max(abs(v) for v in x))
    g = 0.89 / peak  # every file peaks at -1 dBFS: levels are set in the film, not in the file
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v * g)) * 32767)) for v in x))


def env(n, attack, decay, hold=0.0):
    """Attack and exponential decay, in seconds."""
    a = max(1, int(attack * SR))
    h = int(hold * SR)
    out = []
    for i in range(n):
        if i < a:
            out.append(i / a)
        elif i < a + h:
            out.append(1.0)
        else:
            out.append(math.exp(-(i - a - h) / (decay * SR)))
    return out


def biquad(x, kind, f, q=0.707):
    w0 = 2 * math.pi * f / SR
    al = math.sin(w0) / (2 * q)
    c = math.cos(w0)
    if kind == "lp":
        b0, b1, b2 = (1 - c) / 2, 1 - c, (1 - c) / 2
    elif kind == "hp":
        b0, b1, b2 = (1 + c) / 2, -(1 + c), (1 + c) / 2
    else:  # band-pass, constant peak
        b0, b1, b2 = al, 0.0, -al
    a0, a1, a2 = 1 + al, -2 * c, 1 - al
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    y, x1, x2, y1, y2 = [], 0.0, 0.0, 0.0, 0.0
    for v in x:
        o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y.append(o)
    return y


def noise(n, rnd):
    return [rnd.uniform(-1, 1) for _ in range(n)]


def pink(n, rnd):
    """Paul Kellet's pink noise filter: equal energy per octave, heard as air rather than hiss."""
    b = [0.0] * 7
    out = []
    for _ in range(n):
        w = rnd.uniform(-1, 1)
        b[0] = 0.99886 * b[0] + w * 0.0555179
        b[1] = 0.99332 * b[1] + w * 0.0750759
        b[2] = 0.96900 * b[2] + w * 0.1538520
        b[3] = 0.86650 * b[3] + w * 0.3104856
        b[4] = 0.55000 * b[4] + w * 0.5329522
        b[5] = -0.7616 * b[5] - w * 0.0168980
        out.append((sum(b[:6]) + b[6] + w * 0.5362) * 0.11)
        b[6] = w * 0.115926
    return out


def tone(n, f0, f1=None, phase=0.0):
    f1 = f0 if f1 is None else f1
    out, ph = [], phase
    for i in range(n):
        f = f0 + (f1 - f0) * i / max(1, n - 1)
        ph += 2 * math.pi * f / SR
        out.append(math.sin(ph))
    return out


def mix(*parts):
    n = max(len(p) for p, _ in parts)
    out = [0.0] * n
    for p, g in parts:
        for i, v in enumerate(p):
            out[i] += v * g
    return out


def mul(a, b):
    return [x * y for x, y in zip(a, b)]


def pad(x, lead_s):
    return [0.0] * int(lead_s * SR) + x


def click(rnd):
    n = int(0.09 * SR)
    top = mul(biquad(noise(n, rnd), "hp", 3500), env(n, 0.0004, 0.004))
    ping = mul(tone(n, 3100), env(n, 0.0008, 0.012))
    body = mul(tone(n, 950, 700), env(n, 0.001, 0.018))
    return mix((top, 0.5), (ping, 0.35), (body, 0.6))


def key(rnd, pitch):
    n = int(0.11 * SR)
    tick = mul(biquad(noise(n, rnd), "bp", 3000 * pitch, 1.2), env(n, 0.0005, 0.006))
    tap = mul(tone(n, 850 * pitch, 700 * pitch), env(n, 0.001, 0.012))
    up = pad(mul(biquad(noise(int(0.03 * SR), rnd), "bp", 2400 * pitch, 1.5), env(int(0.03 * SR), 0.0005, 0.004)), 0.05)
    return mix((tick, 0.7), (tap, 0.35), (up, 0.18))


def scroll(rnd):
    n = int(0.05 * SR)
    return mix((mul(biquad(noise(n, rnd), "bp", 4500, 2.0), env(n, 0.0003, 0.003)), 0.8), (mul(tone(n, 1800), env(n, 0.0005, 0.004)), 0.2))


def tick(rnd):
    n = int(0.06 * SR)
    return mix((mul(biquad(noise(n, rnd), "bp", 2200, 3.0), env(n, 0.0003, 0.005)), 0.7), (mul(tone(n, 1400), env(n, 0.0005, 0.007)), 0.4))


def pop(rnd):
    n = int(0.16 * SR)
    return mix((mul(tone(n, 520, 980), env(n, 0.002, 0.035)), 0.8), (mul(tone(n, 1560, 2900), env(n, 0.001, 0.012)), 0.15))


def whoosh(rnd):
    n = int(0.55 * SR)
    peak = 0.22
    e = [min(1.0, (i / SR) / peak) ** 2 if i / SR < peak else math.exp(-((i / SR) - peak) / 0.09) for i in range(n)]
    p = pink(n, rnd)
    lo = biquad(p, "bp", 700, 0.8)
    hi = biquad(p, "bp", 1700, 0.9)
    return mix((mul(lo, e), 1.0), (mul(hi, e), 0.45))


def success(rnd):
    n = int(0.9 * SR)
    a = mul(mix((tone(n, 1318.5), 1.0), (tone(n, 2637), 0.12)), env(n, 0.003, 0.28))
    b = pad(mul(mix((tone(n, 1975.5), 1.0), (tone(n, 3951), 0.1)), env(n, 0.003, 0.33)), 0.085)
    return mix((a, 0.6), (b, 0.55))


def riser(rnd):
    d = 1.6
    n = int(d * SR)
    shape = [(i / n) ** 2.4 for i in range(n)]
    air = mul(biquad(pink(n, rnd), "hp", 900), shape)
    sw = mul(tone(n, 180, 900), shape)
    out = mix((air, 0.9), (sw, 0.25))
    return out + [0.0] * int(0.05 * SR)


def impact(rnd):
    n = int(0.9 * SR)
    sub = mul(tone(n, 62, 44), env(n, 0.002, 0.22))
    knock = mul(biquad(noise(n, rnd), "lp", 1800), env(n, 0.0008, 0.03))
    top = mul(biquad(noise(n, rnd), "hp", 4000), env(n, 0.0004, 0.01))
    return mix((sub, 1.0), (knock, 0.35), (top, 0.12))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "public/sfx"
    os.makedirs(out, exist_ok=True)
    rnd = random.Random(7)
    sounds = {
        "click": (click(rnd), 0),
        "key1": (key(rnd, 1.0), 0),
        "key2": (key(rnd, 1.06), 0),
        "key3": (key(rnd, 0.95), 0),
        "key4": (key(rnd, 1.1), 0),
        "scroll": (scroll(rnd), 0),
        "tick": (tick(rnd), 0),
        "pop": (pop(rnd), 2),
        "whoosh": (whoosh(rnd), 220),
        "success": (success(rnd), 3),
        "riser": (riser(rnd), 1600),
        "impact": (impact(rnd), 2),
    }
    book = {}
    for name, (x, lead) in sounds.items():
        path = os.path.join(out, f"ui-{name}.wav")
        write(path, x)
        book[name] = {"src": f"sfx/ui-{name}.wav", "leadMs": lead, "durS": round(len(x) / SR, 3)}
    with open(os.path.join(out, "ui-sounds.json"), "w") as f:
        json.dump(book, f, indent=1)
    print(f"wrote {len(book)} sounds to {out}")


if __name__ == "__main__":
    main()

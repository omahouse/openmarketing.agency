"""Which stretches of the recording stay: no long pause, no filler, no clipped word. Used by render.py and other video kits.

cut = Cut("source.mp4", join_words(transcript), start=138.1, end=170.9)
cut.ranges   [[a, b], ...] seconds of the source to keep     cut.speed    1 per range, or how many times faster it plays
cut.inside   the words with "os" and "oe", their times in the clip          cut.duration   cut.out_time(t)   cut.frames(30, shots)
"""
import re, subprocess, sys

import numpy as np

from letters import STOPS, join, plain, said_runs, script

SOUNDS = r"uh+|uhm+|erm+|hmm+|mhm|ä+h+m?|ö+h+m?|ehm+|euh+|э+м*|अं+|उम्+|हम्+म*|えー+と?|えっと|あのー+|呃+|嗯+|음+|어+"      # sounds without a meaning, in every language here
LEAD, TAIL, KEEP = 0.08, 0.28, 0.15          # lead before the first word, tail after the last, pause kept per side
SR, HOP = 16000, 0.02
FAST_MIN, FAST_OUT, FAST_MAX = 4.0, 2.5, 16      # a pause this long, played in about this many seconds, at most this many times faster
FLASH = 0.5                                      # a camera change this near to a cut is a flash of another picture


def fillers_of(words, language=None):
    """The filler words of this recording. "um" and "er" are real words in German, Portuguese and others, so they count in English only
    (and beside a script that is not Latin)."""
    first = [script(w["w"][0]) for w in words]; own = (language or "en")[:2] == "en" or first.count("Latin") < 0.5 * len(first)
    return re.compile(rf"^({SOUNDS}{'|um+|er' if own else ''})[.,!?;:…。，、।]*$", re.I)


def join_words(transcript):
    words = []
    for w in (w for s in transcript["segments"] for w in s["words"] if w["w"]):
        if w["w"].startswith("-") and words:         # "air" + "-gapped": one word that the transcript split
            words[-1] = {**words[-1], "w": words[-1]["w"] + w["w"], "e": w["e"]}
        else:
            words.append(w)
    return words


def lost_speech(source, words, start=0.0, end=None):
    """[[from, to], ...]: more than 0.9 s of voice (or laughter) for which the transcript has no word: another language, or people who
    speak at the same time. A word that lasts very long hides such a place too. The same limits as in Cut."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", *(["-t", f"{end - start:.3f}"] if end else []), "-i", source,
                          "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.int16); n = int(8000 * HOP); x = x[:len(x) // n * n].reshape(-1, n)
    level = np.concatenate([10 * np.log10((x[i:i + 3000].astype(np.float32) ** 2).mean(1) / 32768 ** 2 + 1e-10) for i in range(0, len(x), 3000)] or [np.zeros(0)])
    out, w30 = [], int(30 / HOP)
    for a, b in zip(words, words[1:]):
        lo, hi = min(a["e"], a["s"] + 1.0), b["s"]
        if hi - lo < 0.9 or lo < start or end and hi > end:
            continue
        i0, i1 = int((lo - start) / HOP) + 5, int((hi - start) / HOP) - 5
        near = level[max(0, i0 - w30):i1 + w30]
        if len(near) and i1 > i0:
            loud = level[i0:i1] > np.percentile(near, 75) - 14; sound = float(loud.sum()) * HOP
            if sound > 0.9 and sound > 0.3 * (hi - lo):
                out.append([round(lo, 2), round(hi, 2)])
    return out


def find(words, phrase, lo, hi, n=1):
    """The first and the last word of a phrase that is said between lo and hi."""
    near = [w for w in words if lo - 0.05 <= w["s"] and w["e"] <= hi + 0.05 and plain(w["w"])]; hits = said_runs([plain(w["w"]) for w in near], phrase)
    if len(hits) < n:
        sys.exit(f'"{phrase}" is said {len(hits)} times between {lo:.1f} and {hi:.1f} s. Copy the words exactly as units.txt has them')
    return near[hits[n - 1][0]], near[hits[n - 1][1]]


def stretches(words, start, end, skip=None, open_with=None, least=0.55):
    """One clip is one stretch of speech. "open_with" plays its strongest line first; "skip" leaves a stumble or a side remark out."""
    parts, t_ = [], start
    for s_ in skip or []:
        if "after" in s_:                       # whole sentences, by time: film_check.py writes these
            parts.append([t_, float(s_["after"])]); t_ = float(s_["before"]); continue
        if "at" in s_:                          # the place without words around this time (the check prints it)
            i = max([k for k, w in enumerate(words) if w["s"] <= float(s_["at"]) + 0.05] or [0])
            if not (t_ < words[i]["e"] <= end) or i + 1 == len(words) or words[i + 1]["s"] - min(words[i]["e"], words[i]["s"] + 1.0) < 0.9:
                sys.exit(f"skip: there is no place without words at {s_['at']} s in this part of the clip")
            parts.append([t_, words[i]["e"]]); t_ = words[i + 1]["s"]; continue
        out_, in_ = find(words, s_["from"], t_, end)[0], find(words, s_["to"], t_, end)[1]
        if in_["e"] <= out_["s"]:
            sys.exit(f"skip: \"{s_['to']}\" comes before \"{s_['from']}\"")
        if out_["s"] - t_ > 0.3:
            parts.append([t_, words[words.index(out_) - 1]["e"]])
        t_ = words[words.index(in_) + 1]["s"] if words.index(in_) + 1 < len(words) else in_["e"]; t_ = max(t_, in_["e"])
    parts.append([t_, end]); left_ = sum(b - a for a, b in parts)
    if left_ < least * (end - start):
        sys.exit(f"skip leaves only {left_:.0f} of {end - start:.0f} s: that is another clip. Pick a shorter stretch")
    if open_with:
        parts.insert(0, [find(words, open_with["from"], start, end)[0]["s"], find(words, open_with["to"], start, end)[1]["e"]])
        if not 1 <= parts[0][1] - parts[0][0] <= 6:
            sys.exit(f"open_with is {parts[0][1] - parts[0][0]:.1f} s long: one line of 1 to 6 seconds")
    return parts


def joined(words, parts):
    """Moments that lie far apart, as one film. parts: {"start", "end", "skip"} or [start, end].
    Returns the stretches to play, and for each stretch the number of the part it belongs to."""
    play, of = [], []
    for n, p in enumerate(parts):
        p = p if isinstance(p, dict) else {"start": p[0], "end": p[1]}
        for s in stretches(words, p["start"], p["end"], p.get("skip"), least=0):           # film_check.py says how far a part may jump
            play.append(s); of.append(n)
    return play, of


def spelled(part, fix):
    """Caption spellings: merge words whose joined text matches a fix key."""
    merged, i = [], 0; maxn = max([len(k.split()) for k in fix] or [1])
    while i < len(part):
        for n in range(maxn, 0, -1):
            chunk = part[i:i + n]; key = join([w["w"] for w in chunk]).lower(); bare = key.strip(",;:，、،" + STOPS)
            if len(chunk) == n and bare in fix:
                merged.append({"w": fix[bare] + (key[len(bare):] if key.startswith(bare) else ""), "s": chunk[0]["s"], "e": chunk[-1]["e"]}); i += n; break
        else:
            merged.append(dict(part[i])); i += 1
    return merged


class Cut:
    """words: from join_words. parts: stretches to play in this order (or start, end, skip, open_with). fix: {"heard": "right spelling"}.
    fast: a long wait on a shared screen (a deck that generates, a page that loads) plays fast while something moves (moving: those times),
    so the viewer sees it happen in a few seconds. With people, and on a screen that stands still, the middle of a long pause is cut."""

    def __init__(self, source, words, start=None, end=None, parts=None, skip=None, open_with=None, fix=None, fast=False, moving=(), length=1e9, language=None):
        self.source, self.words, self.fast, self.moving, self.length = source, words, fast, moving, length; self.filler = fillers_of(words, language)
        self.fix = {k.lower(): v for k, v in (fix or {}).items()}; self.parts = parts or stretches(words, start, end, skip, open_with)
        self.kept_fillers, self.cut_fillers, self.unheard = 0, [], []
        self.ranges, self.offsets, self.speed, self.inside, self.starts, self.duration = [], [], [], [], [], 0.0
        for i_, (p0, p1) in enumerate(self.parts):
            part, keep = self._part(p0, p1, i_ < len(self.parts) - 1); self.starts.append(self.duration); own_ = []
            for a, b, *sp_ in keep:
                sp = sp_[0] if sp_ else 1
                own_.append((a, b, self.duration, sp)); self.ranges.append([a, b]); self.offsets.append(self.duration); self.speed.append(sp); self.duration += (b - a) / sp

            def placed(t):
                """A source time of this part as a time in the clip. A word inside a cut pause goes to the next range."""
                return next((off + max(0.0, t - a) / sp for a, b, off, sp in own_ if t <= b + 1e-6), self.duration)

            for w in part:
                w["os"], w["oe"] = placed(w["s"]), placed(w["e"])
            self.inside += part
        self.in_order = all(a[0] < b[0] for a, b in zip(self.ranges, self.ranges[1:]))
        self.first, self.last = min(a for a, _ in self.ranges), max(b for _, b in self.ranges)
        self.waits = [(off, off + (b - a) / sp, sp) for (a, b), off, sp in zip(self.ranges, self.offsets, self.speed) if sp > 1]      # output times of fast waits

    def _part(self, start, end, more):
        """The words of one part and the ranges of sound to keep."""
        words = self.words
        # A word whose start time is too early (two pieces of the transcript met there) still counts when its end is well inside.
        part = spelled([{**w, "s": max(w["s"], min(start, w["e"] - 0.05))} for w in words if w["e"] <= end + 0.05 and (w["s"] >= start - 0.05 or w["e"] > start + 0.15)], self.fix)
        if not part:
            sys.exit(f"no words between {start} and {end}")
        # Fillers never show in the captions. The gap they leave is cut like a pause when it is long enough to cut cleanly.
        fillers = [w for w in part if self.filler.match(w["w"])]; part = [w for w in part if not self.filler.match(w["w"])] or part
        t0 = max(0.0, part[0]["s"] - 1.0)
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t0:.3f}", "-t", f"{part[-1]['e'] - t0 + 1:.3f}", "-i", self.source,
                              "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, np.float32); n = int(SR * HOP)
        level = 10 * np.log10((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-10)        # loudness every 20 ms
        quiet = np.percentile(level, 75) - 14                                                  # well under the speech level

        def quiet_at(lo, hi, first):
            """The first (or last) 60 ms in lo..hi that is quiet, as its middle time; None when it is never quiet."""
            i0, i1 = int((lo - t0) / HOP), int((hi - t0) / HOP)
            good = [i for i in range(max(0, i0), min(i1, len(level)) - 2) if level[i:i + 3].max() <= quiet]
            return t0 + ((good[0] if first else good[-1]) + 1.5) * HOP if good else None

        def lowest(lo, hi):
            """No quiet point: the lowest sound around the edge of two words."""
            i0, i1 = int((lo - t0) / HOP), int((hi - t0) / HOP)
            return t0 + (max(0, i0) + int(np.argmin(level[max(0, i0):i1])) + 0.5) * HOP if i1 > max(0, i0) else hi

        keep = []; before = max([w["e"] for w in words if w["s"] < part[0]["s"] - 0.01] or [0.0]); first = part[0]["s"]
        r0 = max(0.0, first - LEAD) if first - before > LEAD else lowest(first - 0.1, first + 0.06)       # the word before touches this one
        for a, b in zip(part, part[1:]):
            gap = b["s"] - a["e"]; here = [f for f in fillers if a["e"] - 0.01 <= f["s"] and f["e"] <= b["s"] + 0.01]
            if not here and gap < 0.3:
                continue
            # Two quiet points: after the word before, and before the word after. No quiet point: no cut, so no word is clipped.
            out_t = quiet_at(a["e"] - 0.04, b["s"] + 0.04, True); in_t = quiet_at(a["e"] - 0.04, b["s"] + 0.04, False)
            if not out_t or not in_t or in_t - out_t < 0.15:
                self.kept_fillers += len(here); continue
            i0, i1 = int((out_t - t0) / HOP), int((in_t - t0) / HOP)
            sound = float(np.sum(level[i0:i1] > quiet)) * HOP   # seconds of sound that has no word in the transcript
            if here or 0.1 <= sound <= 0.9:         # a filler: marked by the transcript, or a short sound it left out
                keep.append([r0, out_t]); r0 = in_t; self.cut_fillers.append([round(out_t, 2), round(in_t, 2)])
            elif sound > 0.9 and sound > 0.3 * (in_t - out_t):     # speech the transcript has no words for: leave it in and say so
                self.unheard.append([round(out_t, 2), round(in_t, 2)])     # (a few clicks in a long wait are not speech)
            elif self.fast and in_t - out_t > FAST_MIN and sum(1 for t in self.moving if out_t + 0.5 <= t <= in_t - 0.5) >= 2:
                a_, b_ = out_t + 0.35, in_t - 0.25; sp = int(max(2, min(FAST_MAX, round((b_ - a_) / FAST_OUT))))
                keep += [[r0, a_], [a_, b_, sp]]; r0 = b_
            elif in_t - out_t > 2 * KEEP and gap > 0.5:      # a long pause: cut its middle, keep KEEP on each side
                keep.append([r0, out_t + KEEP - 0.05]); r0 = in_t - KEEP + 0.05
        # The end: the last word's end time can be early, so wait for a quiet point before the next word starts.
        last = part[-1]["e"]; after = next((w["s"] for w in words if w["s"] > last + 0.01), self.length); hi = min(after - 0.04, last + 1.0, self.length)
        q = quiet_at(last, hi, True) if hi > last else None; tail = 0.12 if more else TAIL        # a short breath between two parts
        stop = max(q + 0.12, min(last + tail, after - 0.04)) if q else lowest(last - 0.12, min(after + 0.12, last + 0.5))
        keep.append([r0, min(self.length, stop)])
        return part, keep

    def out_time(self, t):
        """A time of the source as a time in the clip."""
        for (a, b), off, sp in zip(self.ranges, self.offsets, self.speed):
            if a - 1e-6 <= t <= b + 1e-6:
                return off + (t - a) / sp
        for (a, b), off in zip(self.ranges, self.offsets):   # a time inside a cut pause: the next range
            if t < a:
                return off
        return self.duration

    def frames(self, fps, shots=()):
        """The source time of every frame, and per range (show the picture of this time before it, stop the picture at this time):
        a camera change just after the start or just before the end of a range is a flash, so the picture stands still there."""
        n_all = int(round(self.duration * fps)); src_times, stand = [], []
        for (a, b), sp in zip(self.ranges, self.speed):
            n = int(round((b - a) / sp * fps))
            src_times += [a + k * sp / fps for k in range(n)]
        src_times = src_times[:n_all] + [self.ranges[-1][1]] * max(0, n_all - len(src_times))
        for (a, b), off, sp in zip(self.ranges, self.offsets, self.speed):
            early = max([s for s in shots if a < s < a + FLASH and b - s > 2 * FLASH] or [None], key=lambda s: s or 0); late = min([s for s in shots if b - FLASH < s < b and s - a > 2 * FLASH] or [None], key=lambda s: s or 0)
            early, late = (early, late) if sp == 1 else (None, None)
            stand.append((early, late))
            for k in range(int(round(off * fps)), min(n_all, int(round((off + (b - a) / sp) * fps)))):
                if early and src_times[k] < early + 0.05:
                    src_times[k] = early + 0.05
                if late and src_times[k] > late - 0.05:
                    src_times[k] = late - 0.05
        return src_times, stand

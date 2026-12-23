"""Turn a transcript into numbered sentence units that a picker can choose from.

usage: python -I units.py <words.json> <layout.json> <out.units.json> [--info <yt info.json>]

Each unit is one sentence (or a long sentence split at a comma or a pause), with:
  id, s, e            first and last word times (seconds)
  text                the words
  pause               silence before the unit (seconds)
  people              0 to 1: how much of the unit's time a speaker (or two) fills the picture; a small camera picture does not count
  act                 0 to 1: how much of the unit's time something changes on the shared screen; null when people fill the picture
  shot                true when a shot edge falls within 0.6 s of the unit's start
  chapter             the chapter title the unit is in, when the source has chapters
  q                   true when the unit ends with a question mark
  lost                seconds of voice before or in this unit for which the transcript has no words (0: none)
Also writes <out>.txt: one line per unit for the picker:  u12 [83.4-88.1] p0.8 a0.6 S | text
LOST3.4: 3.4 seconds of voice (another language, people who speak at once) or laughter without words, before or in this unit.
A unit with a0.6 shows a shared screen or slides, and something changes on it during 60% of the unit. No a: people fill the picture.
"""
import argparse, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from crop import shot_kinds  # noqa: E402
from cuts import lost_speech  # noqa: E402
from letters import END, join  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("words"); ap.add_argument("layout"); ap.add_argument("out")
ap.add_argument("--info")
a = ap.parse_args()

T = json.load(open(a.words)); L = json.load(open(a.layout))
events = T.get("events") or []
many = len(T.get("speakers") or []) > 1
# A sample counts as movement when at least 0.4% of the picture changed: a pointer alone does not count.
moved = L.get("moved") or []
act = [(t, (moved[i] >= 0.004) if moved else bool(b)) for i, (t, b) in enumerate(L.get("activity") or [])]
duo = L.get("duo"); BIG = 0.012 * L["size"][0] * L["size"][1]        # the same limit as the renderer


def fills(b):
    """This face is the subject of the picture, or one of the two people in the two-person view."""
    if not b:
        return False
    return b[2] * b[3] >= BIG or bool(duo) and any(abs(b[0] + b[2] / 2 - f[0] - f[2] / 2) < 0.8 * f[2] and abs(b[1] + b[3] / 2 - f[1] - f[3] / 2) < 0.8 * f[3]
                                                   for f in duo["faces"])


face_at = [(t, fills(b)) for t, b in L["faces"]]
words = []
for w in (w for s in T["segments"] for w in s["words"] if w["w"]):
    if w["w"].startswith("-") and words:         # "air" + "-gapped": one word that the transcript split
        words[-1] = {**words[-1], "w": words[-1]["w"] + w["w"], "e": w["e"]}
    else:
        words.append(w)
chapters = []
if a.info:
    chapters = [(c["start_time"], c["title"]) for c in (json.load(open(a.info)).get("chapters") or [])]

units, cur = [], []

def flush():
    if cur:
        units.append(list(cur)); cur.clear()

for i, w in enumerate(words):
    gap = w["s"] - words[i - 1]["e"] if i else 0.0
    if cur and (gap >= 1.2 or w.get("spk") != cur[-1].get("spk")):   # a long pause or a new speaker ends a unit
        flush()
    cur.append(w)
    n = len(cur)
    if END.search(w["w"]):
        flush()
    elif n >= 28 and w["w"].endswith((",", "，", "、", "،")):      # very long sentence: split at a comma
        flush()
    elif n >= 40:
        flush()
flush()

source = next((p for p in (Path(L.get("source") or ""), Path(a.layout).parent / Path(L.get("source") or "").name) if p.is_file()), None)
lost = lost_speech(str(source), words) if source else []

shots = L.get("shots", [])
out = []
for k, u in enumerate(units):
    s, e = u[0]["s"], u[-1]["e"]
    prev_e = units[k - 1][-1]["e"] if k else 0.0
    ch = None
    for t, title in chapters:
        if t <= s + 0.01:
            ch = title
    text = join([w["w"] for w in u])
    out.append({"id": f"u{k + 1}", "s": round(s, 2), "e": round(e, 2), "text": text,
                "pause": round(max(0.0, s - prev_e), 2),
                "shot": any(abs(x - s) <= 0.6 for x in shots),
                "people": (lambda n: round(sum(n) / len(n), 2) if n else None)([b for t, b in face_at if s - 0.3 <= t <= e + 0.3]),
                "act": round(sum(1 for t, b in act if b and s <= t <= e) / max(1, sum(1 for t, b in act if s <= t <= e)), 2),
                "chapter": ch, "q": text.rstrip().endswith(("?", "？", "؟")),
                "lost": round(sum(b_ - a_ for a_, b_ in lost if prev_e - 0.01 <= b_ and s <= b_ <= e + 0.01 or s <= a_ and b_ <= e), 1),
                "first": u[0]["w"], "last": u[-1]["w"], "spk": u[0].get("spk"),
                "laugh": any(s - 0.5 <= ev["s"] <= e + 1.5 and "laugh" in ev["text"].lower() for ev in events)})

for u in out:
    if (u["people"] or 0) >= 0.8:
        u["act"] = None
usable = sum(u["e"] - u["s"] for u in out if u["act"] is None)
json.dump({"source": T.get("source"), "language": T.get("language"), "duration": T.get("duration"), "people_seconds": round(usable),
           "camera": bool(L.get("facecam")) and L["facecam"][2] >= 0.07 * L["size"][0], "upright": L["size"][1] >= 1.6 * L["size"][0],
           "views": [[round(s["from"], 2), round(s["to"], 2), s["kind"]] for s in shot_kinds(L.get("people") or [], shots, 0.0, L["duration"], L["size"], L.get("alone"))] if L.get("people") else [],
           "lost": lost, "units": out}, open(a.out, "w"), indent=0)
with open(a.out.replace(".json", ".txt"), "w") as f:
    last_ch = None
    for u in out:
        if u["chapter"] != last_ch and u["chapter"]:
            f.write(f"## chapter: {u['chapter']}\n"); last_ch = u["chapter"]
        who = f" {u['spk']}" if many and u.get("spk") else ""
        act_ = "" if u["act"] is None else f" a{u['act']:.1f}"
        f.write(f"{u['id']} [{u['s']:.1f}-{u['e']:.1f}] p{u['pause']:.1f}{act_}{' S' if u['shot'] else ''}"
                f"{' LAUGH' if u['laugh'] else ''}{' LOST%.1f' % u['lost'] if u['lost'] else ''}{who} | {u['text']}\n")
print(f"{len(out)} units, median {sorted(x['e'] - x['s'] for x in out)[len(out) // 2]:.1f} s")
if not source:
    print("WARN the recording was not found beside the layout file: no check for a voice without words")
elif lost:
    print(f"{len(lost)} places, {sum(b_ - a_ for a_, b_ in lost):.0f} s together, have a voice or laughter without words in the transcript (LOST in the list)")
print(f"people fill the picture for {usable / 60:.1f} of {sum(u['e'] - u['s'] for u in out) / 60:.1f} minutes of speech"
      + ("; the rest shows " + ("drawings, wide views or a screen" if L.get("people") and not L.get("facecam") else "a screen") if any(u["act"] is not None for u in out) else ""))

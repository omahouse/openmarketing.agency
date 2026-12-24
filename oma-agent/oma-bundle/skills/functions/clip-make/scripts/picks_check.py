"""Check clip picks against the sentence units. FAIL and WARN lines, then PASS or FAIL.

usage: python -I picks_check.py <units.json> <picks.json> [--want 3] [--min 15] [--max 60] [--best 15 30]
                                 [--used used.json]   # [{"source": id, "from": s, "to": e}] of earlier clips
                                 [--no-reserve "<why>"]   # no reserve picks: the recording has no other good moment
Writes <picks>.checked.json: each pick with its start, end and length in seconds and its own FAIL/WARN lines.
"""
import argparse, json, math, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from letters import END, UNSPACED, amount, plain, script  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("units"); ap.add_argument("picks")
ap.add_argument("--want", type=int, default=3)
ap.add_argument("--min", type=float, default=15); ap.add_argument("--max", type=float, default=60)
ap.add_argument("--best", type=float, nargs=2)        # without it: 25 to 60 s for people who talk, 15 to 30 s for screens
ap.add_argument("--used")
ap.add_argument("--no-reserve", metavar="WHY")       # the recording has no other moment worth a clip, or the moments were given
a = ap.parse_args()

U = json.load(open(a.units)); units = U["units"]; idx = {u["id"]: i for i, u in enumerate(units)}
picks = json.load(open(a.picks))
used = json.load(open(a.used)) if a.used else []
src = (U.get("source") or "").rsplit(".", 1)[0]


def norm(s):
    return [w for w in (plain(x).replace("$", "") for x in s.replace("-", " ").split()) if w]


def same_edge(said, heard, last=False):
    """Do the words of the pick stand at this edge of the clip? Without spaces between words the letters are compared."""
    if not heard or not any(script(c) in UNSPACED for w in heard for c in w):
        return said[-3:] == heard[-3:] if last else said[:3] == heard[:3]
    a, b = "".join(said), "".join(heard); return len(a) >= 4 and (b.endswith(a[-12:]) if last else b.startswith(a[:12]))


OPENERS = {"so", "and", "but", "because", "then", "also", "that", "this", "it", "they", "he", "she", "which",
           "yeah", "right", "okay", "ok", "anyway", "now"}
REF = re.compile(r"^(as i (said|mentioned)|like i said|as we saw|that's why|this is why|which)\b", re.I)
# Words that go out of date. They need a proof line in "still_true" (what today's brand page says).
DATED = re.compile(r"\b(coming soon|wait ?list|early access|working on (it|this)|we('ll| will| might)( \w+)? (add|launch|release|support)|"
                   r"only support|not (yet|available)|beta|next (week|month|version)|latest version|free (trial|plan)|discount|"
                   r"(\$ ?\d[\d.,]*|\d+ (dollars|euros)) ?(a|per|each|every|/) ?(month|year|user|seat|mo)|our (price|pricing|plans?))\b", re.I)
STYLES = ("brand", "light", "glass", "headline")
LAYOUTS = ("stack", "person", "pip", "center")    # how a shared screen is shown: the clips of one recording use different ones
HYPE = re.compile(r"(won't believe|insane|mind.?blow|game.?changer|#|[\U0001F300-\U0001FAFF])", re.I)

fails = warns = 0
out = []
spans = []
for p in picks:
    lines = []
    pid = p.get("id", "?")
    f, t = p.get("from"), p.get("to")
    if f not in idx or t not in idx:
        lines.append(f"FAIL {pid}: unknown unit id ({f} or {t})"); out.append({**p, "lines": lines}); fails += 1; continue
    i, j = idx[f], idx[t]
    if j < i:
        lines.append(f"FAIL {pid}: 'to' {t} comes before 'from' {f}")
    span = units[i:j + 1]
    s, e = units[i]["s"], units[j]["e"]
    dur = e - s
    heard = norm(" ".join(u["text"] for u in span)); first, last = heard[:3], heard[-3:]
    if not same_edge(norm(p.get("first_words", "")), heard):
        lines.append(f"FAIL {pid}: first_words {p.get('first_words')!r} are not the first words of {f} ({' '.join(first)!r})")
    if not same_edge(norm(p.get("last_words", "")), heard, True):
        lines.append(f"FAIL {pid}: last_words {p.get('last_words')!r} are not the last words of {t} ({' '.join(last)!r})")
    faces_ = sum(max(0.0, min(e, b) - max(s, a_)) for a_, b, kind in U.get("views") or [] if kind != "whole") / max(0.1, dur)
    own_view = faces_ >= 0.2 and not U.get("camera")          # several cameras, or people between drawings: every shot gets its own view
    talk = own_view or sum((u.get("people") or 0) * (u["e"] - u["s"]) for u in span) >= 0.8 * sum(u["e"] - u["s"] for u in span)
    best = a.best or ([25, 60] if talk else [15, 30])
    # The length on the phone: the renderer cuts long pauses, and on a shared screen it plays a wait over 4 s fast (about 2.5 s).
    shorter = sum(max(0.0, u["pause"] - (0.5 if talk or u["pause"] <= 4 else 2.5)) for u in span[1:] if u["pause"] > 0.7)
    if dur < a.min or dur > a.max:
        lines.append(f"FAIL {pid}: {dur:.1f} s is outside {a.min:.0f}-{a.max:.0f} s")
    elif dur - shorter < a.min - 1:
        lines.append(f"FAIL {pid}: about {dur - shorter:.0f} s on the phone ({dur:.1f} s in the recording) is under {a.min:.0f} s once the long pauses are cut")
    if a.min <= dur <= a.max and not best[0] <= dur - shorter <= best[1]:
        lines.append(f"WARN {pid}: about {dur - shorter:.0f} s on the phone ({dur:.1f} s in the recording) is outside the best band {best[0]:.0f}-{best[1]:.0f} s")
    gone = [(a_, b_) for a_, b_ in U.get("lost") or [] if a_ >= s - 0.05 and b_ <= e + 0.05]; gone_s = sum(b_ - a_ for a_, b_ in gone)
    if len(gone) > 2 or gone_s > 0.15 * dur:
        lines.append(f"FAIL {pid}: {gone_s:.0f} s of voice have no words in the transcript ({len(gone)} places, the first at {gone[0][0]:.1f}): another language, "
                     "or people who speak at once. Take another stretch")
    else:
        lines += [f"WARN {pid}: a voice or laughter without words, {b_ - a_:.1f} s at {a_}: move an edge, or leave it out in step 8 with \"skip\": [{{\"at\": {a_}}}]" for a_, b_ in gone]
    if units[j]["q"]:
        lines.append(f"FAIL {pid}: ends on a question ({t}: {units[j]['text'][-60:]!r})")
    if not END.search(units[j]["text"].strip()):
        lines.append(f"WARN {pid}: the last unit has no sentence end ({units[j]['text'][-40:]!r})")
    w0 = norm(units[i]["text"])[:1]
    if REF.search(units[i]["text"].strip()):
        lines.append(f"FAIL {pid}: opens on a back reference ({units[i]['text'][:40]!r})")
    elif w0 and w0[0] in OPENERS:
        lines.append(f"WARN {pid}: opens on {w0[0]!r}: check it stands alone ({units[i]['text'][:50]!r})")
    chs = {u.get("chapter") for u in span if u.get("chapter")}
    if len(chs) > 1:
        lines.append(f"WARN {pid}: crosses a chapter edge ({' / '.join(sorted(chs))})")
    shown = sum((u.get("people") or 0) * (u["e"] - u["s"]) for u in span) / max(0.1, sum(u["e"] - u["s"] for u in span))
    if shown < 0.8 and (U.get("upright") or own_view):
        if p.get("show_as") not in (None, "", "shots"):
            lines.append(f"WARN {pid}: show_as {p['show_as']} shows the whole picture small also where a person speaks: leave show_as out")
        shown = 1.0
    if shown < 0.8:                              # a shared screen: something must happen on it, or the speaker must carry the clip
        if not p.get("show_as") and U.get("camera") is False:      # nobody to show apart from the picture: a film with a narrator, slides
            p["show_as"] = "center"
        if p.get("show_as") not in LAYOUTS:
            lines.append(f"FAIL {pid}: a shared screen needs show_as: {', '.join(LAYOUTS)} (see Variations)")
        elif p["show_as"] != "center" and U.get("camera") is False:
            lines.append(f"FAIL {pid}: this recording has no camera picture, so {p['show_as']} cannot show the speaker: center")
        moving = sum((u.get("act") or 0) * (u["e"] - u["s"]) for u in span) / max(0.1, sum(u["e"] - u["s"] for u in span))
        if moving < 0.1 and U.get("camera"):
            lines.append(f"WARN {pid}: the screen stands still: only for a strong claim that the speaker's face can carry")
        elif moving < 0.1 and (dur <= 25 or sum(u["shot"] for u in span[1:])):
            lines.append(f"WARN {pid}: a voice over a slide that stands still: only when the slide shows the point by itself")
        elif moving < 0.1:
            lines.append(f"FAIL {pid}: the screen changes in only {moving:.0%} of the clip and no speaker is in view: nothing to watch")
        elif moving < 0.25:
            lines.append(f"WARN {pid}: the screen changes in only {moving:.0%} of the clip")
    if s < 20:
        lines.append(f"WARN {pid}: starts in the first 20 s (intro?)")
    for k in range(i + 1, j + 1):
        if units[k]["pause"] > 4:
            lines.append(f"WARN {pid}: a {units[k]['pause']:.1f} s pause inside, before {units[k]['id']}"
                         + (": it is cut" if talk else ": it plays fast when the screen changes, else it is cut; is the wait part of the result?"))
    hook = (p.get("hook") or "").strip()
    nw = amount(hook)
    if not 3 <= nw <= 9:
        lines.append(f"FAIL {pid}: the hook has {nw} words (3 to 9)")
    if HYPE.search(hook) or HYPE.search(p.get("title", "")):
        lines.append(f"FAIL {pid}: hype word, hashtag or emoji in the hook or title")
    if re.match(r"^how to\b", hook, re.I):
        lines.append(f"WARN {pid}: the hook opens with 'How to'")
    clip_text = " ".join(u["text"] for u in span).lower()
    for num in re.findall(r"\d+(?:[.,]\d+)?", hook + " " + p.get("title", "")):
        if num not in clip_text:
            lines.append(f"WARN {pid}: the number {num} in the hook or title is not in the clip's words (claim check)")
    fixed = clip_text
    for wrong, right in (p.get("fix") or {}).items():          # a name the transcript split ("beta house") is not a warning sign
        fixed = fixed.replace(wrong.lower(), right.lower())
    dated = sorted({m.group(0).lower() for m in DATED.finditer(fixed + " . " + hook.lower() + " . " + p.get("title", "").lower())})
    if dated and not (p.get("still_true") or "").strip():
        lines.append(f"FAIL {pid}: words that can be out of date ({', '.join(dated)}) and no 'still_true' proof line")
    retell = (p.get("retell") or "").strip()
    if amount(retell) < 6:
        lines.append(f"FAIL {pid}: no 'retell': the clip in one sentence, as you would tell a friend")
    elif re.match(r"^(he|she|they|it|this|the (clip|speaker|host|guest|video))\s+(explains?|shows?|describes?|talks?|discuss(es)?|walks?|demonstrates?|covers?)\b", retell, re.I):
        lines.append(f"FAIL {pid}: the retell sentence describes an explanation, not something that happens ({retell[:50]!r})")
    if len((p.get("known") or "").split()) < 1:
        lines.append(f"FAIL {pid}: no 'known': the person, company or thing in this clip that a stranger knows already, or \"nothing\"")
    elif norm(p["known"])[:1] in (["nothing"], ["none"], ["no"]):
        lines.append(f"WARN {pid}: nothing in this clip is known to a stranger: only for a strong story")
    if p.get("style") not in STYLES:
        lines.append(f"FAIL {pid}: style is one of {', '.join(STYLES)}")
    if len(p.get("title", "")) > 70:
        lines.append(f"FAIL {pid}: the title is longer than 70 characters")
    for u in used:
        if u.get("source", src) == src:
            ov = max(0.0, min(e, u["to"]) - max(s, u["from"]))
            if ov > dur / 3:
                lines.append(f"FAIL {pid}: shares {ov:.0f} s with an earlier clip ({u['from']:.0f}-{u['to']:.0f})")
    fails += sum(l.startswith("FAIL") for l in lines); warns += sum(l.startswith("WARN") for l in lines)
    spans.append((pid, s, e, p.get("score", 0), " ".join(u["text"] for u in span)))
    out.append({**p, "start": s, "end": e, "length": round(dur, 1), "lines": lines, "screen": shown < 0.8})

# Overlap between picks: the lower score gives way.
for x in range(len(spans)):
    for y in range(x + 1, len(spans)):
        (p1, s1, e1, c1, _), (p2, s2, e2, c2, _) = spans[x], spans[y]
        ov = max(0.0, min(e1, e2) - max(s1, s2))
        if ov > min(e1 - s1, e2 - s2) / 3:
            loser = p2 if c1 >= c2 else p1
            line = f"FAIL {loser}: shares {ov:.0f} s with {p1 if loser == p2 else p2}"
            next(o for o in out if o.get("id") == loser)["lines"].append(line); fails += 1
# One story told twice (a trailer at the start, or the speaker comes back to it): the rare words of the two clips are the same.
told = [set(norm(u["text"])) for u in units]; seen = {}
for ws in told:
    for w in ws:
        seen[w] = seen.get(w, 0) + 1
rare = lambda ws: sum(math.log(len(units) / (1 + seen.get(w, 0))) ** 2 for w in ws if seen.get(w, 0) + 1 < len(units))
for x in range(len(spans)):
    for y in range(x + 1, len(spans)):
        (p1, s1, e1, c1, t1), (p2, s2, e2, c2, t2) = spans[x], spans[y]; w1, w2 = set(norm(t1)), set(norm(t2)); both = w1 & w2
        if min(e1, e2) <= max(s1, s2) and rare(both) > 0.4 * min(rare(w1), rare(w2)):
            loser = p2 if c1 >= c2 else p1; top = sorted(both, key=lambda w: seen.get(w, 0))[:6]
            next(o for o in out if o.get("id") == loser)["lines"].append(f"FAIL {loser}: tells the same story as {p1 if loser == p2 else p2} ({', '.join(top)}): keep one"); fails += 1
mains = [p for p in picks if not p.get("reserve")]
if len(mains) > 1 and len({p.get("style") for p in mains}) < min(len(mains), 3):
    print(f"FAIL: {len(mains)} clips in {len({p.get('style') for p in mains})} style(s): use at least {min(len(mains), 3)} different ones"); fails += 1
shows = [o.get("show_as") for o in out if o.get("screen") and not o.get("reserve")]
if len(shows) > 1 and U.get("camera") is not False and len(set(shows)) < min(len(shows), 3):
    print(f"FAIL: {len(shows)} screen clips in {len(set(shows))} layout(s): use at least {min(len(shows), 3)} different ones (show_as)"); fails += 1
if len(mains) < a.want:
    print(f"FAIL: {len(mains)} picks, {a.want} wanted"); fails += 1
reserves = len(picks) - len(mains)
if reserves < 2 and not a.no_reserve:
    print(f"FAIL: {reserves} reserve pick(s): add the next best {2 - reserves} with \"reserve\": true, so that a clip that fails later "
          f"has a replacement. If no other moment is worth a clip, or the moments were given, run again with --no-reserve \"<why>\" "
          f"and write that reason in the report"); fails += 1
if (U.get("language") or "en")[:2] != "en":
    print("WARN: this check knows English words only. Read every pick yourself for: an opening that points back, words that go out of date (prices, \"soon\"), hype"); warns += 1
for o in out:
    for line in o["lines"]:
        print(line)
    if "length" in o:
        print(f"  {o['id']}: {o['from']}-{o['to']} {o['start']:.1f}-{o['end']:.1f} ({o['length']} s) {o.get('hook', '')!r}")
json.dump(out, open(a.picks.replace(".json", ".checked.json"), "w"), indent=1)
print(f"{'PASS' if not fails else 'FAIL'} ({fails} fail, {warns} warn)")
sys.exit(1 if fails else 0)

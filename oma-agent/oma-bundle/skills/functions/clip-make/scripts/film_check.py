"""Check the plan of a trailer, a recap or a series against the sentence units. FAIL and WARN lines, then PASS or FAIL.

usage: python -I film_check.py <units.json> <film.json>
Writes <film>.checked.json: the plan with "clip" in every part: its start, end, skip and label as clip.json wants them.

film.json of a trailer or a recap (one film from moments that lie far apart):
  {"kind": "trailer", "id": "…", "hook": "…", "hook_about": "first",       # first: what the first part says; whole: the recording (its name, a speaker, the number of stories)
   "title": "…", "retell": "…", "speakers": ["Ana Ruiz", "Tom Bell"],       # everybody who carries the recording
   "parts": [{"from": "u88", "to": "u89", "first_words": "…", "last_words": "…", "who": ["Ana Ruiz"], "label": "…",          # who: the one who carries the part comes first
              "context": "what is said just before and after, and why this part still means the same",
              "clear": "only when the part opens with it, this, they …: why a stranger knows what that is"}],
   "open": {"wants": "what the viewer wants to know at the end", "answer": ["u95", "u97"]},         # trailer only (its parts may end on a question); answer: the units that give it, or "not in the recording"
   "end_card": {"over": "Full episode on YouTube", "title": "Counter Talk", "sub": "Episode 12, with Ana Ruiz"}}
film.json of a series (one story in parts that follow each other; every part is a film of its own):
  {"kind": "series", "id": "…", "story": "the whole story in one sentence", "parts": [{"id", "from", "to", "first_words", "last_words", "who", "hook", "title", "style", "context",
   "skip": [{"from": "u90", "to": "u92"}],                                  # units that leave the story
   "gives": "what the viewer knows after this part", "leaves": "what is still open: the next part gives it"}]}
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from edges import DATED, HYPE, OPENERS, REF, norm, same_edge  # noqa: E402
from letters import END, UNSPACED, amount, script  # noqa: E402

#           parts     seconds of one part    seconds of the film (parts together)
LIMITS = {"trailer": ((4, 6), (2, 12), (18, 40)), "recap": ((3, 5), (6, 26), (35, 80)), "series": ((2, 5), (15, 80), None)}
JUMP = 40              # seconds that one skip inside a part may leave out
POINTS = {"it", "it's", "this", "that", "that's", "these", "those", "they", "they're", "he", "he's", "she", "she's", "him", "her", "them", "there's"}
NUMBERS = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
SMALL = {"the", "and", "you", "your", "for", "with", "from", "into", "that", "this", "was", "were", "are", "his", "her", "its", "one", "out", "not", "but", "how", "why", "what", "who", "when", "has", "had", "have", "they", "then", "than", "can",
         "will", "would", "about", "just", "after", "before", "over", "part"}

U = json.load(open(sys.argv[1])); units = U["units"]; idx = {u["id"]: i for i, u in enumerate(units)}; F = json.load(open(sys.argv[2]))
kind = F.get("kind"); lines = []; F["parts"] = F.get("parts") or []
if kind not in LIMITS:
    sys.exit(f"kind is {', '.join(LIMITS)}")
(few, most), (short, long_), whole = LIMITS[kind]


def bad(text):
    lines.append("FAIL " + text)


def note(text):
    lines.append("WARN " + text)


def key(text):
    """The words of a text that say what it is about. Without spaces between words: every two letters that follow each other."""
    return {c for w in norm(text) for c in ([w[i:i + 2] for i in range(len(w) - 1)] if any(script(x) in UNSPACED for x in w) else [w]) if len(c) >= 3 and c not in SMALL or any(x.isdigit() for x in c) or any(script(x) in UNSPACED for x in c)}


def shared(a, b):
    """Words that both have. A longer form counts: drill, drilled, drilling."""
    return {x for x in a for y in b if x == y or min(len(x), len(y)) >= 4 and (x.startswith(y[:max(4, len(y) - 2)]) and y.startswith(x[:max(4, len(x) - 2)]))}


def check_hook(name, hook, text, about, seconds):
    n = amount(hook or "")
    if not 3 <= n <= 9:
        bad(f"{name}: the hook has {n} words (3 to 9)")
    if HYPE.search(hook or ""):
        bad(f"{name}: hype word, hashtag or emoji in the hook")
    if about == "first" and not shared(key(hook), key(text)):
        bad(f"{name}: the hook {hook!r} stands on the picture while something else is said ({text[:90]!r}). Its words must be about the first {seconds} seconds")


if not few <= len(F["parts"]) <= most:
    bad(f"{len(F['parts'])} parts: a {kind} has {few} to {most}")
total, seen = 0.0, []
for n, p in enumerate(F["parts"], 1):
    name = p.get("id") or f"part {n}"; f, t = p.get("from"), p.get("to")
    if f not in idx or t not in idx or idx[t] < idx[f]:
        bad(f"{name}: unknown or turned units ({f} to {t})"); continue
    i, j = idx[f], idx[t]; out = set()
    for s in p.get("skip") or []:
        if s.get("from") not in idx or s.get("to") not in idx or not i < idx[s["from"]] <= idx[s["to"]] < j:
            bad(f"{name}: skip {s}: whole units inside the part, not its first or last one"); continue
        out |= set(range(idx[s["from"]], idx[s["to"]] + 1)); jump = units[idx[s["to"]] + 1]["s"] - units[idx[s["from"]] - 1]["e"]
        if jump > JUMP:
            bad(f"{name}: the skip from {s['from']} to {s['to']} jumps {jump:.0f} s ({JUMP} at most). Two moments that far apart are two parts, each with its own label")
    span = [u for k, u in enumerate(units[i:j + 1], i) if k not in out]; text = " ".join(u["text"] for u in span); heard = norm(text)
    p["start"], p["end"] = units[i]["s"], units[j]["e"]
    p["length"] = round(sum(u["e"] - u["s"] + (min(u["pause"], 0.5) if k else 0) for k, u in enumerate(span)), 1); total += p["length"]; p["said"] = text
    p["clip"] = {"start": p["start"], "end": p["end"], **({"skip": [{"after": units[idx[s["from"]] - 1]["e"], "before": units[idx[s["to"]] + 1]["s"]} for s in p["skip"] if s.get("from") in idx and s.get("to") in idx]} if p.get("skip") else {}),
                 **({"label": p["label"]} if p.get("label") else {})}
    if not same_edge(norm(p.get("first_words", "")), heard):
        bad(f"{name}: first_words {p.get('first_words')!r} are not its first words ({' '.join(heard[:3])!r})")
    if not same_edge(norm(p.get("last_words", "")), heard, True):
        bad(f"{name}: last_words {p.get('last_words')!r} are not its last words ({' '.join(heard[-3:])!r})")
    if not short <= p["length"] <= long_:
        bad(f"{name}: {p['length']} s (a part of a {kind} has {short} to {long_} s)")
    # The start. The first words of the film meet a stranger, so they get the hardest test.
    # "It means that I am old": this "that" only joins two halves, it points at nothing.
    head = units[i]["text"].strip(); first = re.findall(r"[a-z']+", head.lower().replace("’", "'"))[:7]
    point = [w for k, w in enumerate(first[:6]) if w in POINTS and not (w == "that" and k and re.match(r"(i|you|we|he|she|it|they|there|the|an?|my|our|your)\b", (first[k + 1:] or [""])[0]))]
    if REF.search(head):
        bad(f"{name}: opens on a back reference ({head[:50]!r})")
    elif (point or norm(head)[:1] and norm(head)[0] in OPENERS) and amount(p.get("clear") or "") < 4:
        (bad if n == 1 or kind != "trailer" else note)(f"{name}: opens on {(point or norm(head))[0]!r} ({head[:60]!r}). A stranger does not know what that is: start on the sentence that names it, or say in \"clear\" why it is clear")
    loose = []                                    # sentences after a cut: "they" was perhaps somebody who is not in the film now
    for k in range(i + 1, j + 1):
        words = [w for w in re.findall(r"[a-z']+", units[k]["text"].lower().replace("’", "'"))[:3] if w not in ("and", "but", "so", "because", "then")]
        if k - 1 in out and k not in out and words and re.match(r"(it|they|he|she|that)('|$)", words[0]):
            loose.append(" ".join(units[k]["text"].split()[:5]))
    if loose:
        note(f"{name}: after a skip it goes on with {' / '.join(map(repr, loose))}. Read what the viewer hears before it: do they still know who or what that is? If not, bring the sentence back that names it")
    if len(span) > 1 and head.endswith("...") or re.search(r"(\.\.\.|—|-)$", span[-1]["text"].strip()):
        bad(f"{name}: starts or ends in the middle of a sentence ({head[:40]!r} … {span[-1]['text'][-40:]!r})")
    elif not END.search(span[-1]["text"].strip()):
        note(f"{name}: the last sentence has no end ({span[-1]['text'][-40:]!r})")
    last_one = n == len(F["parts"])
    if units[j]["q"] and kind != "trailer":
        bad(f"{name}: ends on a question ({units[j]['text'][-60:]!r})" + (". A question is not a reason to come back by itself: end on the sentence that lands" if kind == "series" else ""))
    if amount(p.get("context") or "") < 5:
        bad(f"{name}: no \"context\": read the 6 units before and after it, and write what they say and why the part still means the same")
    if not p.get("who"):
        bad(f"{name}: no \"who\": look at a frame of this part and write who speaks")
    lost = sum(b - a for a, b in U.get("lost") or [] if a >= p["start"] - 0.05 and b <= p["end"] + 0.05 and not any(units[k]["s"] - 0.05 <= a <= units[k]["e"] + 0.05 for k in out))
    if lost > 0.15 * p["length"]:
        bad(f"{name}: {lost:.0f} s of voice have no words in the transcript: take another stretch")
    dated = sorted({m.group(0).lower() for m in DATED.finditer(text)})
    if dated and not (p.get("still_true") or "").strip():
        bad(f"{name}: words that can be out of date ({', '.join(dated)}) and no \"still_true\" proof line")
    for a, b, other in seen:
        if min(j, b) >= max(i, a):
            bad(f"{name}: shares sentences with {other}")
    seen.append((i, j, name))
    # What stands on the picture belongs to what is said under it.
    # A label may take the name from the sentences just before the part: "OpenOffice downloads in Italy" over "so they quadrupled".
    if p.get("label") and not shared(key(p["label"]), key(text + " " + " ".join(u["text"] for u in units[max(0, i - 10):i]))):
        bad(f"{name}: no word of the label {p['label']!r} is said in it or just before it")
    if kind != "series" and n < len(F["parts"]) and span[-1]["text"].strip().endswith("?"):
        note(f"{name} ends on a question ({span[-1]['text'][-50:]!r}), so part {n + 1} sounds like its answer. Is it one, from the same talk? If not, change the order")
    if kind == "recap" and not 2 <= amount(p.get("label") or "") <= 6:
        bad(f"{name}: a recap needs a label of 2 to 6 words for each part")
    if kind == "series":
        first = " ".join(u["text"] for u in span if u["s"] <= span[0]["s"] + 8); check_hook(name, p.get("hook"), first, "first", 8)
        if amount(p.get("gives") or "") < 4:
            bad(f"{name}: no \"gives\": what the viewer knows after this part")
        if not last_one and amount(p.get("leaves") or "") < 4:
            bad(f"{name}: no \"leaves\": what is still open, and the next part gives")
ok = [p for p in F["parts"] if "start" in p]
if kind == "series":
    if amount(F.get("story") or "") < 8:
        bad("no \"story\": the whole story in one sentence. When you need two stories to say it, it is not a series: make clips")
    for p, q in zip(ok, ok[1:]):
        gap = q["start"] - p["end"]
        if gap < 0:
            bad(f"{q.get('id')}: comes before {p.get('id')} in the recording: a story keeps its order")
        elif gap > 180:
            bad(f"{q.get('id')}: {gap / 60:.0f} minutes after {p.get('id')}: that is another subject, not the next part of one story")
    if len({p.get("style") for p in ok}) > 1:
        bad("the parts of a series have one style, so that people see that they belong together")
elif ok:
    if not whole[0] <= total <= whole[1]:
        bad(f"the {kind} is {total:.0f} s long ({whole[0]} to {whole[1]} s)")
    # A speaker is heard in a part that they carry: one "no" in the part of somebody else does not count.
    speakers = F.get("speakers") or []; heard_ = {(p.get("who") or [""])[0] for p in ok}; card = F.get("end_card") or {}; about = F.get("hook_about")
    if not speakers:
        bad("no \"speakers\": everybody who carries the recording")
    for s in speakers:
        if s not in heard_:
            bad(f"{s} is in the recording and never speaks in the {kind}: take a part that {s} carries (first in \"who\")")
    if not card.get("title") or not card.get("over"):
        bad("end_card needs \"title\" (the name of the recording) and \"over\" (where all of it is)")
    names = key(" ".join(speakers) + " " + (card.get("title") or "") + " " + (card.get("sub") or "")); hook = F.get("hook") or ""
    if about not in ("first", "whole"):
        bad("hook_about is \"first\" or \"whole\"")
    first = " ".join(u["text"] for u in units if ok[0]["start"] - 0.01 <= u["s"] <= ok[0]["start"] + 6 and u["e"] <= ok[0]["end"] + 0.01); check_hook("the film", hook, first, about, 6)
    count = [int(w) if w.isdigit() else NUMBERS[w] for w in norm(hook) if w in NUMBERS or w.isdigit() and int(w) < 10]
    if about == "whole" and not count and not shared(key(hook), names):
        bad(f"the hook {hook!r} says that it is about the whole recording: it names a speaker, the show, or how many stories follow")
    if about == "whole" and count and kind == "recap" and count[0] != len(ok):
        bad(f"the hook says {count[0]}, and the film has {len(ok)} parts")
    if kind == "recap" and about == "first":
        bad("the hook of a recap is about the whole film (hook_about: whole): the first story is only one of them")
    if amount(F.get("retell") or "") < 6:
        bad("no \"retell\": why somebody would watch it, in one sentence")
    if kind == "recap" and any(q["start"] < p["start"] for p, q in zip(ok, ok[1:])):
        note("the parts are not in the order of the recording: only when a later story is clearly the stronger opening")
    long_way = units[-1]["e"]; places = {int(4 * p["start"] / long_way) for p in ok}
    if len(places) < min(3, len(ok) - 1) and long_way > 900:
        note(f"all parts come from {len(places)} quarter(s) of the recording: is the rest really weaker?")
    if kind == "trailer":
        want = F.get("open") or {}; ans = want.get("answer")
        if amount(want.get("wants") or "") < 4 or not ans:
            bad("no \"open\": what the viewer wants to know at the end (wants), and the units that give it (answer)")
        elif isinstance(ans, list):
            if len(ans) != 2 or any(x not in idx for x in ans):
                bad(f"open.answer {ans}: the first and the last unit of the answer")
            elif any(min(idx[ans[1]], b) >= max(idx[ans[0]], a) for a, b, _ in seen):
                bad("the trailer gives the answer that it wants people to look for: end before it")
if len(F.get("title") or "") > 70:
    bad("the title is longer than 70 characters")
if (U.get("language") or "en")[:2] != "en":
    note("this check knows English words only. Read every part yourself for: a start that points back, words that go out of date, hype")
for line in lines:
    print(line)
for n, p in enumerate(ok, 1):
    print(f"  {n}. {p['from']}-{p['to']} {p['start']:.1f} ({p['length']} s) {', '.join(p.get('who') or [])}: {p['said'][:70]} … {p['said'][-50:]}")
json.dump(F, open(sys.argv[2].replace(".json", ".checked.json"), "w"), indent=1, ensure_ascii=False)
fails = sum(x.startswith("FAIL") for x in lines)
print(f"{'PASS' if not fails else 'FAIL'} {kind}, {len(ok)} parts, {total:.0f} s ({fails} fail, {len(lines) - fails} warn)"); sys.exit(1 if fails else 0)

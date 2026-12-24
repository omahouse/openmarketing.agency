"""A second opinion on the transcript: YouTube's own automatic captions of the same recording. Free, and no account.

usage: python -I second.py <words.json> <source.captions.json>

youtube.py saves the captions beside the video. This adds to words.json, and changes no word:
  events    laughter, with its time (units.py marks these units LAUGH)
  turn      on the first word after a change of speaker (units.py starts a new unit there and marks it >>)
  differ    the places where the two transcripts hear other words: [start, end, ours, theirs]
Neither transcript is always right: at a place in `differ`, take the one that makes sense in the sentence.
"""
import difflib, json, re, sys

STEP = 40.0                                                    # seconds that are compared at a time
FILLER = {"um", "uh", "uhm", "er", "erm", "mm", "hmm", "mhm", "mhmm", "ah", "oh", "yeah", "like", "you", "know", "so", "and", "well", "okay", "ok"}
SAME = {"feet": "ft", "foot": "ft", "percent": "%", "dollars": "$", "dollar": "$", "okay": "ok", "alright": "right", "wanna": "want", "gonna": "going", "gotta": "got", "cause": "because", "em": "them", "yep": "yeah", "versus": "vs"}


def plain(w):
    w = re.sub(r"[^\w%$]+", "", w.lower().replace("’", "'"))
    return SAME.get(w, w)


def second(T, C):
    """T: our transcript, C: {"words": [[time, text], ...]} from youtube.py."""
    ours = [w for s in T["segments"] for w in s["words"] if w["w"].strip()]
    laugh, turns, theirs = [], [], []
    new = False
    for t, x in C["words"]:
        for p in re.findall(r"\[[^\]]*\]|>>|[^\s>\[]+", x):
            if p == ">>":
                new = True
            elif p.startswith("["):
                if re.search(r"laugh", p, re.I):
                    laugh.append(t)
                elif re.fullmatch(r"\[\W*_+\W*\]", p):          # YouTube hides a swear word
                    theirs.append((t, "*", new)); new = False
            elif plain(p):
                theirs.append((t, p, new)); new = False
    for w in ours:
        w.pop("turn", None)
    differ, a = [], 0.0
    end = max([w["e"] for w in ours] + [0.0])
    while a < end:
        A = [w for w in ours if a <= w["s"] < a + STEP]; B = [w for w in theirs if a - 0.8 <= w[0] < a + STEP + 0.8]
        m = difflib.SequenceMatcher(None, [plain(w["w"]) for w in A], [plain(w[1]) for w in B], autojunk=False)
        for tag, i1, i2, j1, j2 in m.get_opcodes():
            if tag == "equal":
                for i, j in zip(range(i1, i2), range(j1, j2)):
                    if B[j][2] and abs(A[i]["s"] - B[j][0]) < 2.5:
                        A[i]["turn"] = True
                continue
            if tag == "replace":
                for i, j in zip(range(i1, i2), range(j1, j2)):
                    if B[j][2] and abs(A[i]["s"] - B[j][0]) < 1.0:
                        A[i]["turn"] = True
            if j1 == 0 and tag != "replace" or j2 == len(B) and tag != "replace" or i1 == i2:
                continue
            x = [plain(w["w"]) for w in A[i1:i2]]; y = [plain(w[1]) for w in B[j1:j2]]
            if tag == "delete" or any(w[1] == "*" for w in B[j1:j2]) or set(x) <= FILLER and set(y) <= FILLER or max(len(x), len(y)) > 8:
                continue
            if "".join(x) == "".join(y) or any(c.isdigit() for c in "".join(x + y)) and difflib.SequenceMatcher(None, "".join(x), "".join(y)).ratio() > 0.7:
                continue                                       # "big wig" and "bigwig", "10 ft" and "10t"
            if difflib.SequenceMatcher(None, "".join(x), "".join(y)).ratio() > 0.85:
                continue                                       # an ending more or less
            differ.append([round(A[i1]["s"], 2), round(A[i2 - 1]["e"], 2), " ".join(w["w"] for w in A[i1:i2]), " ".join(w[1] for w in B[j1:j2])])
        a += STEP
    T["events"] = [e for e in T.get("events") or [] if e.get("by") != "second"] + [{"s": round(t, 2), "e": round(t + 1, 2), "text": "(laughter)", "by": "second"} for t in laugh]
    T["differ"] = differ
    return T, len(ours)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    T, n = second(json.load(open(sys.argv[1])), json.load(open(sys.argv[2])))
    json.dump(T, open(sys.argv[1], "w"), ensure_ascii=False)
    turns = sum(1 for s in T["segments"] for w in s["words"] if w.get("turn"))
    print(f"{len(T['events'])} laughs, {turns} changes of speaker, {len(T['differ'])} places where the two transcripts differ ({n} words)")

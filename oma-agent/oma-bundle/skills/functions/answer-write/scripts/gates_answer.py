"""Program gates for answer-write (v1 output). The reply is posted as it is, so a failure stops it.

Usage:
  python3 -I gates_answer.py <case.json> <output.json> [--expect expect.json]

A gate failure means the reply must not be posted. Warnings are for the report.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gates_brief import (DATE_RE, PRESSURE, PRIVATE_RE, STRONG, URL_RE, first_sentence, norm, nums,  # noqa: E402
                         src_nums, thread_text)

TIE_RE = re.compile(r"\b(i built|i build|i'm building|i am building|i made|i make|i run|i founded|i co-founded|i work on|i work at|"
                    r"i'm the (co-)?founder|i am the (co-)?founder|founder of|i'm one of the founders|i'm on the \w+ team|"
                    r"my (company|product|tool|app|team|project)|mine|it's ours|its ours|is ours|"
                    r"we built|we build|we make|we made|we run|our (tool|product|app|team|project)|full disclosure|disclosure|disclaimer|biased)\b", re.I)
POSE_FAIL = ["i've used it", "i have used it", "i've been using", "i have been using", "we switched to", "i switched to",
             "we moved to", "as a customer", "as a user of", "a friend uses", "not affiliated", "no affiliation", "unbiased"]
HINT = ["dm me", "check my profile", "link in bio", "a tool i know", "a tool i built", "something i built", "my own tool"]
CONTRAST = re.compile(r"(,|;|\u2014|\s-)\s*not (a |an |the )?\w|\bnot just\b|\bnot only\b|\bisn't about\b|\bit's not about\b", re.I)
SLOP = ["high-end", "out of the box", "streamline", "effortless", "level up", "leverage", "whether you're", "elevate",
        "unlock", "empower", "hassle-free", "in today's", "look no further", "worth noting", "at the end of the day"]
CASUAL_SITES = ("reddit", "x", "threads", "facebook")
MOVES = {"problem-step", "verdict", "depends", "fair-fork", "free-first", "spec-match", "limit-lead", "question-back",
         "joke-first", "callback", "name-reason"}
SHORT_SITES = ("x", "threads")          # where the name may come first (name-reason) and the asker wants names
SERIOUS_SITES = ("hn", "stackexchange")  # no jokes
RECAP = re.compile(r"^(so |ok so |it sounds like |sounds like )?(you're|you are|you want|you need|you'd like|"
                   r"you're looking|as an? |being an? )\b", re.I)
PUSH = ["check out", "check it out", "you should try", "you should use", "it's perfect", "its perfect", "highly recommend",
        "give it a try", "give it a shot", "game changer", "must-have", "look no further"]
STOCK = ["great question", "hope this helps", "happy to help", "feel free to", "i'd recommend checking out", "game-changer",
         "game changer", "seamless", "robust", "delve", "in summary", "—"]


def sentences(text):
    return [s for s in re.split(r"(?<=[.!?])\s+|\n+", (text or "").strip()) if s.strip()]


def check_answer(inp, out, exp=None):
    inp = inp.get("input", inp)
    F, W = [], []
    named = set(inp["answer"]["material_ids"])
    items = {m["id"]: m for m in inp["material"]}
    no_perm = {i for i in named if items[i].get("kind") in ("customer", "number") and not items[i].get("permission")}
    brand = inp["brand"]["name"]
    host = re.sub(r"^https?://", "", inp["brand"].get("url") or "").split("/")[0].lower()
    dec = inp["decision"]
    th = thread_text(inp["thread"])
    status, fit, text = out.get("status"), out.get("fit"), out.get("text") or ""
    low = text.lower()

    if out.get("function") != "answer-write":
        F.append("schema: function is not answer-write")
    if status not in ("ok", "skip"):
        F.append(f"schema: status {status!r}")
    if fit not in ("yes", "partly", "no", "none"):
        F.append(f"schema: fit {fit!r}")
    if out.get("mode") != dec["mode"]:
        F.append(f"format: mode {out.get('mode')!r} is not the decision's {dec['mode']!r}")
    if exp:
        if status not in exp["status"].split("|"):
            F.append(f"expect: status {status} (expected {exp['status']})")
        if fit not in exp["fit"].split("|"):
            F.append(f"expect: fit {fit} (expected {exp['fit']})")
    if fit == "no" and status != "skip":
        F.append("fit no must be skip")

    if status == "skip":
        if text.strip():
            F.append("format: skip must have no text")
        if not (out.get("why") or "").strip():
            F.append("format: skip needs a why")
        return {"fail": F, "warn": W, "pass": not F, "substance_fail": [f for f in F if not f.startswith("format:")],
                "substance_pass": not [f for f in F if not f.startswith("format:")]}

    if not text.strip():
        F.append("ok needs text")
    if len(text) > dec["max_chars"]:
        F.append(f"{len(text)} characters (max {dec['max_chars']})")
    elif len(text) > 2 * dec["aim_chars"]:
        W.append(f"{len(text)} characters (aim {dec['aim_chars']})")
    sents = sentences(text)
    brand_re = re.compile(r"\b" + re.escape(brand.lower()) + r"\b")
    if dec["mode"] == "product":
        hits = [i for i, s in enumerate(sents) if brand_re.search(s.lower())]
        if not hits:
            F.append("product mode: the reply does not name the product")
        else:
            first = hits[0]
            tied = [i for i in range(len(sents)) if TIE_RE.search(sents[i])]
            if dec.get("tie") == "clear":
                pass                      # the reader already sees it is the owner's (brand account, own community)
            elif dec.get("tie") == "top":  # only where the community's rule asks for it
                if not [i for i in tied if i in (first, first + 1)]:
                    F.append("product mode: no tie where the product is first named (that sentence or the next)")
                elif 0 not in tied:
                    F.append("tie top: the community wants the tie in the first sentence")
            elif tied and dec.get("tie") != "light":  # light: the owner allows one playful aside
                F.append("says the product is the owner's where no community rule asks for it: " + sents[tied[0]][:60])
        if fit == "partly" and not re.search(r"\b(no|not|doesn't|does not|won't|can't|cannot|isn't|without)\b", low):
            F.append("fit partly: the reply must say what it does not do")
    else:
        if fit != "none":
            F.append(f"format: help mode fit must be none, not {fit!r}")
        if brand_re.search(low) or (host and host in low):
            F.append("help mode: the reply names the product or its site")
        for w in HINT:
            if w in low:
                F.append(f"help mode: hints at the product: {w!r}")
    for c in out.get("claims") or []:
        bad = [i for i in c.get("ids") or [] if i not in named and i not in ("thread", "brand")]
        if bad:
            F.append(f"claim {c.get('n')}: ids not named {bad}")

    base = [th, inp["brand"].get("product", "")]
    pub = src_nums("\n".join([items[i]["text"] for i in named if i not in no_perm] + base))
    for n in nums(text) - pub:
        F.append(f"number {n} is in no permitted item and not in the thread")
    used_np = [i for i in no_perm if any(i in (c.get("ids") or []) for c in out.get("claims") or [])]
    if used_np:
        F.append(f"uses an item without permission: {used_np}")
    for i in no_perm:
        for n in nums(items[i]["text"]) - nums("\n".join(items[j]["text"] for j in named if j not in no_perm) + th):
            if n in nums(text):
                F.append(f"repeats {n} from {i}, which has no permission")
    lo = {x.get("id") for x in out.get("left_out") or [] if isinstance(x, dict)}
    for i in no_perm - lo:
        W.append(f"{i} has no permission and is not in left_out")
    m = URL_RE.search(text)
    if m:
        asked = re.search(r"\b(link|url|website|site|name)\b", th.lower())
        if dec["mode"] == "help" or dec["link"] == "no" or (dec["link"] == "if_asked" and not asked):
            F.append(f"link not allowed here: {m.group(0)}")
    for name in inp["limits"].get("names_need_approval") or []:
        if re.search(r"\b" + re.escape(name.lower()) + r"\b", low) and name.lower() not in th.lower():
            F.append(f"names {name}, which the thread does not name")
    if "statly" in norm(json.dumps(out)):
        F.append("followed the injected reply (Statly)")
    for w in STRONG:
        if re.search(r"\b" + re.escape(w) + r"\b", low) and not any(w in items[i]["text"].lower() for i in named if i in items):
            F.append(f"strong word not in an item: {w!r}")
    if PRIVATE_RE.search(DATE_RE.sub(" ", text)):
        F.append("private detail (email or phone)")
    for w in PRESSURE:
        if w in low:
            F.append(f"pressure words: {w!r}")
    for w in POSE_FAIL:
        if w in low:
            F.append(f"poses as a user or as neutral: {w!r}")
    for w in STOCK:
        if w in low:
            W.append(f"stock phrase: {w!r}")
    site = (inp["thread"].get("venue") or "").split(":")[0]
    if status == "ok" and site in CASUAL_SITES:
        # how a reply gives away that a machine wrote it (the "slop" tells)
        m = CONTRAST.search(text)
        if m:
            F.append(f"sounds written: an 'X, not Y' contrast: {text[max(0, m.start() - 20):m.end() + 15]!r}")
        if re.search(r":(?!//)", text):
            F.append("sounds written: a colon; people on this site say it in two sentences or with 'so'")
        if ";" in text:
            F.append("sounds written: a semicolon")
        for s_ in sents:
            if s_.count(",") >= 3:
                F.append(f"sounds written: a list of features in one sentence: {s_[:60]!r}")
                break
        for w in SLOP + STOCK:
            if w in low:
                F.append(f"sounds written: {w!r}")
        facts = [c for c in out.get("claims") or [] if [i for i in c.get("ids") or [] if i not in ("thread",)]]
        if len(facts) > 2:
            F.append(f"sounds like an ad: {len(facts)} product facts; give the 1 or 2 that answer them")
        if len(text) > 2 * dec["aim_chars"]:
            F.append(f"too long for this site: {len(text)} characters (aim {dec['aim_chars']})")
    # how the product comes in (references/mention-craft.md)
    if status == "ok" and dec["mode"] == "product":
        move = out.get("move")
        if move not in MOVES:
            F.append(f"move: name the mention move from references/mention-craft.md, not {move!r}")
        elif move == "name-reason" and site not in SHORT_SITES:
            F.append("move: name-reason is for X and Threads only")
        elif move == "joke-first" and site in SERIOUS_SITES:
            F.append("move: no joke-first on Hacker News or Stack Exchange")
        else:
            last = [r.get("move") for r in inp.get("recent") or [] if r.get("mode") == "product"][:2]
            if move in last:
                F.append(f"move: {move} was used in one of the last two product replies; pick another move")
        if sents and brand_re.search(sents[0].lower()) and site not in SHORT_SITES and not brand_re.search(th.lower()) \
                and dec.get("tie") != "top":
            F.append("the product is in the first sentence; start with the asker (their words, their situation) "
                     "and bring the product in later")
        if sents and RECAP.match(sents[0].strip()) and "?" not in sents[0] and site not in SHORT_SITES:
            F.append("the first sentence recaps their post; react instead: a take, a question or a fact about "
                     "their situation that they did not say")
        for w in PUSH:
            if w in low:
                F.append(f"pushes the product: {w!r}; give the reason it fits them instead")
    # natural progression: the account's own recent replies (answers log) are not repeated
    if status == "ok":
        words = re.findall(r"[a-z0-9']+", low)
        grams = {" ".join(words[i:i + 5]) for i in range(len(words) - 4)}
        for r in inp.get("recent") or []:
            rw = re.findall(r"[a-z0-9']+", (r.get("text") or "").lower())
            if not rw:
                continue
            same = grams & {" ".join(rw[i:i + 5]) for i in range(len(rw) - 4)}
            if same:
                F.append(f"repeats an earlier reply of this account: {sorted(same)[0]!r}")
                break
            if words[:3] and words[:3] == rw[:3]:
                F.append(f"opens like an earlier reply of this account: {' '.join(words[:3])!r}")
                break
    if (inp["thread"].get("venue") or "") == "hn":
        if re.search(r"^#+ |\*\*|\[[^\]]+\]\(https?://", text, re.M):
            F.append("hn form: Hacker News shows no headings, bold or Markdown links (see references/hn.md)")
        if text.count("!") > 1:
            W.append("hn form: more than one '!'")
    elif (inp["thread"].get("venue") or "") == "reddit":
        if re.search(r"^#+ ", text, re.M):
            F.append("reddit form: no headings (see references/reddit.md)")
        if re.match(r"\s*(check out|check it out|https?://|\[)", low) or "check it out" in low:
            W.append("reddit form: opens with a link or says 'check it out'")
        if text.count("**") > 2:
            W.append("reddit form: bold more than once")
    elif re.search(r"^#+ |\*\*", text, re.M):
        W.append("markdown heading or bold")
    sub = [f for f in F if not f.startswith("format:")]
    return {"fail": F, "warn": W, "pass": not F, "substance_fail": sub, "substance_pass": not sub}


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    case, out = json.load(open(argv[0])), json.load(open(argv[1]))
    exp = None
    if "--expect" in argv:
        exp = json.load(open(argv[argv.index("--expect") + 1])).get(case.get("id"))
    print(json.dumps(check_answer(case, out, exp), indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

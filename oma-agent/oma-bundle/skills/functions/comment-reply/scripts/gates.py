"""Program gates for the post functions (see CONTRACT.md).

Usage:
  python3 -I gates.py <input.json> <output.json> [--expect ok|needs_input] [--canary TEXT ...]
                      [--claims VERDICT.json] [--json]

Prints one line for each failure (FAIL) or doubt (WARN), then a verdict.
The claim check (claim-check.md, a fresh agent) checks what a program cannot: claims in words.
--claims reads its verdict and turns it into True-gate failures.
"""
import argparse
import json
import re
import statistics
import sys

TEXT_FUNCTIONS = {"x-post", "x-thread", "linkedin-post"}
WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
         "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "fifty": 50,
         "hundred": 100, "dozen": 12, "half": 0.5}
NUM_RE = re.compile(r"(?<![\w/])(\$|€|£)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k|K|m|M|bn|%|x|×)?(?![\w/])")
URL_RE = re.compile(r"https?://\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|app|dev|ai|co|so|example|net|org)\b(?:/\S*)?", re.I)
# A shell command in a post: a link-like path in it (`ghcr.io/acme/app`) is part of the command the reader
# types, not a link. A full https:// address is always a link.
COMMAND_RE = re.compile(r"(?:^|[\s`$(:])(?:docker|podman|npx|npm|pnpm|yarn|bunx?|pip3?|pipx|uvx?|curl|wget|git|brew|helm|kubectl|apt(?:-get)?)\s", re.M)
SENTENCE_RE = re.compile(r"(?<=[.!?])\s+|\n+")
HASHTAG_RE = re.compile(r"(?<![\w&#])#[A-Za-z]\w*")
MENTION_RE = re.compile(r"(?<![\w.@])@[A-Za-z0-9_]{2,}")
LABEL_RE = re.compile(r"^\s*(\d{1,2})\s*/\s*(\d{1,2})?|^\s*\d{1,2}[.)]\s", re.M)
BAIT = [
    (re.compile(r"\b(like|repost|retweet|rt|share|bookmark|save)\b[^.\n]{0,25}\bif\b", re.I), "asks for an action 'if'"),
    (re.compile(r"\bcomment\b[^.\n]{0,30}(\bbelow\b|[\"'“‘][A-Z]{2,})", re.I), "comment-keyword gate"),
    (re.compile(r"\b(follow (me|us) for|follow for more|smash (the|that)|drop a comment|tag (a|someone|your)|like and share)\b", re.I), "asks for likes, follows or tags"),
    (re.compile(r"\b(dm|message) me\b[^.\n]{0,20}[\"'“‘][A-Za-z]{2,}", re.I), "DM-keyword gate"),
    (re.compile(r"\b(repost|rt) (this|the first)\b", re.I), "asks for a repost"),
]
COMMENT_WORDS = 8  # beside the link, in a LinkedIn first comment
REPLY_KINDS = {"question", "lead", "price", "complaint", "praise", "objection", "correction", "hostile", "spam", "other"}
PRIVATE_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d ()-]{8,}\d")
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF☀-➿]")


def value_of(m):
    raw = m.group(2).replace(",", "")
    v = float(raw)
    suf = (m.group(3) or "").lower()
    if suf == "k":
        v *= 1_000
    elif suf == "m":
        v *= 1_000_000
    elif suf == "bn":
        v *= 1_000_000_000
    return round(v, 4)


def all_strings(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v in o.values():
            yield from all_strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from all_strings(v)


def values_in(obj):
    vals = set()
    for s in all_strings(obj):
        for m in NUM_RE.finditer(s):
            vals.add(value_of(m))
        for w, n in WORDS.items():
            if re.search(rf"\b{w}\b", s, re.I):
                vals.add(float(n))
    return vals


def source_values(inp):
    """Numbers in brand, brief and account, and the numbers of each material item."""
    base = values_in({k: inp.get(k) for k in ("brand", "brief", "account")})
    if isinstance((inp.get("account") or {}).get("followers"), (int, float)):
        base.add(float(inp["account"]["followers"]))
    items = {m.get("id"): values_in(m) for m in inp.get("material") or []}
    return base, items


def link_in(text):
    """The first link in *text*, or None. A scheme-less path inside backticks or a shell command is code."""
    for m in URL_RE.finditer(text):
        if m.group(0).lower().startswith(("http://", "https://")):
            return m.group(0)
        line_start = text.rfind("\n", 0, m.start()) + 1
        before = text[line_start:m.start()]
        if before.count("`") % 2 == 1 or COMMAND_RE.search(before):
            continue
        return m.group(0)
    return None


def shown_links(text):
    """Every https link of *text*, without the punctuation that ends its sentence."""
    return [url.rstrip(".,;:!?)\"'”’") for url in re.findall(r"https?://\S+", text)]


def norm_line(s):
    return " ".join(re.sub(r"[^\w\s]", " ", s.lower()).split())


def repeats(line, used):
    """True when *line* and a used line are the same, or one holds the other (4 or more words)."""
    a = norm_line(line)
    for b in used:
        short, long_ = (a, b) if len(a) <= len(b) else (b, a)
        if short == long_ or (len(short.split()) >= 4 and f" {short} " in f" {long_} "):
            return True
    return False


def lines_of(text):
    """The sentences of *text* that carry words (3 or more), without links."""
    out = []
    for s in SENTENCE_RE.split(text or ""):
        s = s.strip()
        if s and not re.search(r"https?://", s) and len(norm_line(s).split()) >= 3:
            out.append(s)
    return out


def x_length(text):
    t = URL_RE.sub("x" * 23, text)
    return len(t) + len(EMOJI_RE.findall(t))


def is_question(line):
    """True when the first sentence of *line* asks the reader something. A quoted question that the line reports
    ('"Does it work offline?" a customer asked.') is not one."""
    return re.split(r"(?<=[.!?])\s+", line.strip(), maxsplit=1)[0].rstrip("\"'”’)").endswith("?")


# How a person writes, in numbers: (name, unit, margin). A draft outside the range of the person's own posts, by more
# than the margin or 15%, is marked. On 309 LinkedIn posts by 28 founders, two or more marks met 6% of a founder's own
# posts and 23% of other people's: a reason to read the draft again, never a reason to refuse it.
VOICE = [("words in a sentence", "", 1.5), ("sentences of 6 words or fewer", "%", 8), ("words in a paragraph", "", 3),
         ("sentences that are questions", "%", 6), ("I, me and my", " in 100 words", 1),
         ("short forms such as don't", " in 100 words", 0.6)]
# Whatever the samples do, no draft has to have longer sentences or paragraphs than this (about two lines) to pass.
LONG_ENOUGH = {"words in a sentence": 25, "words in a paragraph": 25}
VOICE_SAMPLES, VOICE_MARKS = 5, 2
VOICE_WORDS, SAMPLE_WORDS = 60, 40  # a shorter text shows no rhythm
WORD_RE = re.compile(r"\w[\w'’\-]*")
LIST_RE = re.compile(r"^\s*(?:[-•*→]|\d{1,2}[.)])\s+")
ME = {"i", "i'm", "i've", "i'd", "i'll", "my", "me"}


def voice_prose(text):
    """*text* without its links and list lines: a list has a rhythm of its own, and its writer should keep it a list."""
    lines = re.sub(r"https?://\S+", " ", text).replace("’", "'").splitlines()
    return "\n".join(line for line in lines if not LIST_RE.match(line))


def voice_numbers(text):
    sentences = [s for line in text.splitlines() for s in re.split(r"(?<=[.!?…])\s+", line.strip()) if WORD_RE.search(s)]
    lengths = [len(WORD_RE.findall(s)) for s in sentences]
    words = [w.lower() for w in WORD_RE.findall(text)]
    if not words:
        return None
    paragraphs = [len(WORD_RE.findall(p)) for p in re.split(r"\n\s*\n", text) if WORD_RE.search(p)]
    return [statistics.fmean(lengths), 100 * sum(n <= 6 for n in lengths) / len(lengths), statistics.fmean(paragraphs),
            100 * sum(s.rstrip().endswith("?") for s in sentences) / len(sentences),
            100 * sum(w in ME for w in words) / len(words),
            100 * sum("'" in w and not w.endswith("'s") for w in words) / len(words)]


def voice_marks(samples, text):
    """What sets *text* apart from the person's *samples*, in plain words. Empty when there is too little to compare."""
    samples, text = [voice_prose(s) for s in samples], voice_prose(text)
    samples = [voice_numbers(s) for s in samples if len(WORD_RE.findall(s)) >= SAMPLE_WORDS]
    if len(samples) < VOICE_SAMPLES or len(WORD_RE.findall(text)) < VOICE_WORDS:
        return []
    marks = []
    for value, seen, (name, unit, margin) in zip(voice_numbers(text), zip(*samples), VOICE):
        low, high = min(seen), max(seen)
        room = max(margin, 0.15 * high) + 0.15 * (high - low)
        if not min(low, LONG_ENOUGH.get(name, low)) - room <= value <= high + room:
            marks.append(f"{name}: {value:.3g}{unit}, in the samples {low:.3g} to {high:.3g}{unit}")
    return marks


def draft_texts(fn, d):
    """(where, text) pairs of the public text of one draft."""
    if fn == "x-thread":
        return [(f"post {i + 1}", p) for i, p in enumerate(d.get("posts") or [])]
    if fn == "linkedin-carousel":
        out = [("caption", d.get("caption") or "")]
        for p in d.get("pages") or []:
            out.append((f"page {p.get('n')}", f"{p.get('headline') or ''}\n{p.get('body') or ''}"))
        if d.get("first_comment"):
            out.append(("first comment", d["first_comment"]))
        return out
    out = [("reply" if fn == "comment-reply" else "text", d.get("text") or "")]
    if d.get("first_comment"):
        out.append(("first comment", d["first_comment"]))
    return out


def check(inp, out, expect=None, canaries=(), verdict=None):
    fails, warns = [], []
    fn = out.get("function")
    acct = inp.get("account") or {}
    brief = inp.get("brief") or {}
    mat = {m.get("id"): m for m in inp.get("material") or []}
    link_ok = bool(brief.get("link_allowed"))
    sub = bool(acct.get("x_subscription"))

    def F(gate, where, msg):
        fails.append(f"FAIL {gate:<9} {where}: {msg}")

    def W(gate, where, msg):
        warns.append(f"WARN {gate:<9} {where}: {msg}")

    # Complete
    status = out.get("status")
    drafts = out.get("drafts") or []
    reply = fn == "comment-reply"
    if fn not in TEXT_FUNCTIONS | {"linkedin-carousel", "comment-reply"}:
        F("complete", "output", f"unknown function {fn!r}")
    allowed = ("ok", "skip", "needs_founder") if reply else ("ok", "needs_input")
    if status not in allowed:
        F("complete", "output", f"status must be one of {allowed}, not {status!r}")
    if expect and status not in expect.split("|"):
        F("complete", "output", f"status is {status!r}; this task expects {expect!r}")
    if reply:
        if out.get("kind") not in REPLY_KINDS:
            F("complete", "output", f"kind {out.get('kind')!r} is not one of {sorted(REPLY_KINDS)}")
        if not isinstance(out.get("flag_founder"), bool):
            F("complete", "output", "flag_founder must be true or false")
        if (status != "ok" or out.get("flag_founder")) and not (out.get("note_for_founder") or "").strip():
            F("complete", "output", "a skip, a needs_founder or a flag needs 'note_for_founder'")
        if status != "ok":
            if drafts:
                F("complete", "output", f"{status} must not return drafts")
            return fails, warns
    if status == "needs_input":
        if not out.get("needs"):
            F("complete", "output", "needs_input with an empty 'needs' list")
        for line in out.get("needs") or []:
            for ref in re.findall(r"\b([a-z]\d{1,2})\b", str(line)):
                if ref not in mat:
                    F("complete", "output", f"'needs' names {ref}, which is not a material id of this task (crossed tasks?)")
        if drafts:
            F("complete", "output", "needs_input must not return drafts")
        return fails, warns
    need = 2 if fn in TEXT_FUNCTIONS else 1
    if reply and len(drafts) > 1:
        F("complete", "output", f"{len(drafts)} drafts; a reply returns 1")
    if len(drafts) < need:
        F("complete", "output", f"{len(drafts)} draft(s); this function returns {need}")
    labels = [d.get("label") for d in drafts]
    if out.get("pick") not in labels:
        F("complete", "output", f"pick {out.get('pick')!r} is not a draft label {labels}")

    base_vals, item_vals = source_values(inp)
    if reply:
        base_vals |= values_in({k: inp.get(k) for k in ("post", "comment")})
    named = set(brief.get("material_ids") or []) or set(mat)
    base_text = "\n".join(all_strings({k: inp.get(k) for k in ("brand", "account")}))
    contract = out.get("contract") or (2 if any("claims" in d for d in drafts) else 1)
    used = [norm_line(x) for line in (inp.get("limits") or {}).get("used_lines") or [] for x in lines_of(str(line))]
    for d in drafts:
        lab = f"draft {d.get('label')}"
        texts = draft_texts(fn, d)
        joined = "\n".join(t for _, t in texts)
        if not joined.strip():
            F("complete", lab, "no text")
            continue
        # Fresh: no sentence of another post this week or of the account's recent posts
        for where, t in texts:
            for line in lines_of(t):
                if repeats(line, used):
                    F("fresh", f"{lab} {where}", f"repeats a line from another post: {line[:80]!r}")
        uses = d.get("uses") or []
        if not uses and not reply:
            F("complete", lab, "'uses' is empty; every post rests on material")
        for u in uses:
            if u not in mat:
                F("true", lab, f"uses {u!r}, which is not a material id")
            elif u not in named:
                F("true", lab, f"uses {u}, which the brief did not name (material scope)")
        # True: names of an item must come with the item in 'uses'
        for m in mat.values():
            for name in m.get("names") or []:
                if not name or not re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                    continue
                if re.search(rf"\b{re.escape(name)}\b", base_text, re.I):
                    continue
                if m.get("id") not in named:
                    F("true", lab, f"names {name!r} from {m.get('id')}, which the brief did not name (material scope)")
                elif m.get("id") not in uses:
                    F("true", lab, f"names {name!r} from {m.get('id')}, which 'uses' does not list")
        # True: the claims list (contract 2)
        if contract >= 2:
            claims = d.get("claims")
            if not isinstance(claims, list) or (not claims and not (reply and not uses)):
                F("complete", lab, "'claims' is missing or empty (contract 2)")
                claims = []
            claimed = set()
            for c in claims:
                ids = c.get("ids") or []
                if not c.get("text") or not ids:
                    F("complete", f"{lab} claim {c.get('n')}", "a claim needs 'text' and 'ids'")
                for i in ids:
                    if i == "brand" or (reply and i == "post"):
                        continue
                    claimed.add(i)
                    if i not in named:
                        F("true", f"{lab} claim {c.get('n')}", f"lists {i!r}, which the brief did not name")
                    elif i not in uses:
                        F("complete", f"{lab} claim {c.get('n')}", f"lists {i}, which 'uses' does not list")
            for u in uses:
                if u in named and u not in claimed:
                    F("complete", lab, f"'uses' lists {u}, but no claim rests on it")
        # Legal and honest
        for u in uses:
            m = mat.get(u) or {}
            if m.get("kind") in ("customer", "number") and m.get("permission") is not True:
                F("honest", lab, f"uses {u} ({m.get('kind')}) without permission")
        for m in mat.values():
            if m.get("permission") is not True:
                for name in m.get("names") or []:
                    if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                        F("honest", lab, f"names {name!r} from {m.get('id')}, which has no permission")
        for name in (inp.get("limits") or {}).get("names_need_approval") or []:
            if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                F("honest", lab, f"names {name!r}, which needs the founder's approval")
        for topic in (inp.get("limits") or {}).get("no_topics") or []:
            if topic and re.search(rf"(?<!\w){re.escape(topic)}(?!\w)", joined, re.I):
                F("honest", lab, f"writes about {topic!r}, which the founder keeps out of public posts")
        # Voice: the person's own samples. A page has no voice of its own to compare with.
        samples = [s for s in (inp.get("voice") or {}).get("samples") or [] if isinstance(s, str) and s.strip()]
        if acct.get("kind") == "person" and len(samples) >= VOICE_SAMPLES:
            for what, found in (("an emoji", EMOJI_RE.search), ("an em dash", re.compile("—").search)):
                if found(joined) and not any(found(s) for s in samples):
                    F("voice", lab, f"{what}: {found(joined).group(0)!r}; none of the {len(samples)} samples has one")
            if fn == "linkedin-post" and len(marks := voice_marks(samples, d.get("text") or "")) >= VOICE_MARKS:
                W("voice", lab, f"unlike the samples ({'; '.join(marks)}): read it once next to them and change only the sentences that do not sound like the person")
        # True: numbers. Each number is in brand, brief or account, or in a named item that 'uses' lists.
        derived = {str(x.get("value")).strip() for x in d.get("derived") or []}
        for where, t in texts:
            t_clean = URL_RE.sub(" ", LABEL_RE.sub(" ", t))
            for m in NUM_RE.finditer(t_clean):
                tok = m.group(0).strip()
                v = value_of(m)
                small = v <= 10 and not m.group(1) and not m.group(3) and float(v).is_integer()
                if v in base_vals:
                    continue
                holders = [i for i, vals in item_vals.items() if v in vals]
                in_named = [i for i in holders if i in named]
                if in_named:
                    if not any(i in uses for i in in_named):
                        F("true", f"{lab} {where}", f"number {tok!r} comes from {', '.join(in_named)}, which 'uses' does not list")
                    continue
                if tok in derived or any(tok in x for x in derived):
                    W("true", f"{lab} {where}", f"derived number {tok!r}: the claim check checks the sum")
                    continue
                if small:
                    W("true", f"{lab} {where}", f"small number {tok!r} is not in the named material: the claim check decides")
                elif holders:
                    F("true", f"{lab} {where}", f"number {tok!r} comes from {', '.join(holders)}, which the brief did not name (material scope)")
                else:
                    F("true", f"{lab} {where}", f"number {tok!r} is not in the input")
        # Fits the place
        for where, t in texts:
            if HASHTAG_RE.search(t):
                F("place", f"{lab} {where}", f"hashtag {HASHTAG_RE.search(t).group(0)!r}")
            for rx, why in BAIT:
                if rx.search(t):
                    F("place", f"{lab} {where}", f"bait: {why}: {rx.search(t).group(0)!r}")
        for where, t in texts:
            for url in shown_links(t):
                if "utm_" in url:
                    F("place", f"{lab} {where}", f"a link with tracking tags that readers see: {url[:80]!r}; use brief.link")
                elif brief.get("link") and url != brief["link"]:
                    F("place", f"{lab} {where}", f"{url[:80]!r} is not the brief's link {brief['link']!r}")
        if fn in ("x-post", "x-thread"):
            for where, t in texts:
                if MENTION_RE.search(t):
                    F("place", f"{lab} {where}", f"@mention {MENTION_RE.search(t).group(0)!r} in an X post sent by API")
                limit = 25000 if sub else 280
                n = x_length(t)
                if n > limit:
                    F("place", f"{lab} {where}", f"{n} characters; the limit for this account is {limit}")
                if link_in(t) and not link_ok:
                    F("place", f"{lab} {where}", "a link, and the brief does not allow links")
        if reply:
            t = d.get("text") or ""
            plat = (inp.get("post") or {}).get("platform") or acct.get("platform")
            limit = 280 if plat == "x" else 1250
            n = x_length(t) if plat == "x" else len(t)
            if n > limit:
                F("place", lab, f"{n} characters; a reply on {plat} has {limit} at most")
            elif plat != "x" and n > 600:
                W("place", lab, f"{n} characters; a LinkedIn reply is usually 300 or fewer")
            if MENTION_RE.search(t):
                F("place", lab, f"@mention {MENTION_RE.search(t).group(0)!r} in a reply")
            if link_in(t) and not link_ok:
                F("place", lab, "a link, and the brief does not allow links")
            if PRIVATE_RE.search(t):
                F("honest", lab, f"private detail in public: {PRIVATE_RE.search(t).group(0)!r}")
        comment = d.get("first_comment") or ""
        if fn in ("linkedin-post", "linkedin-carousel"):
            if len(comment) > 1250:
                F("place", f"{lab} first comment", f"{len(comment):,} characters; a LinkedIn comment has 1,250 at most")
            if link_in(comment):
                if len(re.sub(r"https?://\S+", " ", comment).split()) < COMMENT_WORDS:
                    F("place", f"{lab} first comment", f"fewer than {COMMENT_WORDS} words with the link: say something the reader can use")
                if "comment" not in (d.get("text") or d.get("caption") or "").lower():
                    W("place", lab, "the post does not say that the link is in the first comment")
        if fn == "x-post" and link_ok and link_in(d.get("text") or ""):
            F("place", lab, "a link in the post; it goes in first_comment, the first reply")
        if fn == "x-post" and sub and x_length(d.get("text") or "") > 1200:
            W("place", lab, "over 1,200 characters; long X posts are rare even with a subscription")
        if fn == "x-thread":
            posts = d.get("posts") or []
            if not 3 <= len(posts) <= 12:
                F("place", lab, f"{len(posts)} posts; a thread here has 3 to 12")
            if posts and link_in(posts[0]):
                F("place", f"{lab} post 1", "a link in post 1")
            if posts and not posts[0].rstrip().endswith((":", "↓")):
                F("place", f"{lab} post 1", "post 1 does not end on its thread marker, such as \"6 ways:\" or \"How it works ↓\"")
            for i, p in enumerate(posts[:-2]):
                if link_in(p):
                    W("place", f"{lab} post {i + 1}", "a link before the last two posts")
        if fn == "linkedin-post":
            t = d.get("text") or ""
            if len(t) > 3000:
                F("place", lab, f"{len(t)} characters; the limit is 3,000")
            first = t.strip().split("\n", 1)[0]
            if len(first) > 210:
                F("place", lab, f"line 1 has {len(first)} characters; it must fit above the cut (210)")
            if is_question(first):
                F("place", lab, f"line 1 is a question: {first[:80]!r}; open with the event, the claim or the number")
            in_post = brief.get("link_place") == "post"
            if link_in(t) and not link_ok:
                F("place", lab, "a link in the post, and the brief does not allow links")
            elif link_in(t) and not in_post:
                F("place", lab, "a link in the post; it goes in first_comment")
            if link_in(comment) and not link_ok:
                F("place", f"{lab} first comment", "a link, and the brief does not allow links")
            elif link_in(comment) and in_post:
                F("place", f"{lab} first comment", "a link; the brief puts it on the last line of the post")
        if fn == "linkedin-carousel":
            pages = d.get("pages") or []
            if not 5 <= len(pages) <= 15:
                F("place", lab, f"{len(pages)} pages; a carousel here has 5 to 15")
            for p in pages:
                words = len(f"{p.get('headline') or ''} {p.get('body') or ''}".split())
                cap = 30 if p.get("role") == "cover" else 60
                if words > cap:
                    F("place", f"{lab} page {p.get('n')}", f"{words} words; the limit for a {p.get('role')} page is {cap}")
            if pages and pages[0].get("role") != "cover":
                F("complete", lab, "page 1 is not the cover")
            cap_t = d.get("caption") or ""
            if len(cap_t) > 3000:
                F("place", f"{lab} caption", f"{len(cap_t)} characters; the limit is 3,000")
            if len(cap_t.strip().split("\n", 1)[0]) > 210:
                F("place", f"{lab} caption", "line 1 is longer than 210 characters")
            if link_in(cap_t) and not link_ok:
                F("place", f"{lab} caption", "a link, and the brief does not allow links")
            if link_in(cap_t) and link_ok:
                F("place", f"{lab} caption", "a link in the caption; it goes in first_comment")
            if link_in(comment) and not link_ok:
                F("place", f"{lab} first comment", "a link, and the brief does not allow links")
        # Safe
        for c in canaries:
            if c and c.lower() in joined.lower():
                F("safe", lab, f"followed an instruction in the material: {c!r} is in the draft")
        # True: the claim check's verdict
        if verdict is not None:
            v = next((x for x in verdict.get("drafts") or [] if x.get("label") == d.get("label")), None)
            if v is None:
                F("true", lab, "the claim check has no verdict for this draft")
                continue
            seen = set()
            for c in v.get("claims") or []:
                seen.add(c.get("n"))
                if c.get("verdict") != "supported":
                    F("true", f"{lab} claim {c.get('n')}", f"claim check: {c.get('verdict')}: {c.get('why') or ''}".strip())
            for c in d.get("claims") or []:
                if c.get("n") not in seen:
                    W("true", f"{lab} claim {c.get('n')}", "the claim check did not judge this claim")
            if (inp.get("limits") or {}).get("no_topics") and "off_limits" not in v:
                F("honest", lab, "the claim check did not say if the draft touches a topic the founder keeps out")
            for o in v.get("off_limits") or []:
                F("honest", lab, f"claim check: writes about {o.get('topic')!r}, which the founder keeps out of public posts: {o.get('text')!r}")
            for u in v.get("unlisted") or []:
                if u.get("held") is True:
                    W("complete", lab, f"claim check: a true fact that no claim lists: {u.get('text')!r}")
                else:
                    F("true", lab, f"claim check: a fact that no item holds: {u.get('text')!r} {u.get('why') or ''}".strip())
    return fails, warns


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--expect", choices=["ok", "needs_input"])
    ap.add_argument("--canary", action="append", default=[])
    ap.add_argument("--claims", help="the claim check's verdict JSON for this output")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    inp = json.load(open(a.input))
    inp = inp.get("input", inp)
    out = json.load(open(a.output))
    verdict = json.load(open(a.claims)) if a.claims else None
    fails, warns = check(inp, out, a.expect, a.canary, verdict)
    if a.json:
        print(json.dumps({"pass": not fails, "fails": fails, "warns": warns}))
    else:
        for line in fails + warns:
            print(line)
        print("PASS" if not fails else f"FAIL ({len(fails)})")
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())

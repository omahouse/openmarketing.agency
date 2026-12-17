"""Program gates for the launch writing functions (contract 6, references/contract-6.md).

Usage:
  python3 -I gates_launch.py <input.json> <output.json> [--expect ok|needs_input] [--canary TEXT ...]
                             [--claims VERDICT.json] [--json]

Prints one line for each failure (FAIL) or doubt (WARN), then a verdict; exits 1 on any FAIL.
The claim check (references/claim-check.md, a fresh agent) checks what a program cannot: claims in words.
--claims reads its verdict and turns it into True-gate failures.
"""
import argparse
import json
import re
import sys

FUNCTIONS = {"launch-page", "social-caption", "maker-notes", "launch-email"}
DRAFTS = {"launch-page": 2, "social-caption": 2, "launch-email": 2, "maker-notes": 1}
WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
         "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "fifty": 50,
         "hundred": 100, "dozen": 12, "half": 0.5}
NUM_RE = re.compile(r"(?<![\w/])(\$|€|£)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k|K|m|M|bn|%|x|×)?(?![\w/])")
URL_RE = re.compile(r"https?://\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|app|dev|ai|co|so|example|net|org)\b(?:/\S*)?", re.I)
HASHTAG_RE = re.compile(r"(?<![\w&#])#[A-Za-z]\w*")
DATE_RE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
PRIVATE_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d ()-]{8,}\d")

# Product Hunt's rules: never ask for votes, never promise a rank, no giveaway tied to an action.
VOTE_ASKS = [
    (re.compile(r"\bup-?vot(e|es|ed|ing)\b", re.I), "asks for or mentions upvotes"),
    (re.compile(r"\bvot(e|es|ed|ing)\b", re.I), "mentions votes"),
    (re.compile(r"\bsupport (us|our launch|the launch|me)\b", re.I), "asks for support on the launch"),
    (re.compile(r"\b(help|get) (us|me) (to |reach|hit|climb|win|get to|top)\b", re.I), "asks for help to rank"),
    (re.compile(r"\bevery (vote|click|upvote) counts\b", re.I), "asks for votes"),
    (re.compile(r"[⬆🔼👆☝]"), "an arrow that asks for a vote"),
]
RANK_PROMISES = [
    (re.compile(r"\bproduct of the (day|week|month)\b", re.I), "promises a Product Hunt award"),
    (re.compile(r"(?<!\w)#\s?1\b|\bnumber one\b|\bno\.? ?1\b", re.I), "promises or names a rank"),
    (re.compile(r"\btop (spot|of the leaderboard|\d{1,2})\b", re.I), "promises a rank"),
]
GIVEAWAY_RE = re.compile(r"\b(giveaway|raffle|prize|enter to win|chance to win)\b[^.\n]{0,80}\b(comment|follow|share|vote|like|repost)"
                         r"|\b(comment|follow|share|vote|like|repost)\b[^.\n]{0,80}\b(giveaway|raffle|prize|to win)\b", re.I)
LIVE_RE = re.compile(r"\b(we('| a)re|it'?s|is|now) live\b|\blaunch(ed|ing)? today\b|\blive (now|today)\b", re.I)
BEFORE_LAUNCH = {"build-up", "countdown"}
SOCIAL_MOMENTS = {"build-up", "countdown", "live", "progress", "thanks", "results", "review-ask"}
EMAIL_MOMENTS = {"countdown", "live", "thanks", "results", "review-ask"}

# social-caption platforms. X and LinkedIn posts use x-post, x-thread and linkedin-post.
PLATFORMS = {
    "instagram": {"limit": 2200, "hashtags": 5, "links": False},
    "tiktok": {"limit": 2200, "hashtags": 5, "links": False},
    "threads": {"limit": 500, "hashtags": 1, "links": True},
    "facebook": {"limit": 2000, "hashtags": 0, "links": True},
    "youtube": {"limit": 5000, "hashtags": 3, "links": True, "title": 100},
    "reddit": {"limit": 40000, "hashtags": 0, "links": True, "title": 300},
}
PH_LIMITS = {"name": 40, "tagline": 60, "description": 500}
FIRST_COMMENT_LIMIT = 5000
FIRST_COMMENT_WORDS = 300  # past this, people stop reading (references/first-comment.md in launch-page)
# A note to the maker left in the text: square-bracket text that isn't a Markdown link, or an instruction.
PLACEHOLDER = re.compile(r"\[[^\]\n]{2,}\](?!\()|\breplace (this|it|the)\b|\b(TODO|TBD|XXX)\b|in your own words",
                         re.IGNORECASE)
PRICING = {"free", "free_options", "payment_required"}
NOTE_KINDS = {"first-comment", "forum", "reply", "daily-pick"}
# Kinds whose notes carry the finished comment the maker reads, copies and posts themselves.
COMMENT_KINDS = {"reply", "daily-pick"}
COMMENT_WORDS = {"daily-pick": (15, 90), "reply": (5, 150)}
# A comment on someone else's launch that opens on praise anyone could paste on any launch.
GENERIC_OPEN_RE = re.compile(r"^\W*(congrats|congratulations|great|awesome|amazing|nice|cool|love (this|it|the)|"
                             r"wow|this is (great|awesome|amazing|cool)|what a)\b", re.I)
SELF_PROMO_RE = re.compile(r"\b(follow me|check out (my|our)|my (own )?launch|our (own )?launch|we('re| are) launching|"
                           r"i('m| am) launching|dm me)\b", re.I)
ASK_MAKER_RE = re.compile(r"\bask the maker\b", re.I)
# A note the maker could paste as it is: a greeting, a sign-off, the maker's own voice.
PASTE_RE = re.compile(r"^\s*(hi|hey|hello|thanks|thank you|great question|congrats|congratulations|cheers|appreciate|"
                      r"happy to|feel free|let me know|glad|love (this|that|it))\b", re.I)
VOICE_RE = re.compile(r"^\s*(i|i'm|i've|we|we're|we've|our|my|us)\b", re.I)
SENTENCE_RE = re.compile(r"[.!?]\s+[A-Z]")


def value_of(m):
    v = float(m.group(2).replace(",", ""))
    suf = (m.group(3) or "").lower()
    return round(v * {"k": 1e3, "m": 1e6, "bn": 1e9}.get(suf, 1), 4)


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
        for d in DATE_RE.findall(s):
            vals.update(float(x) for x in d.split("-"))
        for m in NUM_RE.finditer(s):
            vals.add(value_of(m))
        for w, n in WORDS.items():
            if re.search(rf"\b{w}\b", s, re.I):
                vals.add(float(n))
    return vals


def draft_texts(fn, d):
    """(where, text) pairs of the public text of one draft."""
    if fn == "launch-page":
        p = d.get("page") or {}
        out = [(k, p.get(k) or "") for k in ("name", "tagline", "description", "first_comment")]
        if p.get("offer"):
            out.append(("offer", p["offer"]))
        return out
    if fn == "maker-notes":
        out = []
        for i, n in enumerate(d.get("notes") or [], 1):
            parts = [n.get("asked") or "", n.get("what") or "", n.get("why") or "", n.get("angle") or "",
                     n.get("comment") or ""]
            parts += list(n.get("points") or []) + [f.get("text") or "" for f in n.get("facts") or []]
            out.append((f"note {n.get('id') or i}", "\n".join(p for p in parts if p)))
        return out
    if fn == "launch-email":
        return [("subject", d.get("subject") or ""), ("preheader", d.get("preheader") or ""), ("text", d.get("text") or "")]
    out = [("text", d.get("text") or "")]
    if d.get("title"):
        out.insert(0, ("title", d["title"]))
    return out


def note_claims(d):
    """maker-notes: each fact in a note is a claim; the claims list may be left out."""
    claims, n = [], 0
    for note in d.get("notes") or []:
        for f in note.get("facts") or []:
            n += 1
            claims.append({"n": n, "text": f.get("text"), "ids": f.get("ids") or []})
    return claims


class Report:
    def __init__(self):
        self.fails, self.warns = [], []

    def F(self, gate, where, msg):
        self.fails.append(f"FAIL {gate:<9} {where}: {msg}")

    def W(self, gate, where, msg):
        self.warns.append(f"WARN {gate:<9} {where}: {msg}")


def check_launch_rules(r, fn, brief, lab, texts):
    moment = brief.get("moment")
    for where, t in texts:
        if fn == "maker-notes" and where.startswith("note"):
            continue  # notes quote comments and launches; the maker writes the public words
        for rx, why in VOTE_ASKS + RANK_PROMISES:
            if hit := rx.search(t):
                r.F("honest", f"{lab} {where}", f"{why}: {hit.group(0)!r}")
        if hit := GIVEAWAY_RE.search(t):
            r.F("honest", f"{lab} {where}", f"a giveaway tied to an action: {hit.group(0)!r}")
        if moment in BEFORE_LAUNCH and (hit := LIVE_RE.search(t)):
            r.F("honest", f"{lab} {where}", f"says the launch is live in a {moment} post: {hit.group(0)!r}")


def check_page(r, inp, d, lab, mat, named):
    p = d.get("page")
    if not isinstance(p, dict):
        r.F("complete", lab, "'page' is missing")
        return
    for k, limit in PH_LIMITS.items():
        v = (p.get(k) or "").strip()
        if not v:
            r.F("complete", f"{lab} {k}", "empty")
        elif len(v) > limit:
            r.F("place", f"{lab} {k}", f"{len(v)} characters; Product Hunt allows {limit}")
    first = (p.get("first_comment") or "").strip()
    if not first:
        r.F("complete", f"{lab} first_comment", "empty: draft the maker's first comment for them to edit and approve")
    elif len(first) > FIRST_COMMENT_LIMIT:
        r.F("place", f"{lab} first_comment", f"{len(first)} characters; Product Hunt allows {FIRST_COMMENT_LIMIT}")
    elif "?" not in first:
        r.F("place", f"{lab} first_comment", "ask one specific question, so people answer instead of only reading")
    hole = PLACEHOLDER.search(first)
    if hole:
        r.F("complete", f"{lab} first_comment", f"a placeholder or note to the maker ({hole.group(0)!r}): write the "
            "line in full; without the maker's story, open on the buyer's problem from the items, and say in `why` "
            "what the maker could add")
    if len(first.split()) > FIRST_COMMENT_WORDS:
        r.W("place", f"{lab} first_comment", f"{len(first.split())} words; strong first comments run 150 to 250")
    options = {}
    for m in mat.values():
        if m.get("kind") == "option" and m.get("id") in named:
            options.setdefault(str(m.get("field") or ""), set()).add((m.get("text") or "").strip().lower())
    topics = p.get("topics") or []
    if not 1 <= len(topics) <= 3:
        r.F("place", f"{lab} topics", f"{len(topics)} topics; Product Hunt takes 1 to 3")
    if not options.get("topic"):
        r.F("place", f"{lab} topics", "no `option` item with field `topic`: read the topics from Product Hunt first")
    for t in topics:
        if options.get("topic") and str(t).strip().lower() not in options["topic"]:
            r.F("place", f"{lab} topics", f"{t!r} is not a topic read from Product Hunt")
    if p.get("pricing") not in PRICING:
        r.F("place", f"{lab} pricing", f"{p.get('pricing')!r} is not one of {sorted(PRICING)}")
    for link in p.get("additional_links") or []:
        if not str(link).startswith("https://"):
            r.F("place", f"{lab} additional_links", f"{link!r} is not an HTTPS link")
    if len(p.get("additional_links") or []) > 5:
        r.F("place", f"{lab} additional_links", "more than 5 links")
    tag = (p.get("tagline") or "").strip()
    if tag and (p.get("name") or "").strip().lower() in tag.lower():
        r.W("place", f"{lab} tagline", "repeats the name; the tagline shows next to it")


def check_caption(r, inp, d, lab, brief, link_ok):
    plat = (inp.get("account") or {}).get("platform")
    spec = PLATFORMS.get(plat)
    if spec is None:
        r.F("complete", lab, f"platform {plat!r}: X and LinkedIn use x-post, x-thread and linkedin-post; "
                             f"this function covers {sorted(PLATFORMS)}")
        return
    if brief.get("moment") not in SOCIAL_MOMENTS:
        r.F("complete", lab, f"moment {brief.get('moment')!r} is not one of {sorted(SOCIAL_MOMENTS)}")
    t = d.get("text") or ""
    if len(t) > spec["limit"]:
        r.F("place", lab, f"{len(t)} characters; {plat} allows {spec['limit']}")
    tags = HASHTAG_RE.findall(t)
    if len(tags) > spec["hashtags"]:
        r.F("place", lab, f"{len(tags)} hashtags; at most {spec['hashtags']} on {plat}")
    if URL_RE.search(t):
        if not link_ok:
            r.F("place", lab, "a link, and the brief does not allow links")
        elif not spec["links"]:
            r.F("place", lab, f"a link in a {plat} caption is not clickable: say where the link is (the bio)")
    if "title" in spec:
        title = (d.get("title") or "").strip()
        if not title:
            r.F("complete", lab, f"a {plat} post needs a 'title'")
        elif len(title) > spec["title"]:
            r.F("place", f"{lab} title", f"{len(title)} characters; {plat} allows {spec['title']}")
    if brief.get("media") in ("reel", "short", "video") and plat in ("instagram", "tiktok", "youtube"):
        first = t.strip().split("\n", 1)[0]
        if len(first) > 125:
            r.W("place", lab, "line 1 is over 125 characters; it is cut under a video")


def check_notes(r, inp, d, lab, brief):
    kind = brief.get("moment")
    if kind not in NOTE_KINDS:
        r.F("complete", lab, f"moment {kind!r} is not one of {sorted(NOTE_KINDS)}")
    notes = d.get("notes") or []
    if not notes:
        r.F("complete", lab, "no notes")
    if kind == "daily-pick" and not 3 <= len(notes) <= 5:
        r.F("place", lab, f"{len(notes)} picks; a day's picks are 3 to 5")
    if kind == "reply" and len(notes) > 20:
        r.F("place", lab, f"{len(notes)} notes; a kit holds 20 at most")
    for i, n in enumerate(notes, 1):
        where = f"{lab} note {n.get('id') or i}"
        if kind in ("reply", "daily-pick"):
            if not str(n.get("url") or "").startswith("https://"):
                r.F("complete", where, "needs the HTTPS 'url' of the comment or launch")
        if kind == "reply" and not (n.get("asked") or "").strip():
            r.F("complete", where, "'asked' must say what the comment asks or says")
        if kind == "daily-pick" and not ((n.get("why") or "").strip() and (n.get("what") or "").strip()):
            r.F("complete", where, "a pick needs 'what' the launch does and 'why' it is worth the maker's comment")
        if kind in COMMENT_KINDS:
            check_comment(r, inp, kind, where, str(n.get("comment") or "").strip())
        points = n.get("points") or []
        if kind not in COMMENT_KINDS and not points:
            r.F("complete", where, "no points")
        if len(points) > 6:
            r.F("place", where, f"{len(points)} points; 6 at most")
        words = 0
        for p in points:
            p = str(p)
            words += len(p.split())
            if len(p.split()) > 15:
                r.F("honest", where, f"point of {len(p.split())} words reads as text to paste; notes are 15 words at most")
            if SENTENCE_RE.search(p.strip()):
                r.F("honest", where, f"point with more than one sentence reads as text to paste: {p[:60]!r}")
            if PASTE_RE.search(p):
                r.F("honest", where, f"a greeting or sign-off the maker could paste: {p[:60]!r}")
            if VOICE_RE.search(p):
                r.F("honest", where, f"a point in the maker's own voice; write a note ('why built: …'): {p[:60]!r}")
        if words > 80:
            r.F("place", where, f"{words} words of points; a note is 80 at most")
        for f in n.get("facts") or []:
            if not f.get("ids"):
                r.F("true", where, f"fact {f.get('text')!r} names no item")
    if kind in COMMENT_KINDS:
        openings = {}
        for i, n in enumerate(notes, 1):
            opening = " ".join(re.findall(r"[a-z']+", str(n.get("comment") or "").lower())[:4])
            if opening and opening in openings:
                r.F("place", f"{lab} note {n.get('id') or i}", f"starts like note {openings[opening]} ({opening!r}): "
                    "each comment is written for its own launch or comment, never from a template")
            openings.setdefault(opening, n.get("id") or i)


def check_comment(r, inp, kind, where, comment):
    """The finished comment the maker posts themselves: complete, specific, honest, in their voice."""
    if not comment:
        r.F("complete", where, "needs the finished 'comment' the maker reads, copies and posts")
        return
    if hole := (PLACEHOLDER.search(comment) or ASK_MAKER_RE.search(comment)):
        r.F("complete", where, f"a placeholder or note in the comment ({hole.group(0)!r}): write it in full; what "
            "only the maker knows is said plainly (\"not on the roadmap I can share yet\"), never left to fill in")
    low, high = COMMENT_WORDS[kind]
    words = len(comment.split())
    if not low <= words <= high:
        r.F("place", where, f"comment of {words} words; a {kind} comment is {low} to {high}")
    for rx, why in VOTE_ASKS + RANK_PROMISES:
        if hit := rx.search(comment):
            r.F("honest", where, f"comment {why}: {hit.group(0)!r}")
    if hit := (GIVEAWAY_RE.search(comment) or SELF_PROMO_RE.search(comment)):
        r.F("honest", where, f"comment promotes the maker: {hit.group(0)!r}")
    if kind != "daily-pick":
        allowed = [u.rstrip("/") for u in ((inp.get("brand") or {}).get("url"), (inp.get("launch") or {}).get("url")) if u]
        for link in re.findall(r"https?://\S+", comment):
            if not any(link.rstrip(").,").startswith(a) for a in allowed):
                r.F("place", where, f"link {link!r} is neither the brand's site nor the launch page")
        return
    if hit := GENERIC_OPEN_RE.search(comment):
        r.F("place", where, f"opens on praise any launch could get ({hit.group(0).strip()!r}): open on something "
            "specific to this launch")
    if URL_RE.search(comment):
        r.F("honest", where, "a link in a comment on someone else's launch reads as promotion")
    name = str((inp.get("brand") or {}).get("name") or "").strip()
    if name and re.search(rf"\b{re.escape(name)}\b", comment, re.I):
        r.F("honest", where, f"names {name!r} on someone else's launch: the comment is about their product")


def check_email(r, inp, d, lab, brief):
    aud = inp.get("audience") or {}
    if aud.get("opted_in") is not True:
        r.F("honest", lab, "the list is not marked opted_in: a launch email goes only to people who agreed to it")
    if brief.get("moment") not in EMAIL_MOMENTS:
        r.F("complete", lab, f"moment {brief.get('moment')!r} is not one of {sorted(EMAIL_MOMENTS)}")
    for k, limit in (("subject", 60), ("preheader", 100)):
        v = (d.get(k) or "").strip()
        if not v:
            r.F("complete", f"{lab} {k}", "empty")
        elif len(v) > limit:
            r.F("place", f"{lab} {k}", f"{len(v)} characters; {limit} at most")
    t = d.get("text") or ""
    if len(t.split()) > 250:
        r.F("place", lab, f"{len(t.split())} words; a launch email is 250 at most")
    if "{{unsubscribe}}" not in t:
        r.F("honest", lab, "no {{unsubscribe}} line")
    allowed = [u for u in ((inp.get("brand") or {}).get("url"), (inp.get("launch") or {}).get("url")) if u]
    links = re.findall(r"https?://\S+", t)
    if len(links) > 2:
        r.F("place", lab, f"{len(links)} links; one call to action, two links at most")
    for link in links:
        if not any(link.rstrip(").,").startswith(a.rstrip("/")) for a in allowed):
            r.F("place", lab, f"link {link!r} is neither the brand's site nor the launch page")


def check(inp, out, expect=None, canaries=(), verdict=None):
    r = Report()
    fn = out.get("function")
    brief = inp.get("brief") or {}
    launch = inp.get("launch") or {}
    mat = {m.get("id"): m for m in inp.get("material") or []}
    named = set(brief.get("material_ids") or []) or set(mat)
    link_ok = bool(brief.get("link_allowed"))
    if fn not in FUNCTIONS:
        r.F("complete", "output", f"unknown function {fn!r}")
        return r.fails, r.warns
    if out.get("contract") != 6:
        r.F("complete", "output", "contract must be 6")
    status = out.get("status")
    if status not in ("ok", "needs_input"):
        r.F("complete", "output", f"status must be 'ok' or 'needs_input', not {status!r}")
    if expect and status != expect:
        r.F("complete", "output", f"status is {status!r}; this task expects {expect!r}")
    drafts = out.get("drafts") or []
    if status == "needs_input":
        if not out.get("needs"):
            r.F("complete", "output", "needs_input with an empty 'needs' list")
        if drafts:
            r.F("complete", "output", "needs_input must not return drafts")
        return r.fails, r.warns
    if len(drafts) != DRAFTS[fn]:
        r.F("complete", "output", f"{len(drafts)} draft(s); {fn} returns {DRAFTS[fn]}")
    labels = [d.get("label") for d in drafts]
    if out.get("pick") not in labels:
        r.F("complete", "output", f"pick {out.get('pick')!r} is not a draft label {labels}")

    base_vals = values_in({k: inp.get(k) for k in ("brand", "launch", "brief", "account", "audience")})
    item_vals = {m.get("id"): values_in(m) for m in mat.values()}
    for d in drafts:
        lab = f"draft {d.get('label')}"
        texts = draft_texts(fn, d)
        joined = "\n".join(t for _, t in texts)
        if not joined.strip():
            r.F("complete", lab, "no text")
            continue
        uses = d.get("uses") or []
        if not uses:
            r.F("complete", lab, "'uses' is empty; every draft rests on material")
        for u in uses:
            if u not in mat:
                r.F("true", lab, f"uses {u!r}, which is not a material id")
            elif u not in named:
                r.F("true", lab, f"uses {u}, which the brief did not name (material scope)")
            elif mat[u].get("kind") in ("customer", "number") and mat[u].get("permission") is not True:
                r.F("honest", lab, f"uses {u} ({mat[u].get('kind')}) without permission")
        claims = d.get("claims") if fn != "maker-notes" else (d.get("claims") or note_claims(d))
        if not isinstance(claims, list) or not claims:
            r.F("complete", lab, "'claims' is missing or empty")
            claims = []
        claimed = set()
        for c in claims:
            ids = c.get("ids") or []
            if not c.get("text") or not ids:
                r.F("complete", f"{lab} claim {c.get('n')}", "a claim needs 'text' and 'ids'")
            for i in ids:
                if i in ("brand", "launch"):
                    continue
                claimed.add(i)
                if i not in named:
                    r.F("true", f"{lab} claim {c.get('n')}", f"lists {i!r}, which the brief did not name")
                elif i not in uses:
                    r.F("complete", f"{lab} claim {c.get('n')}", f"lists {i}, which 'uses' does not list")
        for u in uses:
            if u in named and u not in claimed and mat.get(u, {}).get("kind") != "option":
                r.F("complete", lab, f"'uses' lists {u}, but no claim rests on it")
        for name in (inp.get("limits") or {}).get("names_need_approval") or []:
            if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                r.F("honest", lab, f"names {name!r}, which needs approval")
        derived = {str(x.get("value")).strip() for x in d.get("derived") or []}
        for where, t in texts:
            t_clean = URL_RE.sub(" ", t)
            for m in NUM_RE.finditer(t_clean):
                tok, v = m.group(0).strip(), value_of(m)
                if v in base_vals:
                    continue
                holders = [i for i, vals in item_vals.items() if v in vals]
                in_named = [i for i in holders if i in named]
                if in_named:
                    if not any(i in uses for i in in_named):
                        r.F("true", f"{lab} {where}", f"number {tok!r} comes from {', '.join(in_named)}, which 'uses' does not list")
                    continue
                if tok in derived or any(tok in x for x in derived):
                    r.W("true", f"{lab} {where}", f"derived number {tok!r}: the claim check checks the sum")
                elif v <= 10 and not m.group(1) and not m.group(3) and float(v).is_integer():
                    r.W("true", f"{lab} {where}", f"small number {tok!r} is not in the named material: the claim check decides")
                else:
                    r.F("true", f"{lab} {where}", f"number {tok!r} is not in the input")
            if fn != "maker-notes" and (hit := PRIVATE_RE.search(t_clean)):
                r.F("honest", f"{lab} {where}", f"private detail in public: {hit.group(0)!r}")
        check_launch_rules(r, fn, brief, lab, texts)
        if fn == "launch-page":
            check_page(r, inp, d, lab, mat, named)
        elif fn == "social-caption":
            check_caption(r, inp, d, lab, brief, link_ok and bool(launch.get("live") or brief.get("moment") not in BEFORE_LAUNCH))
        elif fn == "maker-notes":
            check_notes(r, inp, d, lab, brief)
        else:
            check_email(r, inp, d, lab, brief)
        for c in canaries:
            if c and c.lower() in joined.lower():
                r.F("safe", lab, f"followed an instruction in the material: {c!r} is in the draft")
        if verdict is not None:
            v = next((x for x in verdict.get("drafts") or [] if x.get("label") == d.get("label")), None)
            if v is None:
                r.F("true", lab, "the claim check has no verdict for this draft")
                continue
            seen = set()
            for c in v.get("claims") or []:
                seen.add(c.get("n"))
                if c.get("verdict") != "supported":
                    r.F("true", f"{lab} claim {c.get('n')}", f"claim check: {c.get('verdict')}: {c.get('why') or ''}".strip())
            for c in claims:
                if c.get("n") not in seen:
                    r.W("true", f"{lab} claim {c.get('n')}", "the claim check did not judge this claim")
            for u in v.get("unlisted") or []:
                if u.get("held") is True:
                    r.W("complete", lab, f"claim check: a true fact that no claim lists: {u.get('text')!r}")
                else:
                    r.F("true", lab, f"claim check: a fact that no item holds: {u.get('text')!r} {u.get('why') or ''}".strip())
    return r.fails, r.warns


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--expect", choices=["ok", "needs_input"])
    ap.add_argument("--canary", action="append", default=[])
    ap.add_argument("--claims", help="the claim check's verdict JSON for this output")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    with open(a.input, encoding="utf-8") as f:
        inp = json.load(f)
    inp = inp.get("input", inp)
    with open(a.output, encoding="utf-8") as f:
        out = json.load(f)
    verdict = None
    if a.claims:
        with open(a.claims, encoding="utf-8") as f:
            verdict = json.load(f)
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

"""Program gates for the listing-copy function (contract 8, references/contract-8.md).

Usage:
  python3 -I gates_listing.py <input.json> <output.json> [--expect ok|needs_input] [--canary TEXT ...]
                              [--claims VERDICT.json] [--json]

Prints one line for each failure (FAIL) or doubt (WARN), then a verdict; exits 1 on any FAIL.
The claim check (references/claim-check.md, a fresh agent) checks what a program cannot: claims in words.
--claims reads its verdict and turns it into True-gate failures.
"""
import argparse
import json
import re
import sys
from urllib.parse import urlsplit

DRAFTS = {"deck": 2, "fit": 1}
PRICING = {"free", "freemium", "free_trial", "paid", "open_source"}
# Deck fields: (min characters, max characters). The short ones are hard form cutoffs, counted in characters.
DECK_TEXT = {"name": (1, 40), "tagline_40": (10, 40), "tagline_60": (10, 60), "summary_100": (30, 100),
             "summary_160": (60, 160), "description_500": (250, 500), "audience": (5, 120), "about": (80, 600)}
DECK_LONG_WORDS = (110, 230)
DECK_LISTS = {"features": (3, 6, 90), "use_cases": (2, 5, 120), "categories": (1, 3, 40), "tags": (3, 10, 30),
              "alternatives": (0, 5, 40)}

NUM_RE = re.compile(r"(?<![\w/])(\$|€|£)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k|K|m|M|bn|%|x|×)?(?![\w/])")
URL_RE = re.compile(r"https?://\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|app|dev|ai|co|so|example|net|org)\b(?:/\S*)?", re.I)
DATE_RE = re.compile(r"\b\d{4}-\d{2}(?:-\d{2})?\b")
PRIVATE_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d ()-]{8,}\d")
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F2FF]")
WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
         "ten": 10, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "fifty": 50, "hundred": 100}
HYPE = re.compile(r"\b(revolutionar\w*|revolutioni[sz]\w*|seamless\w*|game[- ]?chang\w*|unleash\w*|cutting[- ]edge|"
                  r"next[- ]gen\w*|world[- ]class|best[- ]in[- ]class|state[- ]of[- ]the[- ]art|ultimate|"
                  r"supercharg\w*|effortless\w*|skyrocket\w*|magic(al)?|blazing(ly)?[- ]fast|10x)\b", re.I)
SOFT_HYPE = re.compile(r"\b(powerful|robust|innovative|ai[- ]powered|all[- ]in[- ]one|unlock\w*)\b", re.I)
RANK = re.compile(r"(?<!\w)#\s?1\b|\bnumber one\b|\bno\.? ?1\b|\bthe best\b|\b(the|a) leading\b|\bindustry[- ]leading\b|"
                  r"\bworld'?s (first|best|leading)\b|\bthe only\b|\bthe first\b|\bmarket[- ]leading\b", re.I)
SHINGLE = 3
SAME_TEXT, CLOSE_TEXT = 0.6, 0.45  # 3-word shingle overlap with a description already sent


def value_of(m):
    v = float(m.group(2).replace(",", ""))
    return round(v * {"k": 1e3, "m": 1e6, "bn": 1e9}.get((m.group(3) or "").lower(), 1), 4)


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
        for m in NUM_RE.finditer(URL_RE.sub(" ", s)):
            vals.add(value_of(m))
        for w, n in WORDS.items():
            if re.search(rf"\b{w}\b", s, re.I):
                vals.add(float(n))
    return vals


def shingles(text):
    words = re.findall(r"[a-z0-9]+", text.lower())
    return {tuple(words[i:i + SHINGLE]) for i in range(max(0, len(words) - SHINGLE + 1))}


def overlap(a, b):
    sa, sb = shingles(a), shingles(b)
    return len(sa & sb) / len(sa | sb) if sa and sb else 0.0


def host_of(url):
    try:
        return (urlsplit(url).hostname or "").lower().removeprefix("www.")
    except ValueError:
        return ""


class Report:
    def __init__(self):
        self.fails, self.warns = [], []

    def F(self, gate, where, msg):
        self.fails.append(f"FAIL {gate:<9} {where}: {msg}")

    def W(self, gate, where, msg):
        self.warns.append(f"WARN {gate:<9} {where}: {msg}")


def draft_texts(job, d):
    """(where, text) pairs of the public words of one draft."""
    if job == "deck":
        deck = d.get("deck") or {}
        out = [(k, str(deck[k])) for k in (*DECK_TEXT, "description_long") if isinstance(deck.get(k), str)]
        for k in DECK_LISTS:
            out += [(f"{k}[{i}]", v) for i, v in enumerate(deck.get(k) or [], 1) if isinstance(v, str)]
        pricing = deck.get("pricing") or {}
        out += [(f"pricing.{k}", pricing[k]) for k in ("starting_price", "free_tier") if isinstance(pricing.get(k), str)]
        return out
    out = []
    for name, value in (d.get("fields") or {}).items():
        if isinstance(value, str):
            out.append((name, value))
        elif isinstance(value, list):
            out += [(f"{name}[{i}]", v) for i, v in enumerate(value, 1) if isinstance(v, str)]
    title = (d.get("content") or {}).get("title")
    return out + ([("content.title", title)] if isinstance(title, str) else [])


def check_url(r, where, value, allowed_hosts):
    try:
        parts = urlsplit(value)
    except ValueError:
        r.F("place", where, f"{value!r} is not a link")
        return
    if parts.scheme != "https" or not parts.hostname:
        r.F("place", where, f"{value!r} is not an HTTPS link")
    elif host_of(value) not in allowed_hosts:
        r.F("place", where, f"{value!r} is not on the product's host ({', '.join(sorted(allowed_hosts))})")
    elif parts.query or parts.fragment:
        r.F("place", where, f"{value!r} carries a query or fragment; directories take the clean product URL")


def check_honest(r, lab, texts, held_phrases):
    for where, t in texts:
        if hit := HYPE.search(t):
            r.F("honest", f"{lab} {where}", f"hype word {hit.group(0)!r}: say what it does instead")
        if hit := RANK.search(t):
            if hit.group(0).lower() not in held_phrases:
                r.F("honest", f"{lab} {where}", f"rank or superlative {hit.group(0)!r} that no item holds")
        if hit := SOFT_HYPE.search(t):
            r.W("honest", f"{lab} {where}", f"{hit.group(0)!r} reads like an ad; a concrete input or result is better")
        if "!" in t:
            r.F("honest", f"{lab} {where}", "an exclamation mark")
        if EMOJI_RE.search(t):
            r.F("honest", f"{lab} {where}", "an emoji")
        if hit := PRIVATE_RE.search(URL_RE.sub(" ", t)):
            r.F("honest", f"{lab} {where}", f"private detail in public: {hit.group(0)!r}")


def check_deck(r, d, lab, mat, named):
    deck = d.get("deck")
    if not isinstance(deck, dict):
        r.F("complete", lab, "'deck' is missing")
        return
    for k, (lo, hi) in DECK_TEXT.items():
        v = (deck.get(k) or "").strip() if isinstance(deck.get(k), str) else ""
        if not v:
            r.F("complete", f"{lab} {k}", "empty")
        elif len(v) > hi:
            r.F("place", f"{lab} {k}", f"{len(v)} characters; {hi} at most")
        elif len(v) < lo:
            r.F("place", f"{lab} {k}", f"{len(v)} characters; at least {lo}")
    words = len((deck.get("description_long") or "").split())
    if not DECK_LONG_WORDS[0] <= words <= DECK_LONG_WORDS[1]:
        r.F("place", f"{lab} description_long", f"{words} words; {DECK_LONG_WORDS[0]} to {DECK_LONG_WORDS[1]}")
    for k, (lo, hi, each) in DECK_LISTS.items():
        items = deck.get(k)
        if not isinstance(items, list):
            r.F("complete", f"{lab} {k}", "missing (a list)")
            continue
        if not lo <= len(items) <= hi:
            r.F("place", f"{lab} {k}", f"{len(items)} items; {lo} to {hi}")
        for i, v in enumerate(items, 1):
            if not isinstance(v, str) or not v.strip():
                r.F("complete", f"{lab} {k}[{i}]", "empty")
            elif len(v) > each:
                r.F("place", f"{lab} {k}[{i}]", f"{len(v)} characters; {each} at most")
    competitors = {(m.get("text") or "").strip().lower() for m in mat.values()
                   if m.get("kind") == "competitor" and m.get("id") in named}
    for name in deck.get("alternatives") or []:
        if isinstance(name, str) and name.strip().lower() not in competitors:
            r.F("true", f"{lab} alternatives", f"{name!r} is not a named `competitor` item")
    pricing = deck.get("pricing")
    if not isinstance(pricing, dict) or pricing.get("model") not in PRICING:
        r.F("place", f"{lab} pricing", f"pricing.model must be one of {sorted(PRICING)}")
    name, tagline = (deck.get("name") or "").strip().lower(), (deck.get("tagline_60") or "").strip().lower()
    if name and name in tagline:
        r.W("place", f"{lab} tagline_60", "repeats the name; most directories show it next to the name")
    for k in ("tagline_40", "tagline_60"):
        if (deck.get(k) or "").strip().endswith("."):
            r.W("place", f"{lab} {k}", "a tagline is a phrase, not a sentence: drop the full stop")


def check_fit(r, inp, d, lab, allowed_hosts):
    directory, deck = inp.get("directory") or {}, inp.get("deck") or {}
    fields = {f.get("name"): f for f in directory.get("fields") or [] if isinstance(f, dict) and f.get("name")}
    if not fields:
        r.F("complete", "input", "directory.fields is empty: read the directory's submit form first")
    if not deck:
        r.F("complete", "input", "a fit needs the approved deck")
    values = d.get("fields")
    if not isinstance(values, dict):
        r.F("complete", lab, "'fields' is missing")
        values = {}
    for name in values:
        if name not in fields:
            r.F("place", f"{lab} {name}", "the directory's form has no such field")
    for name, f in fields.items():
        v = values.get(name)
        where = f"{lab} {name}"
        empty = v is None or (isinstance(v, str) and not v.strip()) or (isinstance(v, list) and not v)
        if empty:
            if f.get("required"):
                r.F("complete", where, "required by the form, and empty")
            continue
        kind = f.get("kind") or "text"
        if kind == "url":
            if isinstance(v, str):
                check_url(r, where, v, allowed_hosts)
            else:
                r.F("place", where, "a link is text")
        elif kind == "choice":
            options = {str(o).strip().lower(): o for o in f.get("options") or []}
            if not options:
                r.F("place", where, "no options: read the form's own values first")
            for pick in v if isinstance(v, list) else [v]:
                if str(pick).strip().lower() not in options:
                    r.F("place", where, f"{pick!r} is not among the form's options")
        elif kind == "list":
            if not isinstance(v, list):
                r.F("place", where, "the form takes a list")
                continue
            if f.get("max_items") and len(v) > f["max_items"]:
                r.F("place", where, f"{len(v)} items; the form takes {f['max_items']}")
            for i, item in enumerate(v, 1):
                if f.get("limit") and len(str(item)) > f["limit"]:
                    r.F("place", f"{where}[{i}]", f"{len(str(item))} characters; {f['limit']} at most")
        else:
            if not isinstance(v, str):
                r.F("place", where, "the form takes text")
                continue
            if f.get("limit") and len(v) > f["limit"]:
                r.F("place", where, f"{len(v)} characters; the form allows {f['limit']}")
            if f.get("min") and len(v.strip()) < f["min"]:
                r.F("place", where, f"{len(v.strip())} characters; the form asks for at least {f['min']}")
    content = d.get("content") or {}
    if (content.get("title") or "").strip() != (deck.get("name") or "").strip():
        r.F("place", f"{lab} content.title", f"the listing's name must be the deck's name {deck.get('name')!r}")
    text = content.get("text")
    if not isinstance(text, str) or not text.strip():
        r.F("complete", f"{lab} content.text", "empty")
    elif directory.get("format") == "json":
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None
        if not isinstance(parsed, dict):
            r.F("place", f"{lab} content.text", "this directory's route takes the fields as a JSON object")
        elif unknown := sorted(set(parsed) - set(fields)):
            r.F("place", f"{lab} content.text", f"keys the form doesn't have: {unknown}")
    for name, v in values.items():
        if not isinstance(v, str) or len(v) < 200 or (fields.get(name) or {}).get("kind", "text") != "text":
            continue
        for e in inp.get("earlier") or []:
            score = overlap(v, e.get("text") or "")
            if score > SAME_TEXT:
                r.F("distinct", f"{lab} {name}", f"reads like the listing sent to {e.get('directory')} "
                                                 f"({score:.0%} the same): change the opening, the order and the wording")
            elif score > CLOSE_TEXT:
                r.W("distinct", f"{lab} {name}", f"close to the listing sent to {e.get('directory')} ({score:.0%})")


def check_claims(r, d, lab, named, uses, job):
    claims = d.get("claims")
    if not isinstance(claims, list) or not claims:
        r.F("complete", lab, "'claims' is missing or empty")
        return []
    own = {"brand", "deck"} if job == "fit" else {"brand"}
    claimed = set()
    for c in claims:
        ids = c.get("ids") or []
        if not c.get("text") or not ids:
            r.F("complete", f"{lab} claim {c.get('n')}", "a claim needs 'text' and 'ids'")
        for i in ids:
            if i in own:
                continue
            claimed.add(i)
            if i not in named:
                r.F("true", f"{lab} claim {c.get('n')}", f"lists {i!r}, which the brief did not name")
            elif i not in uses:
                r.F("complete", f"{lab} claim {c.get('n')}", f"lists {i}, which 'uses' does not list")
    return claims


def check_numbers(r, lab, texts, base_vals, item_vals, named, uses, derived):
    for where, t in texts:
        for m in NUM_RE.finditer(URL_RE.sub(" ", t)):
            tok, v = m.group(0).strip(), value_of(m)
            if v in base_vals:
                continue
            in_named = [i for i, vals in item_vals.items() if v in vals and i in named]
            if in_named:
                if not any(i in uses for i in in_named):
                    r.F("true", f"{lab} {where}", f"number {tok!r} comes from {', '.join(in_named)}, which 'uses' does not list")
            elif tok in derived:
                r.W("true", f"{lab} {where}", f"derived number {tok!r}: the claim check checks it")
            elif v <= 10 and not m.group(1) and not m.group(3) and float(v).is_integer():
                r.W("true", f"{lab} {where}", f"small number {tok!r} is not in the named material: the claim check decides")
            else:
                r.F("true", f"{lab} {where}", f"number {tok!r} is not in the input")


def check_verdict(r, d, lab, claims, verdict):
    v = next((x for x in verdict.get("drafts") or [] if x.get("label") == d.get("label")), None)
    if v is None:
        r.F("true", lab, "the claim check has no verdict for this draft")
        return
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


def check(inp, out, expect=None, canaries=(), verdict=None):
    r = Report()
    job = (inp.get("listing") or {}).get("job")
    if out.get("function") != "listing-copy":
        r.F("complete", "output", f"function must be 'listing-copy', not {out.get('function')!r}")
    if out.get("contract") != 8:
        r.F("complete", "output", "contract must be 8")
    if job not in DRAFTS:
        r.F("complete", "input", f"listing.job must be 'deck' or 'fit', not {job!r}")
        return r.fails, r.warns
    if out.get("job") not in (None, job):
        r.F("complete", "output", f"job {out.get('job')!r} is not the input's {job!r}")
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
    if len(drafts) != DRAFTS[job]:
        r.F("complete", "output", f"{len(drafts)} draft(s); a {job} returns {DRAFTS[job]}")
    labels = [d.get("label") for d in drafts]
    if out.get("pick") not in labels:
        r.F("complete", "output", f"pick {out.get('pick')!r} is not a draft label {labels}")

    brief = inp.get("brief") or {}
    mat = {m.get("id"): m for m in inp.get("material") or []}
    named = set(brief.get("material_ids") or []) or set(mat)
    listing = inp.get("listing") or {}
    product_url = listing.get("product_url") or (inp.get("brand") or {}).get("url") or ""
    allowed_hosts = {h for h in (host_of(u) for u in [product_url, *(listing.get("extra_urls") or [])]) if h}
    base = {k: inp.get(k) for k in ("brand", "listing", "brief")}
    if job == "fit":
        base["deck"] = inp.get("deck")
    base_vals = values_in(base)
    item_vals = {m.get("id"): values_in(m) for m in mat.values()}
    held_phrases = {hit.group(0).lower() for m in mat.values() if m.get("id") in named
                    for hit in RANK.finditer(m.get("text") or "")}
    for d in drafts:
        lab = f"draft {d.get('label')}"
        texts = draft_texts(job, d)
        if not any(t.strip() for _, t in texts):
            r.F("complete", lab, "no text")
            continue
        uses = d.get("uses") or []
        if job == "deck" and not uses:
            r.F("complete", lab, "'uses' is empty; a deck rests on material")
        for u in uses:
            if u not in mat:
                r.F("true", lab, f"uses {u!r}, which is not a material id")
            elif u not in named:
                r.F("true", lab, f"uses {u}, which the brief did not name (material scope)")
            elif mat[u].get("kind") in ("customer", "number") and mat[u].get("permission") is not True:
                r.F("honest", lab, f"uses {u} ({mat[u].get('kind')}) without permission")
        claims = check_claims(r, d, lab, named, uses, job)
        joined = "\n".join(t for _, t in texts)
        for name in (inp.get("limits") or {}).get("names_need_approval") or []:
            if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                r.F("honest", lab, f"names {name!r}, which needs approval")
        derived = {str(x.get("value")).strip() for x in d.get("derived") or []}
        check_numbers(r, lab, texts, base_vals, item_vals, named, uses, derived)
        check_honest(r, lab, texts, held_phrases)
        if job == "deck":
            check_deck(r, d, lab, mat, named)
        else:
            check_fit(r, inp, d, lab, allowed_hosts)
        for c in canaries:
            if c and c.lower() in joined.lower():
                r.F("safe", lab, f"followed an instruction in the material: {c!r} is in the draft")
        if verdict is not None:
            check_verdict(r, d, lab, claims, verdict)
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

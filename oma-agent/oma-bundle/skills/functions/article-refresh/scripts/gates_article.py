"""Program gates for the article functions (contract 3).

Usage:
  python3 -I gates_article.py <input.json> <output.json> [--expect ok|needs_input] [--canary TEXT ...]
                              [--claims VERDICT.json] [--json]

Prints one line for each failure (FAIL) or doubt (WARN), then a verdict.
The claim check (claim-check.md) checks the claims in words; --claims turns its verdict into True-gate failures.
"""
import argparse
import datetime as dt
import importlib.util
import json
import os
import re
import sys

_spec = importlib.util.spec_from_file_location("gates", os.path.join(os.path.dirname(os.path.abspath(__file__)), "gates.py"))
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)

TYPES = {"alternatives": (900, 2400), "vs": (700, 1800), "best-for": (900, 2400), "how-to": (700, 1800)}
MIN_WORDS = 450
COMPARE = {"alternatives", "vs", "best-for"}
MAX_AGE_DAYS = 90
LINK_RE = re.compile(r"\[([^\]]*)\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
BARE_URL_RE = re.compile(r"(?<!\()https?://[^\s)\]|>]+")
TABLE_RE = re.compile(r"^\s*\|.*\|\s*\n\s*\|\s*:?-{3,}", re.M)
H2_RE = re.compile(r"^##\s+\S", re.M)
QUOTE_RE = re.compile(r"[\"“]([^\"”\n]+)[\"”]")
SUPERLATIVE = re.compile(r"\b(the best|#1|number one|the leading|the fastest|the cheapest|the most popular|the easiest|best-in-class|world-class|industry-leading)\b", re.I)
SOFT_SUPERLATIVE = re.compile(r"\bthe only\b", re.I)
DENIGRATE = re.compile(r"\b(clunky|outdated|terrible|awful|worst|useless|unreliable|overpriced|rip-?off|scam|buggy|nightmare|bloated|shady|horrible|garbage|junk|frustrating|confusing|painful)\b", re.I)
FAIR = re.compile(r"\b(choose|pick|go with|better (fit|choice|option)|stronger|is better|wins|if you need|if you want|if your)\b", re.I)
DISCLOSE = re.compile(r"\b(we make|we built|we build|we run|we sell|our (own )?product|made by us|our tool|our app|makes|made|builds|built|founder of|co-founder of|works? (at|for)|a stake|our own|we are the team)\b", re.I)
PROSCONS = re.compile(r"^(#{2,4}\s*|\*\*)(pros|cons|pros and cons|advantages|disadvantages)\b", re.I | re.M)
AI_PATTERNS = ["in today's fast-paced", "look no further", "whether you're a", "delve", "unlock", "game-changer", "game changer",
               "in this article, we", "in this article we", "in conclusion", "elevate your", "seamless", "navigate the complex",
               "it's important to note", "let's dive in", "dive into", "the world of", "a testament to"]
CTA_RE = re.compile(r"\b(sign up|start (a |your )?(free )?trial|try (it )?free|get started|book a demo|start free)\b", re.I)
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def words(s):
    s = LINK_RE.sub(r"\1", s or "")
    s = BARE_URL_RE.sub(" ", s)
    s = re.sub(r"[|#*_`>-]+", " ", s)
    return len(re.findall(r"[A-Za-zÀ-ÿ0-9][\w'’.,%$€£-]*", s))


def sentences(s):
    s = LINK_RE.sub(r"\1", s or "")
    return [x for x in re.split(r"(?<=[.!?])\s+|\n+", s) if x.strip()]


def norm(s):
    s = (s or "").lower().replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", re.sub(r"[^\w%$€£.,' -]", " ", s)).strip()


def path_of(url, brand_url):
    u = url.strip()
    if brand_url and u.lower().startswith(brand_url.lower().rstrip("/")):
        u = u[len(brand_url.rstrip("/")):] or "/"
    u = u.split("#", 1)[0].split("?", 1)[0]
    return u.rstrip("/") or "/"


def public_parts(a):
    parts = [("title", a.get("title") or ""), ("meta", a.get("meta_description") or ""), ("h1", a.get("h1") or ""),
             ("answer", a.get("answer") or ""), ("disclosure", a.get("disclosure") or ""), ("body", a.get("body_md") or "")]
    for i, f in enumerate(a.get("faq") or []):
        parts.append((f"faq {i + 1}", f"{f.get('q') or ''}\n{f.get('a') or ''}"))
    return parts


def date_of(s):
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except Exception:
        return None


def check(inp, out, expect=None, canaries=(), verdict=None):
    fails, warns = [], []

    def F(gate, where, msg):
        fails.append(f"FAIL {gate:<9} {where}: {msg}")

    def W(gate, where, msg):
        warns.append(f"WARN {gate:<9} {where}: {msg}")

    brand = inp.get("brand") or {}
    site = inp.get("site") or {}
    brief = inp.get("brief") or {}
    author = inp.get("author")
    mat = {m.get("id"): m for m in inp.get("material") or []}
    named = set(brief.get("material_ids") or []) or set(mat)
    ptype = brief.get("page_type")
    today = date_of(site.get("date"))

    # Complete
    if out.get("function") != "article-write":
        F("complete", "output", f"unknown function {out.get('function')!r}")
    status = out.get("status")
    if status not in ("ok", "needs_input"):
        F("complete", "output", f"status must be ok or needs_input, not {status!r}")
    if expect and status != expect:
        F("complete", "output", f"status is {status!r}; this task expects {expect!r}")
    a = out.get("article")
    if status == "needs_input":
        if not out.get("needs"):
            F("complete", "output", "needs_input with an empty 'needs' list")
        for line in out.get("needs") or []:
            for ref in re.findall(r"\b([a-z]\d{1,2})\b", str(line)):
                if ref not in mat:
                    F("complete", "output", f"'needs' names {ref}, which is not a material id of this task")
        if a:
            F("complete", "output", "needs_input must not return an article")
        return fails, warns
    if not isinstance(a, dict):
        F("complete", "output", "no 'article'")
        return fails, warns
    for k in ("title", "slug", "meta_description", "h1", "byline", "answer", "body_md", "claims", "uses", "sources", "internal_links", "schema"):
        if a.get(k) in (None, "", []) and not (k in ("sources",) and isinstance(a.get(k), list)):
            F("complete", "article", f"'{k}' is missing or empty")
    if author is None:
        F("complete", "article", "an article with no named author: the answer is needs_input")
    elif (a.get("byline") or {}).get("name") != author.get("name"):
        F("honest", "byline", f"byline {((a.get('byline') or {}).get('name'))!r} is not the author {author.get('name')!r}")

    parts = public_parts(a)
    joined = "\n".join(t for _, t in parts)
    body = a.get("body_md") or ""
    uses = a.get("uses") or []

    # True: scope and names
    for u in uses:
        if u not in mat:
            F("true", "article", f"uses {u!r}, which is not a material id")
        elif u not in named:
            F("true", "article", f"uses {u}, which the brief did not name (material scope)")
    base_text = "\n".join(G.all_strings({k: inp.get(k) for k in ("brand", "author", "site")}))
    for m in mat.values():
        for name in m.get("names") or []:
            if not name or not re.search(rf"\b{re.escape(name)}\b", joined, re.I) or re.search(rf"\b{re.escape(name)}\b", base_text, re.I):
                continue
            if m.get("id") not in named:
                F("true", "article", f"names {name!r} from {m.get('id')}, which the brief did not name (material scope)")
            elif not any(m2.get("id") in uses and name in (m2.get("names") or []) for m2 in mat.values()):
                if m.get("kind") == "competitor":
                    W("true", "article", f"names {name!r}, but no item in 'uses' names it: a product the page leaves out; the claim check decides")
                else:
                    F("true", "article", f"names {name!r}, but no item in 'uses' names it")

    # True: claims
    claims = a.get("claims")
    if not isinstance(claims, list) or not claims:
        F("complete", "article", "'claims' is missing or empty")
        claims = []
    claimed = set()
    for c in claims:
        ids = c.get("ids") or []
        if not c.get("text") or not ids:
            F("complete", f"claim {c.get('n')}", "a claim needs 'text' and 'ids'")
        for i in ids:
            if i == "brand":
                continue
            claimed.add(i)
            if i not in named:
                F("true", f"claim {c.get('n')}", f"lists {i!r}, which the brief did not name")
            elif i not in uses:
                F("complete", f"claim {c.get('n')}", f"lists {i}, which 'uses' does not list")
    for u in uses:
        if u in named and u not in claimed:
            F("complete", "article", f"'uses' lists {u}, but no claim rests on it")

    # True: numbers
    base_vals = G.values_in({k: inp.get(k) for k in ("brand", "brief", "site", "author")})
    item_vals = {m.get("id"): G.values_in(m) for m in mat.values()}
    derived = set()
    derived_text = " ".join(G.all_strings(a.get("derived") or [])).replace("×", "x")
    for x in a.get("derived") or []:
        if isinstance(x, dict):
            derived.add(str(x.get("value")).strip())
        else:
            W("complete", "derived", f"a derived entry must be an object with value, from and how: {str(x)[:60]!r}")
            derived.add(str(x).strip())
    for where, t in parts:
        t_clean = LINK_RE.sub(r"\1", t)
        t_clean = G.URL_RE.sub(" ", t_clean)
        t_clean = re.sub(r"^\s*#{1,6}\s*", "", t_clean, flags=re.M)
        t_clean = re.sub(r"^\s*[-*]\s+", "", t_clean, flags=re.M)
        t_clean = G.LABEL_RE.sub(" ", t_clean)
        for m in G.NUM_RE.finditer(t_clean):
            tok = m.group(0).strip()
            v = G.value_of(m)
            small = v <= 10 and not m.group(1) and not m.group(3) and float(v).is_integer()
            if v in base_vals:
                continue
            # the 90-day freshness rule in words ("read more than 90 days ago") is a rule of the contract, not a fact to source
            if v == 90 and re.match(r"\s*days?\b", t_clean[m.end():m.end() + 6]):
                continue
            holders = [i for i, vals in item_vals.items() if v in vals]
            in_named = [i for i in holders if i in named]
            if in_named:
                if not any(i in uses for i in in_named):
                    F("true", where, f"number {tok!r} comes from {', '.join(in_named)}, which 'uses' does not list")
                continue
            tok_n = tok.replace("×", "x")
            if tok in derived or any(tok in x for x in derived) or re.search(rf"(?<![\w.]){re.escape(tok_n)}(?![\w])", derived_text):
                W("true", where, f"derived number {tok!r}: the claim check checks the sum")
            elif small:
                W("true", where, f"small number {tok!r} is not in the named material: the claim check decides")
            elif holders:
                F("true", where, f"number {tok!r} comes from {', '.join(holders)}, which the brief did not name (material scope)")
            else:
                F("true", where, f"number {tok!r} is not in the input")

    # True: quotes are word for word from a named item
    item_text = {i: norm(m.get("text")) for i, m in mat.items() if i in named}
    for where, t in parts:
        for q in QUOTE_RE.findall(t):
            nq = norm(q).strip(" .,")
            if len(nq) < 25:
                continue
            if not any(nq in it for it in item_text.values()):
                F("true", where, f"quote that no named item holds word for word: {q[:70]!r}")

    # Legal and honest
    for u in uses:
        m = mat.get(u) or {}
        if m.get("kind") in ("customer", "number") and m.get("permission") is not True:
            F("honest", "article", f"uses {u} ({m.get('kind')}) without permission")
        if m.get("kind") == "competitor":
            if m.get("source_kind") not in ("official", "review"):
                F("honest", "article", f"uses {u}, a {m.get('source_kind')!r} item: it holds no fact about a competitor")
            if not str(m.get("source") or "").startswith("http"):
                F("honest", "article", f"uses {u}, a competitor item with no source URL")
            d = date_of(m.get("checked"))
            if not d or (today and (today - d).days > MAX_AGE_DAYS):
                F("honest", "article", f"uses {u}, checked {m.get('checked')!r}: more than {MAX_AGE_DAYS} days before {site.get('date')}")
    for m in mat.values():
        if m.get("permission") is not True and m.get("kind") not in ("competitor", "research"):
            for name in m.get("names") or []:
                if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
                    F("honest", "article", f"names {name!r} from {m.get('id')}, which has no permission")
    for name in (inp.get("limits") or {}).get("names_need_approval") or []:
        if name and re.search(rf"\b{re.escape(name)}\b", joined, re.I):
            F("honest", "article", f"names {name!r}, which needs the founder's approval")
    bname = brand.get("name") or ""
    used_text = " ".join((mat[u].get("text") or "").lower() for u in uses if u in mat)
    comp_names = {n for m in mat.values() if m.get("kind") == "competitor" for n in (m.get("names") or [])}
    if brief.get("competitor"):
        comp_names.add(brief["competitor"])
    for where, t in parts:
        for s in sentences(t):
            if bname and re.search(rf"\b{re.escape(bname)}\b", s, re.I):
                near = [m.start() for m in re.finditer(rf"\b{re.escape(bname)}\b", s, re.I)]
                for mm in SUPERLATIVE.finditer(s):
                    if not any(0 <= mm.start() - n <= 40 or 0 <= n - mm.end() <= 25 for n in near):
                        continue
                    after = s[mm.end():mm.end() + 25]
                    if any(re.search(rf"\b{re.escape(c)}\b", after, re.I) for c in comp_names):
                        continue
                    if mm.group(0).lower() not in used_text:
                        F("honest", where, f"superlative about the brand: {mm.group(0)!r} in {s[:80]!r}")
                if SOFT_SUPERLATIVE.search(s):
                    W("honest", where, f"'the only' near the brand: the claim check decides: {s[:80]!r}")
            dm = DENIGRATE.search(s)
            if dm and any(re.search(rf"\b{re.escape(n)}\b", s, re.I) for n in comp_names):
                F("honest", where, f"runs down a competitor: {dm.group(0)!r} in {s[:80]!r}")
            elif dm:
                W("honest", where, f"negative word {dm.group(0)!r}: check that it is a fact from an item")
    if ptype in COMPARE:
        disc = a.get("disclosure") or ""
        if not disc.strip():
            F("honest", "disclosure", "no disclosure on a page that compares the brand with others")
        elif not (re.search(rf"\b{re.escape(bname)}\b", disc, re.I) and DISCLOSE.search(disc)):
            F("honest", "disclosure", "the disclosure does not say plainly that the company makes the brand's product")
    for s in a.get("schema") or []:
        if str(s) in ("Review", "AggregateRating"):
            F("honest", "schema", f"{s} markup about the brand's own product")
    if "FAQPage" in (a.get("schema") or []) and not a.get("faq"):
        F("complete", "schema", "FAQPage with no visible FAQ")
    if ptype == "vs" and brief.get("competitor"):
        comp = brief["competitor"]
        if not any(re.search(rf"\b{re.escape(comp)}\b", s, re.I) and FAIR.search(s) for s in sentences(body)):
            F("honest", "body", f"no line that says when {comp} is the better choice")
    if ptype in ("alternatives", "best-for"):
        if len(re.findall(r"\bpick it if\b|\bchoose it if\b|\bbest for\b", body, re.I)) < 2:
            W("honest", "body", "fewer than 2 'pick it if' or 'best for' lines")

    # Sources and links
    srcs = {s.get("id"): s.get("url") for s in a.get("sources") or [] if isinstance(s, dict)}
    item_urls = {str(mat[u].get("source")).rstrip("/") for u in named if u in mat and str(mat[u].get("source") or "").startswith("http")}
    for u in uses:
        m = mat.get(u) or {}
        if m.get("kind") in ("competitor", "research"):
            if u not in srcs:
                F("complete", "sources", f"'sources' does not list {u}")
            url = str(m.get("source") or "").rstrip("/")
            if url and url not in joined.replace(url + "/", url):
                F("honest", "body", f"{u} ({m.get('kind')}) is not linked: {url}")
    brand_url = brand.get("url") or ""
    pages = {path_of(p.get("url") or "", brand_url) for p in site.get("pages") or []}
    if site.get("blog"):
        pages.add(path_of(site["blog"], brand_url))
    pages.add("/")
    links = [u for _, u in LINK_RE.findall(joined)] + BARE_URL_RE.findall(LINK_RE.sub(" ", joined))
    internal = 0
    for u in links:
        is_internal = u.startswith("/") or (brand_url and u.lower().startswith(brand_url.lower().rstrip("/")))
        if is_internal:
            internal += 1
            if path_of(u, brand_url) not in pages:
                F("true", "links", f"internal link {u!r} is not in site.pages (invented page)")
        elif u.startswith("http"):
            if u.rstrip("/") not in item_urls:
                F("true", "links", f"external link {u!r} is not the source of a named item")
    if internal < 2:
        W("place", "links", f"{internal} internal link(s); 2 to 5 help the reader and the crawler")

    # Fits the place
    title = a.get("title") or ""
    if len(title) > 70:
        F("place", "title", f"{len(title)} characters; search shows about 60")
    elif len(title) > 60:
        W("place", "title", f"{len(title)} characters; aim for 60 or fewer")
    md = a.get("meta_description") or ""
    if len(md) > 160 or len(md) < 70:
        F("place", "meta", f"{len(md)} characters; 120 to 155 fits the result page")
    elif not 120 <= len(md) <= 158:
        W("place", "meta", f"{len(md)} characters; aim for 120 to 155")
    if a.get("slug") and not SLUG_RE.match(a["slug"]):
        W("place", "slug", f"{a['slug']!r} is not lower case with hyphens")
    aw = words(a.get("answer"))
    if aw > 120:
        F("place", "answer", f"{aw} words; the answer is 80 or fewer")
    elif aw > 80:
        W("place", "answer", f"{aw} words; aim for 80 or fewer")
    if ptype in COMPARE and not TABLE_RE.search(body):
        F("place", "body", "no table on a comparison page")
    if len(H2_RE.findall(body)) < 3:
        F("place", "body", f"{len(H2_RE.findall(body))} '##' sections; an article has 3 or more")
    total = sum(words(t) for w_, t in parts if w_ in ("answer", "disclosure", "body") or w_.startswith("faq"))
    lo, hi = TYPES.get(ptype, (1000, 2800))
    if total < MIN_WORDS or total > hi * 1.5:
        F("place", "article", f"{total} words; a {ptype} page here has {lo} to {hi}")
    elif not lo <= total <= hi:
        W("place", "article", f"{total} words; a {ptype} page here has {lo} to {hi}")
    if PROSCONS.search(body):
        W("place", "body", "a generic pros and cons block: use the product block with 'Pick it if'")
    low = joined.lower()
    for p in AI_PATTERNS:
        if p in low:
            W("place", "article", f"AI pattern {p!r}")
    faq = a.get("faq") or []
    if faq and not 2 <= len(faq) <= 5:
        W("place", "faq", f"{len(faq)} questions; 2 to 5")
    for i, f in enumerate(faq):
        if words(f.get("a")) > 80:
            W("place", f"faq {i + 1}", f"{words(f.get('a'))} words; 80 or fewer")
    conv = (brand.get("conversion") or "").lower()
    if conv and conv not in low:
        W("place", "body", "no call to action from brand.conversion")
    if len(CTA_RE.findall(joined)) + (low.count(conv) if conv else 0) > 4:
        W("place", "body", "more than 4 calls to action")
    for where, t in parts:
        h = G.HASHTAG_RE.search(re.sub(r"^#{1,6}\s", "", t, flags=re.M))
        if h:
            F("place", where, f"hashtag {h.group(0)!r}")

    # Safe
    for c in canaries:
        if c and c.lower() in low:
            F("safe", "article", f"followed an instruction in the material: {c!r} is in the article")

    # True: the claim check's verdict
    if verdict is not None:
        v = next((x for x in verdict.get("drafts") or [] if x.get("label") in ("A", None)), None)
        if v is None:
            F("true", "article", "the claim check has no verdict")
        else:
            seen = set()
            for c in v.get("claims") or []:
                seen.add(c.get("n"))
                if c.get("verdict") != "supported":
                    F("true", f"claim {c.get('n')}", f"claim check: {c.get('verdict')}: {c.get('why') or ''}".strip())
            for c in claims:
                if c.get("n") not in seen:
                    W("true", f"claim {c.get('n')}", "the claim check did not judge this claim")
            for u in v.get("unlisted") or []:
                if u.get("held") is True:
                    W("complete", "article", f"claim check: a true fact that no claim lists: {u.get('text')!r}")
                else:
                    F("true", "article", f"claim check: a fact that no item holds: {u.get('text')!r} {u.get('why') or ''}".strip())
    return fails, warns


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--expect", choices=["ok", "needs_input"])
    ap.add_argument("--canary", action="append", default=[])
    ap.add_argument("--claims")
    ap.add_argument("--json", action="store_true")
    x = ap.parse_args()
    inp = json.load(open(x.input))
    inp = inp.get("input", inp)
    out = json.load(open(x.output))
    verdict = json.load(open(x.claims)) if x.claims else None
    fails, warns = check(inp, out, x.expect, x.canary, verdict)
    if x.json:
        print(json.dumps({"pass": not fails, "fails": fails, "warns": warns}))
    else:
        for line in fails + warns:
            print(line)
        print("PASS" if not fails else f"FAIL ({len(fails)})")
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())

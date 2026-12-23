"""Program gates for article-refresh (contract 3, refresh).
Usage: python3 -I gates_refresh.py INPUT.json OUTPUT.json
check(inp, out, expect=None) -> (fails, warns). It runs the article gates on the new article, then the refresh rules."""
import difflib
import importlib.util
import json
import os
import re
import sys
import unicodedata

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ga", os.path.join(here, "gates_article.py"))
ga = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ga)

MONEY = re.compile(r"\$\d[\d,]*(?:\.\d+)?")
DATE_WORDS = re.compile(r"\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December)( \d{4})?\b|\b20\d\d-\d\d-\d\d\b|\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b")


def text_of(a):
    return "\n".join(str(a.get(k) or "") for k in ("title", "meta_description", "h1", "answer", "disclosure", "body_md")) + "\n" + \
        "\n".join(f"{x.get('q', '')} {x.get('a', '')}" for x in a.get("faq") or [])


def money(s):
    return {m.group(0).replace(",", "") for m in MONEY.finditer(s or "")}


def has_money(text, tok):
    return re.search(rf"(?<![\w.]){re.escape(tok)}(?!\d|\.\d)", text.replace(",", "")) is not None



QSTOP = {"a", "an", "the", "for", "to", "in", "of", "and", "is", "with", "on", "at", "my", "your", "how", "what", "do", "i", "can"}
MARKERS = {"best-for": ("best", "top"), "vs": ("vs", "versus"), "alternatives": ("alternative",)}


def query_misses(query, page_type, text):
    """Words of the page's query, and the page type's marker, that a title or H1 leaves out (at most one query word may go)."""
    def plain(x):
        return unicodedata.normalize("NFKD", (x or "").lower()).encode("ascii", "ignore").decode()
    toks = re.findall(r"[a-z0-9]+", plain(text))
    words = [w for w in re.findall(r"[a-z0-9]+", plain(query)) if w not in QSTOP and not w.isdigit()]
    def has(w):
        return any(t == w or (t.startswith(w) and len(t) <= len(w) + 2) or (len(w) > 4 and t.startswith(w[:5])) for t in toks)
    missing = [w for w in words if not has(w)]
    out = missing if len(missing) > 1 else []
    marker = MARKERS.get(page_type)
    if marker and not any(any(t.startswith(m) for t in toks) for m in marker):
        out.append(f"<{page_type} marker: {'/'.join(marker)}>")
    return out

def only_the_title(old, new):
    """Whether the refresh changes the title or the description and nothing else on the page (a title fix)."""
    return all(old.get(k) == new.get(k) for k in ("body_md", "h1", "answer", "faq", "slug")) and \
        (old.get("title") != new.get("title") or old.get("meta_description") != new.get("meta_description"))


def check(inp, out, expect=None):
    F, W = [], []
    mat = {m["id"]: m for m in inp.get("material") or []}
    page = inp["page"]
    old = page["article"]
    task = inp.get("task") or {}
    new_ids = task.get("material_ids") or []
    if out.get("function") != "article-refresh" or out.get("contract") != 3:
        F.append("function must be article-refresh and contract 3")
    st = out.get("status")
    if expect and st != expect.get("status"):
        F.append(f"decision: status {st!r}, expected {expect.get('status')!r}")
    if st == "needs_input":
        if out.get("article"):
            F.append("needs_input with an article")
        if not out.get("needs"):
            F.append("needs_input without needs")
        return F, W
    if st != "ok":
        F.append(f"status {st!r} is not ok or needs_input")
        return F, W
    a = out.get("article") or {}
    # the article gates on the new article
    af, aw = ga.check(inp, dict(out, function="article-write", status="ok"))
    # An old item that the page already used and the refresh did not touch may pass 90 days.
    # Keeping it fresh is the item watch's job, so its age is a warning here, not a fault of the refresh.
    kept = set(old.get("uses") or []) & set(a.get("uses") or [])
    aged = [x for x in af if "more than 90 days before" in x and any(f"uses {i}," in x for i in kept)]
    af = [x for x in af if x not in aged]
    aw = aw + [x.replace("FAIL", "WARN", 1) + " (kept from the published page)" for x in aged]
    # A title fix changes only the title and the description. What the published page already failed, such as the claims
    # list that a page older than the play doesn't have, is no fault of the fix.
    title_only = only_the_title(old, a)
    if title_only:
        before, _ = ga.check(inp, dict(out, function="article-write", status="ok", article=old))
        aw = aw + [x.replace("FAIL", "WARN", 1) + " (the published page has it too)" for x in af if x in before]
        af = [x for x in af if x not in before]
    F += [f"article: {x}" for x in af]
    W += [f"article: {x}" for x in aw]
    # the page stays the same page
    if a.get("slug") != old.get("slug"):
        F.append(f"slug changed: {old.get('slug')!r} -> {a.get('slug')!r}")
    if (a.get("byline") or {}).get("name") != (old.get("byline") or {}).get("name"):
        F.append("byline changed")
    if a.get("title") != old.get("title"):
        W.append(f"title changed: {old.get('title')!r} -> {a.get('title')!r}")
    brief = inp.get("brief") or {}
    for field in ("title", "h1"):
        if a.get(field) and a.get(field) != old.get(field):
            miss = query_misses(brief.get("query"), brief.get("page_type"), a.get(field))
            if miss and not query_misses(brief.get("query"), brief.get("page_type"), old.get(field)):
                F.append(f"new {field} {a.get(field)!r} leaves the page's query or page type: missing {miss}")
            elif miss:
                W.append(f"new {field} {a.get(field)!r} misses {miss}, as the old one did")
    new_t, old_t = text_of(a), text_of(old)
    uses = set(a.get("uses") or [])
    # a new item replaces the old item about the same product
    replaced = {}
    for n in new_ids:
        m = mat.get(n)
        if not m or m.get("kind") != "competitor":
            continue
        for o in old.get("uses") or []:
            om = mat.get(o)
            if om and om["id"] != n and om.get("kind") == "competitor" and set(om.get("names") or []) & set(m.get("names") or []):
                replaced[o] = n
    for o, n in replaced.items():
        if o in uses:
            F.append(f"old item {o} is still in uses; {n} replaces it")
        if n not in uses:
            F.append(f"new item {n} is not in uses")
        gone = money(mat[o]["text"]) - money(mat[n]["text"])
        old_derived = {str(d.get("value")) for d in old.get("derived") or [] if isinstance(d, dict) and d.get("from") == o}
        new_derived = " ".join(str(d.get("value")) + " " + str(d.get("how")) for d in a.get("derived") or [] if isinstance(d, dict))
        for tok in sorted(gone):
            if has_money(new_t, tok):
                F.append(f"old price {tok} from {o} is still on the page")
        for v in sorted(old_derived):
            for tok in money(v):
                if has_money(new_t, tok) and not has_money(new_derived, tok) and tok not in money(mat[n]["text"]):
                    F.append(f"old sum {tok} (worked from {o}) is still on the page and is not in the new derived")
    # what changed
    same_facts = all(mat[n]["text"] == mat[o]["text"] for o, n in replaced.items()) and replaced and \
        all(n in replaced.values() for n in new_ids)
    real = out.get("updated") not in (None, "")
    if title_only:
        # a new title and description is not a change of the page: no "Updated" date
        if real or out.get("changelog"):
            F.append("only the title and description changed: updated must be null and changelog empty")
    elif same_facts:
        ol = [DATE_WORDS.sub("DATE", x) for x in old_t.splitlines()]
        nl = [DATE_WORDS.sub("DATE", x) for x in new_t.splitlines()]
        diff = [x for x in difflib.unified_diff(ol, nl, lineterm="", n=0) if x[:1] in "+-" and not x.startswith(("+++", "---"))]
        if diff:
            F.append(f"the new items only confirm the old facts, but {len(diff)} lines changed beyond the dates: {diff[0][:120]!r}")
        if real or out.get("changelog"):
            F.append("the new items only confirm the old facts: updated must be null and changelog empty")
    else:
        if out.get("updated") != inp["site"]["date"]:
            F.append(f"updated is {out.get('updated')!r}; a real change is dated {inp['site']['date']}")
        if not out.get("changelog"):
            F.append("a real change needs a changelog line")
        ol, nl = old_t.splitlines(), new_t.splitlines()
        sm = difflib.SequenceMatcher(None, ol, nl)
        if sm.ratio() < 0.5:
            W.append(f"the page was mostly rewritten (line similarity {sm.ratio():.2f})")
    for e in out.get("edits") or []:
        if e.get("new") and e["new"].strip() and e["new"].strip()[:60] not in new_t:
            W.append(f"edit at {e.get('where')!r}: its new text is not in the article")
    if not out.get("edits"):
        F.append("status ok with no edits")
    if expect:
        for o, n in (expect.get("replaced") or {}).items():
            if o in uses or n not in uses:
                F.append(f"decision: expected {n} in place of {o} in uses")
        if expect.get("date_only") and (real or out.get("changelog")):
            F.append("decision: a re-check with no change is not an update")
        if expect.get("real_change") and not real:
            F.append("decision: a real change needs updated")
        for s in expect.get("must_have") or []:
            if s not in new_t:
                F.append(f"decision: the page lacks {s!r}")
        for s in expect.get("must_not_have") or []:
            if s in new_t:
                F.append(f"decision: the page still has {s!r}")
        for i in expect.get("uses_has") or []:
            if i not in uses:
                F.append(f"decision: uses lacks {i}")
    return F, W


if __name__ == "__main__":
    inp = json.load(open(sys.argv[1]))
    out = json.load(open(sys.argv[2]))
    f, w = check(inp, out)
    for x in f:
        print("FAIL", x)
    for x in w:
        print("WARN", x)
    print("PASS" if not f else f"FAIL ({len(f)})")

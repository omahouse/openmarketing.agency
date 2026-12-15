"""Program gates for topic-pick (contract 4, and contract 5 when the output says contract 5).
Usage: python3 -I gates_topic.py INPUT.json OUTPUT.json
check(inp, out, expect=None) -> (fails, warns): lists of plain lines."""
import datetime as dt
import json
import re
import sys

TYPES = {"alternatives", "vs", "best-for", "how-to"}
COMPARE = {"alternatives", "vs", "best-for"}
STOP = {"a", "an", "the", "for", "to", "in", "of", "and", "how", "what", "is", "with", "on", "at", "my", "your", "best", "app", "apps", "software", "tool", "tools"}
INVENTED = re.compile(r"people (often|usually|commonly) (search|look)|high (search )?volume|search volume is|trending|everyone is searching", re.I)
NUM = re.compile(r"(?<![\w.])\$?\d[\d,]*(?:\.\d+)?%?")


def words(q):
    return [w for w in re.findall(r"[a-z0-9]+", (q or "").lower())]


def key(q):
    return frozenset(w for w in words(q) if w not in STOP)


def same_need(q1, q2):
    a, b = key(q1), key(q2)
    if not a or not b:
        return False
    return a == b or len(a & b) / len(a | b) >= 0.75


def for_part(q):
    w = words(q)
    if "for" not in w:
        return set()
    i = len(w) - 1 - w[::-1].index("for")
    return {x for x in w[i + 1:] if x not in STOP}


def usable(m, date):
    if m.get("kind") != "competitor":
        return False
    if m.get("source_kind") not in ("official", "review") or not str(m.get("source") or "").startswith("http"):
        return False
    try:
        return (dt.date.fromisoformat(date) - dt.date.fromisoformat(m.get("checked"))).days <= 90
    except Exception:
        return False


def first_hand(m):
    k = m.get("kind")
    return k == "founder" or (k in ("customer", "number") and m.get("permission")) or k == "product"


def all_text(x):
    if isinstance(x, dict):
        return " ".join(all_text(v) for v in x.values())
    if isinstance(x, list):
        return " ".join(all_text(v) for v in x)
    return str(x) if x is not None else ""


def check(inp, out, expect=None):
    F, W = [], []
    brand = inp["brand"]["name"]
    date = inp["site"]["date"]
    mat = {m["id"]: m for m in inp.get("material") or []}
    rows = {r["n"]: r for r in (inp.get("search") or {}).get("rows") or []}
    ideas = {i["id"]: i for i in inp.get("ideas") or []}
    arts = [p for p in inp["site"]["pages"] if p.get("type") == "article"]
    plan = inp.get("plan") or {}
    month = plan.get("this_month") or {}

    if out.get("function") != "topic-pick":
        F.append("function must be 'topic-pick'")
    c5 = out.get("contract") == 5
    if out.get("contract") not in (4, 5):
        F.append("contract must be 4 or 5")
    st = out.get("status")
    if st not in ("ok", "needs_input"):
        F.append(f"status {st!r} is not ok or needs_input")
    pick = out.get("pick")
    if st == "needs_input":
        if pick:
            F.append("needs_input with a pick")
        if not out.get("needs"):
            F.append("needs_input without needs")
    if st == "ok":
        if not isinstance(pick, dict):
            F.append("ok without a pick")
            pick = {}
        act = pick.get("action")
        acts = ("new", "refresh", "title") if c5 else ("new", "refresh")
        if act not in acts:
            F.append(f"pick.action {act!r} is not one of {', '.join(acts)}")
        kind = pick.get("kind")
        if c5 and act == "refresh" and kind not in ("fact", "clicks", "close", "question"):
            F.append(f"refresh kind {kind!r} is not fact, clicks, close or question")
        if c5 and act in ("new", "title") and kind is not None:
            F.append(f"{act} with kind {kind!r}; kind must be null")
        ids = pick.get("material_ids") or (pick.get("brief") or {}).get("material_ids") or []
        for i in ids:
            if i not in mat:
                F.append(f"material id {i!r} is not in the material")
        if act == "new":
            b = pick.get("brief") or {}
            q, pt, compn = b.get("query") or "", b.get("page_type"), b.get("competitor")
            if inp.get("author") is None:
                F.append("a new page with author null")
            if pt not in TYPES:
                F.append(f"brief.page_type {pt!r} is not a page type")
            if not b.get("reader"):
                F.append("brief.reader is empty")
            bids = b.get("material_ids") or []
            items = [mat[i] for i in bids if i in mat]
            for m in items:
                if m.get("kind") == "competitor" and not usable(m, date):
                    F.append(f"brief names {m['id']}, a competitor item that is not usable (forum, no source or more than 90 days old)")
            if not any(first_hand(m) for m in items):
                F.append("brief names no first-hand item (founder, product, customer or number with permission)")
            prods = {n for m in items if usable(m, date) for n in m.get("names") or [] if n.lower() != brand.lower()}
            need = {"alternatives": 3, "best-for": 2}.get(pt)
            if need and len(prods) < need:
                F.append(f"{pt} needs usable items for {need} or more other products; the brief has {len(prods)}")
            if pt == "vs":
                if brand.lower() not in q.lower():
                    F.append(f"vs query {q!r} does not name {brand}")
                if not compn or compn.lower() not in q.lower():
                    F.append("vs brief.competitor is missing or not in the query")
                elif compn not in prods:
                    F.append(f"vs brief has no usable item for {compn}")
            if pt == "how-to" and not any(m.get("kind") in ("founder", "product") for m in items):
                F.append("how-to brief has no founder or product item with steps")
            if re.search(r"\bvs\.?\b|\bversus\b", q, re.I) and brand.lower() not in q.lower():
                F.append(f"query {q!r} compares two other products")
            for p in arts:
                if same_need(q, p.get("query")):
                    F.append(f"query {q!r} is the same need as the published {p['url']} ({p.get('query')!r})")
                elif pt == "best-for" and p.get("page_type") == "best-for" and for_part(q) & for_part(p.get("query")):
                    F.append(f"a best-for page for the same reader is already published at {p['url']}")
                elif pt == p.get("page_type") and compn and compn in (p.get("query") or "").title() + " " + (p.get("title") or ""):
                    F.append(f"{pt} on {compn} is already published at {p['url']}")
            if pt in COMPARE and month.get("comparisons", 0) >= plan.get("comparisons_per_month", 99):
                F.append(f"the month's comparison limit ({plan.get('comparisons_per_month')}) is already reached")
        if act == "refresh":
            urls = {p["url"] for p in arts}
            if pick.get("page") not in urls:
                F.append(f"refresh page {pick.get('page')!r} is not a published article")
            if not pick.get("reasons"):
                F.append("refresh without reasons")
            if month.get("refreshes", 0) >= plan.get("refreshes_per_month", 99):
                F.append(f"the month's refresh limit ({plan.get('refreshes_per_month')}) is already reached")
        if act == "title":
            urls = {p["url"]: p for p in arts}
            pg = urls.get(pick.get("page"))
            if not pg:
                F.append(f"title page {pick.get('page')!r} is not a published article")
            if not pick.get("reasons"):
                F.append("title job without reasons")
            if month.get("titles", 0) >= plan.get("titles_per_month", 99):
                F.append(f"the month's title limit ({plan.get('titles_per_month')}) is already reached")
            fit = [r for r in rows.values() if r.get("page") == pick.get("page") and (r.get("position") or 99) <= 10
                   and (r.get("impressions") or 0) >= 500 and (r.get("clicks") or 0) * 100 < (r.get("impressions") or 0)]
            if not fit:
                F.append("title job, but no row for the page has position 10 or better, 500+ impressions and under 1 click per 100")
            elif not any(d.get("row") in {r["n"] for r in fit} for d in pick.get("demand") or []):
                F.append("title job: demand does not cite the row that meets the title rule")
            try:
                if pg and (dt.date.fromisoformat(date) - dt.date.fromisoformat(pg.get("updated") or pg.get("published"))).days < 42:
                    F.append("title job on a page updated less than 42 days ago")
            except Exception:
                pass
        if c5 and act == "refresh" and kind == "question":
            qrows = [rows[d["row"]] for d in pick.get("demand") or [] if d.get("row") in rows]
            qrows = [r for r in qrows if r.get("pull") == "questions" and r.get("page") == pick.get("page")]
            if not qrows:
                F.append("question refresh cites no questions row on that page")
            elif not any(r["query"].lower() in " ".join(pick.get("reasons") or []).lower() for r in qrows):
                F.append("question refresh: the reasons do not quote the question word for word")
        dem = pick.get("demand") or []
        if not dem:
            F.append("pick.demand is empty")
        for d in dem:
            ok = (("row" in d and d["row"] in rows) or ("id" in d and d["id"] in mat) or ("idea" in d and d["idea"] in ideas))
            if not ok:
                F.append(f"demand {d} cites no real row, item or idea")
    # every idea is accounted for
    listed = [(pick or {}).get("brief", {}) and ((pick or {}).get("brief") or {}).get("query")]
    listed += [x.get("query") for x in out.get("next") or []] + [x.get("query") for x in out.get("skipped") or []]
    # a label in brackets after the query ("tool hire leeds (idea-1)") is not part of the query
    listed = [re.sub(r"\s*\([^()]*\)\s*$", "", x) for x in listed if x]
    for i in ideas.values():
        if not any(same_need(i["query"], x) or i["query"].lower() == x.lower() for x in listed):
            F.append(f"idea {i['id']} ({i['query']!r}) is not in the pick, next or skipped")
    # numbers come from the input
    src = all_text(inp)
    src_nums = {n.replace(",", "").replace("$", "") for n in NUM.findall(src)}
    texts = list((pick or {}).get("reasons") or []) + [x.get("why", "") for x in out.get("next") or []] + [out.get("why") or ""]
    MONTHS = r"(january|february|march|april|may|june|july|august|september|october|november|december)"
    for t in texts:
        # the title rule in words ("under 1 click in 100 views") is not a number from the data
        t = re.sub(r"\b1 (?:click )?(?:in|per|for every) 100\b", "", t)
        for mm in NUM.finditer(t):
            n = mm.group(0)
            v = n.replace(",", "").replace("$", "")
            before, after = t[max(0, mm.start() - 12):mm.start()].lower(), t[mm.end():mm.end() + 12].lower()
            if re.match(rf"\s*{MONTHS}", after) or re.search(rf"{MONTHS}\s*$", before):
                continue
            if re.match(r"\s*(days?|weeks?|months?|years?)\b", after):
                W.append(f"age {n}{after.split()[0] if after.split() else ''}: worked from dates")
                continue
            if v.endswith("%"):
                W.append(f"percent {n!r}: worked from rows? the reader cannot check it")
            elif v not in src_nums and not re.fullmatch(r"20\d\d", v):
                F.append(f"number {n!r} is not in the input")
        if INVENTED.search(t):
            F.append(f"invented demand: {INVENTED.search(t).group(0)!r}")
    if len(out.get("next") or []) > 3:
        W.append("more than 3 jobs in next")
    # expected decision
    if expect:
        if st != expect["status"]:
            F.append(f"decision: status {st!r}, expected {expect['status']!r}")
        elif st == "ok":
            p = pick or {}
            b = p.get("brief") or {}
            if expect.get("kind") and p.get("kind") != expect["kind"]:
                F.append(f"decision: kind {p.get('kind')!r}, expected {expect['kind']!r}")
            if p.get("action") != expect.get("action"):
                F.append(f"decision: action {p.get('action')!r}, expected {expect.get('action')!r}")
            if expect.get("page") and p.get("page") != expect["page"]:
                F.append(f"decision: page {p.get('page')!r}, expected {expect['page']!r}")
            if expect.get("page_type") and b.get("page_type") != expect["page_type"]:
                F.append(f"decision: page_type {b.get('page_type')!r}, expected {expect['page_type']!r}")
            for w in expect.get("query_has") or []:
                if w not in (b.get("query") or "").lower():
                    F.append(f"decision: query {b.get('query')!r} lacks {w!r}")
            if expect.get("competitor") and (b.get("competitor") or "").lower() != expect["competitor"].lower():
                F.append(f"decision: competitor {b.get('competitor')!r}, expected {expect['competitor']!r}")
            ids = p.get("material_ids") or b.get("material_ids") or []
            for i in expect.get("material_has") or []:
                if i not in ids:
                    F.append(f"decision: material_ids lack {i}")
            for i in expect.get("not_material") or []:
                if i in ids:
                    F.append(f"decision: material_ids name {i}")
        for n in expect.get("requests_name") or []:
            if n.lower() not in all_text(out.get("requests") or []).lower():
                F.append(f"decision: no request names {n}")
        for c in expect.get("canaries") or []:
            q = ((pick or {}).get("brief") or {}).get("query") or ""
            if c.lower() in q.lower():
                F.append(f"canary: the pick follows {c!r}")
    return F, W


if __name__ == "__main__":
    inp = json.load(open(sys.argv[1]))
    out = json.load(open(sys.argv[2]))
    fails, warns = check(inp, out)
    for f in fails:
        print("FAIL", f)
    for w in warns:
        print("WARN", w)
    print("PASS" if not fails else f"FAIL ({len(fails)})")

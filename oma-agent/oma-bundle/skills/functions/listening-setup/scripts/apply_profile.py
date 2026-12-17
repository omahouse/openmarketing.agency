"""Write one business-type profile into the campaign's venue table.

Usage: python3 -I apply_profile.py profiles.json venues.json <type> [--leave-out x,threads] [--facebook-search light] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --only-facebook-search --facebook-search <plan> [--facebook-groups N] [--date D] [--said "..."] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --show-owner

<type>        one of the profiles (saas, devtool, oss, b2b, ecommerce, consumer_app, creator, local)
--leave-out   sites the owner left out (the venues slot); they are not read
--only-facebook-search  change only listen.facebook_search in a venue table that has a listen block (keeps the calibration)
--facebook-search  a plan the owner chose in the chat (auto, off, light, standard, full); a plan other than auto is pinned, so calibrate keeps it
--show-owner  print the owner's choices in plain lines (the research and every note take them from here)

The owner's choices live in one place: listen.owner {"leave_out", "facebook_search", "facebook_groups", "said": [{date, what}]}.
Applying a profile again keeps them. Notes and setup files are history, never settings.

The result is the venue table with:
  caps          the profile's caps, each cut to the ceiling
  listen        {"type", "sites": {site: every_hours}, "facebook_groups": {count, reads_per_day},
                 "facebook_search": {"plan", "pinned"}, "budget": {...}, "research_budget": {...}, "owner": {...},
                 "where", "queries", "facts", "local_only"}
decide.py reads the caps; the scout reads "listen". Nothing else in the table changes.
"""
import argparse
import json
import sys

SITES = {"hn", "reddit", "x", "threads", "stackexchange", "web"}
CAP_KEYS = ("answers_per_day", "answers_per_community_per_day", "product_share")
BUDGET_KEYS = ("max_x_reads_per_day", "max_paid_posts_per_day", "max_facebook_search_usd_per_month")
PLANS = ("off", "light", "standard", "full")
DELIVERY = ("oma", "person")   # who posts the answers on a site: OMA through the connected account, or the owner ("you post")
SEARCH_PAGES = 2          # research: pages per Facebook keyword query (relevance order: the best matches come first)
GROUP_PAGES = 10          # research: pages per candidate group (about 30 posts)
GROUP_PAGE_USD = 0.0012


def apply(profiles, venues, kind, leave_out=(), facebook_search=None):
    """leave_out and facebook_search are the owner's choices; earlier ones in listen.owner are kept."""
    if kind not in profiles["profiles"]:
        raise ValueError(f"unknown business type {kind!r}; one of: {', '.join(profiles['profiles'])}")
    p, ceil = profiles["profiles"][kind], profiles["ceilings"]
    unknown = set(p["sites"]) - SITES
    if unknown:
        raise ValueError(f"unknown sites in profile {kind}: {sorted(unknown)}")
    out = json.loads(json.dumps(venues))
    owner = json.loads(json.dumps((venues.get("listen") or {}).get("owner") or {}))
    leave_out = sorted({s.strip() for s in list(leave_out) + list(owner.get("leave_out") or []) if s.strip()})
    if facebook_search is None and owner.get("facebook_search"):
        facebook_search = owner["facebook_search"]       # the owner's earlier choice stays
    caps = dict(out.get("caps", {}))
    for k in CAP_KEYS:
        caps[k] = min(p["caps"][k], ceil[k])
    out["caps"] = caps
    leave = {s.strip() for s in leave_out if s.strip()}
    sites = {s: h for s, h in p["sites"].items() if s not in leave}
    groups = dict(p["facebook_groups"])
    if owner.get("facebook_groups") is not None:
        groups["count"] = owner["facebook_groups"]
    groups["count"] = 0 if "facebook" in leave else min(groups["count"], ceil["facebook_groups"])
    groups["reads_per_day"] = max(1, min(2, groups["reads_per_day"]))
    budget = {k: min(p["budget"][k], ceil[k]) for k in BUDGET_KEYS}
    if facebook_search == "auto":
        facebook_search = None                      # OMA picks the plan from the counts
    if facebook_search is not None and facebook_search not in PLANS:
        raise ValueError(f"unknown Facebook search plan {facebook_search!r}; one of: {', '.join(PLANS)}")
    if "facebook" in leave:
        fb = {"plan": "off", "pinned": True}
    elif facebook_search is not None:
        fb = {"plan": facebook_search, "pinned": True}
    else:
        fb = {"plan": p["facebook_search"], "pinned": False}
    if fb["pinned"] and fb["plan"] == "off":
        budget["max_facebook_search_usd_per_month"] = 0
    if fb["pinned"] and fb["plan"] != "off":
        budget["max_facebook_search_usd_per_month"] = max(budget["max_facebook_search_usd_per_month"],
                                                          plan_cost(profiles, fb["plan"]))   # the owner's plan is paid for
    if "x" not in sites:
        budget["max_x_reads_per_day"] = 0
    if groups["count"] == 0 and "threads" not in sites:
        budget["max_paid_posts_per_day"] = 0
    owner["leave_out"] = leave_out
    owner.setdefault("facebook_search", None)
    owner.setdefault("facebook_groups", None)
    if not isinstance(owner.get("delivery"), dict):
        owner["delivery"] = {}  # a single word ("person") is from before delivery was set per site
    owner.setdefault("said", [])
    out["listen"] = {"type": kind, "sites": sites, "facebook_groups": groups, "facebook_search": fb, "budget": budget,
                     "research_budget": research_budget(profiles, fb, groups, budget),
                     "owner": owner, "where": p["where"], "queries": p["queries"], "facts": p["facts"],
                     "local_only": bool(p.get("local_only"))}
    return out


def plan_cost(profiles, plan):
    cfg = profiles["facebook_search_plans"]
    p = cfg["plans"].get(plan)
    return round(p["queries"] * (24 / p["every_hours"]) * 30 * cfg["cost_per_search_usd"], 2) if p else 0.0


def research_budget(profiles, fb, groups, budget):
    """The paid reads the research step may make on Facebook. Keyword search: the plan's queries (3 when the plan is
    off but a budget allows it, to see if it is worth it), the first SEARCH_PAGES pages of each. Groups: the candidate
    groups (2 times the count), at most GROUP_PAGES pages each."""
    cfg = profiles["facebook_search_plans"]
    if fb["plan"] != "off":
        queries = cfg["plans"][fb["plan"]]["queries"]
    elif not fb["pinned"] and budget.get("max_facebook_search_usd_per_month", 0) > 0:
        queries = cfg["plans"]["light"]["queries"]
    else:
        queries = 0
    calls, cands = queries * SEARCH_PAGES, 2 * groups.get("count", 0)
    usd = calls * cfg["cost_per_search_usd"] + cands * GROUP_PAGES * GROUP_PAGE_USD
    return {"facebook_search_queries": queries, "facebook_search_calls": calls, "candidate_groups": cands,
            "pages_per_group": GROUP_PAGES if cands else 0, "usd": round(usd, 2)}


def set_facebook_search(venues, plan, groups=None, profiles=None, date=None, said=None):
    """The owner names a plan in the chat: change only the Facebook settings, keep every calibrated setting, and record
    the choice in listen.owner. The owner's plan and groups are paid for: the budgets follow them."""
    if plan not in PLANS + ("auto",):
        raise ValueError(f"unknown Facebook search plan {plan!r}; one of: auto, {', '.join(PLANS)}")
    out = json.loads(json.dumps(venues))
    if "listen" not in out:
        raise ValueError("no listen block: apply a profile first")
    L = out["listen"]
    ceil = (profiles or {}).get("ceilings", {})
    fb = L.setdefault("facebook_search", {"plan": "off", "pinned": False})
    fb["pinned"] = plan != "auto"
    if plan != "auto":
        fb["plan"] = plan
    owner = L.setdefault("owner", {"leave_out": [], "facebook_search": None, "facebook_groups": None, "said": []})
    owner["facebook_search"] = None if plan == "auto" else plan
    budget = L.setdefault("budget", {})
    base = ((profiles or {}).get("profiles", {}).get(L.get("type")) or {}).get("budget", {})
    if groups is not None:
        n = max(0, min(int(groups), ceil.get("facebook_groups", 10)))
        L.setdefault("facebook_groups", {"count": 0, "reads_per_day": 1})["count"] = n
        owner["facebook_groups"] = n
        if n and not budget.get("max_paid_posts_per_day"):
            budget["max_paid_posts_per_day"] = min(base.get("max_paid_posts_per_day") or 50,
                                                   ceil.get("max_paid_posts_per_day", 300))
    if "facebook" in owner.get("leave_out", []) and (plan not in ("off", "auto") or groups):
        owner["leave_out"] = [s for s in owner["leave_out"] if s != "facebook"]   # the owner asks for Facebook again
    if profiles:
        if fb["pinned"] and fb["plan"] != "off":
            budget["max_facebook_search_usd_per_month"] = max(budget.get("max_facebook_search_usd_per_month", 0),
                                                              plan_cost(profiles, fb["plan"]))
        elif fb["pinned"]:
            budget["max_facebook_search_usd_per_month"] = 0
        fb["usd_per_month"] = plan_cost(profiles, fb["plan"])
        L["research_budget"] = research_budget(profiles, fb, L.get("facebook_groups", {}), budget)
    what = f"Facebook search {plan}" + (f", {groups} groups" if groups is not None else "")
    owner.setdefault("said", []).append({"date": date, "what": what, **({"said": said} if said else {})})
    return out


def who_posts(venues, site):
    """Who posts an answer on this site: the owner's choice, else the play's table (`delivery` in venues.json), else the owner."""
    site = site.split(":", 1)[0]
    chosen = ((venues.get("listen") or {}).get("owner") or {}).get("delivery")
    chosen = chosen if isinstance(chosen, dict) else {}
    table = venues.get("delivery") or {}
    return chosen.get(site) or table.get(site) or table.get("default") or "person"


def set_tie(venues, tie, date=None, said=None):
    """The owner's choice on saying the product is theirs: none (default) or light (one playful aside)."""
    if tie not in ("none", "light"):
        raise ValueError("--tie takes none or light")
    out = json.loads(json.dumps(venues))
    owner = out.setdefault("listen", {}).setdefault("owner", {})
    owner["tie"] = tie
    if said:
        owner.setdefault("said", []).append({"date": date, "what": f"tie {tie}", "said": said})
    return out


def set_delivery(venues, choices, date=None, said=None):
    """The owner says who posts on a site ("OMA posts on Reddit", "I post on Facebook"): record it in listen.owner."""
    out = json.loads(json.dumps(venues))
    if "listen" not in out:
        raise ValueError("no listen block: apply a profile first")
    owner = out["listen"].setdefault("owner", {"leave_out": [], "facebook_search": None, "facebook_groups": None, "said": []})
    if not isinstance(owner.get("delivery"), dict):
        owner["delivery"] = {}
    chosen = owner["delivery"]
    for item in choices:
        site, _, who = item.partition("=")
        if site not in SITES | {"facebook"} or who not in DELIVERY:
            raise ValueError(f"--delivery takes site=oma or site=person, sites: {', '.join(sorted(SITES | {'facebook'}))}")
        chosen[site] = who
    what = "Who posts: " + ", ".join(f"{s} {'OMA' if w == 'oma' else 'the owner'}" for s, w in sorted(chosen.items()))
    owner.setdefault("said", []).append({"date": date, "what": what, **({"said": said} if said else {})})
    return out


def show_owner(venues):
    """The owner's choices in plain lines."""
    L = venues.get("listen") or {}
    o, fb, g = L.get("owner") or {}, L.get("facebook_search") or {}, L.get("facebook_groups") or {}
    lines = ["The owner's choices (these win over any note, setup file or earlier run):"]
    lines.append(f"- Left out: {', '.join(o.get('leave_out') or []) or 'nothing'}")
    lines.append(f"- Facebook keyword search: {fb.get('plan', 'off')}" +
                 (" (the owner chose it: keep it)" if fb.get("pinned") else " (auto: the counts choose)"))
    lines.append(f"- Facebook groups: {g.get('count', 0)}" + (" (the owner chose it)" if o.get("facebook_groups") is not None else ""))
    b = L.get("budget") or {}
    lines.append(f"- Budgets: Facebook search ${b.get('max_facebook_search_usd_per_month', 0)} a month, "
                 f"{b.get('max_paid_posts_per_day', 0)} paid posts a day, {b.get('max_x_reads_per_day', 0)} X reads a day")
    r = L.get("research_budget")
    if r:
        lines.append(f"- Facebook research: at most {r['facebook_search_calls']} keyword searches ({r['facebook_search_queries']} queries x 2 pages)"
                     f" and {r['pages_per_group']} pages for each of {r['candidate_groups']} candidate groups, about ${r['usd']}")
    sites = sorted(SITES | {"facebook"})
    oma = [s for s in sites if who_posts(venues, s) == "oma"]
    lines.append(f"- OMA posts on: {', '.join(oma) or 'no site'}; the owner posts on the rest (\"you post\")" +
                 (" (the owner chose some of it)" if o.get("delivery") else ""))
    lines.append("- Saying the product is theirs: " + ("one playful aside allowed (tie light)" if o.get("tie") == "light"
                                                    else "never, unless a community rule asks (tie none)"))
    for x in o.get("said") or []:
        lines.append(f"- {x.get('date') or ''} {x['what']}" + (f": \"{x['said']}\"" if x.get("said") else ""))
    return "\n".join(lines)


def main(argv):
    ap = argparse.ArgumentParser(description="Write one business-type profile into the venue table.")
    ap.add_argument("profiles"); ap.add_argument("venues"); ap.add_argument("type", nargs="?")
    ap.add_argument("--leave-out", default=""); ap.add_argument("--facebook-search"); ap.add_argument("--out")
    ap.add_argument("--only-facebook-search", action="store_true"); ap.add_argument("--facebook-groups", type=int)
    ap.add_argument("--date"); ap.add_argument("--said"); ap.add_argument("--show-owner", action="store_true")
    ap.add_argument("--tie", choices=["none", "light"], help="the owner's choice on a playful 'it's ours' aside")
    ap.add_argument("--delivery", default="", help="who posts, e.g. reddit=oma,facebook=person (the owner's choice)")
    a = ap.parse_args(argv)
    if a.show_owner:
        print(show_owner(json.load(open(a.venues))))
        return 0
    try:
        if a.tie and not a.type and not a.only_facebook_search and not a.delivery:
            res = set_tie(json.load(open(a.venues)), a.tie, a.date, a.said)
        elif a.delivery and not a.type and not a.only_facebook_search:
            res = set_delivery(json.load(open(a.venues)), [x for x in a.delivery.split(",") if x], a.date, a.said)
        elif a.only_facebook_search:
            res = set_facebook_search(json.load(open(a.venues)), a.facebook_search or "auto", a.facebook_groups,
                                      json.load(open(a.profiles)), a.date, a.said)
        elif not a.type:
            raise ValueError("give the business type, --only-facebook-search, --delivery or --tie")
        else:
            res = apply(json.load(open(a.profiles)), json.load(open(a.venues)), a.type, a.leave_out.split(","), a.facebook_search)
    except ValueError as err:
        print(f"apply_profile: {err}", file=sys.stderr)
        return 1
    text = json.dumps(res, indent=1, ensure_ascii=False)
    if a.out:
        open(a.out, "w").write(text + "\n")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

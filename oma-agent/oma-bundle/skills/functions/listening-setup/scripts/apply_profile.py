"""Write one business-type profile into the campaign's venue table.

Usage: python3 -I apply_profile.py profiles.json venues.json <type> [--leave-out x,threads] [--facebook-search light] [--market ID] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --only-facebook-search --facebook-search <plan> [--facebook-groups N] [--date D] [--said "..."] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --market ID|US,CA|global [--hours 09:00-21:00] [--date D] [--said "..."] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --hours-now [--owner-zone Europe/Berlin] [--now 2026-12-19T06:00Z]
       python3 -I apply_profile.py profiles.json venues.json --show-owner

<type>        one of the profiles (saas, devtool, oss, b2b, ecommerce, consumer_app, creator, local)
--leave-out   sites the owner left out (the venues slot); they are not read
--only-facebook-search  change only listen.facebook_search in a venue table that has a listen block (keeps the calibration)
--facebook-search  a plan the owner chose in the chat (auto, off, light, standard, full); a plan other than auto is pinned, so calibrate keeps it
--market      where the buyers are, from the brand's facts: the country codes (ISO 3166) of a brand that sells or serves only
              there (a local business, a shop that delivers only inside its country), or "global". The posting hours then
              run in every time zone of those countries (data/country_zones.json); a global brand uses the owner's time zone
--hours       the posting hours, HH:MM-HH:MM in the market's time zones (default 08:00-22:00); the owner's choice
--hours-now   say whether it is now inside the posting hours, and when they start next. --owner-zone is the owner's time
              zone (the one on your "Conversation started" line); it counts only for a global brand. Without it, UTC
--show-owner  print the owner's choices in plain lines (the research and every note take them from here)

The owner's choices live in one place: listen.owner {"leave_out", "facebook_search", "facebook_groups", "said": [{date, what}]}.
Applying a profile again keeps them. Notes and setup files are history, never settings.

The result is the venue table with:
  caps          the profile's caps, each cut to the ceiling
  venues        the starting rows whose "types" leave out this business type are taken out (the software subreddits for a
                dress shop, for example); the venue search adds this business's own communities
  listen        {"type", "sites": {site: every_hours}, "facebook_groups": {count, reads_per_day},
                 "facebook_search": {"plan", "pinned"}, "budget": {...}, "research_budget": {...}, "owner": {...},
                 "where", "queries", "facts", "local_only", "hours": {"market", "zones", "from", "to"}}
decide.py reads the caps; the scout reads "listen". Nothing else in the table changes.
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

SITES = {"hn", "reddit", "x", "threads", "stackexchange", "web"}
CAP_KEYS = ("answers_per_day", "answers_per_community_per_day", "product_share")
BUDGET_KEYS = ("max_x_reads_per_day", "max_paid_posts_per_day", "max_facebook_search_usd_per_month")
PLANS = ("off", "light", "standard", "full")
DELIVERY = ("oma", "person")   # who posts the answers on a site: OMA through the connected account, or the owner ("you post")
SEARCH_PAGES = 2          # research: pages per Facebook keyword query (relevance order: the best matches come first)
GROUP_PAGES = 10          # research: pages per candidate group (about 30 posts)
GROUP_PAGE_USD = 0.0012
HOURS = ("08:00", "22:00")  # the default posting hours, in the market's time zones
COUNTRY_ZONES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "country_zones.json")


def apply(profiles, venues, kind, leave_out=(), facebook_search=None, market=None):
    """leave_out and facebook_search are the owner's choices; earlier ones in listen.owner are kept. market sets the
    posting hours' time zones; without it the earlier hours stay."""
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
    # The starting subreddits are a software business's; a shop, an app or a local business finds its own.
    rows = out.get("venues", {})
    out_of_type = sorted(k for k, row in rows.items()
                         if isinstance(row, dict) and isinstance(row.get("types"), list) and kind not in row["types"])
    for k in out_of_type:
        del rows[k]
    hours = (venues.get("listen") or {}).get("hours")
    out["listen"] = {"type": kind, "sites": sites, "facebook_groups": groups, "facebook_search": fb, "budget": budget,
                     "research_budget": research_budget(profiles, fb, groups, budget),
                     "owner": owner, "where": p["where"], "queries": p["queries"], "facts": p["facts"],
                     "local_only": bool(p.get("local_only")),
                     "hours": market_hours(market, hours) if market is not None else hours or market_hours("global")}
    if out_of_type:
        out["listen"]["rows_out_of_type"] = out_of_type
    return out


def market_hours(market, earlier=None, hours=None):
    """The posting hours for a market: the country codes of a brand that sells or serves only there, or "global".
    A local market runs in every time zone of its countries; a global one in the owner's time zone (`zones` empty)."""
    earlier = earlier or {}
    start, end = hours or (earlier.get("from", HOURS[0]), earlier.get("to", HOURS[1]))
    codes = sorted({c.strip().upper() for c in re.split(r"[,\s]+", market or "") if c.strip()})
    if not codes or codes == ["GLOBAL"]:
        return {"market": "global", "zones": [], "from": start, "to": end}
    table = json.load(open(COUNTRY_ZONES, encoding="utf-8"))["zones"]
    unknown = [c for c in codes if c not in table]
    if unknown:
        raise ValueError(f"unknown country code {', '.join(unknown)}: give ISO 3166 codes such as ID, US or GB, or global")
    zones = sorted({z for c in codes for z in table[c]})
    return {"market": codes, "zones": zones, "from": start, "to": end}


def parse_hours(text):
    """"09:00-21:00" → ("09:00", "21:00")."""
    m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*", text or "")
    if not m or int(m[1]) > 23 or int(m[3]) > 24 or int(m[2]) > 59 or int(m[4]) > 59:
        raise ValueError("--hours takes HH:MM-HH:MM, such as 09:00-21:00")
    start, end = f"{int(m[1]):02d}:{m[2]}", f"{int(m[3]):02d}:{m[4]}"
    if start == end:
        raise ValueError("--hours needs two different times")
    return start, end


def set_market(venues, market=None, hours=None, date=None, said=None):
    """Change the market (the posting hours' time zones) or the hours, and keep every calibrated setting."""
    out = json.loads(json.dumps(venues))
    if "listen" not in out:
        raise ValueError("no listen block: apply a profile first")
    L = out["listen"]
    earlier = L.get("hours") or {}
    span = parse_hours(hours) if hours else None
    if market is None:
        market = ",".join(earlier["market"]) if isinstance(earlier.get("market"), list) else "global"
    L["hours"] = market_hours(market, earlier, span)
    if span:
        owner = L.setdefault("owner", {"leave_out": [], "facebook_search": None, "facebook_groups": None, "said": []})
        owner["hours"] = f"{span[0]}-{span[1]}"
        owner.setdefault("said", []).append({"date": date, "what": f"posting hours {span[0]} to {span[1]}",
                                             **({"said": said} if said else {})})
    return out


def _minutes(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def hours_now(venues, owner_zone=None, now=None):
    """Whether `now` is inside the posting hours in any of the market's time zones (or the owner's for a global brand),
    and when they start next."""
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    h = (venues.get("listen") or {}).get("hours") or market_hours("global")
    zones = list(h.get("zones") or [])
    basis = "market"
    if not zones:
        basis = "owner" if owner_zone else "utc"
        zones = [owner_zone or "UTC"]
    try:
        tzs = {z: ZoneInfo(z) for z in zones}
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError(f"unknown time zone in {', '.join(zones)}") from None
    now = now or datetime.now(timezone.utc)
    start, end = _minutes(h.get("from", HOURS[0])), _minutes(h.get("to", HOURS[1]))

    def inside(minute):
        return start <= minute < end if start < end else minute >= start or minute < end

    local = {z: now.astimezone(tz) for z, tz in tzs.items()}
    awake = sorted(z for z, t in local.items() if inside(t.hour * 60 + t.minute))
    next_start = None
    if not awake:
        for tz in tzs.values():
            t = now.astimezone(tz)
            day = t.replace(hour=start // 60, minute=start % 60, second=0, microsecond=0)
            if day <= t:
                day = (t + timedelta(days=1)).replace(hour=start // 60, minute=start % 60, second=0, microsecond=0)
            at = day.astimezone(timezone.utc)
            next_start = at if next_start is None or at < next_start else next_start
    return {"inside": bool(awake), "basis": basis, "market": h.get("market", "global"), "from": h.get("from", HOURS[0]),
            "to": h.get("to", HOURS[1]), "zones": zones, "awake": awake,
            "next_start": next_start.strftime("%Y-%m-%dT%H:%MZ") if next_start else None}


def say_hours(r):
    """One plain line for the scout's note."""
    where = {"market": f"the market's time zones ({', '.join(r['zones'][:3])}{', …' if len(r['zones']) > 3 else ''})",
             "owner": f"the owner's time zone ({r['zones'][0]})",
             "utc": "UTC (no owner time zone given)"}[r["basis"]]
    if r["inside"]:
        return f"Inside the posting hours, {r['from']} to {r['to']} in {where}: read the sites that are due."
    return f"Outside the posting hours, {r['from']} to {r['to']} in {where}: read nothing. They start at {r['next_start']}."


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


OWNER_MAX_AGE_DAYS = 15   # the same limit as intent-check's decide.py


def set_max_age(venues, days, date=None, said=None):
    """The owner lets OMA answer older buyer posts ("answer posts up to 15 days old"): 1 to 15 days; 0 = each site's own limit."""
    if not 0 <= days <= OWNER_MAX_AGE_DAYS:
        raise ValueError(f"--max-age-days takes 0 (each site's own limit) to {OWNER_MAX_AGE_DAYS}")
    out = json.loads(json.dumps(venues))
    owner = out.setdefault("listen", {}).setdefault("owner", {})
    if days:
        owner["max_age_days"] = days
    else:
        owner.pop("max_age_days", None)
    what = f"answer buyer posts up to {days} days old" if days else "each site's own age limit"
    owner.setdefault("said", []).append({"date": date, "what": what, **({"said": said} if said else {})})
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
    lines.append(f"- Older buyer posts: answered up to {o['max_age_days']} days old where no reply answered them well (the owner chose it)"
                 if o.get("max_age_days") else "- Older buyer posts: no; each site's own age limit (1 day on Reddit)")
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
    h = L.get("hours") or {}
    if h.get("zones"):
        lines.append(f"- Posting hours: {h['from']} to {h['to']} in each time zone of the market "
                     f"({', '.join(h['market'])}: {', '.join(h['zones'][:4])}{', …' if len(h['zones']) > 4 else ''})")
    else:
        lines.append(f"- Posting hours: {h.get('from', HOURS[0])} to {h.get('to', HOURS[1])} in the owner's time zone "
                     "(the brand sells worldwide)")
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
    ap.add_argument("--max-age-days", type=int, help="answer buyer posts up to this many days old, at most 15; 0 = each site's own limit")
    ap.add_argument("--market", help="country codes of a brand that sells or serves only there (ID, US,CA), or global")
    ap.add_argument("--hours", help="the posting hours, HH:MM-HH:MM in the market's time zones (the owner's choice)")
    ap.add_argument("--hours-now", action="store_true", help="say whether it is now inside the posting hours")
    ap.add_argument("--owner-zone", help="the owner's IANA time zone; counts only for a global brand")
    ap.add_argument("--now", help="the time to check, ISO 8601 (default: now)")
    a = ap.parse_args(argv)
    if a.show_owner:
        print(show_owner(json.load(open(a.venues))))
        return 0
    if a.hours_now:
        try:
            now = datetime.fromisoformat(a.now.replace("Z", "+00:00")).astimezone(timezone.utc) if a.now else None
            r = hours_now(json.load(open(a.venues)), a.owner_zone, now)
        except ValueError as err:
            print(f"apply_profile: {err}", file=sys.stderr)
            return 1
        print(say_hours(r))
        print(json.dumps(r))
        return 0
    try:
        if (a.market is not None or a.hours) and not a.type:
            res = set_market(json.load(open(a.venues)), a.market, a.hours, a.date, a.said)
        elif a.max_age_days is not None and not a.type:
            res = set_max_age(json.load(open(a.venues)), a.max_age_days, a.date, a.said)
        elif a.tie and not a.type and not a.only_facebook_search and not a.delivery:
            res = set_tie(json.load(open(a.venues)), a.tie, a.date, a.said)
        elif a.delivery and not a.type and not a.only_facebook_search:
            res = set_delivery(json.load(open(a.venues)), [x for x in a.delivery.split(",") if x], a.date, a.said)
        elif a.only_facebook_search:
            res = set_facebook_search(json.load(open(a.venues)), a.facebook_search or "auto", a.facebook_groups,
                                      json.load(open(a.profiles)), a.date, a.said)
        elif not a.type:
            raise ValueError("give the business type, --only-facebook-search, --delivery, --tie, --max-age-days, --market or --hours")
        else:
            res = apply(json.load(open(a.profiles)), json.load(open(a.venues)), a.type, a.leave_out.split(","), a.facebook_search,
                        a.market)
            if a.hours:
                res = set_market(res, None, a.hours, a.date, a.said)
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

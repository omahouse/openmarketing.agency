"""Set how often to read each site, which communities to watch first, which Facebook groups to keep, and the daily
answer cap, from counts. Used twice: after the research step (counts from the last 7 days of posts, before the first
answer) and at each recalibration (counts from the play's own logs: day 14, then every 30 days).
When either keeps fewer Facebook groups than the profile's number, listen.facebook_groups.find_more says how many new
ones to look for at once; after that search, --mode groups sets only the groups, from the old and the new counts.
It runs once after each research or recalibration: it never asks for another search.

Usage: python3 -I calibrate.py venues.json stats.json profiles.json --mode research|review|groups --date 2026-12-15 [--out venues.json]
       python3 -I calibrate.py due venues.json record.json --date 2026-12-29     is a recalibration due today?

venues.json    the campaign's venue table, with the "listen" block that apply_profile.py wrote
stats.json     {"days": 7,                       (the default window; any count may carry its own "days")
                "sites": {"reddit": {"days": 30, "found": 480, "buyer_threads": 31, "too_old_when_found": 1}, ...},
                "communities": {"reddit:r/candles": {"buyer_threads": 4}, ...},
                "facebook_groups": {"facebook:candle makers uk": {"buyer_threads": 2}, ...},   (groups and pages)
                "facebook_search": {"found": 95, "buyer_threads": 7, "calls": 6},   (calls: the searches made)
                "cards": {"made": 12, "posted": 9, "skipped_at_cap": 6}}          (cards: review mode only)

Each change comes with its reason, in listen.calibration.changes, for the review note. The model does not set these.
"""
import argparse
import json
import sys

STEPS = [1, 2, 3, 6, 12, 24]          # read intervals in hours
PAID = {"x", "threads"}               # reads that cost money per post (Threads through Apify)
FOCUS = 10                            # communities to look in first
FOCUS_MIN_THREADS = 2                 # a community needs this many buyer threads in the counts to be one of them
GROUP_MIN_PER_WEEK = 0.5              # a group with fewer buyer posts a week is replaced
TOO_OLD_SHARE = 0.2                   # above this share of buyer threads found too old, read faster
MIN_CARDS = 5                         # fewer cards than this: no change to the daily cap


def snap_down(h):
    return max([s for s in STEPS if s <= h] or [STEPS[0]])


def interval(per_week, max_age):
    """Busy sites are read often; a site is read at least 2 times within its thread age."""
    if per_week >= 14:
        h = 1
    elif per_week >= 7:
        h = 2
    elif per_week >= 3:
        h = 3
    elif per_week >= 1:
        h = 6
    else:
        return None
    return min(h, snap_down(max_age / 2))


def plan_cost(cfg, plan):
    """About this many dollars a month for a Facebook search plan."""
    p = cfg["plans"].get(plan)
    return 0.0 if not p else p["queries"] * (24 / p["every_hours"]) * 30 * cfg["cost_per_search_usd"]


def calibrate(venues, stats, profiles, mode, date):
    out = json.loads(json.dumps(venues))
    L = out["listen"]
    ceil = profiles["ceilings"]
    base = profiles["profiles"][L["type"]]
    weeks = max(stats.get("days", 7), 1) / 7
    changes = []

    def wk(x):
        """A count can carry its own window: free sites are researched over 30 days, paid ones over 7."""
        return max(x.get("days", stats.get("days", 7)), 1) / 7

    def max_age(site):
        return out["venues"].get(site, out["default"])["max_age_hours"]

    only_groups = mode == "groups"

    # 1. Sites: read interval from buyer threads a week. Only the profile's sites; the owner's leave-out stays out.
    sites = {}
    for site in ([] if only_groups else base["sites"]):
        if site not in L["sites"] and site not in L.get("dropped", {}):
            continue                                       # left out by the owner
        s = stats.get("sites", {}).get(site)
        old = L["sites"].get(site)
        if s is None:
            if old:
                sites[site] = old
                if mode == "research":
                    changes.append({"what": f"{site}: not researched, the profile's {old} hours kept",
                                    "why": "no counts: OMA could not read it (no connection or access)"})
            continue
        rate = s.get("buyer_threads", 0) / wk(s)
        new = interval(rate, max_age(site))
        why = f"{rate:.1f} buyer threads a week"
        if new and mode == "review" and s.get("buyer_threads") and s.get("too_old_when_found", 0) / s["buyer_threads"] > TOO_OLD_SHARE:
            faster = STEPS[max(STEPS.index(new) - 1, 0)]
            if faster < new:
                new, why = faster, why + f", {s['too_old_when_found']} of {s['buyer_threads']} too old when found"
        if new is None:
            if site in PAID:
                L.setdefault("dropped", {})[site] = date
                changes.append({"what": f"stop reading {site}", "why": f"{why}; each read costs money"})
                continue
            new = snap_down(max_age(site) / 2)
            why += ": read it only as often as its thread age needs"
        sites[site] = new
        if new != old:
            changes.append({"what": f"read {site} every {new} hours (was {old or 'not read'})", "why": why})
    for site in list(L.get("dropped", {})):
        if site in sites:
            del L["dropped"][site]
    if not only_groups:
        L["sites"] = sites

    # 2. Communities to look in first: the most buyer threads a week.
    comm = sorted(((k, v.get("buyer_threads", 0) / wk(v)) for k, v in stats.get("communities", {}).items()),
                  key=lambda kv: -kv[1])
    counts = stats.get("communities", {})
    focus = [{"key": k, "buyer_threads_per_week": round(r, 1)} for k, r in comm
             if counts[k].get("buyer_threads", 0) >= FOCUS_MIN_THREADS][:FOCUS]
    if only_groups:
        focus = L.get("focus")
    elif focus != L.get("focus") or (not focus and mode == "research"):
        if focus:
            changes.append({"what": "communities to look in first: " + ", ".join(f["key"] for f in focus[:5]) + ("…" if len(focus) > 5 else ""),
                            "why": "the most buyer threads a week"})
        else:
            changes.append({"what": "no communities to look in first yet",
                            "why": f"no community had {FOCUS_MIN_THREADS} or more buyer threads; the search covers each whole site"})
    L["focus"] = focus

    # 3. Facebook groups and pages: keep the ones where buyers ask; replace the rest at once, not at the next
    #    recalibration: find_more asks for one more search, and --mode groups uses its counts.
    groups = stats.get("facebook_groups", {})
    G = L["facebook_groups"]
    if groups:
        keep, replace = [], []
        for k, v in sorted(groups.items(), key=lambda kv: -kv[1].get("buyer_threads", 0)):
            rate = v.get("buyer_threads", 0) / wk(v)
            (keep if rate >= GROUP_MIN_PER_WEEK else replace).append(k)
        want = min(G["count"], ceil["facebook_groups"])
        before = list(G.get("keep") or [])
        G["keep"] = keep[:want]
        G["replace"] = replace + keep[want:]
        if only_groups:
            G["find_more"] = 0
            new = [k for k in G["keep"] if k not in before]
            if new:
                changes.append({"what": "new groups: " + ", ".join(new),
                                "why": f"{GROUP_MIN_PER_WEEK} or more buyer posts a week in the search for new groups"})
            if len(G["keep"]) < want:
                changes.append({"what": f"{len(G['keep'])} of {want} groups kept; the group reads wait for the recalibration",
                                "why": "the search for new groups found no more with buyers"})
        else:
            G["find_more"] = want - len(G["keep"])
            if G["replace"]:
                changes.append({"what": "replace groups: " + ", ".join(G["replace"]),
                                "why": f"fewer than {GROUP_MIN_PER_WEEK} buyer posts a week, or more groups than the profile's {want}"})
            if G["find_more"]:
                changes.append({"what": f"find {G['find_more']} new groups now",
                                "why": f"{len(G['keep'])} of {want} groups have buyers; the replacements are found now, "
                                       "not at the next recalibration"})

    # 3b. Facebook keyword search: the plan follows buyer threads a week, within the monthly budget. A plan the owner
    #     pinned in the chat stays.
    fb = L.get("facebook_search")
    fs = stats.get("facebook_search")
    if fb is not None and not only_groups:
        cfg = profiles["facebook_search_plans"]
        budget = min(L["budget"].get("max_facebook_search_usd_per_month", 0), ceil["max_facebook_search_usd_per_month"])
        old = fb["plan"]
        if fs is None:
            if mode == "research" and not fb["pinned"]:
                changes.append({"what": f"Facebook search: not researched, the {old} plan kept",
                                "why": "no counts: OMA could not read it"})
        else:
            cap = (L.get("research_budget") or {}).get("facebook_search_calls")
            if mode == "research" and cap is not None and fs.get("calls", 0) > cap:
                changes.append({"what": f"Facebook research made {fs['calls']} keyword searches, over its cap of {cap}",
                                "why": f"about ${fs['calls'] * cfg['cost_per_search_usd']:.2f}; the cap is the plan's queries x 2 pages"})
            rate = fs.get("buyer_threads", 0) / wk(fs)
            want = next((plan for floor, plan in cfg["by_buyer_threads_per_week"] if rate >= floor), "off")
            why = f"{rate:.1f} buyer threads a week"
            order = ["off", "light", "standard", "full"]
            new = want
            while new != "off" and plan_cost(cfg, new) > budget + 1e-9:
                new = order[order.index(new) - 1]
            if new != want:
                why += f"; the {want} plan costs about ${plan_cost(cfg, want):.0f} a month, over the ${budget:.0f} budget"
            if fb["pinned"]:
                if new != old:
                    changes.append({"what": f"Facebook search: the owner's {old} plan kept",
                                    "why": why + f", which would give the {new} plan"})
            elif new != old:
                fb["plan"] = new
                cost = f" (about ${plan_cost(cfg, new):.0f} a month)" if new != "off" else ""
                changes.append({"what": f"Facebook search: {new} plan{cost}, was {old}", "why": why})
        p = cfg["plans"].get(fb["plan"])
        fb["queries"], fb["every_hours"] = (p["queries"], p["every_hours"]) if p else (0, None)
        fb["usd_per_month"] = round(plan_cost(cfg, fb["plan"]), 2)

    # 4. Daily answer cap (review only): follow how many cards the owner posts.
    cards = stats.get("cards")
    if mode == "review" and cards and cards.get("made", 0) >= MIN_CARDS:
        caps = out["caps"]
        share = cards.get("posted", 0) / cards["made"]
        at_cap = cards.get("skipped_at_cap", 0) / weeks
        old = caps["answers_per_day"]
        if share < 0.5 and old > 1:
            caps["answers_per_day"] = old - 1
            changes.append({"what": f"answers a day {old} -> {old - 1}", "why": f"the owner posted {cards['posted']} of {cards['made']} cards"})
        elif share >= 0.8 and at_cap >= 5 and old < ceil["answers_per_day"]:
            caps["answers_per_day"] = old + 1
            changes.append({"what": f"answers a day {old} -> {old + 1}",
                            "why": f"the owner posted {cards['posted']} of {cards['made']} cards, and {at_cap:.0f} buyer threads a week were skipped at the cap"})

    # 5. The paid-read budgets follow the sites that are still read.
    if "x" not in L["sites"]:
        L["budget"]["max_x_reads_per_day"] = 0
    if "threads" not in L["sites"] and not L["facebook_groups"].get("count"):
        L["budget"]["max_paid_posts_per_day"] = 0

    hist = (L.get("calibration") or {}).get("history", [])
    prev = L.get("calibration")
    if prev and prev.get("changes"):
        hist = hist + [{k: prev[k] for k in ("mode", "date", "changes") if k in prev}]
    L["calibration"] = {"mode": mode, "date": date, "days": stats.get("days", 7), "changes": changes, "history": hist[-12:]}
    return out


FIRST_REVIEW_DAYS, REVIEW_EVERY_DAYS = 14, 30


def due(venues, record, date):
    """A recalibration is due 14 days after the first answer (or after the research, when no answer came yet),
    then 30 days after the last review. Returns (due, why)."""
    from datetime import date as D, timedelta
    today = D.fromisoformat(date[:10])
    cal = (venues.get("listen") or {}).get("calibration") or {}
    runs = (cal.get("history") or []) + ([cal] if cal.get("mode") else [])
    reviews = sorted(r["date"][:10] for r in runs if r.get("mode") == "review" and r.get("date"))
    if reviews:
        when = D.fromisoformat(reviews[-1]) + timedelta(days=REVIEW_EVERY_DAYS)
        why = f"{REVIEW_EVERY_DAYS} days after the last recalibration ({reviews[-1]})"
    else:
        answers = sorted(a["at"][:10] for a in (record.get("answers") or []) if a.get("at"))
        research = sorted(r["date"][:10] for r in runs if r.get("mode") == "research" and r.get("date"))
        start = answers[0] if answers else (research[0] if research else None)
        if start is None:
            return False, "no research yet"
        when = D.fromisoformat(start) + timedelta(days=FIRST_REVIEW_DAYS)
        why = f"{FIRST_REVIEW_DAYS} days after the " + (f"first answer ({start})" if answers else f"research ({start}); no answer yet")
    return today >= when, f"due on {when.isoformat()}: {why}"


def main(argv):
    if argv and argv[0] == "due":
        ap = argparse.ArgumentParser(description="Is a recalibration due?")
        ap.add_argument("cmd"); ap.add_argument("venues"); ap.add_argument("record"); ap.add_argument("--date", required=True)
        a = ap.parse_args(argv)
        ok, why = due(json.load(open(a.venues)), json.load(open(a.record)), a.date)
        print(("due: " if ok else "not due: ") + why)
        return 0
    ap = argparse.ArgumentParser(description="Calibrate the listening from counts.")
    ap.add_argument("venues"); ap.add_argument("stats"); ap.add_argument("profiles")
    ap.add_argument("--mode", choices=("research", "review", "groups"), required=True)
    ap.add_argument("--date", required=True); ap.add_argument("--out")
    a = ap.parse_args(argv)
    res = calibrate(*(json.load(open(f)) for f in (a.venues, a.stats, a.profiles)), a.mode, a.date)
    text = json.dumps(res, indent=1, ensure_ascii=False)
    if a.out:
        open(a.out, "w").write(text + "\n")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

"""Write one business-type profile into the campaign's venue table.

Usage: python3 -I apply_profile.py profiles.json venues.json <type> [--leave-out x,threads] [--facebook-search light] [--out venues.json]
       python3 -I apply_profile.py profiles.json venues.json --only-facebook-search --facebook-search <plan> [--facebook-groups N] [--out venues.json]

<type>        one of the profiles (saas, devtool, oss, b2b, ecommerce, consumer_app, creator, local)
--leave-out   sites the owner left out (the venues slot); they are not read
--only-facebook-search  change only listen.facebook_search in a venue table that has a listen block (keeps the calibration)
--facebook-search  a plan the owner chose in the chat (auto, off, light, standard, full); a plan other than auto is pinned, so calibrate keeps it

The result is the venue table with:
  caps          the profile's caps, each cut to the ceiling
  listen        {"type", "sites": {site: every_hours}, "facebook_groups": {count, reads_per_day},
                 "facebook_search": {"plan", "pinned"}, "budget": {...}, "where", "queries", "facts", "local_only"}
decide.py reads the caps; the scout reads "listen". Nothing else in the table changes.
"""
import argparse
import json
import sys

SITES = {"hn", "reddit", "x", "threads", "stackexchange", "web"}
CAP_KEYS = ("answers_per_day", "answers_per_community_per_day", "product_share")
BUDGET_KEYS = ("max_x_reads_per_day", "max_paid_posts_per_day", "max_facebook_search_usd_per_month")
PLANS = ("off", "light", "standard", "full")


def apply(profiles, venues, kind, leave_out=(), facebook_search=None):
    if kind not in profiles["profiles"]:
        raise ValueError(f"unknown business type {kind!r}; one of: {', '.join(profiles['profiles'])}")
    p, ceil = profiles["profiles"][kind], profiles["ceilings"]
    unknown = set(p["sites"]) - SITES
    if unknown:
        raise ValueError(f"unknown sites in profile {kind}: {sorted(unknown)}")
    out = json.loads(json.dumps(venues))
    caps = dict(out.get("caps", {}))
    for k in CAP_KEYS:
        caps[k] = min(p["caps"][k], ceil[k])
    out["caps"] = caps
    leave = {s.strip() for s in leave_out if s.strip()}
    sites = {s: h for s, h in p["sites"].items() if s not in leave}
    groups = dict(p["facebook_groups"])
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
    if "x" not in sites:
        budget["max_x_reads_per_day"] = 0
    if groups["count"] == 0 and "threads" not in sites:
        budget["max_paid_posts_per_day"] = 0
    out["listen"] = {"type": kind, "sites": sites, "facebook_groups": groups, "facebook_search": fb, "budget": budget,
                     "where": p["where"], "queries": p["queries"], "facts": p["facts"],
                     "local_only": bool(p.get("local_only"))}
    return out


def set_facebook_search(venues, plan, groups=None, ceiling=10):
    """The owner names a plan in the chat: change only the plan, keep every calibrated setting."""
    if plan not in PLANS + ("auto",):
        raise ValueError(f"unknown Facebook search plan {plan!r}; one of: auto, {', '.join(PLANS)}")
    out = json.loads(json.dumps(venues))
    if "listen" not in out:
        raise ValueError("no listen block: apply a profile first")
    fb = out["listen"].setdefault("facebook_search", {"plan": "off", "pinned": False})
    fb["pinned"] = plan != "auto"
    if plan != "auto":
        fb["plan"] = plan
    if groups is not None:
        out["listen"].setdefault("facebook_groups", {"count": 0, "reads_per_day": 1})["count"] = max(0, min(int(groups), ceiling))
    return out


def main(argv):
    ap = argparse.ArgumentParser(description="Write one business-type profile into the venue table.")
    ap.add_argument("profiles"); ap.add_argument("venues"); ap.add_argument("type", nargs="?")
    ap.add_argument("--leave-out", default=""); ap.add_argument("--facebook-search"); ap.add_argument("--out")
    ap.add_argument("--only-facebook-search", action="store_true"); ap.add_argument("--facebook-groups", type=int)
    a = ap.parse_args(argv)
    try:
        if a.only_facebook_search:
            res = set_facebook_search(json.load(open(a.venues)), a.facebook_search or "auto", a.facebook_groups,
                                      json.load(open(a.profiles))["ceilings"]["facebook_groups"])
        elif not a.type:
            raise ValueError("give the business type, or --only-facebook-search")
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

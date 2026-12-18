"""The weekly listings report: what is live and linking, what it brought, and what to do next.

Usage:
  python3 -I report.py --listings LISTINGS.json --links LINKS.json [--existing EXISTING.json]
                       [--referrals REFERRALS.json] [--previous REPORT.json]

LISTINGS.json is `directory-list`; LINKS.json is this week's `linkcheck.py` output; EXISTING.json is
`directory-existing list` (for the paid directories OMA left out); REFERRALS.json is the analyst's saved referral
rows, a list of {"source": "<host>", "visits": n, "signups": n} for the last 7 days (left out when no analytics tool
is connected: the report says so). --previous is last week's report, for the week's change.

Prints JSON: counts by stage, links found (dofollow and by Domain Rating tier), the week's new and lost links,
visits and signups by directory, the paid directories left out (with their price, for the owner to read; never a
question), the actions, and a short note the orchestrator posts as the review.
"""
import argparse
import json
import sys
from urllib.parse import urlsplit

TIERS = ((70, "DR 70+"), (50, "DR 50-69"), (30, "DR 30-49"), (0, "DR under 30"))
LINKED = {"linked", "linked_redirect"}


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def host_of(url):
    try:
        return (urlsplit(url or "").hostname or "").lower().removeprefix("www.")
    except ValueError:
        return ""


def tier(rating):
    if type(rating) is not int:
        return "DR unknown"
    return next(label for floor, label in TIERS if rating >= floor)


def build(listings, links, existing=None, referrals=None, previous=None):
    stages = {}
    for item in listings:
        stages[item.get("stage")] = stages.get(item.get("stage"), 0) + 1
    results = links.get("results", [])
    linked = [r for r in results if r.get("status") in LINKED]
    by_tier = {}
    for r in linked:
        key = tier(r.get("domain_rating"))
        by_tier[key] = by_tier.get(key, 0) + 1
    before = set((previous or {}).get("linked_directories") or [])
    now = sorted(r["directory"] for r in linked)
    new = [d for d in now if d not in before] if previous else now
    lost = [r["directory"] for r in results if r.get("lost")]
    hosts = {host_of(i.get("listing_url")): i for i in listings if i.get("listing_url")}
    traffic, visits, signups = [], 0, 0
    for row in referrals or []:
        item = hosts.get(host_of("https://" + str(row.get("source") or "").removeprefix("https://")))
        if not item:
            continue
        v, s = int(row.get("visits") or 0), int(row.get("signups") or 0)
        visits, signups = visits + v, signups + s
        traffic.append({"directory": item["directory"], "name": item.get("name"), "visits": v, "signups": s})
    traffic.sort(key=lambda t: (-t["signups"], -t["visits"]))
    paid = [{"directory": e["directory"], "name": e.get("name"), "price": e.get("detail")}
            for e in existing or [] if e.get("skipped") == "paid"]
    actions = list(links.get("summary", {}).get("actions", []))
    note = [
        f"Listings: {stages.get('live', 0) + stages.get('submitted', 0)} sent and accepted, "
        f"{sum(stages.get(s, 0) for s in ('drafting', 'waiting_approval', 'scheduled', 'submitting', 'confirming', 'in_review'))} in flight, "
        f"{stages.get('parked', 0)} parked, {stages.get('already_listed', 0)} already listed.",
        f"Links found: {len(linked)} ({sum(1 for r in linked if r.get('dofollow'))} pass authority); "
        + ", ".join(f"{k} {v}" for k, v in sorted(by_tier.items())) + ".",
        f"This week: {len(new)} new, {len(lost)} lost.",
        (f"Referrals in 7 days: {visits} visits, {signups} signups"
         + (f"; most from {traffic[0]['name']}" if traffic else "") + ".") if referrals is not None
        else "Referrals: no analytics tool connected, so visits and signups are not measured.",
    ]
    if paid:
        note.append(f"Left out as paid-only: {len(paid)} (listed in the report; OMA never pays).")
    if actions:
        note.append(f"Next: {len(actions)} actions (below).")
    return {"stages": stages, "linked": len(linked), "dofollow": sum(1 for r in linked if r.get("dofollow")),
            "by_tier": by_tier, "linked_directories": now, "new": new, "lost": lost,
            "referrals": {"measured": referrals is not None, "visits": visits, "signups": signups, "by_directory": traffic},
            "paid_left_out": paid, "actions": actions, "note": note}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--listings", required=True)
    ap.add_argument("--links", required=True)
    ap.add_argument("--existing")
    ap.add_argument("--referrals")
    ap.add_argument("--previous")
    a = ap.parse_args()
    listings = load(a.listings)
    listings = listings.get("listings", []) if isinstance(listings, dict) else listings
    report = build(listings, load(a.links), load(a.existing) if a.existing else None,
                   load(a.referrals) if a.referrals else None, load(a.previous) if a.previous else None)
    print(json.dumps(report, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

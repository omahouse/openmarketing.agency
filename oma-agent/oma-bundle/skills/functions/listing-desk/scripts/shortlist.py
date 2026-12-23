"""The listing shortlist: which directories get a listing today, which wait, and when to find more.

Usage:
  python3 -I shortlist.py --directories DIRS.json [--directories MORE.json] --existing EXISTING.json
                          --listings LISTINGS.json --today 2027-01-12 --started 2027-01-11 [--utc-offset +05:45]
                          [--niche "General startups/SaaS" ...] [--exclude ID ...] [--queued ID ...] [--min-dr 0]
                          [--badges github|owner|skip|wait] [--refill-empty] [--first 5] [--daily 3]

Inputs are the commands' own output, saved as they print:
  DIRS.json      `directories --niche "<niche>" --limit 1000` per niche that fits, and `--niche "Added by a campaign"`
                 for the directories refills added ({"directories": [...]}); give each file with --directories
  EXISTING.json  `directory-existing list` (a list of records)
  LISTINGS.json  `directory-list` ({"listings": [...], "badges": "<route>"})
--today and --started are days in the campaign's time zone; --utc-offset is that zone's offset, used to read the
listings' UTC times. --queued names directories whose listing card is open but not saved yet (they count as today's
and are not picked again). The badge route comes from LISTINGS.json, as the owner chose it: github (one badge pull
request once the free listings without a badge are done), owner (the owner adds each badge from its approval card,
so badge directories are picked like the others, after them), skip (left out) or wait (until GitHub is connected).
--badges overrides it; a bare --badges means github. A form read that found a badge (`directory-existing badge`)
makes the directory a badge directory whatever the catalog said. --refill-empty says the last refill searched the
catalog and the web and found no new directory that fits, so there is nothing more to ask for.

A directory with a direct route has two names: its catalog ID (curlship-com) and the route's own (curlship), which its
drafts and records carry. The catalog row names its route, so every name given here counts as that one directory.

Prints JSON: today's picks, the queue left, what is in flight, parked, stuck, set aside and why, the badge batch,
whether to refill the shortlist, the existing listings to review, and done. The orchestrator follows it; the
program decides the order and the pace.
"""
import argparse
import json
import sys
from datetime import date, datetime, timedelta, timezone

GROUPS = {"free": 0, "unknown": 1, "free_with_badge": 2}
BADGE_ROUTES = ("github", "owner", "skip", "wait")
# A listing the publisher stopped because its badge could not go on the site yet: it comes back as a badge directory.
BADGE_ONLY = "badge_only"
IN_FLIGHT = {"drafting", "waiting_approval", "scheduled", "submitting", "confirming", "in_review"}
DONE_STAGES = {"live", "submitted", "already_listed"}
CLOSED = {"skipped", "failed"}
# How `directory-existing list` marks what OMA itself sent, from any campaign (its launch boards included).
SENT_BY_OMA = "OMA already submitted"
NOT_COUNTED = {"parked", "skipped", "already_listed", "refused", "failed"}
# Directories a refill added from the web (`directory-add`) carry this niche; they were picked for this product,
# so the plan's niches never set them aside.
ADDED = "Added by a campaign"
STUCK_DAYS = {"waiting_approval": 3, "submitting": 2, "confirming": 4, "in_review": 21, "drafting": 2}
REFILL_ASK = ("Find 10 to 15 more free directories that fit the product: the catalog (`directories` with other "
              "words and niches) and a web search (the buyer's niche plus \"directory\", \"submit your tool\", "
              "\"list your startup\"; curated awesome lists; where competitors are listed). Add each with "
              "`directory-add --dr --cost`, then run the existing-listing check on them.")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def offset(text):
    sign = -1 if text.startswith("-") else 1
    hours, _, minutes = text.lstrip("+-").partition(":")
    return timezone(sign * timedelta(hours=int(hours), minutes=int(minutes or 0)))


def local_day(stamp, tz):
    try:
        moment = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(tz).date()


def rating(entry):
    value = entry.get("domain_rating")
    return value if type(value) is int else None


# What a free listing asks before it is live, from the catalog's `free_terms`: work in the brand's name on the
# directory (`activity`), entry rules (`requires`), a nofollow link, or a long queue. Each one puts the directory
# after the plain free ones of its group, and the pick carries the terms so the form read checks them.
LONG_WAIT_DAYS = 30


def terms_weight(entry):
    terms = entry.get("free_terms") or {}
    weight = sum(1 for key in ("activity", "requires", "nofollow") if terms.get(key))
    wait = terms.get("wait_days")
    return weight + (1 if type(wait) is int and wait > LONG_WAIT_DAYS else 0)


def order_key(entry):
    dr = rating(entry)
    return (GROUPS.get(entry.get("cost"), 1), terms_weight(entry), -(dr if dr is not None else -1),
            str(entry.get("name") or entry["id"]))


def brief(entry, reason=None):
    out = {"id": entry["id"], "name": entry.get("name") or entry["id"], "domain_rating": rating(entry),
           "dr_tier": entry.get("dr_tier"), "cost": entry.get("cost") or "unknown",
           "route": "api" if entry.get("automation") else "browser"}
    if entry.get("submission_url"):
        out["submission_url"] = entry["submission_url"]
    if entry.get("free_terms"):
        out["free_terms"] = {k: v for k, v in entry["free_terms"].items() if k != "checked_on"}
    if entry.get("badge_rule"):
        out["badge_rule"] = entry["badge_rule"]
    if reason:
        out["reason"] = reason
    return out


def candidates_from(files):
    found = {}
    for path in files:
        data = load(path)
        for entry in data.get("directories", []) if isinstance(data, dict) else data:
            if isinstance(entry, dict) and entry.get("id"):
                found.setdefault(entry["id"], entry)
    return found


def route_names(directories):
    """The catalog ID behind each direct route's own ID, from the rows' `automation`."""
    return {entry["automation"]["platform"]: did for did, entry in directories.items()
            if (entry.get("automation") or {}).get("platform")}


def one_record_each(existing, names):
    """One record per directory. Of two saved under its two names, the listing that was found counts, not the "no"."""
    records = {}
    for entry in sorted((e for e in existing if isinstance(e, dict) and e.get("directory")),
                        key=lambda e: (bool(e.get("listed")), bool(e.get("skipped")))):
        records.setdefault(names.get(entry["directory"], entry["directory"]), {}).update(entry)
    return records


def to_review(records, latest, directories, queued):
    """Existing listings nobody has compared with the approved deck yet: every one found, whatever its niche, but not
    the listings this campaign made, nor what another campaign sent outside this campaign's directories."""
    return [{"id": record["directory"], "name": record.get("name") or did, "url": record.get("url")}
            for did, record in sorted(records.items())
            if record.get("listed") and not record.get("reviewed_at") and did not in queued
            and latest.get(did, {}).get("stage", "already_listed") == "already_listed"
            and (did in directories or record.get("how") != SENT_BY_OMA)]


def plan(directories, existing, listings, *, today, started, tz, niches=(), exclude=(), queued=(), min_dr=None,
         badges="wait", refill_empty=False, first=5, daily=3):
    if badges is True or badges is False:
        badges = "github" if badges else "wait"
    if badges not in BADGE_ROUTES:
        raise ValueError(f"The badge route is one of {', '.join(BADGE_ROUTES)}.")
    names = route_names(directories)
    exclude, queued = ({names.get(did, did) for did in ids} for ids in (exclude, queued))
    existing = one_record_each(existing, names)
    latest = {names.get(item.get("directory"), item.get("directory")): item for item in listings}
    review = to_review(existing, latest, directories, queued)
    set_aside, queue = [], []
    for entry in directories.values():
        did = entry["id"]
        record = existing.get(did) or {}
        if record.get("badge"):
            entry = {**entry, "cost": "free_with_badge", "badge_rule": record.get("badge_rule")}
        back = did in latest and latest[did].get("next_step") == BADGE_ONLY and entry.get("cost") == "free_with_badge"
        if (did in latest and not back) or did in queued:
            continue
        if record.get("listed"):
            continue
        if record.get("skipped"):
            set_aside.append(brief(entry, f"skipped: {record['skipped']}" + (f" ({record['detail']})" if record.get("detail") else "")))
        elif did in exclude:
            set_aside.append(brief(entry, "left out by the plan"))
        elif niches and entry.get("niche") not in niches | {ADDED}:
            set_aside.append(brief(entry, f"niche {entry.get('niche')!r} does not fit"))
        elif min_dr is not None and (rating(entry) or -1) < min_dr:
            set_aside.append(brief(entry, f"Domain Rating under {min_dr}"))
        elif badges == "skip" and entry.get("cost") == "free_with_badge":
            set_aside.append(brief(entry, "badge: the owner chose to leave badge directories out"))
        else:
            queue.append(entry)
    queue.sort(key=order_key)
    # The owner adds badges themselves: badge directories go one by one after the others, each badge on its card.
    plain = [e for e in queue if badges == "owner" or e.get("cost") != "free_with_badge"]
    badge = [e for e in queue if badges != "owner" and e.get("cost") == "free_with_badge"]

    new_today = [i for i in listings if local_day(i.get("created_at"), tz) == today and i.get("stage") not in NOT_COUNTED]
    first_day = today <= started or not (listings or queued)
    quota = first if first_day else daily
    open_cards = queued - set(latest)
    room = max(0, quota - len(new_today) - len(open_cards))
    picks = [brief(e) for e in plain[:room]]
    left = plain[len(picks):]

    in_flight, parked, stuck, redraft = [], [], [], []
    for item in latest.values():
        did, stage = item.get("directory"), item.get("stage")
        row = {"id": did, "name": item.get("name") or did, "stage": stage, "publication_id": item.get("publication_id")}
        if stage in IN_FLIGHT:
            in_flight.append(row)
            changed = local_day(item.get("updated_at") or item.get("created_at"), tz)
            limit = STUCK_DAYS.get(stage)
            if changed and limit and (today - changed).days >= limit:
                stuck.append({**row, "days": (today - changed).days,
                              "do": "read directory-status and the directory's own page; unblock or finish the card"})
        elif stage == "parked":
            parked.append({**row, "waits_on": item.get("next_step") or item.get("wait_reason") or item.get("ledger_detail")})
        elif stage == "refused":
            redraft.append({**row, "why": item.get("error"), "do": "a new draft for this directory with the fix"})

    batch = {"ready": False, "directories": [], "waiting_for": None}
    if badge:
        if badges == "wait":
            batch["waiting_for"] = "GitHub and the site's repository (badge directories go once they are connected)"
        elif plain:
            batch["waiting_for"] = "the free listings without a badge, which go first"
        else:
            batch = {"ready": True, "directories": [brief(e) for e in badge], "waiting_for": None}
    refill = not refill_empty and len(left) < 2 * daily
    done = not (plain or open_cards or batch["ready"] or in_flight or redraft or review or refill)
    return {
        "today": today.isoformat(), "quota": quota, "new_today": len(new_today), "picks": picks,
        "queue_left": len(left), "next": [brief(e) for e in left[:daily]],
        "in_flight": in_flight, "parked": parked, "stuck": stuck, "redraft": redraft,
        "badges": badges, "badge_batch": batch, "badge_left": len(badge),
        "refill": {"needed": refill, "ask": REFILL_ASK if refill else None},
        "review_existing": review if not plain else [],
        "set_aside": set_aside,
        "counts": {"live_or_submitted": sum(1 for i in latest.values() if i.get("stage") in DONE_STAGES),
                   "in_flight": len(in_flight), "parked": len(parked),
                   "closed": sum(1 for i in latest.values() if i.get("stage") in CLOSED),
                   "queue": len(plain) + len(badge)},
        "done": done,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--directories", action="append", required=True)
    ap.add_argument("--existing", required=True)
    ap.add_argument("--listings", required=True)
    ap.add_argument("--today", required=True, type=date.fromisoformat)
    ap.add_argument("--started", required=True, type=date.fromisoformat)
    ap.add_argument("--utc-offset", default="+00:00")
    ap.add_argument("--niche", action="append", default=[])
    ap.add_argument("--exclude", action="append", default=[])
    ap.add_argument("--queued", action="append", default=[])
    ap.add_argument("--min-dr", type=int)
    ap.add_argument("--badges", nargs="?", const="github", choices=BADGE_ROUTES)
    ap.add_argument("--refill-empty", action="store_true")
    ap.add_argument("--first", type=int, default=5)
    ap.add_argument("--daily", type=int, default=3)
    a = ap.parse_args()
    listings = load(a.listings)
    route = a.badges or (listings.get("badges") if isinstance(listings, dict) else None)
    route = route if route in BADGE_ROUTES else "wait"
    listings = listings.get("listings", []) if isinstance(listings, dict) else listings
    result = plan(candidates_from(a.directories), load(a.existing), listings, today=a.today, started=a.started,
                  tz=offset(a.utc_offset), niches=set(a.niche), exclude=set(a.exclude), queued=set(a.queued),
                  min_dr=a.min_dr, badges=route, refill_empty=a.refill_empty, first=a.first, daily=a.daily)
    print(json.dumps(result, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

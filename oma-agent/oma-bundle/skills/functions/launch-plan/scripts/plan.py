"""Size a Product Hunt launch and pick its day: the plan's length, the launch day and the launch-day waves.

Usage: python3 -I plan.py PLAN_INPUT.json [--out PLAN.json]

Input (JSON):
  today          "2026-12-16"
  launch_day     "2027-01-14"   the day an earlier run chose, from the saved plan; leave it out on the first run
  started        "2026-12-16"   the first day of week 1, from the saved plan (default today); goes with launch_day
  maker_tz       the maker's IANA time zone ("Europe/Madrid"); the owner's time zone when the maker is the owner
  account        {"exists": true, "age_days": 1100, "real_name": true, "photo": true, "followers": 40,
                  "last_launch": "2026-03-02" | null, "real_update_since": true}
  reach          {"channels": [{"name": "x", "median_engagements": 24}, ...],   median of the last 10 posts each
                  "community_active": 0,          members of the brand's own community active in the last 30 days
                  "email_optins": 0,              opted-in list size, counted at a tenth
                  "ph_followers": 40}             the maker's Product Hunt followers
  share          the share of engaged people who show up as supporters (default 0.5; after a launch, the measured
                 share from learnings.md)
  target         supporters wanted in the first four hours (default 50)
  leaderboard    [{"date": "2026-11-03", "top": 620, "eighth": 180}, ...]   8 weeks of daily leaderboards
  busy_days      ["2027-01-13"]   days with a big launch in the product's topics
  maker_days     ["Tue", "Wed", "Thu"]   weekdays the maker can be online for the first four hours (default all)
  audience       [{"tz": "America/New_York", "share": 0.5}, ...]   where the launch's audience lives (optional)

A chosen launch_day is kept: people were told it. It moves only when it has passed or the maker can't do its weekday,
and day_changed says from which day and why. earlier_day is a day a week or more sooner that the reach now allows.
Every rule is here. The orchestrator does not change the length, the day or the waves by hand.
"""
import json
import sys
from datetime import date, datetime, time, timedelta
from statistics import median
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo("America/Los_Angeles")
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
WAVES = [  # Pacific start time, who it reaches
    (time(0, 1), "Europe and Asia; the maker's followers get Product Hunt's email"),
    (time(6, 0), "US East mornings"),
    (time(11, 0), "everyone, with something learned from the comments"),
    (time(17, 0), "US evenings; thanks"),
]
SCHEDULE_DAYS_MAX = 30
RELAUNCH_DAYS = 183


def d(s):
    return date.fromisoformat(s)


def estimate(reach, share):
    engaged = sum(int(c.get("median_engagements") or 0) for c in reach.get("channels") or [])
    engaged += int(reach.get("community_active") or 0) + int(reach.get("ph_followers") or 0)
    engaged += int((reach.get("email_optins") or 0) / 10)
    return engaged, int(engaged * share)


def weeks_for(supporters, target):
    if supporters >= target:
        return 2
    if supporters >= target / 2:
        return 3
    return 4


def eligibility(today, acc):
    reasons, notes = [], []
    if not acc.get("exists"):
        notes.append("The maker has no Product Hunt account: they open a personal one on day 1 (real name, own photo).")
    elif (acc.get("age_days") or 0) < 7:
        notes.append("The maker's account is under 7 days old: it ages during week 1.")
    if acc.get("exists") and not (acc.get("real_name") and acc.get("photo")):
        notes.append("The maker's profile needs their real name and their own photo (the profile kit, day 2).")
    if acc.get("last_launch"):
        since = (today - d(acc["last_launch"])).days
        if since < RELAUNCH_DAYS and not acc.get("real_update_since"):
            reasons.append(f"The product launched {since} days ago with no real update since: wait for an update "
                           f"worth a launch, or until {d(acc['last_launch']) + timedelta(days=RELAUNCH_DAYS)}.")
    return reasons, notes


def pick_day(earliest, board, busy, maker_days, supporters):
    by_weekday = {}
    for row in board:
        wd = WEEKDAYS[d(row["date"]).weekday()]
        by_weekday.setdefault(wd, []).append(int(row.get("eighth") or 0))
    # The weekday where the estimated supporters come closest to eighth place: the lowest median eighth.
    ranked = sorted(by_weekday, key=lambda wd: median(by_weekday[wd])) if by_weekday else WEEKDAYS[1:4]
    allowed = [wd for wd in ranked if wd in maker_days] or [wd for wd in WEEKDAYS if wd in maker_days] or ranked
    for wd in allowed:
        day = earliest
        while WEEKDAYS[day.weekday()] != wd or day.isoformat() in busy:
            day += timedelta(days=1)
        eighth = median(by_weekday[wd]) if wd in by_weekday else None
        why = (f"{wd}: median eighth place {eighth:.0f} votes over {len(by_weekday[wd])} days, against about "
               f"{supporters} estimated supporters" if eighth is not None else f"{wd}: no leaderboard data, a midweek day")
        if wd in ("Sat", "Sun"):
            why += "; weekends are quieter and smaller"
        return day, why
    return earliest, "the earliest day the plan allows"


def day_lost(chosen, today, maker_days):
    """Why a day an earlier run chose can't be the launch day any more, or None while it still can."""
    if chosen < today:
        return "it has passed"
    weekday = WEEKDAYS[chosen.weekday()]
    return None if weekday in maker_days else f"the maker can't be online on a {weekday}"


def waves(day, maker_tz, audience):
    out = []
    tz = ZoneInfo(maker_tz)
    for n, (t, who) in enumerate(WAVES, 1):
        at = datetime.combine(day, t, PACIFIC)
        row = {"n": n, "pacific": at.strftime("%Y-%m-%d %H:%M"), "maker": at.astimezone(tz).strftime("%Y-%m-%d %H:%M"),
               "utc": at.astimezone(ZoneInfo("UTC")).strftime("%Y-%m-%dT%H:%MZ"), "reaches": who}
        out.append(row)
    if audience:
        top = max(audience, key=lambda a: a.get("share") or 0)
        local = datetime.combine(day, time(9, 0), ZoneInfo(top["tz"])).astimezone(PACIFIC)
        out.append({"n": 0, "note": f"Most of the audience is in {top['tz']}: 9:00 there is {local.strftime('%H:%M')} "
                                    "Pacific. Move wave 2 or 3 to that hour when it falls outside them."})
    return out


def plan(inp):
    today = d(inp["today"])
    share = float(inp.get("share") or 0.5)
    target = int(inp.get("target") or 50)
    acc = inp.get("account") or {}
    blockers, notes = eligibility(today, acc)
    engaged, supporters = estimate(inp.get("reach") or {}, share)
    weeks = weeks_for(supporters, target)
    maker_days = inp.get("maker_days") or WEEKDAYS
    busy = set(inp.get("busy_days") or [])
    chosen = d(inp["launch_day"]) if inp.get("launch_day") else None
    lost = day_lost(chosen, today, maker_days) if chosen else None
    passed = chosen is not None and chosen < today
    started = d(inp["started"]) if chosen and inp.get("started") and not passed else today
    earliest = today + timedelta(days=7 * weeks)
    # A day still ahead that can't be used moves to the next one that can; a day that passed plans again from today.
    day, why = pick_day(chosen if lost and not passed else earliest, inp.get("leaderboard") or [], busy, maker_days,
                        supporters)
    changed = earlier = None
    if lost:
        changed = {"from": chosen.isoformat(), "why": lost}
        notes.append(f"The launch day moved from {chosen} to {day}, because {lost}: tell everyone who had the old day.")
    elif chosen:
        earlier = day.isoformat() if day <= chosen - timedelta(days=7) else None
        day, why = chosen, "chosen by an earlier run and kept"
        if chosen.isoformat() in busy:
            notes.append(f"A big launch in the topics or a holiday is now on {chosen}; the day stays.")
    if chosen and not passed:
        weeks = min(4, max(2, (day - started).days // 7))
    schedule_by = started + timedelta(days=7)
    if (day - schedule_by).days > SCHEDULE_DAYS_MAX:
        notes.append(f"The launch is more than {SCHEDULE_DAYS_MAX} days after week 1: schedule it on "
                     f"{day - timedelta(days=SCHEDULE_DAYS_MAX)} at the earliest, with the page complete.")
    build_up = weeks - 2
    weeks_out = [{"week": 1, "from": started.isoformat(), "to": (started + timedelta(days=6)).isoformat(),
                  "work": "account check, reach estimate, past-launch study, captures, page, gallery, film; schedule the launch"}]
    for i in range(build_up):
        start = started + timedelta(days=7 * (i + 1))
        weeks_out.append({"week": i + 2, "from": start.isoformat(), "to": (start + timedelta(days=6)).isoformat(),
                          "work": "build-up: the maker's daily picks; the social campaigns kept current; count reach again"})
    lw = day - timedelta(days=6)
    weeks_out.append({"week": "launch", "from": lw.isoformat(), "to": day.isoformat(),
                      "work": "site badge, launch email and Forums kit; each social campaign's posts and times confirmed"})
    weeks_out.append({"week": "follow-up", "from": (day + timedelta(days=1)).isoformat(),
                      "to": (day + timedelta(days=7)).isoformat(),
                      "work": "late-comment notes, results shared with the social campaigns, review asks, feedback digest, recap"})
    return {"go": not blockers, "blockers": blockers, "notes": notes,
            "estimate": {"engaged": engaged, "share": share, "supporters": supporters, "target": target},
            "weeks_before": weeks, "build_up_weeks": build_up,
            "target_note": None if supporters >= target / 4 or weeks < 4 else
            f"Even 4 weeks may not reach {target}: launch with the lower target ({supporters}) stated in the plan.",
            "schedule_by": schedule_by.isoformat(), "launch_day": day.isoformat(),
            "weekday": WEEKDAYS[day.weekday()], "why_day": why, "day_changed": changed, "earlier_day": earlier,
            "maker_online": "the first four hours after 12:01 a.m. Pacific, and answering comments through the day",
            "waves": waves(day, inp.get("maker_tz") or "UTC", inp.get("audience")), "weeks": weeks_out}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        result = plan(json.load(f))
    text = json.dumps(result, indent=1, ensure_ascii=False)
    if "--out" in sys.argv:
        with open(sys.argv[sys.argv.index("--out") + 1], "w", encoding="utf-8") as f:
            f.write(text)
    print(text)
    return 0 if result["go"] else 1


if __name__ == "__main__":
    sys.exit(main())

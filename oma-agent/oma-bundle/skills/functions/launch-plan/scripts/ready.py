"""Go or no-go for a Product Hunt launch: before it is scheduled, and the day before it goes live.

Usage: python3 -I ready.py READY_INPUT.json

Input (JSON):
  stage          "schedule" (before submitting the launch) or "launch" (the day before)
  now            "2027-01-11T09:00:00Z"
  launch_day     "2027-01-12"   (Pacific day; the launch goes live at 12:01 a.m. Pacific)
  account        {"eligible": true}                       from get_launch_context
  signup_works   true                                     the researcher walked the signup today
  page           {"name", "tagline", "description", "topics", "pricing", "thumbnail_url", "gallery_urls",
                  "video_url", "first_comment"}           the launch draft as saved
  approved       {"page": true, "gallery": true, "film": true}
  youtube        true                                     a YouTube channel is connected
  film_live_at   "2027-01-10T15:00:00Z" | null            when the film's YouTube upload went public
  waves          [{"n": 1, "planned": 4, "scheduled": 4}, ...]   posts per wave
  badge_pr       "ready" | "merged" | "none"
  maker_ready    true                                     the maker confirmed the first four hours and has the run sheet

Prints {"go": bool, "fails": [...], "warns": [...]}; exits 1 on a no-go. A no-go names what to finish; it never
moves the launch day by itself.
"""
import json
import sys
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

LIMITS = {"name": 40, "tagline": 60, "description": 500}


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def check(inp):
    fails, warns = [], []
    stage = inp.get("stage")
    if stage not in ("schedule", "launch"):
        return {"go": False, "fails": [f"stage must be 'schedule' or 'launch', not {stage!r}"], "warns": []}
    now = ts(inp["now"])
    day = date.fromisoformat(inp["launch_day"])
    live_at = datetime.combine(day, time(0, 1), ZoneInfo("America/Los_Angeles")).astimezone(timezone.utc)
    page = inp.get("page") or {}
    approved = inp.get("approved") or {}
    if not (inp.get("account") or {}).get("eligible"):
        fails.append("The maker's account is not eligible yet (get_launch_context).")
    if inp.get("signup_works") is not True:
        fails.append("Signup was not walked today, or it is broken: fix it before anything else.")
    for k, limit in LIMITS.items():
        v = (page.get(k) or "").strip()
        if not v:
            fails.append(f"The page has no {k}.")
        elif len(v) > limit:
            fails.append(f"The {k} is {len(v)} characters; Product Hunt allows {limit}.")
    if not 1 <= len(page.get("topics") or []) <= 3:
        fails.append("The page needs 1 to 3 topics read from Product Hunt.")
    if not page.get("pricing"):
        fails.append("The page has no pricing type.")
    if not page.get("thumbnail_url"):
        fails.append("The page has no thumbnail.")
    gallery = page.get("gallery_urls") or []
    if len(gallery) < 2:
        fails.append(f"The gallery has {len(gallery)} images; a launch shows 4 or more (2 at the very least).")
    elif len(gallery) < 4:
        warns.append(f"The gallery has {len(gallery)} images; featured launches show 4 or more.")
    for part in ("page", "gallery"):
        if approved.get(part) is not True:
            fails.append(f"The {part} is not approved.")
    if inp.get("youtube"):
        if not page.get("video_url"):
            fails.append("The launch film's YouTube link is not in the page (video_url).")
        if approved.get("film") is not True:
            fails.append("The launch film is not approved.")
        film_at = inp.get("film_live_at")
        if not film_at:
            fails.append("The film is not on YouTube yet; it must be public 12 hours before the launch.")
        elif ts(film_at) > live_at - timedelta(hours=12):
            fails.append("The film goes public less than 12 hours before the launch: Product Hunt may not embed it.")
    else:
        warns.append("No YouTube channel: the launch goes without a film (noted once, never a delay).")
    if stage == "schedule":
        if (live_at - now).days > 30:
            fails.append(f"The launch day is more than 30 days away: schedule it from {day - timedelta(days=30)}.")
        if live_at <= now:
            fails.append("The launch day has passed.")
    if stage == "launch":
        for w in inp.get("waves") or []:
            if (w.get("scheduled") or 0) < (w.get("planned") or 0):
                fails.append(f"Wave {w.get('n')}: {w.get('scheduled') or 0} of {w.get('planned') or 0} posts are approved and scheduled.")
        if not inp.get("waves"):
            fails.append("No launch-day posts are planned.")
        if inp.get("maker_ready") is not True:
            fails.append("The maker has not confirmed the first four hours or has no run sheet.")
        if not (page.get("first_comment") or "").strip():
            warns.append("No first comment from the maker: the launch goes without one, and wave 1 reminds the maker to post it.")
        if inp.get("badge_pr") == "none":
            warns.append("No site badge pull request.")
    return {"go": not fails, "fails": fails, "warns": warns}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        result = check(json.load(f))
    print(json.dumps(result, indent=1, ensure_ascii=False))
    return 0 if result["go"] else 1


if __name__ == "__main__":
    sys.exit(main())

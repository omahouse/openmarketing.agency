"""The launch desk: where the launch stands against its first-four-hour target, and what to do next.

Usage: python3 -I desk.py DESK_INPUT.json

Input (JSON):
  launch_day   "2027-01-12"            Pacific day; live from 12:01 a.m. Pacific
  now          "2027-01-12T10:30:00Z"
  target       50                      supporters wanted in the first four hours
  reads        [{"at": "2027-01-12T08:31:00Z", "upvotes": 22, "comments": 9, "rank": 7, "featured": true}, ...]
               one row per read of the live launch page, oldest first
  answered     12                      comments the maker has answered (from the page)

Prints the status JSON: hours since launch, the last numbers, pace against the target, featured or not, the
fallback switch, comments waiting, and when the next read is due. The orchestrator posts `note` on the campaign
each hour of launch day and acts on `actions`.
"""
import json
import sys
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

FIRST_HOURS = 4


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def next_read(hours):
    if hours < 24:
        return 0.5
    if hours < 72:
        return 3
    return 24


def status(inp):
    day = date.fromisoformat(inp["launch_day"])
    live = datetime.combine(day, time(0, 1), ZoneInfo("America/Los_Angeles")).astimezone(timezone.utc)
    now = ts(inp["now"])
    hours = round((now - live).total_seconds() / 3600, 2)
    target = int(inp.get("target") or 50)
    reads = sorted(inp.get("reads") or [], key=lambda r: r["at"])
    out = {"hours_since_launch": hours, "target": target, "actions": []}
    if hours < 0:
        out.update(stage="before", note=f"The launch goes live in {abs(hours):.1f} hours.", next_read_in_hours=None)
        return out
    last = reads[-1] if reads else {}
    upvotes, comments = int(last.get("upvotes") or 0), int(last.get("comments") or 0)
    featured = any(r.get("featured") for r in reads)
    at_4h = [r for r in reads if ts(r["at"]) <= live + timedelta(hours=FIRST_HOURS)]
    in_first = int(at_4h[-1].get("upvotes") or 0) if at_4h else upvotes
    expected = round(target * min(hours, FIRST_HOURS) / FIRST_HOURS)
    waiting = max(comments - int(inp.get("answered") or 0), 0)
    out.update(stage="launch-day" if hours < 24 else ("follow-up" if hours < 24 * 8 else "after"),
               upvotes=upvotes, comments=comments, rank=last.get("rank"), featured=featured,
               first_four_hours=in_first if hours >= FIRST_HOURS else None,
               pace="on" if upvotes >= expected else "behind", expected_now=expected if hours < FIRST_HOURS else None,
               comments_waiting=waiting, next_read_in_hours=next_read(hours))
    if not reads or (now - ts(last["at"])).total_seconds() > next_read(hours) * 3600 + 600:
        out["actions"].append("Queue a read of the launch page now: the last one is older than the desk's interval.")
    if waiting:
        out["actions"].append(f"{waiting} comments wait for the maker: make sure each has reply notes on a card.")
    fallback = hours >= FIRST_HOURS and not featured
    out["fallback"] = fallback
    if fallback:
        out["actions"].append("Not featured after four hours: switch to the fallback. Stop talking about the rank; posts "
                              "point people to the product and the offer; the goal is signups and a lasting page.")
    elif hours < FIRST_HOURS and upvotes < expected:
        out["actions"].append("Behind the first-hours pace: the next wave goes out on time; never ask for votes.")
    out["note"] = (f"Hour {hours:.0f}: {upvotes} upvotes, {comments} comments"
                   + (f", rank {last.get('rank')}" if last.get("rank") else "")
                   + (", featured" if featured else ", not featured") + f"; {waiting} comments waiting."
                   + (" Fallback on." if fallback else ""))
    return out


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        print(json.dumps(status(json.load(f)), indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

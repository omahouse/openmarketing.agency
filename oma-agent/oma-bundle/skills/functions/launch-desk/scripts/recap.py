"""The launch recap: what happened against the plan's estimate, and the share to keep in learnings.md.

Usage: python3 -I recap.py RECAP_INPUT.json [--md RECAP.md]

Input (JSON):
  launch_day   "2027-01-12"
  estimate     {"engaged": 104, "share": 0.5, "supporters": 52, "target": 50}   from plan.py
  reads        the launch desk's reads (see desk.py), oldest first
  results      {"visits": 1240, "signups": 96, "reviews": 3}   from Product Hunt referrals (ref=producthunt)
  waves        [{"n": 1, "posts": 4, "clicks": 120}, ...]       optional, from the analyst's saved results

Prints the recap JSON; --md also writes a short recap for the person. `measured_share` replaces the share
assumption in learnings.md, so the next launch's plan is sized from what really happened.
"""
import json
import sys
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)


def recap(inp):
    day = date.fromisoformat(inp["launch_day"])
    live = datetime.combine(day, time(0, 1), ZoneInfo("America/Los_Angeles")).astimezone(timezone.utc)
    reads = sorted(inp.get("reads") or [], key=lambda r: r["at"])
    first = [r for r in reads if ts(r["at"]) <= live + timedelta(hours=4)]
    end = [r for r in reads if ts(r["at"]) <= live + timedelta(hours=24)]
    est = inp.get("estimate") or {}
    supporters_4h = int(first[-1].get("upvotes") or 0) if first else 0
    engaged = int(est.get("engaged") or 0)
    res = inp.get("results") or {}
    out = {
        "launch_day": day.isoformat(),
        "first_four_hours": {"supporters": supporters_4h, "comments": int(first[-1].get("comments") or 0) if first else 0,
                             "target": est.get("target"), "estimated": est.get("supporters")},
        "day": {"upvotes": int(end[-1].get("upvotes") or 0) if end else 0, "comments": int(end[-1].get("comments") or 0) if end else 0,
                "best_rank": min((r["rank"] for r in end if r.get("rank")), default=None),
                "featured": any(r.get("featured") for r in reads),
                "featured_at": next((r["at"] for r in reads if r.get("featured")), None)},
        "results": {k: res.get(k) for k in ("visits", "signups", "reviews")},
        "measured_share": round(supporters_4h / engaged, 2) if engaged else None,
        "assumed_share": est.get("share"),
        "waves": inp.get("waves") or [],
    }
    out["learning"] = (f"Of {engaged} engaged people, {supporters_4h} showed up in the first four hours "
                       f"({out['measured_share']:.0%}); the plan assumed {est.get('share', 0.5):.0%}."
                       if engaged else "No reach estimate was saved; record one before the next launch.")
    return out


def count(value, noun):
    """A result nobody measured (no analytics connected) is not a zero."""
    return f"{noun} not measured" if value is None else f"{value} {noun}"


def markdown(r):
    f, d, res = r["first_four_hours"], r["day"], r["results"]
    lines = [f"# Product Hunt launch, {r['launch_day']}", "",
             f"- First four hours: {f['supporters']} supporters (target {f['target']}, estimated {f['estimated']}), "
             f"{f['comments']} comments.",
             f"- The day: {d['upvotes']} upvotes, {d['comments']} comments, best rank {d['best_rank'] or 'not ranked'}, "
             + ("featured." if d["featured"] else "not featured."),
             f"- From Product Hunt: {count(res.get('visits'), 'visits')}, {count(res.get('signups'), 'signups')}, "
             f"{count(res.get('reviews'), 'reviews')}.",
             f"- {r['learning']}"]
    return "\n".join(lines) + "\n"


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        r = recap(json.load(f))
    if "--md" in sys.argv:
        with open(sys.argv[sys.argv.index("--md") + 1], "w", encoding="utf-8") as f:
            f.write(markdown(r))
    print(json.dumps(r, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

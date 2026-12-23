"""Weekly review for founder posts. A program, not a writer: every number in the output is computed here.

Usage:
  python3 -I review.py <week.json> <out_dir>
week.json comes from build_week.py (the campaign's saved observations, the plan rows and the desk log).
Writes <out_dir>/review.json (all tables) and <out_dir>/review.md (the founder's message and the tables).

week.json (the orchestrator collects it; see SKILL.md):
  week_start            "2027-01-11" (Monday); the week is 7 days from it
  posts[]               every founder-posts publication so far: id, platform, job, angle, published_at, first_line,
                        metrics {reactions, comments, reposts, saves, impressions} or null, metrics_source
  web[]                 tracked visits: utm_source, utm_content (a publication id or "profile"), date, sessions, signups
  clicks[]              daily clicks on the campaign's short links: date, short_link, post (a publication id or null), count
  self_reported[]       daily counts of signup form answers that name the founder's posts: date, count
  comments[]            the comment desk log: post_id, date, kind, status, flag_founder, replied
  sources {}            which sources were connected this week: web, clicks, self_reported, linkedin_metrics, x_metrics
"""
import json
import os
import statistics
import sys
from datetime import date, datetime, timedelta

MIN_BASE = 5        # earlier posts with numbers before a post gets a ratio
MEDIAN_OF = 20      # the median is over the last 20 earlier posts of the same account
GROUP_MIN = 3       # posts with a ratio in 4 weeks before a job group is judged on reach
PAUSE_MIN = 4       # posts with a ratio in 4 weeks before a job group can be paused
SIGNUPS_MORE = 3    # signups in 4 weeks that make a group "more" without enough ratios
PLAT = {"linkedin": "LinkedIn", "x": "X"}
WINDOW_DAYS = 28


def day(s):
    return datetime.fromisoformat(s[:19]).date() if "T" in s else date.fromisoformat(s[:10])


def result(m):
    if not m:
        return None
    if m.get("result") is not None:
        return m["result"]
    vals = [m.get(k) for k in ("reactions", "comments", "reposts", "saves")]
    if all(v is None for v in vals[:3]):
        return None
    return sum(v or 0 for v in vals)


def main():
    src, out_dir = sys.argv[1], sys.argv[2]
    w = json.load(open(src))
    start = date.fromisoformat(w["week_start"])
    end = start + timedelta(days=7)
    prev_start = start - timedelta(days=7)
    win_start = end - timedelta(days=WINDOW_DAYS)
    posts = sorted(w.get("posts") or [], key=lambda p: p["published_at"])
    sources = w.get("sources") or {}

    # 1. Each post's result and its ratio to the account median
    for i, p in enumerate(posts):
        p["_day"] = day(p["published_at"])
        p["result"] = result(p.get("metrics"))
        earlier = [q["result"] for q in posts[:i] if q["platform"] == p["platform"] and q["result"] is not None]
        earlier = earlier[-MEDIAN_OF:]
        p["median_before"] = statistics.median(earlier) if len(earlier) >= MIN_BASE else None
        p["ratio"] = round(p["result"] / p["median_before"], 2) if p["result"] is not None and p["median_before"] else None

    # 2. Tracked visits and signups for each post and for the profile link
    web = w.get("web") or []

    def tracked(content, a, b):
        rows = [r for r in web if r.get("utm_content") == content and a <= day(r["date"]) < b]
        return sum(r.get("sessions") or 0 for r in rows), sum(r.get("signups") or 0 for r in rows)

    clicks = w.get("clicks") or []
    comments = w.get("comments") or []
    for p in posts:
        p["clicks"] = sum(c["count"] for c in clicks if c.get("post") == p["id"]
                          and p["_day"] <= day(c["date"]) < p["_day"] + timedelta(days=WINDOW_DAYS))
        p["visits"], p["signups"] = tracked(p["id"], p["_day"], p["_day"] + timedelta(days=WINDOW_DAYS))
        p["leads"] = sum(1 for c in comments if c.get("post_id") == p["id"] and c.get("kind") == "lead")

    def week_totals(a, b):
        ps = [p for p in posts if a <= p["_day"] < b]
        sig_posts = sum(r.get("signups") or 0 for r in web if r.get("utm_content") != "profile" and a <= day(r["date"]) < b)
        _, sig_profile = tracked("profile", a, b)
        self_rep = sum(s.get("count") or 0 for s in w.get("self_reported") or [] if a <= day(s["date"]) < b)
        cs = [c for c in comments if a <= day(c["date"]) < b]
        return {"posts": len(ps), "linkedin": sum(1 for p in ps if p["platform"] == "linkedin"),
                "x": sum(1 for p in ps if p["platform"] == "x"),
                "signups_tracked": sig_posts + sig_profile, "signups_from_posts": sig_posts, "signups_from_profile": sig_profile,
                "clicks": sum(c["count"] for c in clicks if a <= day(c["date"]) < b),
                "self_reported": self_rep, "comments": len(cs), "leads": sum(1 for c in cs if c.get("kind") == "lead"),
                "flagged": sum(1 for c in cs if c.get("flag_founder")),
                "flagged_open": sum(1 for c in cs if c.get("flag_founder") and not c.get("replied"))}

    this_week, last_week = week_totals(start, end), week_totals(prev_start, start)
    week_posts = [p for p in posts if start <= p["_day"] < end]

    # 3. Job groups over the last 4 weeks
    groups = {}
    for p in posts:
        if win_start <= p["_day"] < end:
            g = groups.setdefault((p["platform"], p["job"]), {"posts": 0, "ratios": [], "signups": 0, "leads": 0})
            g["posts"] += 1
            g["signups"] += p["signups"]
            g["leads"] += p["leads"]
            if p["ratio"] is not None:
                g["ratios"].append(p["ratio"])
    table = []
    for (plat, job), g in sorted(groups.items()):
        med = round(statistics.median(g["ratios"]), 2) if g["ratios"] else None
        n = len(g["ratios"])
        if g["signups"] >= SIGNUPS_MORE or (n >= GROUP_MIN and med >= 1.5):
            verdict = "more"
        elif n >= PAUSE_MIN and med < 0.5 and g["signups"] == 0 and g["leads"] == 0:
            verdict = "pause"
        elif n < GROUP_MIN:
            verdict = "too early"
        else:
            verdict = "keep"
        table.append({"platform": plat, "job": job, "posts": g["posts"], "with_ratio": len(g["ratios"]),
                      "median_ratio": med, "signups": g["signups"], "leads": g["leads"], "verdict": verdict})

    # 4. Gaps in the data
    gaps = []
    for plat in ("linkedin", "x"):
        missing = [p for p in week_posts if p["platform"] == plat and p["result"] is None]
        if missing:
            how = ("the founder sends the LinkedIn analytics export and the analyst saves it" if plat == "linkedin"
                   else "the analyst's X collector saved no numbers")
            gaps.append(f"{len(missing)} {'LinkedIn' if plat == 'linkedin' else 'X'} post(s) this week have no numbers: {how}.")
    if not sources.get("web"):
        gaps.append("No saved signups from tracked links: connect web analytics, so the campaign's monitoring plan can measure them.")
    if not sources.get("self_reported"):
        gaps.append("No saved signup form answers: add 'How did you hear about us?' to the form and connect where signups are kept.")
    baseline = {plat: sum(1 for p in posts if p["platform"] == plat and p["result"] is not None) for plat in ("linkedin", "x")}
    for plat, n in baseline.items():
        if 0 < n < MIN_BASE + 1:
            gaps.append(f"{'LinkedIn' if plat == 'linkedin' else 'X'}: {n} post(s) with numbers so far; ratios start after {MIN_BASE}.")

    # 5. The founder's message: three lines, built from the numbers above
    t, l = this_week, last_week
    line1 = (f"This week: {n_of(t['posts'], 'post')} ({t['linkedin']} LinkedIn, {t['x']} X). "
             + (f"{n_of(t['signups_tracked'], 'signup')} from your links ({l['signups_tracked']} last week). " if sources.get("web") else "Signups from your links: not measured. ")
             + (f"{n_of(t['clicks'], 'click')} on your links ({l['clicks']} last week). " if sources.get("clicks") and not sources.get("web") else "")
             + (f"{n_of(t['self_reported'], 'new user')} named your posts on the signup form. " if sources.get("self_reported") else "")
             + f"{n_of(t['leads'], 'lead')} in the comments" + (f", {t['flagged_open']} still waiting for you." if t["flagged_open"] else "."))
    best = sorted(week_posts, key=lambda p: (p["signups"], p["leads"], p["ratio"] or 0), reverse=True)
    if best and (best[0]["signups"] or best[0]["leads"] or best[0]["ratio"]):
        b = best[0]
        why = [n_of(b["signups"], "signup") if b["signups"] else "", n_of(b["leads"], "lead") if b["leads"] else "",
               f"{b['ratio']}x your usual result" if b["ratio"] else ""]
        line2 = f"Best post: \"{b.get('first_line', b['id'])}\" ({', '.join(x for x in why if x)})."
    else:
        line2 = "Best post: none stands out yet."
    ready = [g for g in table if g["verdict"] != "too early"]
    change = next((g for g in table if g["verdict"] == "more"), None) or next((g for g in table if g["verdict"] == "pause"), None)
    if change:
        reach = f"median {change['median_ratio']}x your usual result, " if change["median_ratio"] is not None else ""
        line3 = (f"Next week: more {change['job']} posts on {PLAT[change['platform']]} "
                 f"({reach}{n_of(change['signups'], 'signup')} in 4 weeks)." if change["verdict"] == "more" else
                 f"Next week: pause {change['job']} posts on {PLAT[change['platform']]} for 2 weeks "
                 f"({reach}no signups or leads in 4 weeks).")
    else:
        line3 = (f"Next week: no change. {len(ready)} of {len(table)} post groups can be judged so far; "
                 f"a group needs {GROUP_MIN} posts with numbers in 4 weeks, or {SIGNUPS_MORE} signups.")

    os.makedirs(out_dir, exist_ok=True)
    clean = [{k: v for k, v in p.items() if not k.startswith("_")} for p in week_posts]
    review = {"week_start": w["week_start"], "message": [line1, line2, line3], "this_week": this_week,
              "last_week": last_week, "posts": clean, "groups": table, "gaps": gaps}
    json.dump(review, open(os.path.join(out_dir, "review.json"), "w"), indent=1, ensure_ascii=False, default=str)
    md = [f"# Week of {w['week_start']}", "", *line_list([line1, line2, line3]), "", "## Posts this week", "",
          "| Post | Platform | Job | Result | Usual | Ratio | " + ("Clicks | " if sources.get("clicks") else "") + "Visits | Signups | Leads |",
          "|---|---|---|---|---|---|---|---|---|" + ("---|" if sources.get("clicks") else "")]
    for p in week_posts:
        md.append(f"| {p.get('first_line', p['id'])[:60]} | {p['platform']} | {p['job']} | {fmt(p['result'])} | "
                  f"{fmt(p['median_before'])} | {fmt(p['ratio'])} | "
                  + (f"{p['clicks']} | " if sources.get("clicks") else "") + f"{p['visits']} | {p['signups']} | {p['leads']} |")
    md += ["", "## Post groups, last 4 weeks", "", "| Platform | Job | Posts | With numbers | Median ratio | Signups | Leads | Verdict |",
           "|---|---|---|---|---|---|---|---|"]
    for g in table:
        md.append(f"| {g['platform']} | {g['job']} | {g['posts']} | {g['with_ratio']} | {fmt(g['median_ratio'])} | "
                  f"{g['signups']} | {g['leads']} | {g['verdict']} |")
    if gaps:
        md += ["", "## Missing data", ""] + [f"- {x}" for x in gaps]
    open(os.path.join(out_dir, "review.md"), "w").write("\n".join(md) + "\n")
    print("\n".join([line1, line2, line3]))
    return 0


def n_of(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def line_list(lines):
    return [f"{i + 1}. {x}" for i, x in enumerate(lines)]


def fmt(v):
    return "–" if v is None else str(v)


if __name__ == "__main__":
    sys.exit(main())

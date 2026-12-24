"""Build week.json for review.py from what the campaign already saved. Reads no provider.

Usage:
  python3 -I build_week.py <week_start> <observations.json> <posts.json> <desk_log.json> <out week.json>

observations.json  the `observations` of `analytics-read <campaign>` (all pages joined into one list), saved by the
                   analyst's collectors. Metrics this play asks the monitoring plan for (rules.md, Measuring):
                     post_result   per-send, dimensions {"issue": <publication id>}  reactions + comments + reposts + saves
                     post_visits   daily, dimensions {"link": <the link's name>}      sessions from the posts' and profiles' links
                     post_signups  daily, dimensions {"link": <the link's name>}      signups from them
                     post_clicks   daily, dimensions {"short_link": <the link's name>}  clicks on the posts' short links
                     form_answers_posts  daily                                       signup form answers naming the posts
posts.json         the plan rows of published posts: id (publication id), platform, job, angle, published_at, first_line,
                   and, when the post has a link, link (as published, or its name) and link_place (comment or post)
desk_log.json      the comment desk log: post_id, date, kind, status, flag_founder, replied
"""
import json
import sys
from urllib.parse import parse_qs, urlsplit

PROFILES = {"profile", "x", "linkedin"}           # the names of the links on the profiles


def name_of(link):
    """A link's name: its `ref`, else its last part (the ending of a short link, or a name given alone)."""
    parts = urlsplit(link or "")
    return (parse_qs(parts.query).get("ref") or [parts.path.rstrip("/").rsplit("/", 1)[-1]])[0]


def main():
    week_start, obs_p, posts_p, log_p, out_p = sys.argv[1:6]
    obs = json.load(open(obs_p))
    obs = obs.get("observations", obs) if isinstance(obs, dict) else obs
    by_metric = {}
    for r in obs:
        by_metric.setdefault(r["metric"], []).append(r)

    latest = {}                                   # the newest post_result row for each publication
    for r in by_metric.get("post_result", []):
        pid = (r.get("dimensions") or {}).get("issue")
        if pid and (pid not in latest or (r["period_end"], r.get("collected_at") or "") >
                    (latest[pid]["period_end"], latest[pid].get("collected_at") or "")):
            latest[pid] = r
    posts = json.load(open(posts_p))
    for p in posts:
        r = latest.get(p["id"])
        p["metrics"] = {"result": r["value"]} if r else None
        p["metrics_source"] = r["source"] if r else None

    by_name = {name_of(p.get("link")): p["id"] for p in posts if name_of(p.get("link"))}
    by_name.update({p["id"]: p["id"] for p in posts})      # an older link carries the post's id
    web, unknown = {}, set()
    for metric, field in (("post_visits", "sessions"), ("post_signups", "signups")):
        for r in by_metric.get(metric, []):
            d = r.get("dimensions") or {}
            name = d.get("link") or d.get("utm_content")      # utm_content: rows saved before links had names
            post = "profile" if name in PROFILES else by_name.get(name)
            if post is None:
                unknown.add(str(name))
            key = (r["period_start"][:10], post)
            row = web.setdefault(key, {"date": key[0], "post": post, "sessions": 0, "signups": 0})
            row[field] += r["value"]
    clicks = []
    for r in by_metric.get("post_clicks", []):
        link = name_of((r.get("dimensions") or {}).get("short_link"))
        clicks.append({"date": r["period_start"][:10], "short_link": link, "post": by_name.get(link), "count": r["value"]})
    self_rep = [{"date": r["period_start"][:10], "count": r["value"]} for r in by_metric.get("form_answers_posts", [])]
    platforms = {p["platform"] for p in posts}
    week = {"week_start": week_start, "posts": posts, "web": list(web.values()), "clicks": clicks, "self_reported": self_rep,
            "comments": json.load(open(log_p)),
            "sources": {"web": bool(web), "clicks": bool(clicks), "self_reported": bool(self_rep),
                        "linkedin_metrics": any(latest.get(p["id"]) for p in posts if p["platform"] == "linkedin"),
                        "x_metrics": any(latest.get(p["id"]) for p in posts if p["platform"] == "x"),
                        "platforms": sorted(platforms)}}
    json.dump(week, open(out_p, "w"), indent=1)
    print(f"{len(posts)} posts, {len(latest)} with numbers, {len(web)} link rows, {len(self_rep)} form rows")
    if unknown:
        print(f"No post in posts.json has these links; add `link` to its row and build again: {', '.join(sorted(unknown))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

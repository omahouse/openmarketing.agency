"""Build week.json for review.py from what the campaign already saved. Reads no provider.

Usage:
  python3 -I build_week.py <week_start> <observations.json> <posts.json> <desk_log.json> <out week.json>

observations.json  the `observations` of `analytics-read <campaign>` (all pages joined into one list), saved by the
                   analyst's collectors. Metrics this play asks the monitoring plan for (rules.md, Measuring):
                     post_result   per-send, dimensions {"issue": <publication id>}  reactions + comments + reposts + saves
                     post_visits   daily, dimensions {"utm_source", "utm_content"}    sessions from tracked links
                     post_signups  daily, dimensions {"utm_source", "utm_content"}    signups from tracked links
                     post_clicks   daily, dimensions {"short_link": <the link's ending>}  clicks on the posts' short links
                     form_answers_posts  daily                                       signup form answers naming the posts
posts.json         the plan rows of published posts: id (publication id), platform, job, angle, published_at, first_line,
                   and short_link (the post's short link or its ending) when it has one
desk_log.json      the comment desk log: post_id, date, kind, status, flag_founder, replied
"""
import json
import sys


def ending(link):
    """The ending of a short link, given as the whole link or as the ending alone."""
    return (link or "").split("?")[0].rstrip("/").rsplit("/", 1)[-1]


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

    by_ending = {ending(p.get("short_link")): p["id"] for p in posts if ending(p.get("short_link"))}
    web = {}
    for metric, field in (("post_visits", "sessions"), ("post_signups", "signups")):
        for r in by_metric.get(metric, []):
            d = r.get("dimensions") or {}
            content = d.get("utm_content")          # a short link carries its ending here, a full link the post's id
            key = (r["period_start"][:10], d.get("utm_source"), by_ending.get(content, content))
            row = web.setdefault(key, {"date": key[0], "utm_source": key[1], "utm_content": key[2], "sessions": 0, "signups": 0})
            row[field] += r["value"]
    clicks = []
    for r in by_metric.get("post_clicks", []):
        link = ending((r.get("dimensions") or {}).get("short_link"))
        clicks.append({"date": r["period_start"][:10], "short_link": link, "post": by_ending.get(link), "count": r["value"]})
    self_rep = [{"date": r["period_start"][:10], "count": r["value"]} for r in by_metric.get("form_answers_posts", [])]
    platforms = {p["platform"] for p in posts}
    week = {"week_start": week_start, "posts": posts, "web": list(web.values()), "clicks": clicks, "self_reported": self_rep,
            "comments": json.load(open(log_p)),
            "sources": {"web": bool(web), "clicks": bool(clicks), "self_reported": bool(self_rep),
                        "linkedin_metrics": any(latest.get(p["id"]) for p in posts if p["platform"] == "linkedin"),
                        "x_metrics": any(latest.get(p["id"]) for p in posts if p["platform"] == "x"),
                        "platforms": sorted(platforms)}}
    json.dump(week, open(out_p, "w"), indent=1)
    print(f"{len(posts)} posts, {len(latest)} with numbers, {len(web)} tracked-link rows, {len(self_rep)} form rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())

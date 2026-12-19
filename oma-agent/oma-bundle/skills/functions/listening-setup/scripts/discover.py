"""Choose the communities to research, from the candidates the orchestrator found. Runs once at setup, before the
research step, and again at each recalibration to look for new communities.

Usage: python3 -I discover.py venues.json candidates.json --date 2026-12-15 [--keep 15] [--out venues.json]

candidates.json  {"seeds": {"category": ["slide deck generator", ...], "problems": [...], "competitors": ["Gamma", ...]},
                  "candidates": [
                    {"key": "reddit:r/consulting", "site": "reddit", "found_by": ["subreddit search: consulting decks", "competitor: Gamma"],
                     "buyer_threads_30d": 3, "competitor_mentions_90d": 5, "weekly_active": 41000,
                     "promotion": "limited", "rules_checked": "2026-12-15", "rules_note": "1 product mention a month",
                     "evidence": ["reddit:1abc2de", "reddit:1abd3ef"]},
                    {"key": "facebook:2403721346759140", "site": "facebook", "name": "Consultants Toolbox",
                     "kind": "group", "found_by": ["buyer post in keyword search"], "posts_read": 6, "seller_posts": 1, ...},
                    {"key": "web:indiehackers.com", "site": "web", ...}]}
                 A Facebook group's or page's key is its id; give its "name" too, as people know it, so cards can say
                 where to answer (never "Facebook group <id>": discover.py refuses a name that is only an id),
                 "kind" (group or page), and from its first page or two of posts "posts_read" and "seller_posts"
                 (the posts that are a seller's own listing or ad).

A candidate is kept for the research step when it shows buyers or competitor talk and is alive. The score:
3 for each buyer thread in 30 days, 1 for each competitor mention in 90 days (at most 10), up to 2 for size, halved
where the rules ban naming the product (help mode only there). The model does not set these numbers.

Facebook groups and pages are counted in the research step (their reads are paid), so a Facebook candidate is not
dropped here for having no buyer threads yet. It is dropped when it is a sellers' place: 4 in 5 or more of the posts
read are listings or ads, so an answer there would go under someone's ad. The others go to listen.group_candidates,
the groups and pages the research reads, with the ones where a buyer already asked first.
"""
import argparse
import json
import math
import re
import sys

KEEP = 15                     # communities researched (the site-wide search still covers each whole site)
MIN_WEEKLY_ACTIVE = {"reddit": 200}   # a subreddit with fewer weekly active users is dead for answers
MAX_COMPETITOR = 10
SITES_WITH_COMMUNITIES = {"reddit", "facebook", "web", "stackexchange"}
SELLER_SHARE = 0.8            # a Facebook group or page where this share of the posts read are listings is a sellers' place
MIN_POSTS_READ = 5            # fewer posts read than this say nothing about a group
ID_ONLY = re.compile(r"^(?:facebook\s+(?:group|page)\s*)?[\d\s:#-]*$", re.I)


def unnamed(cands):
    """Facebook candidates without a name a person can find: the Approvals card says where to answer by this name."""
    return [c["key"] for c in cands.get("candidates", [])
            if (c.get("site") or c["key"].split(":")[0]) == "facebook"
            and ID_ONLY.fullmatch(" ".join(str(c.get("name") or "").split()))]


def score(c):
    s = 3 * c.get("buyer_threads_30d", 0) + min(c.get("competitor_mentions_90d", 0), MAX_COMPETITOR)
    wa = c.get("weekly_active")
    if wa:
        s += min(2.0, max(0.0, math.log10(wa) - 2) * 0.67)          # 100 → 0, 100k → 2
    if c.get("promotion") == "banned":
        s /= 2
    return round(s, 2)


def why(c):
    parts = []
    if c.get("buyer_threads_30d"):
        parts.append(f"{c['buyer_threads_30d']} buyer threads in 30 days")
    if c.get("competitor_mentions_90d"):
        parts.append(f"{c['competitor_mentions_90d']} competitor mentions in 90 days")
    if c.get("weekly_active"):
        parts.append(f"{c['weekly_active']:,} weekly active")
    if c.get("promotion") == "banned":
        parts.append("no product mentions: help mode only")
    return ", ".join(parts) or "no signal"


def discover(venues, cands, date, keep=KEEP):
    missing = unnamed(cands)
    if missing:
        raise ValueError("give these Facebook candidates the name people know them by, not an id: "
                         + ", ".join(missing) + ". No Facebook read gives a group's name: a web search for the group's "
                         "link gives it (the result for the group itself, its title before ' | Facebook'); else the words "
                         "of the link, else 2 to 5 words from its posts, such as 'a Bandung mothers' group'")
    out = json.loads(json.dumps(venues))
    rows = out["venues"]
    kept, dropped, groups = [], [], []
    for c in cands.get("candidates", []):
        key, site = c["key"], c.get("site") or c["key"].split(":")[0]
        if site not in SITES_WITH_COMMUNITIES:
            dropped.append({"key": key, "why": f"{site} has no communities to choose"})
            continue
        wa = c.get("weekly_active")
        if wa is not None and wa < MIN_WEEKLY_ACTIVE.get(site, 0):
            dropped.append({"key": key, "why": f"only {wa} weekly active users"})
            continue
        if site == "facebook":
            read, sellers = c.get("posts_read") or 0, c.get("seller_posts") or 0
            if read >= MIN_POSTS_READ and sellers / read >= SELLER_SHARE:
                dropped.append({"key": key, "why": f"a sellers' {c.get('kind') or 'group'}: {sellers} of {read} posts read are listings or ads"})
                continue
            groups.append((-(c.get("buyer_threads_30d") or 0), -score(c), key))
        if not (c.get("buyer_threads_30d") or c.get("competitor_mentions_90d")):
            dropped.append({"key": key, "why": "no buyer threads and no competitor talk"
                            + (" yet: the research reads it" if site == "facebook" else "")})
            continue
        kept.append({"key": key, "site": site, "score": score(c), "why": why(c), "found_by": c.get("found_by", []),
                     "evidence": c.get("evidence", [])[:5], "_c": c})
    kept.sort(key=lambda k: -k["score"])
    for k in kept[keep:]:
        dropped.append({"key": k["key"], "why": f"score {k['score']}: below the top {keep}"})
    kept = kept[:keep]
    added = []
    for k in kept:
        c = k.pop("_c")
        if k["key"] not in rows:
            base = dict(rows.get(k["site"], out["default"]))
            base.pop("note", None)
            base["promotion"] = c.get("promotion") or "check"
            if c.get("rules_note"):
                base["note"] = c["rules_note"]
            if c.get("rules_checked"):
                base["rules_checked"] = c["rules_checked"]
            if c.get("name"):
                base["name"] = c["name"]          # the name people know it by; the card title uses it
            if k["site"] == "facebook" and c.get("kind") == "page":
                base["kind"] = "page"             # anyone can comment on a page; a group needs the owner to join
            base["source"] = "discovery " + date
            rows[k["key"]] = base
            added.append(k["key"])
    out["listen"]["discovery"] = {"date": date, "seeds": cands.get("seeds", {}), "kept": kept, "dropped": dropped,
                                  "added_rows": added}
    out["listen"]["research_targets"] = [k["key"] for k in kept]
    out["listen"]["group_candidates"] = [key for *_, key in sorted(groups)]
    return out


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("venues"); ap.add_argument("candidates"); ap.add_argument("--date", required=True)
    ap.add_argument("--keep", type=int, default=KEEP); ap.add_argument("--out")
    a = ap.parse_args(argv)
    try:
        res = discover(json.load(open(a.venues)), json.load(open(a.candidates)), a.date, a.keep)
    except (KeyError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    s = json.dumps(res, indent=1, ensure_ascii=False)
    if a.out:
        open(a.out, "w").write(s + "\n")
    else:
        print(s)
    d = res["listen"]["discovery"]
    print(f"kept {len(d['kept'])}, dropped {len(d['dropped'])}, new rows {len(d['added_rows'])}, "
          f"Facebook groups and pages to research {len(res['listen']['group_candidates'])}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

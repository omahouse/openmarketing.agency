"""Build the "you post" publication for one gated answer: the draft to pass to `publications save` on stdin.

Usage: python3 -I answer_publication.py thread.json check.json decision.json answer.json --now 2035-01-01T09:00:00Z
                                        [--handle <the owner's user name there>] [--venues venues.json] [--followup]

The owner posts it from their own account; OMA never posts it (delivery person). Approvals shows it the way the site
shows it, under the thread it answers, with the steps to post it and "I posted it". The text is the gated text,
character for character. `post_by` is the thread's deadline from decide.py.
"""
import argparse
import json
import re
import sys

# The venue keys of the play, as OMA names the platforms.
PLATFORMS = {"hn": "hacker-news", "reddit": "reddit", "x": "x", "threads": "threads", "stackexchange": "stack-exchange",
             "facebook": "facebook", "web": "web"}
INSTANT = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]{1,6})?)?(?:Z|[+-][0-9]{2}:[0-9]{2})$")
URL = re.compile(r"^https?://[^/\s?#]+\S*$")


def cut(text, limit):
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[:limit - 1].rsplit(" ", 1)[0].rstrip(" ,;:.") + "…"


def community(thread, venues=None):
    """Where it was asked, as people know it: r/consulting, or a Facebook group's name (never its id)."""
    if thread.get("community_name"):
        return thread["community_name"]
    key = thread.get("community") or ""
    row = ((venues or {}).get("venues") or {}).get(key) or {}
    if row.get("name"):
        return row["name"]
    bare = key.split(":", 1)[-1]
    return "" if not bare or bare.isdigit() else bare


def build(thread, check, decision, answer, now, handle=None, venues=None, followup=False):
    text = (answer.get("text") or "").strip()
    if answer.get("status") != "ok" or not text:
        raise ValueError("no answer to save: the writer skipped this thread")
    venue = thread["venue"].split(":", 1)[0]
    if venue not in PLATFORMS:
        raise ValueError(f"unknown venue {thread['venue']!r}")
    if not INSTANT.match(now):
        raise ValueError("--now must be an ISO-8601 time with its offset, such as 2035-01-01T09:00:00Z")
    target = {"id": str(thread["id"]), "type": "comment" if followup else "post"}
    if thread.get("url") and URL.match(thread["url"]):
        target["url"] = thread["url"]
    if thread.get("title"):
        target["title"] = cut(thread["title"], 300)
    where = community(thread, venues)
    if where:
        target["community"] = cut(where, 256)
    if thread.get("author"):
        target["author_handle"] = cut(thread["author"], 256)
    said = followup and answer.get("question") or thread.get("body") or ""
    if said:
        target["text"] = said[:8000]
    if thread.get("created_at") and INSTANT.match(thread["created_at"]):
        target["posted_at"] = thread["created_at"]
    mode = decision.get("mode") or ("product" if answer.get("fit") not in (None, "none") else "help")
    checks = ["Passed the answer checks"]
    checks.append("Says it’s yours" if mode == "product" else "Helps without the product")
    if thread.get("pasted"):
        checks.append("From a post you pasted")
    why = answer.get("why") or check.get("ask") or ""
    draft = {"kind": "reply", "platform": PLATFORMS[venue], "delivery": "person", "scheduled_at": now,
             "content": {"text": text}, "target": target, "checks": checks}
    if why.strip():
        draft["rationale"] = cut(why, 600)
    if decision.get("deadline") and INSTANT.match(decision["deadline"]):
        draft["post_by"] = decision["deadline"]
    if handle and handle.strip():
        draft["account"] = {"id": handle.strip().lstrip("@"), "handle": handle.strip().lstrip("@")}
    return draft


def main(argv):
    ap = argparse.ArgumentParser(description="Build the you-post publication for one gated answer.")
    for name in ("thread", "check", "decision", "answer"):
        ap.add_argument(name)
    ap.add_argument("--now", required=True)
    ap.add_argument("--handle")
    ap.add_argument("--venues")
    ap.add_argument("--followup", action="store_true")
    a = ap.parse_args(argv)
    files = [json.load(open(f)) for f in (a.thread, a.check, a.decision, a.answer)]
    try:
        venues = json.load(open(a.venues)) if a.venues else None
        print(json.dumps(build(*files, a.now, a.handle, venues, a.followup), indent=1, ensure_ascii=False))
    except (ValueError, KeyError) as err:
        print(f"answer_publication: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

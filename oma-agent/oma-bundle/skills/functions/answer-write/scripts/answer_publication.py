"""Build the publication for one gated answer: the draft to pass to `publications save` on stdin.

Usage: python3 -I answer_publication.py thread.json check.json decision.json answer.json --input INPUT.json
                                        --now 2035-01-01T09:00:00Z [--venues venues.json] [--account <the connected account's user name>]
                                        [--handle <the owner's user name there>] [--avatar <its profile picture link>]
                                        [--followup]

Who posts depends on the site (`delivery` in venues.json; the owner's choice in listen.owner.delivery wins):
- oma: OMA posts it as a reply through the campaign's connected account (`--account`) once it is approved, or at once in
  yolo mode. Without `--account` it falls back to "you post", and says so on stderr.
- person ("you post"): the owner posts it from their own account; OMA never does. `post_by` is the thread's deadline.
It runs the answer gates (`gates_answer.py`) on the answer and the function input itself, and builds nothing when a
gate fails, whoever runs it: an answer reaches Approvals only through the gates.
Approvals shows it the way the site shows it, under the thread it answers. The text is the gated text, character for
character.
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
REDDIT_ID = re.compile(r"^[0-9a-z]{4,12}$")


def who_posts(venues, venue):
    """oma or person for this site: the owner's choice, else the play's table, else the owner ("you post")."""
    site = venue.split(":", 1)[0]
    chosen = (((venues or {}).get("listen") or {}).get("owner") or {}).get("delivery")
    chosen = chosen if isinstance(chosen, dict) else {}  # a single word is from before delivery was set per site
    table = (venues or {}).get("delivery") or {}
    return chosen.get(site) or table.get(site) or table.get("default") or "person"


def thing_id(venue, raw, followup):
    """The id the site's API replies to. Reddit: t3_<id> for a post, t1_<id> for a comment."""
    raw = str(raw)
    if venue != "reddit":
        return raw
    bare = raw.split(":", 1)[-1]
    if bare.startswith(("t1_", "t3_")):
        return bare
    return ("t1_" if followup else "t3_") + bare if REDDIT_ID.match(bare) else raw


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


def build(thread, check, decision, answer, now, handle=None, venues=None, followup=False, account=None, avatar=None):
    text = (answer.get("text") or "").strip()
    if answer.get("status") != "ok" or not text:
        raise ValueError("no answer to save: the writer skipped this thread")
    venue = thread["venue"].split(":", 1)[0]
    if venue not in PLATFORMS:
        raise ValueError(f"unknown venue {thread['venue']!r}")
    if not INSTANT.match(now):
        raise ValueError("--now must be an ISO-8601 time with its offset, such as 2035-01-01T09:00:00Z")
    delivery = who_posts(venues, thread["venue"])
    if delivery == "oma" and not (account or "").strip():
        print(f"answer_publication: OMA posts on {venue}, but no --account was given (the campaign's connected "
              f"{venue} account): saved as a \"you post\" draft instead", file=sys.stderr)
        delivery = "person"
    target = {"id": thing_id(venue, thread["id"], followup), "type": "comment" if followup else "post"}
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
    target["elsewhere"] = True  # someone else's thread: OMA leaves it to the owner when they post it themselves
    mode = decision.get("mode") or ("product" if answer.get("fit") not in (None, "none") else "help")
    checks = ["Passed the answer checks"]
    if mode != "product":
        checks.append("Helps without the product")
    elif decision.get("tie") == "top":
        checks.append("Says it’s yours, as this community asks")
    else:
        checks.append("Names the product in passing")
    if thread.get("pasted"):
        checks.append("From a post you pasted")
    checks.append("OMA posts it" if delivery == "oma" else "You post it from your account")
    why = answer.get("why") or check.get("ask") or ""
    # decide.py's next free slot keeps the account's answers on a site apart (min_gap_hours)
    draft = {"kind": "reply", "platform": PLATFORMS[venue], "scheduled_at": decision.get("not_before") or now,
             "content": {"text": text}, "target": target, "checks": checks}
    if why.strip():
        draft["rationale"] = cut(why, 600)
    if delivery == "oma":
        name = account.strip().lstrip("@").removeprefix("u/")
        draft["account"] = face({"id": name, "handle": name}, avatar)
        return draft
    draft["delivery"] = "person"
    if decision.get("deadline") and INSTANT.match(decision["deadline"]):
        draft["post_by"] = decision["deadline"]
    if handle and handle.strip():
        name = handle.strip().lstrip("@").removeprefix("u/")
        draft["account"] = face({"id": name, "handle": name}, avatar)
    return draft


def face(account, avatar):
    """The account with its profile picture, so Approvals shows its own face: an https link only."""
    link = (avatar or "").strip()
    return {**account, "avatar_url": link} if link.startswith("https://") and len(link) <= 2048 else account


def _site(venue):
    return (venue or "").split(":")[0]


def recent_from(record, thread, n=8):
    """The account's last answers on the thread's site, newest first, without this thread: the gates' `recent`."""
    site = _site(thread.get("venue"))
    rows = [a for a in record.get("answers", []) if _site(a.get("venue_key")) == site and a.get("thread") != thread.get("id")]
    rows.sort(key=lambda a: a.get("at") or "", reverse=True)
    return [{"at": a.get("at"), "community": a.get("venue_key"), "mode": a.get("mode"), "move": a.get("move"),
             "text": a.get("text") or ""} for a in rows[:n]]


def log_answer(record, thread, decision, answer, now):
    """Write the saved answer to the answers log, once per thread (a rewrite replaces its entry)."""
    venue = (thread.get("venue") or "").lower()
    community = (thread.get("community") or "").strip().lower()
    if ":" not in venue and community and venue in ("reddit", "facebook"):  # decide.py GROUP_VENUES
        venue = f"{venue}:{community}"  # the key decide.py counts the per-community cap by
    entry = {"thread": thread.get("id"), "venue_key": venue, "at": decision.get("not_before") or now,
             "mode": decision.get("mode") or answer.get("mode"), "move": answer.get("move"), "text": answer.get("text")}
    answers = [a for a in record.get("answers", []) if a.get("thread") != entry["thread"]]
    record["answers"] = answers + [entry]


def gate(inp, decision, answer):
    """The FAIL lines of the answer gates, or [] when the answer passes. A skip has nothing to build."""
    import os
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from gates_answer import check_answer
    body = inp.get("input", inp)
    if answer.get("status") != "ok":
        return ["the answer is a skip; there is nothing to save"]
    mine = body.get("decision") or {}
    differ = [k for k in ("mode", "tie") if decision.get(k) is not None and mine.get(k) != decision.get(k)]
    if differ:
        return [f"INPUT.json's decision differs from decide.py's on {', '.join(differ)}"]
    return check_answer(inp, answer)["fail"]


def main(argv):
    ap = argparse.ArgumentParser(description="Build the publication for one gated answer (OMA posts it, or you post it).")
    for name in ("thread", "check", "decision", "answer"):
        ap.add_argument(name)
    ap.add_argument("--input", required=True, help="the answer-write function input (INPUT.json) the answer was written from")
    ap.add_argument("--record", help="listening/record.json: the answers log. Its last answers on the site are the "
                    "gates' `recent`, and the saved answer is written to it")
    ap.add_argument("--now", required=True)
    ap.add_argument("--handle")
    ap.add_argument("--account")
    ap.add_argument("--avatar")
    ap.add_argument("--venues")
    ap.add_argument("--followup", action="store_true")
    a = ap.parse_args(argv)
    files = [json.load(open(f)) for f in (a.thread, a.check, a.decision, a.answer)]
    inp = json.load(open(a.input))
    record = json.load(open(a.record)) if a.record else None
    if record is not None:
        body = inp.get("input", inp)
        body["recent"] = recent_from(record, files[0])  # the log decides, not what the input says
    failed = gate(inp, files[2], files[3])
    if failed:
        print("answer_publication: the answer did not pass the gates; nothing was built:", file=sys.stderr)
        for line in failed:
            print(f"FAIL {line}", file=sys.stderr)
        return 1
    try:
        venues = json.load(open(a.venues)) if a.venues else None
        draft = build(*files, a.now, a.handle, venues, a.followup, a.account, a.avatar)
        if record is not None:
            log_answer(record, files[0], files[2], files[3], a.now)
            with open(a.record, "w") as fh:
                json.dump(record, fh, indent=1, ensure_ascii=False)
        print(json.dumps(draft, indent=1, ensure_ascii=False))
    except (ValueError, KeyError) as err:
        print(f"answer_publication: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

"""Build the publication for one gated answer: the draft to pass to `publications save` on stdin.

Usage: python3 -I answer_publication.py thread.json check.json decision.json answer.json --input INPUT.json
                                        --now 2035-01-01T09:00:00Z [--venues venues.json] [--account <the connected account's user name>]
                                        [--handle <the owner's user name there>] [--avatar <its profile picture link>]
                                        [--record listening/record.json] [--followup]

Who posts depends on the site (`delivery` in venues.json; the owner's choice in listen.owner.delivery wins):
- oma: OMA posts it as a reply through the campaign's connected account (`--account`) once it is approved, or at once in
  yolo mode. Without `--account` it falls back to "you post", and says so on stderr.
- person ("you post"): the owner posts it from their own account; OMA never does. `post_by` is the thread's deadline.
It runs the answer gates (`gates_answer.py`) on the answer and the function input itself, and builds nothing when a
gate fails, whoever runs it: an answer reaches Approvals only through the gates.
With `--record` it also counts the caps again, on the answers log as it is now: decide.py could not see the answers that
the same run saved after it. An answer too close to another one on the site moves to the next free slot. One over a cap
is refused: run decide.py again with `--again` and follow its new decision.
A follow-up has its own thread file: `id` is the comment that asked, `followup_to` the thread that was answered.
Approvals shows it the way the site shows it, under the thread it answers. The text is the gated text, character for
character.
"""
import argparse
from contextlib import contextmanager, suppress
from datetime import datetime, timedelta, timezone
import json
import os
import re
import sys
import time

# The venue keys of the play, as OMA names the platforms.
PLATFORMS = {"hn": "hacker-news", "reddit": "reddit", "x": "x", "threads": "threads", "stackexchange": "stack-exchange",
             "facebook": "facebook", "web": "web"}
INSTANT = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]{1,6})?)?(?:Z|[+-][0-9]{2}:[0-9]{2})$")
URL = re.compile(r"^https?://[^/\s?#]+\S*$")
REDDIT_ID = re.compile(r"^[0-9a-z]{4,12}$")
GROUP_VENUES = ("reddit", "facebook")  # decide.py's: here the community is part of the key
LOCK_STALE = 20  # seconds; a save takes less than one, so an older lock is from a save that crashed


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


def venue_key(thread):
    """The key decide.py counts the caps by: the site, with its community on Reddit and Facebook."""
    venue = (thread.get("venue") or "").lower()
    community = (thread.get("community") or "").strip().lower().removeprefix(f"{venue}:")
    return f"{venue}:{community}" if community and venue in GROUP_VENUES else venue


def log_key(thread):
    """What names an answer in the log: the thread, and for a follow-up the comment it answers too."""
    return (thread["followup_to"], thread.get("id")) if thread.get("followup_to") else (thread.get("id"), None)


def other_answers(record, thread):
    """The log without this answer's own entry (a rewrite replaces it) and without the drafts that never went out
    (`dropped`: skipped or too late, and no url since)."""
    return [a for a in record.get("answers", []) if (a.get("thread"), a.get("followup")) != log_key(thread)
            and (a.get("url") or not a.get("dropped"))]


def recent_from(record, thread, n=8):
    """The account's last answers on the thread's site, newest first, without this one: the gates' `recent`."""
    site = _site(thread.get("venue"))
    rows = [a for a in other_answers(record, thread) if _site(a.get("venue_key")) == site]
    rows.sort(key=lambda a: a.get("at") or "", reverse=True)
    return [{"at": a.get("at"), "community": a.get("venue_key"), "mode": a.get("mode"), "move": a.get("move"),
             "text": a.get("text") or ""} for a in rows[:n]]


def _instant(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc)


def _iso(at):
    """As decide.py writes a slot, but up to the full minute, so that a gap is never some seconds short."""
    if at.second or at.microsecond:
        at += timedelta(minutes=1)
    return at.strftime("%Y-%m-%dT%H:%MZ")


def next_slot(start, taken, gap):
    """The first time from *start* on that is at least *gap* away from every time in *taken*."""
    for at in sorted(taken):
        if abs(start - at) < gap:
            start = at + gap
    return start


def refuse(why):
    raise ValueError(f"{why}. Nothing was saved: run decide.py again for this thread with --again, and follow its new "
                     "decision")


def recheck(record, venues, thread, decision, now):
    """Count decide.py's caps again on the log as it is now, and return the decision with this answer's free slot
    (`not_before`). An answer over a cap, or one whose thread goes cold before its slot, is refused. A follow-up is not:
    its asker waits for it, so it takes the first slot that keeps the gap and the product limit."""
    caps, site, key, now = venues.get("caps") or {}, _site(thread.get("venue")), venue_key(thread), _instant(now)
    decision, followup, pasted = dict(decision), thread.get("followup_to"), thread.get("pasted")
    others = other_answers(record, thread)
    today = [a for a in others if _instant(a["at"]) >= now - timedelta(days=1)]
    products = sorted(_instant(a["at"]) for a in today if _site(a.get("venue_key")) == site and a.get("mode") == "product")
    per_day = (caps.get("product_per_site_per_day") or {}).get(site)
    full = decision.get("mode") == "product" and per_day is not None and len(products) >= per_day
    start = max(now, _instant(decision.pop("not_before", None) or "1970-01-01T00:00Z"))
    if followup:
        decision.pop("deadline", None)  # the thread's, not this question's
        start = max(now, products[-per_day] + timedelta(days=1)) if full and per_day else now
    elif full:
        refuse(f"product limit on {site} reached: {per_day} a day")
    elif not pasted and len(today) >= caps.get("answers_per_day", 5):
        refuse(f"daily cap reached: {len(today)} answers in 24 hours")
    elif not pasted and sum(a.get("venue_key") == key for a in today) >= caps.get("answers_per_community_per_day", 2):
        refuse(f"daily cap for {key} reached")
    hours, slot = (caps.get("min_gap_hours") or {}).get(site), start
    if hours and not pasted:
        slot = next_slot(start, [_instant(a["at"]) for a in others if _site(a.get("venue_key")) == site],
                         timedelta(hours=hours))
    # a new version of a draft that has its place already only moves
    rewrite = any((a.get("thread"), a.get("followup")) == log_key(thread) for a in record.get("answers", []))
    if slot > start and not rewrite and decision.get("deadline") and slot > _instant(decision["deadline"]):
        refuse(f"next free slot on {site} is {_iso(slot)}, after the thread goes cold ({hours} hours between answers)")
    return {**decision, "not_before": _iso(slot)} if slot > now else decision


def log_answer(record, thread, decision, answer, now):
    """Write the saved answer to the answers log, once per thread and once for its follow-up (a rewrite replaces its
    entry). `saved` and `thread_url` let drop_answers.py find the answer when the owner skips its draft."""
    first, comment = log_key(thread)
    entry = {"thread": first, "venue_key": venue_key(thread), "at": decision.get("not_before") or now,
             "mode": decision.get("mode") or answer.get("mode"), "move": answer.get("move"), "text": answer.get("text"),
             "saved": now}
    if comment:
        entry["followup"] = comment
    if thread.get("url"):
        entry["thread_url"] = thread["url"]
    answers = [a for a in record.get("answers", []) if (a.get("thread"), a.get("followup")) != (first, comment)]
    record["answers"] = answers + [entry]


@contextmanager
def one_at_a_time(record):
    """Hold the answers log from the count to the save, so that two answers saved at once see each other."""
    if not record:
        yield
        return
    lock = f"{record}.lock"
    while True:
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except FileExistsError:
            with suppress(FileNotFoundError):
                if time.time() - os.stat(lock).st_mtime > LOCK_STALE:
                    os.unlink(lock)
            time.sleep(0.1)
    try:
        yield
    finally:
        with suppress(FileNotFoundError):
            os.unlink(lock)


def gate(inp, decision, answer):
    """The FAIL lines of the answer gates, or [] when the answer passes. A skip has nothing to build."""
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
                    "gates' `recent`, the caps are counted on it, and the saved answer is written to it")
    ap.add_argument("--now", required=True)
    ap.add_argument("--handle")
    ap.add_argument("--account")
    ap.add_argument("--avatar")
    ap.add_argument("--venues")
    ap.add_argument("--followup", action="store_true", help="the answer goes under the asker's comment; the thread file "
                    "is the comment's (`id`), with the answered thread in `followup_to`")
    a = ap.parse_args(argv)
    with one_at_a_time(a.record):
        return save(a)


def save(a):
    files = [json.load(open(f)) for f in (a.thread, a.check, a.decision, a.answer)]
    thread = files[0]
    followup = bool(thread.get("followup_to"))
    if (a.followup and not followup) or (followup and (thread.get("id") == thread["followup_to"]
                                                       or str(thread.get("id")).startswith("t3_"))):
        print("answer_publication: a follow-up needs its own thread file: `id` is the comment that asked (t1_… on "
              "Reddit) and `followup_to` the id of the thread you answered. Nothing was built", file=sys.stderr)
        return 1
    inp = json.load(open(a.input))
    record = json.load(open(a.record)) if a.record else None
    if record is not None:
        body = inp.get("input", inp)
        body["recent"] = recent_from(record, thread)  # the log decides, not what the input says
    failed = gate(inp, files[2], files[3])
    if failed:
        print("answer_publication: the answer did not pass the gates; nothing was built:", file=sys.stderr)
        for line in failed:
            print(f"FAIL {line}", file=sys.stderr)
        return 1
    try:
        venues = json.load(open(a.venues)) if a.venues else None
        if record is not None:
            if venues is None:
                raise ValueError("--record needs --venues: the caps are counted again before an answer is saved")
            files[2] = recheck(record, venues, thread, files[2], a.now)
        draft = build(*files, a.now, a.handle, venues, followup, a.account, a.avatar)
        if record is not None:
            log_answer(record, thread, files[2], files[3], a.now)
            with open(a.record, "w") as fh:
                json.dump(record, fh, indent=1, ensure_ascii=False)
        print(json.dumps(draft, indent=1, ensure_ascii=False))
    except (ValueError, KeyError) as err:
        print(f"answer_publication: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

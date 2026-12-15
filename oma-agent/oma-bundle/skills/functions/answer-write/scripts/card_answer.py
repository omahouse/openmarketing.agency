"""Build the "You post" card for one gated answer: the arguments for kanban_create.

Usage: python3 -I card_answer.py thread.json check.json decision.json answer.json --assignee <publisher> --tz Europe/Lisbon [--followup]

The text on the card is the gated text, character for character. The Console shows a card's reason as plain text of at
most 1,000 characters, so the link, the two instructions and the answer must fit in it; if they do not, this fails.
"""
import argparse
import json
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

REASON_MAX, TITLE_MAX, SUMMARY_MAX = 1000, 100, 400
OPTIONS = ["I posted it", "Skip: not a good fit", "Skip: no time"]
PLACES = {"hn": "Hacker News", "x": "X", "stackexchange": "Stack Exchange", "threads": "Threads",
          "reddit": "Reddit", "facebook": "Facebook"}


def place(thread):
    if thread["venue"] in ("reddit", "facebook"):
        return thread.get("community") or PLACES[thread["venue"]]
    return PLACES.get(thread["venue"], thread["venue"])


def open_step(thread):
    """Step 1 of the card. A pasted post may have no link; only members can comment in a Facebook group."""
    if not thread.get("url"):
        return "1. Go back to the post you pasted."
    if thread["venue"] == "facebook":
        return f"1. Open the post: {thread['url']}\nJoin the group first if you are not a member."
    return f"1. Open the thread: {thread['url']}"


def cut(text, limit):
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    return text[:limit - 1].rsplit(" ", 1)[0].rstrip(" ,;:.") + "…"


def when(deadline, tz):
    d = datetime.fromisoformat(deadline.replace("Z", "+00:00")).astimezone(timezone.utc).astimezone(ZoneInfo(tz))
    return f"{d.strftime('%H:%M')} on {d.strftime('%A')} {d.day} {d.strftime('%B')}"


def build(thread, check, decision, answer, assignee, tz, followup=False):
    text = (answer.get("text") or "").strip()
    if answer.get("status") != "ok" or not text:
        raise ValueError("no answer to post: the writer skipped this thread")
    ask = check.get("ask") or thread.get("title") or thread.get("body") or ""
    track = ("OMA finds your reply and tracks what happens." if thread.get("url") and not thread.get("pasted")
             else "OMA records it.")
    reason = (f"{open_step(thread)}\n"
              f"2. Post this as your reply. Change anything you like:\n\n{text}\n\n"
              f"3. Tap \"{OPTIONS[0]}\". {track}")
    if len(reason) > REASON_MAX:
        raise ValueError(f"the card holds {REASON_MAX} characters; this one has {len(reason)}")
    verb = "Reply again on" if followup else "Answer on"
    tail = f" Post it before {when(decision['deadline'], tz)}."
    return {"title": cut(f"{verb} {place(thread)}: {ask}", TITLE_MAX), "assignee": assignee,
            "user_summary": cut(ask, SUMMARY_MAX - len(tail)) + tail, "initial_status": "blocked",
            "block_reason": reason, "body": reason, "options": OPTIONS,
            "idempotency_key": ("followup-" if followup else "answer-") + str(thread["id"])}


def main(argv):
    ap = argparse.ArgumentParser(description="Build the card for one gated answer.")
    for name in ("thread", "check", "decision", "answer"):
        ap.add_argument(name)
    ap.add_argument("--assignee", required=True)
    ap.add_argument("--tz", required=True)
    ap.add_argument("--followup", action="store_true")
    a = ap.parse_args(argv)
    files = [json.load(open(f)) for f in (a.thread, a.check, a.decision, a.answer)]
    try:
        print(json.dumps(build(*files, a.assignee, a.tz, a.followup), indent=1, ensure_ascii=False))
    except ValueError as err:
        print(f"card_answer: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

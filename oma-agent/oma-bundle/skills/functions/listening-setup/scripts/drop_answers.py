"""Take the answers whose draft never went out out of the count: the owner skipped it, or it came too late.

Usage: python3 -I drop_answers.py record.json --skips skipped-publications.jsonl
       python3 -I drop_answers.py record.json --thread <id> --why late|skipped|rejected|not_saved

record.json   listening/record.json, the answers log that answer_publication.py writes
--skips       the owner's skips, in the campaign folder. Each answer whose draft was skipped is found by its thread's link.
              No file yet means no skips
--thread      one answer, by its thread's id (for a follow-up, the id of the comment it answers): a draft past its deadline
              (late), or one the skips file cannot name, such as a pasted post without a link

A dropped answer keeps its entry, with `dropped` and the reason. The daily caps, the gap between answers and the product
share do not count it. When the owner puts the draft back and it goes out, its `url` in the log makes it count again.
"""
import argparse
from contextlib import contextmanager, suppress
from datetime import datetime, timezone
import json
import os
import sys
import time

WHY = ("late", "skipped", "rejected", "not_saved")
LOCK_STALE = 20  # answer_publication.py's: a lock older than this is from a run that crashed


def _instant(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc)


def waiting(record):
    """The answers that count and have no link yet: a posted answer is never dropped."""
    return [a for a in record.get("answers", []) if not a.get("url") and not a.get("dropped")]


def drop_skipped(record, skips):
    """Drop each answer whose draft the owner skipped after it was saved. A draft made again later is a new one."""
    found = []
    for answer in waiting(record):
        if any(s.get("url") and s["url"] == answer.get("thread_url") and _instant(s["at"]) >= _instant(answer["saved"])
               for s in skips):
            answer["dropped"] = "skipped"
            found.append(answer)
    return found


def drop_one(record, thread, why):
    found = [a for a in waiting(record) if (a.get("followup") or a.get("thread")) == thread]
    if not found:
        raise ValueError(f"no answer to {thread} waits in the log: it is posted, dropped already, or was never saved")
    for answer in found:
        answer["dropped"] = why
    return found


def read_skips(path):
    skips = []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                with suppress(ValueError):  # a line that is still being written
                    skips.append(json.loads(line))
    return skips


@contextmanager
def one_at_a_time(record):
    """answer_publication.py's lock: no answer is saved between the read and the write here."""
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


def main(argv):
    ap = argparse.ArgumentParser(description="Take answers whose draft never went out out of the count.")
    ap.add_argument("record")
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--skips")
    which.add_argument("--thread")
    ap.add_argument("--why", choices=WHY)
    a = ap.parse_args(argv)
    if a.thread and not a.why:
        ap.error("--thread needs --why")
    with one_at_a_time(a.record):
        record = json.load(open(a.record, encoding="utf-8"))
        try:
            found = drop_skipped(record, read_skips(a.skips)) if a.skips else drop_one(record, a.thread, a.why)
        except (KeyError, ValueError) as err:
            print(f"drop_answers: {err}", file=sys.stderr)
            return 1
        if found:
            with open(a.record, "w", encoding="utf-8") as fh:
                json.dump(record, fh, indent=1, ensure_ascii=False)
    print(f"{len(found)} answer(s) no longer count" + "".join(
        f"\n- {x.get('followup') or x.get('thread')} ({x.get('venue_key')}): {x['dropped']}" for x in found))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

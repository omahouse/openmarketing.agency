"""The media shelf: recordings that campaigns of one brand hand to each other, and one posting book for shared accounts.

usage: python -I shelf.py <shelf folder> <command> ...      (the shelf folder is <brand folder>/media)

  add      --id ID --kind KIND --title T --file VIDEO --by CAMPAIGN|owner [--date D] [--url U] [--topics a,b]
           [--facts-date D] [--language en] [--person "Name=yes|no|ask" ...] [--words words.json] [--chapters chapters.json]
  list     [--for CAMPAIGN] [--all]      what can be cut now; --for leaves out what that campaign finished; --all shows everything
  show     ID
  words    ID --file words.json --by CAMPAIGN           save a transcript once, for everyone
  person   ID --name N --ok yes|no --by CAMPAIGN        a person in the recording said yes or no to clips
  use      ID --by CAMPAIGN --from S --to S --as PUBLICATION [--style S] [--opening O] [--url U]     this stretch is in a clip
  done     ID --by CAMPAIGN --why TEXT                  this campaign takes nothing more from the recording
  status   ID live|outdated|withdrawn --by CAMPAIGN --why TEXT             prints the clips that need a second look
  book     --account "youtube:@name" --at ISO-TIME --by CAMPAIGN --as PUBLICATION [--per-day 1] [--gap-hours 4]
  unbook   --as PUBLICATION --by CAMPAIGN
  bookings [--account A] [--days 14]

Everything prints JSON. A refused command prints {"refused": why} and exits with 1. Only the campaign that added a
recording (or "owner") changes its status. Any campaign may save a transcript, a use or a booking.
"""
import argparse, contextlib, fcntl, json, os, re, shutil, sys, tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

KINDS = ("webinar", "podcast", "talk", "interview", "tutorial", "demo", "livestream", "other")
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
FREE_SPACE = 3 * 1024 ** 3                        # keep this much disk free after a copy


class Refused(Exception):
    pass


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def slug(value, what):
    if not SLUG.fullmatch(value or "") or len(value) > 64:
        raise Refused(f"{what} must be lower-case words joined by hyphens, at most 64 characters: {value!r}")
    return value


def line(value, what, limit=300):
    text = " ".join("".join(ch if ch.isprintable() else " " for ch in (value or "")).split())
    if not text:
        raise Refused(f"{what} is empty")
    return text[:limit]


def moment(value, what):
    try:
        t = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise Refused(f"{what} is not an ISO time: {value!r}") from None
    if t.tzinfo is None:
        raise Refused(f"{what} needs a UTC offset, for example 2035-01-01T09:30:00+05:45")
    return t


def day(value, what):
    if value is None:
        return None
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise Refused(f"{what} must look like 2035-01-31")
    return value


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    os.chmod(tmp, 0o644); os.replace(tmp, path)


def read(path, default=None):
    if not path.exists():
        return default
    return json.loads(path.read_text())


@contextlib.contextmanager
def locked(root):
    root.mkdir(parents=True, exist_ok=True)
    with open(root / ".lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def item_path(root, ident):
    return root / "items" / slug(ident, "The id") / "item.json"


def load(root, ident):
    item = read(item_path(root, ident))
    if item is None:
        raise Refused(f"no recording {ident!r} on the shelf")
    return item


def blockers(root, item):
    """Why nobody may cut this recording now."""
    why = []
    if item["status"] != "live":
        why.append(f"{item['status']}: {item.get('status_why', '')}".strip(": "))
    why += [f"{p['name']} said no to clips" for p in item["people"] if p["ok"] == "no"]
    why += [f"{p['name']} has not said yes to clips" for p in item["people"] if p["ok"] == "ask"]
    if not (root / "items" / item["id"] / item["file"]).is_file():
        why.append("the video file is missing")
    return why


def view(root, item, short=False):
    folder = root / "items" / item["id"]
    out = {k: item.get(k) for k in ("id", "kind", "title", "by", "date", "url", "topics", "language", "facts_date", "status", "added_at")}
    out["file"] = str(folder / item["file"])
    out["words"] = str(folder / "words.json") if (folder / "words.json").is_file() else None
    out["blocked"] = blockers(root, item)
    out["used"] = len(item["uses"]) if short else item["uses"]
    if not short:
        out |= {"people": item["people"], "chapters": item.get("chapters"), "done": item["done"], "words_by": item.get("words_by")}
    return out


def check_words(path):
    try:
        data = json.loads(Path(path).read_text())
        ok = all({"w", "s", "e"} <= set(w) for s in data["segments"] for w in s["words"]) and data["segments"]
    except (OSError, ValueError, KeyError, TypeError):
        ok = False
    if not ok:
        raise Refused("the transcript is not a words.json with segments and word times")


def person(text):
    name, _, ok = text.rpartition("=")
    if ok not in ("yes", "no", "ask") or not name.strip():
        raise Refused(f"write each person as Name=yes, Name=no or Name=ask: {text!r}")
    return {"name": line(name, "The name", 80), "ok": ok}


def mine(item, by):
    if by not in (item["by"], "owner"):
        raise Refused(f"{item['by']} added this recording; only {item['by']} or the owner changes it. Send its team lead a message.")


def add(root, a):
    target = item_path(root, a.id)
    if target.exists():
        raise Refused(f"{a.id} is on the shelf already; a new recording needs a new id")
    if a.kind not in KINDS:
        raise Refused(f"kind is one of {', '.join(KINDS)}")
    src = Path(a.file)
    if not src.is_file() or src.suffix.lower() not in (".mp4", ".mov", ".webm", ".mkv", ".m4v"):
        raise Refused(f"no video file at {a.file}")
    people = [person(p) for p in a.person]
    if a.kind in ("podcast", "interview", "webinar", "talk", "livestream") and not people:
        raise Refused("name every person who speaks in the recording with --person, and if they said yes to clips")
    if shutil.disk_usage(root).free - src.stat().st_size < FREE_SPACE:
        raise Refused("not enough free disk space for a copy of the video")
    if a.words:
        check_words(a.words)
    by = a.by if a.by == "owner" else slug(a.by, "--by")
    target.parent.mkdir(parents=True, exist_ok=True)
    name = "source" + src.suffix.lower()
    try:
        shutil.copyfile(src, target.parent / name)          # a copy: the maker may write over its own file later
        if a.words:
            shutil.copyfile(a.words, target.parent / "words.json")
        item = {"id": a.id, "kind": a.kind, "title": line(a.title, "The title", 200), "file": name, "by": by,
                "date": day(a.date, "--date"), "facts_date": day(a.facts_date, "--facts-date"), "url": a.url,
                "language": a.language, "topics": [t.strip() for t in (a.topics or "").split(",") if t.strip()][:12],
                "chapters": read(Path(a.chapters)) if a.chapters else None, "people": people,
                "words_by": by if a.words else None, "status": "live", "added_at": now().isoformat(), "uses": [], "done": {}}
        save(target, item)
    except BaseException:
        shutil.rmtree(target.parent, ignore_errors=True)
        raise
    return view(root, item)


def listing(root, a):
    out = []
    for path in sorted((root / "items").glob("*/item.json")) if (root / "items").is_dir() else []:
        item = read(path); v = view(root, item, short=True)
        if a.all or (not v["blocked"] and not (getattr(a, "for_") and a.for_ in item["done"])):
            out.append(v)
    out.sort(key=lambda v: v["added_at"], reverse=True)
    return {"recordings": out}


def words(root, a):
    item = load(root, a.id); check_words(a.file)
    shutil.copyfile(a.file, item_path(root, a.id).parent / "words.json")
    item["words_by"] = a.by; save(item_path(root, a.id), item)
    return view(root, item)


def set_person(root, a):
    item = load(root, a.id)
    for p in item["people"]:
        if p["name"].lower() == a.name.strip().lower():
            p["ok"] = a.ok; break
    else:
        item["people"].append(person(f"{a.name}={a.ok}"))
    save(item_path(root, a.id), item)
    return view(root, item) | ({"clips_to_check": live_uses(item)} if a.ok == "no" else {})


def live_uses(item):
    return [u for u in item["uses"]]


def use(root, a):
    item = load(root, a.id); lo, hi = getattr(a, "from"), a.to
    same = next((u for u in item["uses"] if u["as"] == a.as_), None)
    if not 0 <= lo < hi:
        raise Refused("--from must be smaller than --to, in seconds of the recording")
    if not same:
        why = blockers(root, item)
        if why:
            raise Refused("; ".join(why))
        for u in item["uses"]:
            shared = min(hi, u["to"]) - max(lo, u["from"])
            if shared > min(hi - lo, u["to"] - u["from"]) / 3:
                raise Refused(f"{u['by']} already used {u['from']:.0f}-{u['to']:.0f} s in {u['as']}: more than a third is the same")
        item["uses"].append(same := {"as": line(a.as_, "--as", 80)})
    same |= {"by": slug(a.by, "--by"), "from": round(lo, 2), "to": round(hi, 2), "url": a.url or same.get("url"), "style": a.style or same.get("style"), "opening": a.opening or same.get("opening"), "at": now().isoformat()}
    save(item_path(root, a.id), item)
    return same


def done(root, a):
    item = load(root, a.id); item["done"][slug(a.by, "--by")] = {"why": line(a.why, "--why"), "at": now().isoformat()}
    save(item_path(root, a.id), item)
    return view(root, item)


def status(root, a):
    item = load(root, a.id); mine(item, a.by)
    item |= {"status": a.status, "status_why": line(a.why, "--why"), "status_at": now().isoformat()}
    save(item_path(root, a.id), item)
    return view(root, item) | ({"clips_to_check": live_uses(item)} if a.status != "live" else {})


def account(value):
    if not re.fullmatch(r"[a-z_]+:\S{1,100}", value or ""):
        raise Refused("write the account as platform:name, for example youtube:@rotafox")
    return value.lower()


def book(root, a):
    acc, at = account(a.account), moment(a.at, "--at"); path = root / "bookings.json"
    if at < now() - timedelta(minutes=5):
        raise Refused("--at is in the past")
    rows = [r for r in read(path, []) if r["as"] != a.as_]
    here = [(datetime.fromisoformat(r["at"]), r) for r in rows if r["account"] == acc]
    # The owner's day: the calendar day in the time zone that --at is written in.
    same = [r for t, r in here if t.astimezone(at.tzinfo).date() == at.date()]
    if len(same) >= a.per_day:
        raise Refused(f"{acc} has {len(same)} video post(s) on {at.date()} already: " + ", ".join(f"{r['by']} at {r['at']}" for r in same))
    near = [r for t, r in here if abs(t - at) < timedelta(hours=a.gap_hours)]
    if near:
        raise Refused(f"{near[0]['by']} posts on {acc} at {near[0]['at']}: keep {a.gap_hours:g} hours between two videos")
    row = {"account": acc, "at": at.isoformat(), "by": slug(a.by, "--by"), "as": line(a.as_, "--as", 80), "booked_at": now().isoformat()}
    keep = now() - timedelta(days=60)
    save(path, sorted([r for r in rows if datetime.fromisoformat(r["at"]) > keep] + [row], key=lambda r: r["at"]))
    return row


def unbook(root, a):
    path = root / "bookings.json"; rows = read(path, [])
    hit = [r for r in rows if r["as"] == a.as_]
    if not hit:
        raise Refused(f"no booking for {a.as_}")
    if a.by not in (hit[0]["by"], "owner"):
        raise Refused(f"{hit[0]['by']} made this booking")
    save(path, [r for r in rows if r["as"] != a.as_])
    return {"unbooked": hit[0]}


def bookings(root, a):
    end = now() + timedelta(days=a.days)
    return {"bookings": [r for r in read(root / "bookings.json", []) if now() - timedelta(days=1) <= datetime.fromisoformat(r["at"]) <= end
                         and (not a.account or r["account"] == account(a.account))]}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="shelf.py"); ap.add_argument("shelf"); sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("add")
    for f in ("id", "kind", "title", "file", "by"):
        p.add_argument("--" + f, required=True)
    for f in ("date", "url", "topics", "facts-date", "words", "chapters"):
        p.add_argument("--" + f)
    p.add_argument("--language", default="en"); p.add_argument("--person", action="append", default=[]); p.set_defaults(run=add)
    p = sub.add_parser("list"); p.add_argument("--for", dest="for_"); p.add_argument("--all", action="store_true"); p.set_defaults(run=listing)
    p = sub.add_parser("show"); p.add_argument("id"); p.set_defaults(run=lambda root, a: view(root, load(root, a.id)))
    p = sub.add_parser("words"); p.add_argument("id"); p.add_argument("--file", required=True); p.add_argument("--by", required=True); p.set_defaults(run=words)
    p = sub.add_parser("person"); p.add_argument("id"); p.add_argument("--name", required=True); p.add_argument("--ok", choices=["yes", "no"], required=True)
    p.add_argument("--by", required=True); p.set_defaults(run=set_person)
    p = sub.add_parser("use"); p.add_argument("id"); p.add_argument("--by", required=True); p.add_argument("--from", type=float, required=True)
    p.add_argument("--to", type=float, required=True); p.add_argument("--as", dest="as_", required=True); p.add_argument("--url"); p.add_argument("--style"); p.add_argument("--opening"); p.set_defaults(run=use)
    p = sub.add_parser("done"); p.add_argument("id"); p.add_argument("--by", required=True); p.add_argument("--why", required=True); p.set_defaults(run=done)
    p = sub.add_parser("status"); p.add_argument("id"); p.add_argument("status", choices=["live", "outdated", "withdrawn"])
    p.add_argument("--by", required=True); p.add_argument("--why", required=True); p.set_defaults(run=status)
    p = sub.add_parser("book")
    for f in ("account", "at", "by"):
        p.add_argument("--" + f, required=True)
    p.add_argument("--as", dest="as_", required=True); p.add_argument("--per-day", type=int, default=1)
    p.add_argument("--gap-hours", type=float, default=4); p.set_defaults(run=book)
    p = sub.add_parser("unbook"); p.add_argument("--as", dest="as_", required=True); p.add_argument("--by", required=True); p.set_defaults(run=unbook)
    p = sub.add_parser("bookings"); p.add_argument("--account"); p.add_argument("--days", type=int, default=14); p.set_defaults(run=bookings)
    a = ap.parse_args(argv); root = Path(a.shelf)
    if not root.parent.is_dir():
        print(json.dumps({"refused": f"{root.parent} does not exist: give <brand folder>/media"})); return 1
    try:
        with locked(root):
            print(json.dumps(a.run(root, a), indent=1, ensure_ascii=False))
        return 0
    except Refused as e:
        print(json.dumps({"refused": str(e)}, ensure_ascii=False)); return 1


if __name__ == "__main__":
    sys.exit(main())

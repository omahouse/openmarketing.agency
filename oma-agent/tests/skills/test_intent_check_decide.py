"""decide.py turns an intent check into an action, and answer_publication.py saves the answer; these cover the thread-age
limit, the owner's choice on older posts, the communities that get help without the product, and the caps: they hold for
answers saved in one run, and a draft that never went out leaves them."""

import importlib.util
import json
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from pathlib import Path

import pytest

from hermes_cli.oma_campaigns import skips

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle/skills/functions"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


decide = _load("decide", FUNCTIONS / "intent-check/scripts/decide.py")
apply_profile = _load("apply_profile", FUNCTIONS / "listening-setup/scripts/apply_profile.py")
publication = _load("answer_publication", FUNCTIONS / "answer-write/scripts/answer_publication.py")
drop_answers = _load("drop_answers", FUNCTIONS / "listening-setup/scripts/drop_answers.py")
PROFILES = json.loads((FUNCTIONS / "listening-setup/data/profiles.json").read_text(encoding="utf-8"))
VENUES = json.loads((FUNCTIONS / "listening-setup/data/venues.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
BUYER = {"intent": "buyer_now", "ask": "a party dress in Bandung by Saturday", "covered": None}


def _venues(days=None):
    venues = apply_profile.apply(PROFILES, VENUES, "ecommerce")
    return apply_profile.set_max_age(venues, days, "2026-12-19", "answer older posts too") if days is not None else venues


def _thread(created_at):
    return {"id": "t1", "venue": "reddit", "community": "r/bandung", "created_at": created_at, "url": "https://reddit.com/r/bandung/t1"}


def test_a_four_day_old_buyer_post_is_too_old_by_default():
    out = decide.decide(BUYER, _thread("2026-12-15T12:00:00Z"), _venues(), {}, NOW)
    assert out["action"] == "skip" and out["reason"].startswith("too old: 96 hours")


def test_the_owner_lets_oma_answer_older_posts_and_the_answer_reads_as_late():
    venues = _venues(15)
    assert venues["listen"]["owner"]["max_age_days"] == 15
    assert "up to 15 days old" in apply_profile.show_owner(venues)
    out = decide.decide(BUYER, _thread("2026-12-15T12:00:00Z"), venues, {}, NOW)
    assert out["action"] == "answer" and out["late"] is True
    assert out["deadline"] == "2026-12-30T12:00Z"


def test_an_old_post_that_the_replies_already_answered_is_skipped():
    out = decide.decide(dict(BUYER, covered="answered"), _thread("2026-12-15T12:00:00Z"), _venues(15), {}, NOW)
    assert out["action"] == "skip" and "already answered" in out["reason"]


def test_a_young_post_with_good_replies_still_gets_an_answer():
    out = decide.decide(dict(BUYER, covered="answered"), _thread("2026-12-19T09:00:00Z"), _venues(15), {}, NOW)
    assert out["action"] == "answer" and "late" not in out


def test_older_than_the_owner_limit_is_too_old():
    out = decide.decide(BUYER, _thread("2026-12-03T12:00:00Z"), _venues(15), {}, NOW)
    assert out["action"] == "skip" and out["reason"].startswith("too old: 384 hours (limit 360)")


def test_the_owner_limit_has_a_top_and_zero_goes_back_to_the_site_limit():
    with pytest.raises(ValueError, match="0 .* to 15"):
        apply_profile.set_max_age(_venues(), 30)
    venues = apply_profile.set_max_age(_venues(15), 0)
    assert "max_age_days" not in venues["listen"]["owner"]
    assert "each site's own age limit" in apply_profile.show_owner(venues)
    hand_edited = _venues(15)
    hand_edited["listen"]["owner"]["max_age_days"] = 40
    out = decide.decide(BUYER, _thread("2026-12-03T12:00:00Z"), hand_edited, {}, NOW)
    assert out["action"] == "skip" and "limit 360" in out["reason"]


SAAS = apply_profile.apply(PROFILES, VENUES, "saas")


def _asked_in(venue, community="", **extra):
    return {"id": "1abc2d", "venue": venue, "community": community, "created_at": "2026-12-19T11:00:00Z",
            "url": "https://example.com/1abc2d", **extra}


def _with_row(key, **row):
    return {**SAAS, "venues": {**SAAS["venues"], key: {**SAAS["venues"]["facebook"], **row}}}


@pytest.mark.parametrize("venue, community", [("stackexchange", ""), ("reddit", "r/sysadmin")])
@pytest.mark.parametrize("saved_before", [False, True], ids=["new table", "table saved by an older version"])
def test_a_community_that_wants_the_tie_gets_an_answer_without_the_product(venue, community, saved_before):
    venues = json.loads(json.dumps(SAAS))
    if saved_before:
        venues["venues"][f"{venue}:{community}" if community else venue]["tie"] = "any"
    out = decide.decide(BUYER, _asked_in(venue, community), venues, {}, NOW)
    assert (out["action"], out["mode"], out["tie"]) == ("answer", "help", "none")
    assert "ask makers to say the product is theirs" in out["reason"]
    venues["listen"]["owner"]["tie"] = "light"  # the owner allows a tie: the product, with the tie at the top
    allowed = decide.decide(BUYER, _asked_in(venue, community), venues, {}, NOW)
    assert (allowed["mode"], allowed["tie"]) == ("product", "top")


def test_the_scout_saves_the_replies_that_decide_reads():
    skill = (FUNCTIONS / "intent-check/SKILL.md").read_text(encoding="utf-8")
    saved = next(line for line in skill.splitlines() if line.startswith("- Save the thread as `THREAD.json`"))
    assert '"replies"' in saved and "AutoModerator" in saved
    bot = {"author": "AutoModerator", "text": "If you work on a tool you name here, please be transparent about it."}
    out = decide.decide(BUYER, _asked_in("reddit", "r/selfhosted", replies=[bot]), SAAS, {}, NOW)
    assert out["mode"] == "help" and "the community's bot asks" in out["reason"]


@pytest.mark.parametrize("community", ["2403721346759140", "facebook:2403721346759140"])
def test_a_facebook_group_with_no_row_counts_as_banned(community):
    out = decide.decide(BUYER, _asked_in("facebook", community), SAAS, {}, NOW)
    assert (out["mode"], out["promotion"], out["venue_key"]) == ("help", "banned", "facebook:2403721346759140")
    assert "nobody read its rules" in out["reason"]


@pytest.mark.parametrize("key, community", [("facebook:2403721346759140", "2403721346759140"),
                                            ("facebook:BandungMoms", "BandungMoms"), (None, "")],
                         ids=["group id", "group name", "a post outside any group"])
def test_a_facebook_group_with_read_rules_keeps_its_own_row(key, community):
    venues = _with_row(key, promotion="allowed") if key else SAAS
    out = decide.decide(BUYER, _asked_in("facebook", community), venues, {}, NOW)
    assert out["mode"] == "product" and out["rule_used"] == (key or "facebook")


# What the writer hands to answer_publication.py. Each text passes the gates beside the others (no shared words).
PRODUCT = {
    "problem-step": "two people under $30 is a small job tbh. pingorca covers it, the $19 plan has 50 monitors",
    "limit-lead": "we outgrew a cron script at that size. pingorca won't do tracing but it pings 50 sites on $19",
}
HELP = [
    "put the checks on a cheap box at home and let it text you when a site goes quiet",
    "honestly start with a free cron job that curls every page and mails you on an error",
    "make a shared sheet of the sites first, then whoever is on call ticks them each morning",
]


class Desk:
    """The writer's work folder and the campaign's listening files."""

    def __init__(self, folder, venues=SAAS):
        self.folder, self.campaign = folder, folder / "campaign"
        (self.campaign / "listening").mkdir(parents=True)
        self.record, self.venues = self.campaign / "listening/record.json", self.campaign / "listening/venues.json"
        self.record.write_text(json.dumps({"seen": [], "answers": []}), encoding="utf-8")
        self.venues.write_text(json.dumps(venues), encoding="utf-8")

    def write(self, name, data):
        path = self.folder / name
        path.write_text(json.dumps(data), encoding="utf-8")
        return str(path)

    def answers(self):
        return json.loads(self.record.read_text(encoding="utf-8"))["answers"]

    def decide(self, thread, now=NOW, again=False):
        """decide.py from its command line, as the scout and the writer run it; the scout then notes the thread as seen."""
        out = self.folder / "decided.json"
        assert decide.main([self.write("c.json", BUYER), self.write("t.json", thread), str(self.venues), str(self.record),
                            "--now", now.isoformat(), "--out", str(out), *(["--again"] if again else [])]) == 0
        record = json.loads(self.record.read_text(encoding="utf-8"))
        record["seen"].append(thread["id"])
        self.record.write_text(json.dumps(record), encoding="utf-8")
        return json.loads(out.read_text(encoding="utf-8"))

    def args(self, thread, decision, text, move=None, now=NOW, flags=()):
        product = decision["mode"] == "product"
        answer = {"function": "answer-write", "status": "ok", "mode": decision["mode"], "fit": "yes" if product else "none",
                  "move": move, "text": text, "claims": []}
        inp = {"brand": {"name": "Pingorca", "product": "Uptime checks", "url": "https://pingorca.example"},
               "material": [{"id": "m1", "kind": "product", "text": "The $19 plan has 50 monitors."}],
               "answer": {"material_ids": ["m1"]}, "limits": {}, "decision": decision, "thread": thread}
        n = thread["id"]
        return [self.write(f"{n}-t.json", thread), self.write(f"{n}-c.json", BUYER), self.write(f"{n}-d.json", decision),
                self.write(f"{n}-a.json", answer), "--input", self.write(f"{n}-i.json", inp), "--record", str(self.record),
                "--venues", str(self.venues), "--account", "ana_pg", "--now", now.isoformat().replace("+00:00", "Z"), *flags]

    def save(self, *args, **kwargs):
        return publication.main(self.args(*args, **kwargs))


@pytest.fixture
def desk(tmp_path):
    return Desk(tmp_path)


def _reddit(thread_id, community="r/selfhosted", created_at="2026-12-19T11:00:00Z", **extra):
    return {"id": thread_id, "venue": "reddit", "community": community, "created_at": created_at,
            "url": f"https://www.reddit.com/{community}/comments/{thread_id}/ask/", "title": "Uptime checks for a tiny team",
            "body": "Two of us, 50 sites, under $30 a month. What do you use?", **extra}


def test_two_product_answers_from_one_read_do_not_both_go_out(desk, capsys):
    first, second = _reddit("1aaaaa"), _reddit("1bbbbb", "r/homelab")
    decisions = [desk.decide(thread) for thread in (first, second)]
    assert [(d["mode"], d.get("not_before")) for d in decisions] == [("product", None)] * 2  # neither sees the other
    assert desk.save(first, decisions[0], PRODUCT["problem-step"], "problem-step") == 0
    capsys.readouterr()
    assert desk.save(second, decisions[1], PRODUCT["limit-lead"], "limit-lead") == 1
    said = capsys.readouterr()
    assert not said.out and "product limit on reddit reached: 1 a day" in said.err and "--again" in said.err
    assert [a["thread"] for a in desk.answers()] == ["1aaaaa"]

    again = desk.decide(second, again=True)  # the thread is in `seen` by now
    assert (again["action"], again["mode"], again["not_before"]) == ("answer", "help", "2026-12-19T18:00Z")
    capsys.readouterr()
    assert desk.save(second, again, HELP[0]) == 0
    assert json.loads(capsys.readouterr().out)["scheduled_at"] == "2026-12-19T18:00Z"


def test_the_second_answer_of_a_run_takes_the_next_free_slot(desk, capsys):
    late = NOW + timedelta(minutes=10, seconds=30)
    threads = [_reddit("1aaaaa", "r/startups"), _reddit("1bbbbb", "r/webdev"), _reddit("1ccccc", "r/marketing")]
    decisions = [desk.decide(thread) for thread in threads]
    drafts = []
    for thread, decision, text in zip(threads, decisions, HELP, strict=True):
        capsys.readouterr()
        assert desk.save(thread, decision, text, now=late) == 0
        drafts.append(json.loads(capsys.readouterr().out)["scheduled_at"])
    assert drafts == ["2026-12-19T12:10:30Z", "2026-12-19T18:11Z", "2026-12-20T00:11Z"]
    assert [a["at"] for a in desk.answers()] == drafts  # the log and Approvals say the same time


def test_an_answer_is_refused_when_its_thread_goes_cold_before_the_slot(desk, capsys):
    old = _reddit("1bbbbb", "r/webdev", created_at="2026-12-18T14:00:00Z")  # goes cold at 14:00 today
    decision = desk.decide(old)
    assert desk.save(_reddit("1aaaaa", "r/startups"), desk.decide(_reddit("1aaaaa", "r/startups")), HELP[0]) == 0
    assert desk.save(old, decision, HELP[1]) == 1
    assert "after the thread goes cold" in capsys.readouterr().err
    assert desk.decide(old, again=True)["action"] == "skip"


def test_the_daily_caps_are_counted_again_when_an_answer_is_saved(desk, capsys):
    threads = [{**_asked_in("hn"), "id": f"49{n}"} for n in range(4)]
    decisions = [desk.decide(thread) for thread in threads]
    help_mode = [{**decision, "mode": "help", "tie": "none"} for decision in decisions]
    assert [desk.save(t, d, text) for t, d, text in zip(threads[:3], help_mode[:3], HELP, strict=True)] == [0, 0, 1]
    assert "daily cap for hn reached" in capsys.readouterr().err
    assert desk.save(_reddit("1aaaaa", "r/startups"), desk.decide(_reddit("1aaaaa", "r/startups")), HELP[2]) == 0
    assert desk.save({**threads[3], "venue": "x"}, help_mode[3], "a phone alarm at nine does it for now") == 1
    assert "daily cap reached: 3 answers in 24 hours" in capsys.readouterr().err


def test_a_new_version_of_an_answer_replaces_its_own_entry(desk):
    threads = [_reddit("1aaaaa", "r/startups"), _reddit("1bbbbb", "r/webdev"), _reddit("1ccccc", "r/marketing")]
    decisions = [desk.decide(thread) for thread in threads]
    for thread, decision, text in zip(threads, decisions, HELP, strict=True):
        assert desk.save(thread, decision, text) == 0
    assert desk.save(threads[2], decisions[2], "ask your host first, most of them watch it for you already") == 0
    assert [(a["thread"], a["at"]) for a in desk.answers()] == [
        ("1aaaaa", "2026-12-19T12:00:00Z"), ("1bbbbb", "2026-12-19T18:00Z"), ("1ccccc", "2026-12-20T00:00Z")]


def test_a_pasted_post_keeps_the_time_the_owner_wants(desk, capsys):
    assert desk.save(_reddit("1aaaaa", "r/startups"), desk.decide(_reddit("1aaaaa", "r/startups")), HELP[0]) == 0
    pasted = _reddit("1bbbbb", "r/webdev", pasted=True)
    decision = desk.decide(pasted)
    capsys.readouterr()
    assert desk.save(pasted, decision, HELP[1]) == 0
    assert json.loads(capsys.readouterr().out)["scheduled_at"] == "2026-12-19T12:00:00Z"


def test_answers_saved_at_the_same_moment_all_keep_their_distance(desk):
    threads = [_reddit("1aaaaa", "r/startups"), _reddit("1bbbbb", "r/webdev"), _reddit("1ccccc", "r/marketing")]
    commands = [[sys.executable, "-I", publication.__file__, *desk.args(thread, desk.decide(thread), text)]
                for thread, text in zip(threads, HELP, strict=True)]
    runs = [subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for command in commands]
    results = [(run.communicate(timeout=30), run.returncode) for run in runs]
    assert [code for _, code in results] == [0, 0, 0], results
    times = sorted(datetime.fromisoformat(a["at"]) for a in desk.answers())
    assert len(times) == 3 and all(b - a >= timedelta(hours=6) for a, b in pairwise(times))
    assert [path.name for path in desk.record.parent.iterdir() if path.suffix == ".lock"] == []


def _follow_up(**extra):
    return _reddit("k9xyz1", followup_to="1aaaaa", url="https://www.reddit.com/r/selfhosted/comments/1aaaaa/ask/k9xyz1/",
                   created_at="2026-12-19T13:30:00Z", author="tiny_team", body="does it text you too?", **extra)


def test_a_follow_up_answers_the_comment_that_asked_and_keeps_the_first_answer_in_the_log(desk, capsys):
    first = _reddit("1aaaaa")
    decision = desk.decide(first)
    assert desk.save(first, decision, PRODUCT["problem-step"], "problem-step") == 0
    asked, text = NOW + timedelta(hours=2), "yep, it texts you. pingorca has that on the $19 one as well"
    capsys.readouterr()
    assert desk.save(first, decision, text, "question-back", now=asked, flags=["--followup"]) == 1
    assert "a follow-up needs its own thread file" in capsys.readouterr().err  # the first thread's file replies to the post

    assert desk.save(_follow_up(), decision, text, "question-back", now=asked, flags=["--followup"]) == 0
    draft = json.loads(capsys.readouterr().out)
    assert (draft["target"]["id"], draft["target"]["type"]) == ("t1_k9xyz1", "comment")
    assert draft["target"]["text"] == "does it text you too?" and draft["target"]["url"].endswith("/k9xyz1/")
    assert [(a["thread"], a.get("followup"), a["mode"]) for a in desk.answers()] == [
        ("1aaaaa", None, "product"), ("1aaaaa", "k9xyz1", "product")]
    assert draft["scheduled_at"] == "2026-12-20T12:00Z"  # one answer a day names the product


def test_a_follow_up_without_the_product_waits_only_for_the_gap(desk, capsys):
    first = _reddit("1aaaaa", "r/webdev")
    decision = desk.decide(first)
    assert desk.save(first, decision, HELP[0]) == 0
    capsys.readouterr()
    assert desk.save(_follow_up(), decision, HELP[1], now=NOW + timedelta(hours=2), flags=["--followup"]) == 0
    assert json.loads(capsys.readouterr().out)["scheduled_at"] == "2026-12-19T18:00Z"
    assert len(desk.answers()) == 2


def _skip(desk, thread, at):
    """The line OMA writes when the owner skips the draft."""
    view = {"id": "p1", "kind": "reply", "platform": "reddit", "target": {"url": thread["url"]}}
    skips.log_skip(desk.campaign, view, "Skip: not a good fit", "operator", at.isoformat())
    return str(desk.campaign / skips.SKIPS)


def test_skipped_drafts_leave_the_daily_cap(desk, capsys):
    threads = [_reddit("1aaaaa", "r/startups"), _reddit("1bbbbb", "r/webdev"), _reddit("1ccccc", "r/marketing")]
    for thread, text in zip(threads, HELP, strict=True):
        assert desk.save(thread, desk.decide(thread), text) == 0
    fresh, noon = _reddit("1ddddd", "r/sales"), NOW + timedelta(hours=1)
    assert desk.decide(fresh, noon)["reason"] == "daily cap reached: 3 answers in 24 hours"
    for thread in threads:
        log = _skip(desk, thread, NOW + timedelta(minutes=30))
    assert drop_answers.main([str(desk.record), "--skips", log]) == 0
    assert "3 answer(s) no longer count" in capsys.readouterr().out
    out = desk.decide(fresh, noon, again=True)
    assert out["action"] == "answer" and "not_before" not in out  # nothing went out, so the slot is free too
    assert desk.save(fresh, out, HELP[0], now=noon) == 0  # a skipped draft's words were never posted
    assert [a.get("dropped") for a in desk.answers()] == ["skipped"] * 3 + [None]


def test_a_draft_made_again_after_a_skip_counts(desk):
    thread = _reddit("1aaaaa", "r/startups")
    decision = desk.decide(thread)
    assert desk.save(thread, decision, HELP[0]) == 0
    log = _skip(desk, thread, NOW + timedelta(minutes=30))
    assert drop_answers.main([str(desk.record), "--skips", log]) == 0
    assert desk.save(thread, decision, HELP[1], now=NOW + timedelta(hours=1)) == 0
    assert drop_answers.main([str(desk.record), "--skips", log]) == 0
    assert [a.get("dropped") for a in desk.answers()] == [None]


def test_a_late_draft_leaves_the_cap_and_a_posted_one_never_does(desk, capsys):
    thread = _reddit("1aaaaa", "r/startups")
    assert desk.save(thread, desk.decide(thread), HELP[0]) == 0
    other, soon = _reddit("1bbbbb", "r/webdev"), NOW + timedelta(hours=1)
    assert drop_answers.main([str(desk.record), "--skips", str(desk.campaign / "no-skips-yet.jsonl")]) == 0
    assert desk.decide(other, soon)["not_before"] == "2026-12-19T18:00Z"
    assert drop_answers.main([str(desk.record), "--thread", "1aaaaa", "--why", "late"]) == 0
    assert "not_before" not in desk.decide(other, soon, again=True)

    record = json.loads(desk.record.read_text(encoding="utf-8"))
    record["answers"][0]["url"] = "https://www.reddit.com/r/startups/comments/1aaaaa/ask/k1/"  # posted after all
    desk.record.write_text(json.dumps(record), encoding="utf-8")
    assert desk.decide(other, soon, again=True)["not_before"] == "2026-12-19T18:00Z"
    capsys.readouterr()
    assert drop_answers.main([str(desk.record), "--thread", "1aaaaa", "--why", "late"]) == 1
    assert "it is posted" in capsys.readouterr().err

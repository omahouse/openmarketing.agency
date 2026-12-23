"""decide.py turns an intent check into an action; these cover the thread-age limit and the owner's choice on older posts,
and the communities that get help without the product."""

import importlib.util
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle/skills/functions"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


decide = _load("decide", FUNCTIONS / "intent-check/scripts/decide.py")
apply_profile = _load("apply_profile", FUNCTIONS / "listening-setup/scripts/apply_profile.py")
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

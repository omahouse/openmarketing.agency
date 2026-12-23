"""The buying-intent-listening setup: the starting venue rows fit the business type, the posting hours follow
where the buyers are, and the Facebook groups are the ones where buyers ask."""

import importlib.util
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parents[2] / "oma-bundle/skills/functions/listening-setup"
spec = importlib.util.spec_from_file_location("apply_profile", SKILL / "scripts/apply_profile.py")
apply_profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(apply_profile)


def _script(name):
    loaded = importlib.util.spec_from_file_location(name, SKILL / f"scripts/{name}.py")
    module = importlib.util.module_from_spec(loaded)
    loaded.loader.exec_module(module)
    return module


discover, calibrate = _script("discover"), _script("calibrate")

PROFILES = json.loads((SKILL / "data/profiles.json").read_text(encoding="utf-8"))
VENUES = json.loads((SKILL / "data/venues.json").read_text(encoding="utf-8"))
PLAYS_SCRIPT = SKILL.parents[1] / "oma/oma-campaigns/scripts/plays.py"
SOFTWARE_ROWS = {"reddit:r/saas", "reddit:r/startups", "reddit:r/webdev", "reddit:r/devops", "reddit:r/sales"}


def at(text):
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


@pytest.mark.parametrize("kind", ["saas", "devtool", "oss", "b2b"])
def test_a_software_business_keeps_the_starting_subreddits(kind):
    venues = apply_profile.apply(PROFILES, VENUES, kind)["venues"]
    assert SOFTWARE_ROWS <= venues.keys()
    assert "rows_out_of_type" not in apply_profile.apply(PROFILES, VENUES, kind)["listen"]


@pytest.mark.parametrize("kind", ["ecommerce", "consumer_app", "creator", "local"])
def test_other_businesses_start_without_the_software_subreddits(kind):
    out = apply_profile.apply(PROFILES, VENUES, kind)
    assert not any(key.startswith("reddit:") for key in out["venues"])
    assert set(out["listen"]["rows_out_of_type"]) >= SOFTWARE_ROWS
    # The site rows every business reads stay.
    assert {"hn", "web", "x", "threads", "facebook", "stackexchange"} <= out["venues"].keys()


def test_a_discovered_community_survives_a_second_profile_apply():
    first = apply_profile.apply(PROFILES, VENUES, "ecommerce")
    first["venues"]["reddit:r/NepalFashion"] = {"promotion": "allowed", "source": "discovery 2026-12-18"}
    again = apply_profile.apply(PROFILES, first, "ecommerce")
    assert "reddit:r/NepalFashion" in again["venues"]


def test_a_local_market_reads_in_its_own_time_zone():
    shop = apply_profile.apply(PROFILES, VENUES, "ecommerce", market="NP")
    assert shop["listen"]["hours"] == {"market": ["NP"], "zones": ["Asia/Kathmandu"], "from": "08:00", "to": "22:00"}
    morning = apply_profile.hours_now(shop, now=at("2026-12-19T06:00:00"))  # 11:45 in Kathmandu
    assert morning["inside"] and morning["basis"] == "market"
    night = apply_profile.hours_now(shop, owner_zone="Europe/Berlin", now=at("2026-12-19T17:00:00"))  # 22:45
    assert not night["inside"] and night["next_start"] == "2026-12-20T02:15Z"


def test_a_country_with_many_zones_reads_while_any_of_them_is_awake():
    shop = apply_profile.apply(PROFILES, VENUES, "ecommerce", market="US")
    zones = shop["listen"]["hours"]["zones"]
    assert {"America/New_York", "America/Los_Angeles", "Pacific/Honolulu"} <= set(zones)
    assert not apply_profile.hours_now(shop, now=at("2026-12-19T12:00:00"))["inside"]  # 07:00 in New York
    assert apply_profile.hours_now(shop, now=at("2026-12-19T13:00:00"))["inside"]  # 08:00 in New York
    late = apply_profile.hours_now(shop, now=at("2026-12-20T07:00:00"))  # 02:00 in New York, 21:00 in Honolulu
    assert late["inside"] and late["awake"] == ["America/Adak", "Pacific/Honolulu"]


def test_a_global_brand_reads_in_the_owner_time_zone_or_utc():
    saas = apply_profile.apply(PROFILES, VENUES, "saas")
    assert saas["listen"]["hours"]["market"] == "global"
    owner = apply_profile.hours_now(saas, owner_zone="Asia/Tokyo", now=at("2026-12-19T00:00:00"))  # 09:00 in Tokyo
    assert owner["inside"] and owner["basis"] == "owner"
    utc = apply_profile.hours_now(saas, now=at("2026-12-19T00:00:00"))
    assert not utc["inside"] and utc["basis"] == "utc" and utc["next_start"] == "2026-12-19T08:00Z"


def test_the_owner_hours_and_the_market_survive_a_profile_apply():
    shop = apply_profile.apply(PROFILES, VENUES, "ecommerce", market="NP")
    shop = apply_profile.set_market(shop, hours="10:00-20:00", date="2026-12-19", said="only 10 to 8")
    again = apply_profile.apply(PROFILES, shop, "ecommerce")
    assert again["listen"]["hours"] == {"market": ["NP"], "zones": ["Asia/Kathmandu"], "from": "10:00", "to": "20:00"}
    assert again["listen"]["owner"]["hours"] == "10:00-20:00"
    worldwide = apply_profile.set_market(again, market="global")
    assert worldwide["listen"]["hours"] == {"market": "global", "zones": [], "from": "10:00", "to": "20:00"}


@pytest.mark.parametrize("market, hours", [("XX", None), ("NP", "25:00-3"), ("NP", "09:00-09:00")])
def test_wrong_markets_and_hours_are_refused(market, hours):
    with pytest.raises(ValueError):
        apply_profile.set_market(apply_profile.apply(PROFILES, VENUES, "ecommerce"), market=market, hours=hours)


def test_the_listening_roles_have_the_hours_check():
    """The scout's listening jobs run apply_profile.py --hours-now first, so the scout carries listening-setup."""
    import hermes_yaml as yaml

    play = yaml.safe_load((SKILL.parents[1] / "oma/oma-campaigns/plays/buying-intent-listening/play.yaml")
                          .read_text(encoding="utf-8"))
    skills = {role["role"]: role.get("skills") or [] for role in play["roster"]}
    for job in play["jobs"]:
        if any("--hours-now" in check for check in job["checks"]):
            assert "listening-setup" in skills[job["owner"]], job["id"]


def _shop_with_groups():
    """A made-up Jakarta bag shop: a buy-and-sell group, a mothers' group, an outfit group with buyers, a wedding page."""
    venues = apply_profile.apply(PROFILES, VENUES, "ecommerce", market="ID")
    candidates = {"seeds": {}, "candidates": [
        {"key": "facebook:101", "site": "facebook", "name": "Jual Beli Jakarta", "kind": "group",
         "posts_read": 6, "seller_posts": 6},
        {"key": "facebook:102", "site": "facebook", "name": "Ibu-Ibu Jakarta", "kind": "group",
         "posts_read": 6, "seller_posts": 1},
        {"key": "facebook:103", "site": "facebook", "name": "Kondangan Outfit Ideas", "kind": "group",
         "posts_read": 6, "seller_posts": 2, "buyer_threads_30d": 2, "found_by": ["buyer post in keyword search"]},
        {"key": "facebook:104", "site": "facebook", "name": "Jakarta Weddings", "kind": "page",
         "posts_read": 6, "seller_posts": 0, "buyer_threads_30d": 1}]}
    return discover.discover(venues, candidates, "2026-12-19")


def test_sellers_groups_are_not_researched_and_groups_with_buyers_come_first():
    shop = _shop_with_groups()
    dropped = {d["key"]: d["why"] for d in shop["listen"]["discovery"]["dropped"]}
    assert "sellers' group: 6 of 6 posts" in dropped["facebook:101"]
    assert shop["listen"]["group_candidates"] == ["facebook:103", "facebook:104", "facebook:102"]
    assert shop["venues"]["facebook:104"]["kind"] == "page"
    assert "kind" not in shop["venues"]["facebook:103"]


def test_too_few_posts_read_do_not_make_a_sellers_group():
    shop = discover.discover(apply_profile.apply(PROFILES, VENUES, "ecommerce"), {"candidates": [
        {"key": "facebook:201", "site": "facebook", "name": "New group", "posts_read": 3, "seller_posts": 3}]},
        "2026-12-19")
    assert shop["listen"]["group_candidates"] == ["facebook:201"]


def test_groups_without_buyers_are_replaced_at_once_and_only_once():
    shop = _shop_with_groups()
    stats = {"days": 7, "sites": {"reddit": {"days": 30, "buyer_threads": 8}},
             "facebook_groups": {"facebook:102": {"buyer_threads": 0}, "facebook:103": {"buyer_threads": 2},
                                 "facebook:104": {"buyer_threads": 0}},
             "facebook_search": {"found": 40, "buyer_threads": 2, "calls": 6}}
    researched = calibrate.calibrate(shop, stats, PROFILES, "research", "2026-12-19")
    groups = researched["listen"]["facebook_groups"]
    assert groups["keep"] == ["facebook:103"] and groups["find_more"] == 7
    assert any(c["what"] == "find 7 new groups now" for c in researched["listen"]["calibration"]["changes"])

    stats["facebook_groups"].update({"facebook:105": {"buyer_threads": 3}, "facebook:106": {"buyer_threads": 0}})
    regrouped = calibrate.calibrate(researched, stats, PROFILES, "groups", "2026-12-19")
    groups = regrouped["listen"]["facebook_groups"]
    assert groups["keep"] == ["facebook:105", "facebook:103"] and groups["find_more"] == 0
    whats = [c["what"] for c in regrouped["listen"]["calibration"]["changes"]]
    assert whats == ["new groups: facebook:105", "2 of 8 groups kept; the group reads wait for the recalibration"]
    for key in ("sites", "facebook_search", "focus"):
        assert regrouped["listen"][key] == researched["listen"][key], key
    assert regrouped["caps"] == researched["caps"]
    assert calibrate.due(regrouped, {"answers": []}, "2027-01-02")[0]   # the research date still starts the clock


@pytest.mark.parametrize("name", [None, "", "1369703609706857", "Facebook group 1369703609706857"])
def test_a_facebook_candidate_needs_the_name_people_know_it_by(name):
    """The Approvals card tells the owner where to answer by this name; an id helps no one."""
    candidates = {"candidates": [{"key": "facebook:1369703609706857", "site": "facebook", "name": name,
                                  "posts_read": 6, "seller_posts": 0}]}
    with pytest.raises(ValueError, match="facebook:1369703609706857"):
        discover.discover(apply_profile.apply(PROFILES, VENUES, "ecommerce"), candidates, "2026-12-19")


def test_the_setup_builds_the_query_list_in_the_market_words():
    import hermes_yaml as yaml

    play = yaml.safe_load((SKILL.parents[1] / "oma/oma-campaigns/plays/buying-intent-listening/play.yaml")
                          .read_text(encoding="utf-8"))
    setup = next(task["task"] for task in play["kickoff"] if task.get("title") == "Set up listening from the site")
    assert "build the query list, in the words and languages the market writes" in setup
    venues = next(task["task"] for task in play["kickoff"] if task.get("title") == "Find the communities")
    assert "the market's real asks (never sellers' listings or ads)" in venues


def _plays():
    loaded = importlib.util.spec_from_file_location("oma_plays_hours", PLAYS_SCRIPT)
    module = importlib.util.module_from_spec(loaded)
    loaded.loader.exec_module(module)
    return module


def test_the_group_reads_always_fall_in_the_posting_hours():
    """The rules let the scout read groups only from 08:00 to 22:00, so both reads of the day are at those hours."""
    import hermes_yaml as yaml

    plays = _plays()
    play = yaml.safe_load((PLAYS_SCRIPT.parents[1] / "plays/buying-intent-listening/play.yaml").read_text(encoding="utf-8"))
    job = next(job for job in play["jobs"] if job["id"] == "group-listening")
    first_hours = set()
    for campaign in range(200):
        schedule = plays.schedule_for(job["cadence"], f"shop|{campaign}|group-listening", True, job["hours"])
        first, second = map(int, schedule.split()[1].split(","))
        assert 8 <= first < second < 22 and second - first == 7, schedule
        first_hours.add(first)
    assert len(first_hours) == 7  # still spread over the campaigns
    # A job without `hours` keeps the schedule it had.
    assert plays.schedule_for("2/day", "shop|1|campaign-review", True) == "24 9,21 * * *"
    assert plays.schedule_for("weekly", "shop|1|learn", False) == "2 15 * * 5"


@pytest.mark.parametrize("cadence, hours, problem", [
    ("2/day", [8, 22], None), ("daily", [9, 10], None), ("weekly on monday", None, None), ("weekly on friday", None, None),
    ("weekly on someday", None, "invalid cadence"), ("daily on monday", None, "invalid cadence"),
    ("2/day", [22, 8], "two whole hours"), ("2/day", "8-22", "two whole hours"), ("2/day", [8, 25], "two whole hours"),
    ("hourly", [8, 22], "only applies to the cadences daily and N/day"), ("custom", [8, 22], "only applies"),
    ("6/day", [8, 12], "does not fit in 4 hours")])
def test_a_job_may_name_its_weekday_and_its_hours(cadence, hours, problem):
    import re

    plays = _plays()
    report = plays.Report()
    pattern = re.compile(plays.load_vocab(None, report)["cadence_pattern"])
    job = {"id": "campaign-review", "owner": "orchestrator", "cadence": cadence, "checks": ["New replies"], "max_items": 5,
           "schedule_note": "By hand", **({"hours": hours} if hours is not None else {})}
    plays._check_jobs({"jobs": [job]}, "play", report, {"orchestrator"}, pattern)
    assert (len(report.errors), problem is None) in {(0, True), (1, False)}, report.errors
    assert problem is None or problem in report.errors[0]


def test_a_named_weekday_is_the_day_of_the_schedule():
    plays = _plays()
    days = [plays.schedule_for(f"weekly on {day}", "shop|1|review", True).split()[-1] for day in plays.WEEKDAYS]
    assert days == ["0", "1", "2", "3", "4", "5", "6"]
    assert plays.per_day("weekly on monday") == plays.per_day("weekly")

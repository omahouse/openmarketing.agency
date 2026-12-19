"""The buying-intent-listening setup: the starting venue rows fit the business type, and the posting hours follow
where the buyers are."""

import importlib.util
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parents[2] / "oma-bundle/skills/functions/listening-setup"
spec = importlib.util.spec_from_file_location("apply_profile", SKILL / "scripts/apply_profile.py")
apply_profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(apply_profile)

PROFILES = json.loads((SKILL / "data/profiles.json").read_text(encoding="utf-8"))
VENUES = json.loads((SKILL / "data/venues.json").read_text(encoding="utf-8"))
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

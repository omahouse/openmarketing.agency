"""Old IANA names (``Asia/Katmandu``) load under their current names: ``cron/zone_names.py``.

Newer tzdata builds leave the old links out, so each case also runs as if the system had dropped
the old name, the current name, or both.
"""

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import pytest

from cron import zone_names


def system_without(*missing):
    def load(name):
        if name in missing:
            raise ZoneInfoNotFoundError(f"No time zone found with key {name}")
        return ZoneInfo(name)
    return load


@pytest.mark.parametrize("current", sorted(set(zone_names.RENAMED.values())))
def test_every_current_name_loads(current):
    assert zone_names.load_zone(current).key == current


def test_old_name_loads_when_the_system_left_it_out(monkeypatch):
    monkeypatch.setattr(zone_names, "ZoneInfo", system_without("Asia/Katmandu", "Asia/Calcutta"))
    assert zone_names.load_zone("Asia/Katmandu").key == "Asia/Kathmandu"
    assert zone_names.load_zone("Asia/Calcutta").key == "Asia/Kolkata"


def test_old_name_stays_on_a_system_without_the_current_one(monkeypatch):
    monkeypatch.setattr(zone_names, "ZoneInfo", system_without("Europe/Kyiv"))
    assert zone_names.load_zone("Europe/Kiev").key == "Europe/Kiev"


def test_tzdata_link_covers_an_old_name_the_table_lacks(monkeypatch):
    monkeypatch.setattr(zone_names, "ZoneInfo", system_without("Asia/Old_Town"))
    monkeypatch.setattr(zone_names, "tzdata_links", lambda: {"Asia/Old_Town": "Asia/Kathmandu"})
    assert zone_names.load_zone("Asia/Old_Town").key == "Asia/Kathmandu"


def test_tzdata_link_never_replaces_a_zone_that_loads(monkeypatch):
    # tzdata.zi links merged zones too; an owner in Oslo keeps Oslo.
    monkeypatch.setattr(zone_names, "tzdata_links", lambda: {"Europe/Oslo": "Europe/Berlin"})
    assert zone_names.load_zone("Europe/Oslo").key == "Europe/Oslo"


def test_tzdata_links_reads_the_link_lines(monkeypatch, tmp_path):
    (tmp_path / "tzdata.zi").write_text(
        "# version 2026f\nZ Asia/Kathmandu 5:41:16 - LMT 1920\nL Asia/Kathmandu Asia/Katmandu\n", encoding="utf-8")
    monkeypatch.setattr(zone_names.zoneinfo, "TZPATH", (str(tmp_path / "missing"), str(tmp_path)))
    zone_names.tzdata_links.cache_clear()
    try:
        assert zone_names.tzdata_links()["Asia/Katmandu"] == "Asia/Kathmandu"
    finally:
        zone_names.tzdata_links.cache_clear()


def test_unknown_or_malformed_name_still_fails():
    with pytest.raises(ZoneInfoNotFoundError):
        zone_names.load_zone("Mars/Olympus_Mons")
    with pytest.raises(ValueError):
        zone_names.load_zone("/etc/passwd")

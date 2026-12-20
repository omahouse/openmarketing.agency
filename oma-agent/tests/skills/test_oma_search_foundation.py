"""The search foundation validator accepts the documented example and names what a card must fix."""

import json
from pathlib import Path
import subprocess
import sys

import pytest
from ruamel.yaml import YAML

SKILL = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-brand"
SCRIPT = SKILL / "scripts/validate_search.py"


def _example() -> dict:
    text = (SKILL / "references/search-foundation.md").read_text(encoding="utf-8")
    return YAML(typ="safe").load(text.split("```yaml\n", 1)[1].split("```", 1)[0])


# What the search property check saved for the documented example's hosts.
CHECK = {
    "composio": "checked",
    "hosts": [
        {"host": "www.example.shop", "search_console": "verified", "search_console_properties": ["sc-domain:example.shop"],
         "bing": "not_connected"},
        {"host": "example.wordpress.com", "search_console": "not_covered", "bing": "not_connected"},
    ],
    "queries": [{"engine": "search_console", "property": "sc-domain:example.shop", "rows": 120}],
}


def _validate(brand: Path, record: dict | None, narrative: bool = True,
              check: dict | None = CHECK) -> subprocess.CompletedProcess:
    (brand / "research/search").mkdir(parents=True, exist_ok=True)
    if check is not None:
        (brand / "research/search/properties.json").write_text(json.dumps(check), encoding="utf-8")
    if record is not None:
        yaml = YAML(typ="safe")
        with (brand / "research/search/foundation.yaml").open("w", encoding="utf-8") as stream:
            yaml.dump(record, stream)
    if narrative:
        (brand / "research/search.md").write_text("# Search foundation\n", encoding="utf-8")
    return subprocess.run([sys.executable, str(SCRIPT), str(brand)], capture_output=True, text=True, check=False)


def test_documented_example_passes_and_warns_about_the_uncovered_platform_host(tmp_path):
    done = _validate(tmp_path, _example())
    assert done.returncode == 0, done.stdout
    assert "example.wordpress.com has no Search Console property" in done.stdout
    assert "on a platform domain" in done.stdout


@pytest.mark.parametrize("change, error", [
    (lambda r: r["keywords"]["groups"].pop(), "keywords.groups: must be a list of at least 3"),
    (lambda r: r["eligibility"].pop("local"), "eligibility.local: give `eligible`"),
    (lambda r: r["properties"][0].update(search_console="yes"), "properties[0].search_console"),
    (lambda r: r["pages"]["groups"][0].update(host="other.example"), "give `host` as one of the listed properties"),
    (lambda r: r["search_competitors"][0].update(groups=["Unknown group"]), "are not keyword groups"),
    (lambda r: r.update(maturity="huge"), "maturity: 'huge' must be one of"),
    (lambda r: r["baseline"]["unmeasured"].append({"what": "field data"}), "give `what` and `reason`"),
    (lambda r: r.update(as_of="last week"), "as_of: give the research date"),
])
def test_invalid_foundation_names_the_field_to_fix(tmp_path, change, error):
    record = _example()
    change(record)
    done = _validate(tmp_path, record)
    assert done.returncode == 1
    assert error in done.stdout


def test_missing_files_fail(tmp_path):
    done = _validate(tmp_path, None, narrative=False)
    assert done.returncode == 1
    assert "research/search.md: missing" in done.stdout and "foundation.yaml: missing" in done.stdout


def test_a_host_must_record_what_the_search_property_check_found(tmp_path):
    record = _example()
    record["properties"][0]["search_console"] = "not_connected"
    done = _validate(tmp_path, record)
    assert done.returncode == 1
    assert ("properties[0].search_console: the search property check found `verified` for www.example.shop "
            "(a verified property covers it: sc-domain:example.shop); record `verified`") in done.stdout


def test_could_not_check_is_recorded_as_unknown_never_not_connected(tmp_path):
    unchecked = {"composio": "not_configured", "queries": [],
                 "hosts": [{"host": host, "search_console": "unknown", "bing": "unknown"}
                           for host in ("www.example.shop", "example.wordpress.com")]}
    record = _example()
    record["keywords"]["source"] = "public_serp"
    done = _validate(tmp_path, record, check=unchecked)
    assert done.returncode == 1
    assert "found `unknown` for www.example.shop (OMA could not check); record `unknown`" in done.stdout
    for prop in record["properties"]:
        prop.update(search_console="unknown", bing="unknown")
    assert _validate(tmp_path, record, check=unchecked).returncode == 0


def test_the_check_must_have_run_for_every_host(tmp_path):
    done = _validate(tmp_path, _example(), check=None)
    assert done.returncode == 1
    assert "research/search/properties.json: missing; run the search property check" in done.stdout
    partial = {**CHECK, "hosts": CHECK["hosts"][:1]}
    done = _validate(tmp_path, _example(), check=partial)
    assert "example.wordpress.com is not in the search property check" in done.stdout


def test_saved_query_rows_are_the_keyword_source(tmp_path):
    record = _example()
    record["keywords"]["source"] = "public_serp"
    done = _validate(tmp_path, record)
    assert done.returncode == 1
    assert "keywords.source: the search property check saved 120 query rows" in done.stdout
    record["keywords"]["source"] = "bing"
    done = _validate(tmp_path, record)
    assert "keywords.source: the search property check saved no Bing query rows" in done.stdout

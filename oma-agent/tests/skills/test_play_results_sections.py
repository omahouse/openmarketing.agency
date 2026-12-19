"""A play's `results.work` sections: `plays.py validate` and the Results tab apply the same rules, so a section that
passes validation shows on the tab and one that fails never does."""

import copy
import importlib.util
from pathlib import Path

import pytest

from hermes_cli.oma_campaigns import monitoring, work_done

SCRIPT = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/scripts/plays.py"
_spec = importlib.util.spec_from_file_location("oma_plays_script", SCRIPT)
plays = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(plays)

SECTION = {"id": "actions", "title": "Changes OMA made",
           "stages": [{"id": "planned", "label": "Planned"}, {"id": "written", "label": "Written", "owner": True},
                      {"id": "live", "label": "Live"}],
           "aside": [{"id": "dropped", "label": "Dropped"}],
           "facts": [{"id": "checks_run", "label": "Weekly checks", "unit": "count"},
                     {"id": "cost", "label": "Cost", "unit": "currency"}]}


def _errors(results) -> list[str]:
    report = plays.Report()
    plays._check_results({"results": results}, "play.yaml", report)
    return report.errors


def _broken(change):
    section = copy.deepcopy(SECTION)
    change(section)
    return section


def test_a_declared_section_passes_and_is_read_whole():
    assert _errors({"work": [SECTION]}) == []
    parsed = work_done.parse_section(SECTION)
    assert [step.id for step in parsed.stages] == ["planned", "written", "live"]
    assert [step.owner for step in parsed.stages] == [False, True, False]
    assert [step.id for step in parsed.aside] == ["dropped"]
    assert [(fact.id, fact.unit) for fact in parsed.facts] == [("checks_run", "count"), ("cost", "currency")]
    assert _errors({"work": [{key: SECTION[key] for key in ("id", "title", "stages")}]}) == []


def test_units_are_the_monitoring_plans():
    assert plays.RESULT_UNITS == monitoring.UNITS


@pytest.mark.parametrize(("change", "problem"), [
    (lambda s: s.update(id="Actions"), "id must be a lowercase"),
    (lambda s: s.update(id="problems"), "OMA fills itself"),
    (lambda s: s.update(title=""), "title must be"),
    (lambda s: s.update(title="x" * 61), "title must be"),
    (lambda s: s.update(stages=s["stages"][:1]), "2 to 8 stages"),
    (lambda s: s.update(stages=[{"id": f"s{n}", "label": "S"} for n in range(9)]), "2 to 8 stages"),
    (lambda s: s["stages"][0].update(label="x" * 41), "label must be"),
    (lambda s: s["stages"][0].update(id="Planned stage"), "lowercase slug"),
    (lambda s: s["stages"][0].update(owner="yes"), "owner must be true or false"),
    (lambda s: s["aside"][0].update(id="planned"), "duplicate id 'planned'"),
    (lambda s: s["aside"][0].update(owner=True), "unknown field 'owner'"),
    (lambda s: s["facts"][1].update(unit="dollars"), "unit must be one of"),
    (lambda s: s["facts"][1].update(id="checks_run"), "duplicate id 'checks_run'"),
    (lambda s: s.update(facts=[{"id": f"f{n}", "label": "F", "unit": "count"} for n in range(7)]), "at most 6"),
])
def test_a_section_that_breaks_a_rule_is_refused_and_never_shown(change, problem):
    section = _broken(change)
    errors = _errors({"work": [section]})
    assert any(problem in error for error in errors), errors
    assert work_done.parse_section(section) is None


def test_the_results_key_holds_only_a_list_of_unique_sections():
    assert "results.work must be a non-empty list" in _errors({"work": []})[0]
    assert any("unknown field 'charts'" in error for error in _errors({"work": [SECTION], "charts": []}))
    assert any("duplicate section 'actions'" in error for error in _errors({"work": [SECTION, SECTION]}))

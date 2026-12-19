"""Play fields that OMA's own campaign machinery trusts: `kpis.from_play` and the reserved role names."""

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/scripts/plays.py"
GOOD = {"metric": "answers_recommending", "label": "Answers that recommend us", "unit": "count", "window": "weekly"}


@pytest.fixture(scope="module")
def plays():
    spec = importlib.util.spec_from_file_location("oma_plays_script", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(("numbers", "problem"), [
    ([GOOD], None),
    ([GOOD, {**GOOD, "metric": "answers_asked", "label": "Answers asked"}], None),
    ([GOOD, {**GOOD, "label": "Again"}], "listed twice"),
    ([{**GOOD, "metric": "Answers Recommending"}], "snake_case"),
    ([{**GOOD, "unit": "answers"}], "unit must be"),
    ([{**GOOD, "window": "hourly"}], "window must be"),
    ([{**GOOD, "label": "x" * 41}], "40 characters"),
    ([{**GOOD, "source": "getanyapi"}], "source"),
    ([], "1 to 10"),
    ("answers_recommending", "1 to 10"),
])
def test_play_numbers_name_one_metric_with_a_unit_and_a_window(plays, numbers, problem):
    report = plays.Report()
    plays._check_from_play(numbers, "plays/answers/play.yaml", report)
    assert (report.errors == []) is (problem is None), report.errors
    assert problem is None or any(problem in error for error in report.errors), report.errors


@pytest.mark.parametrize(("role", "reserved"), [("checker", False), ("analyst", True)])
def test_a_play_role_cannot_take_the_name_of_omas_own_analyst(plays, role, reserved):
    report = plays.Report()
    data = {"roster": [{"role": role, "does": "Runs the weekly check.", "per_run": "One check."}]}
    vocab = plays.load_vocab(None, plays.Report())
    plays._check_roster(data, {"source": "custom"}, vocab, "plays/answers/play.yaml", report, None, set(), set())
    assert any("OMA's own analytics collector" in error for error in report.errors) is reserved, report.errors


def test_the_technical_seo_play_declares_the_numbers_its_checker_saves(plays):
    bundle = SCRIPT.parents[3]
    spec = importlib.util.spec_from_file_location("site_health", bundle / "functions/site-health/scripts/site_health.py")
    checker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(checker)
    play = plays.load_yaml(SCRIPT.parents[1] / "plays/technical-seo-sweep/play.yaml", plays.Report(), "play.yaml")
    declared = {number["metric"]: number["unit"] for number in play["kpis"]["from_play"]}
    rows = checker.numbers({"issues": []}, "technical-seo", "2026-12-19")
    assert declared == {row["metric"]: row["unit"] for row in rows}
    # A KPI that is one of these numbers names it, so the planner measures it and does not list it as a gap.
    import re
    named = {re.search(r"\((\w+)\)$", line).group(1) for line in play["kpis"]["leading"] + play["kpis"]["lagging"]
             if re.search(r"\((\w+)\)$", line)}
    assert {"p0_open", "issues_live", "issues_confirmed"} <= named

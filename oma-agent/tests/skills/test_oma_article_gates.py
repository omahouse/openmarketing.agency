"""The blog engine's refresh gate on a title fix: it judges what the fix changes, not the page it was given."""

import importlib.util
from pathlib import Path

import pytest

GATE = Path(__file__).parents[2] / "oma-bundle/skills/functions/article-refresh/scripts/gates_refresh.py"

# A page from before the play: no claims, items or disclosure.
PAGE = {
    "title": "Green tea", "meta_description": "All about green tea.", "h1": "Green tea caffeine", "slug": "green-tea",
    "answer": "A cup of green tea has about 30 mg of caffeine.", "faq": [], "byline": {"name": "Ines Duarte"},
    "body_md": "## How much caffeine is in green tea?\n\nA cup has about 30 mg. Coffee has about 95 mg.\n",
}
BETTER = {"title": "Green tea caffeine: how much is in a cup",
          "meta_description": "See how much caffeine a cup of green tea has, what changes it, and how it compares with coffee."}


@pytest.fixture(scope="module")
def gate():
    spec = importlib.util.spec_from_file_location("gates_refresh", GATE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _check(gate, **changes):
    task_input = {
        "brand": {"name": "Hilltop Tea"}, "site": {"date": "2026-12-14", "blog": "https://hilltoptea.example/blog", "pages": []},
        "author": {"name": "Ines Duarte"}, "brief": {"query": "green tea caffeine", "page_type": "how-to", "material_ids": []},
        "material": [], "limits": {}, "page": {"url": "/blog/green-tea", "article": PAGE},
        "task": {"action": "title", "reasons": ["Seen 4,000 times, clicked 12 times."], "material_ids": []},
    }
    return gate.check(task_input, {
        "function": "article-refresh", "contract": 3, "status": "ok", "article": {**PAGE, **changes}, "updated": None,
        "changelog": None, "edits": [{"where": "title", "old": PAGE["title"], "new": changes.get("title", "")}]})


def test_a_title_fix_on_a_page_older_than_the_play_passes(gate):
    fails, warns = _check(gate, **BETTER)
    assert fails == []
    assert any("the published page has it too" in line for line in warns)


def test_a_title_fix_is_still_checked_for_what_it_writes(gate):
    fails, _ = _check(gate, **{**BETTER, "title": "Our spring sale starts today"})
    assert any("leaves the page's query" in line for line in fails)
    fails, _ = _check(gate, **{**BETTER, "title": "Green tea caffeine: " + "how much of it is in every single cup you drink " * 3})
    assert any("title" in line for line in fails)


def test_a_change_to_the_page_itself_meets_every_article_gate(gate):
    fails, _ = _check(gate, **BETTER, body_md=PAGE["body_md"] + "\nMatcha has about 70 mg.\n")
    assert any("article:" in line for line in fails)

"""One broken campaign record is left out; it never stops the workspace, or its service, from reading the others."""

import pytest

from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.server import parse_record, pending_campaign_pauses, records

GOOD = "id: demo\nname: Demo\ndescription: Test team.\n"


@pytest.fixture
def root(tmp_path):
    root = tmp_path / "oma"
    for collection in ("agents", "brands", "campaigns", "playbooks"):
        (root / collection).mkdir(parents=True)
    return root


def add(root, campaign, text):
    (root / "campaigns" / campaign).mkdir()
    (root / "campaigns" / campaign / "config.yaml").write_text(text, encoding="utf-8")


@pytest.mark.parametrize("line", ["description: 2026-02-30", "description: [unclosed"], ids=["impossible date", "bad YAML"])
def test_one_broken_campaign_leaves_the_others_readable(root, line):
    add(root, "demo", GOOD)
    add(root, "broken", f"id: broken\nname: Broken\n{line}\n")
    result = records(root)
    assert [campaign["id"] for campaign in result["campaigns"]] == ["demo"]
    assert pending_campaign_pauses(root) == []


def test_an_impossible_date_is_reported_as_invalid_yaml():
    with pytest.raises(WorkspaceError) as refused:
        parse_record("id: demo\nstarts: 2026-02-30\n", "demo")
    assert (refused.value.status, str(refused.value)) == (422, "This workspace record contains invalid YAML.")

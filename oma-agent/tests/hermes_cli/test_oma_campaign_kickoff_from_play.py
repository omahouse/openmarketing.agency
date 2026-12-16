"""A campaign staged before kickoff existed still gets its play's first tasks at create."""

from hermes_yaml import safe_dump

from hermes_cli.oma_campaigns import install, kickoff


def _play(home, kickoff_items):
    path = home / "oma" / "plays" / "founder-posts" / "play.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump({"id": "founder-posts", "kickoff": kickoff_items}))


def test_create_copies_the_play_kickoff_into_a_definition_without_one(tmp_path, monkeypatch):
    home = tmp_path / "hermes"
    _play(home, [{"owner": "orchestrator", "task": "Collect the voice samples."}, {"owner": "writer"}])
    staged = tmp_path / "staged.yaml"
    staged.write_text(safe_dump({"id": "founder-posts", "name": "Founder Posts"}))
    seen = {}
    monkeypatch.setattr(install, "validate_record", lambda *_: None)
    monkeypatch.setattr(install, "_unconnectable_tools", lambda _config: [])
    monkeypatch.setattr(install, "_install", lambda _home, _id, definition: seen.setdefault("config", definition))

    install.create(home, staged)
    # Only complete items are copied.
    assert seen["config"]["kickoff"] == [{"owner": "orchestrator", "task": "Collect the voice samples."}]

    # A definition that has its own kickoff, even an empty one, keeps it.
    seen.clear()
    staged.write_text(safe_dump({"id": "founder-posts", "name": "Founder Posts", "kickoff": []}))
    install.create(home, staged)
    assert seen["config"]["kickoff"] == []

    # No play with that id: nothing is added.
    assert kickoff.play_kickoff(home, "other") == []

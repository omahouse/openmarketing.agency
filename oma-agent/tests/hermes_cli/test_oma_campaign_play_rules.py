"""Every role of a campaign made from a play is pointed at the play's live rules, which win over older copies."""

from hermes_yaml import safe_dump

from hermes_cli.oma_campaigns import install, kickoff
from hermes_cli.oma_campaigns.schema import validate_record


def _play(home, play_id="buying-intent-listening", bundled=True):
    base = home / "oma-bundle" / "skills" / "oma" / "oma-campaigns" / "plays" if bundled else home / "oma" / "plays"
    path = base / play_id / "play.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump({"id": play_id}))
    (path.parent / "rules.md").write_text("# rules\n")
    return path.parent


def _config(home, campaign_id, **fields):
    path = home / "oma" / "campaigns" / campaign_id / "config.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump({"id": campaign_id, **fields}))
    return path


def test_campaign_play_reads_the_field_then_the_campaign_id(tmp_path):
    home = tmp_path / "hermes"
    _play(home)
    assert kickoff.campaign_play(home, {"id": "x", "play": "buying-intent-listening"}) == "buying-intent-listening"
    # A second campaign from the same play, before the field existed.
    assert kickoff.campaign_play(home, {"id": "buying-intent-listening-3"}) == "buying-intent-listening"
    assert kickoff.campaign_play(home, {"id": "buying-intent-listening"}) == "buying-intent-listening"
    # A named play that is not installed, or no play at all.
    assert kickoff.campaign_play(home, {"id": "buying-intent-listening", "play": "gone"}) is None
    assert kickoff.campaign_play(home, {"id": "my-own-campaign"}) is None
    assert kickoff.play_dir(home, "../etc") is None


def test_the_owners_own_play_wins_over_the_bundled_one(tmp_path):
    home = tmp_path / "hermes"
    _play(home)
    own = _play(home, bundled=False)
    assert kickoff.play_dir(home, "buying-intent-listening") == own


def test_every_role_soul_points_at_the_live_play_rules(tmp_path):
    home = tmp_path / "hermes"
    folder = _play(home)
    config = _config(home, "buying-intent-listening-3")
    soul = install.campaign_soul("I write the answers.", "buying-intent-listening-3__writer",
                                 "buying-intent-listening-3__orchestrator",
                                 ("buying-intent-listening-3__orchestrator", "buying-intent-listening-3__writer"),
                                 "campaign-buying-intent-listening-3", config, tmp_path / "saves", tmp_path / "tmp")
    assert f"runs the `buying-intent-listening` play. Its current rules are in `{folder / 'rules.md'}`" in soul
    assert "follow the play's rules and the function's skill" in soul


def test_a_campaign_without_a_play_gets_no_play_line(tmp_path):
    home = tmp_path / "hermes"
    _play(home)
    config = _config(home, "spring-sale")
    soul = install.campaign_soul("I write.", "spring-sale__writer", "spring-sale__orchestrator",
                                 ("spring-sale__orchestrator", "spring-sale__writer"), "campaign-spring-sale", config,
                                 tmp_path / "saves", tmp_path / "tmp")
    assert "- Play:" not in soul


def test_the_play_field_is_a_valid_campaign_field(tmp_path):
    schema_ok = {"id": "buying-intent-listening-3", "name": "B", "play": "buying-intent-listening"}
    try:
        validate_record("campaign", schema_ok, tmp_path / "c.yaml")
    except ValueError as exc:  # other required fields may be missing; the play field itself must not be the problem
        message = str(exc).split(": ", 1)[1]
        assert "play" not in message and "additional" not in message.lower()

"""Give a test home the OMA default-profile skills the way setup does, without seeding agent records."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def install_oma_starters(home: Path) -> Path:
    """Publish this checkout's bundle into *home*, install the default starters, and return their folder."""
    from agent.runtime_scope import bind_profile_scope
    from hermes_cli.oma_campaigns.bundle import seed_bundle
    from hermes_cli.oma_campaigns.role_skills import apply_role_skills, plan_default_skills

    home.mkdir(parents=True, exist_ok=True)
    seed_bundle(ROOT / "oma-bundle", home)
    with bind_profile_scope(home, hydrate_secrets=False), apply_role_skills(plan_default_skills(home, home)):
        pass
    return home / "skills" / "oma"

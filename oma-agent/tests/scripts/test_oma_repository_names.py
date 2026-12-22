"""Install commands and links name a GitHub account OMA owns.

Anyone can register an account name nobody holds, then serve their own code to people who follow the old name.
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
UNREGISTERED = re.compile(r"(?:github|githubusercontent)\.com/(?:openmarketing-agency|omahouse)/")


def test_installer_clones_from_an_account_oma_owns():
    installer = (ROOT / "scripts/install.sh").read_text(encoding="utf-8")
    default = re.search(r'^REPO_URL="\$\{HERMES_REPO_URL:-(\S+)\}"$', installer, re.M)
    assert default and default[1].startswith("https://github.com/useoma/")


def test_docs_never_send_readers_to_an_unregistered_account():
    pages = [*(ROOT / "apps/docs/content").rglob("*.md*"), ROOT / "apps/docs/scripts/generate-skill-docs.py"]
    assert len(pages) > 100
    assert [str(page.relative_to(ROOT)) for page in pages if UNREGISTERED.search(page.read_text(encoding="utf-8"))] == []

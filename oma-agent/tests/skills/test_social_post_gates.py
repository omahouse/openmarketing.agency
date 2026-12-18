"""The social post gates (x-post, x-thread, linkedin-post, linkedin-carousel, comment-reply share one gates.py)."""

import hashlib
import importlib.util
from pathlib import Path

import pytest

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions"
COPIES = [FUNCTIONS / f / "scripts" / "gates.py" for f in ("x-post", "x-thread", "linkedin-post", "linkedin-carousel", "comment-reply")]


def _load():
    spec = importlib.util.spec_from_file_location("social_gates", COPIES[0])
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


gates = _load()


def _run(text, fn="linkedin-post", link_allowed=False, used_lines=None):
    inp = {
        "brand": {"name": "Acme"},
        "account": {"platform": "x" if fn.startswith("x-") else "linkedin"},
        "brief": {"link_allowed": link_allowed, "material_ids": ["m1"]},
        "material": [{"id": "m1", "kind": "product", "text": "Acme runs in Docker.", "permission": True}],
        "limits": {"used_lines": used_lines or []},
    }
    draft = {"text": text, "uses": ["m1"], "claims": [{"n": 1, "text": "Acme runs in Docker", "ids": ["m1"]}]}
    out = {"function": fn, "status": "ok", "contract": 2, "pick": "A",
           "drafts": [{**draft, "label": "A"}, {**draft, "label": "B"}]}
    fails, _ = gates.check(inp, out)
    return fails


def _link_fails(fails):
    return [f for f in fails if "does not allow links" in f]


def test_copies_stay_identical():
    digests = {hashlib.sha256(p.read_bytes()).hexdigest() for p in COPIES}
    assert len(digests) == 1


@pytest.mark.parametrize("text", [
    "Start it:\ndocker run --detach --publish 5001:80 ghcr.io/acme/acme",
    "3. Start it: docker run -p 5001:80 ghcr.io/acme/acme:latest",
    "Pull the image `ghcr.io/acme/acme` and run it.",
])
def test_a_path_in_a_command_is_not_a_link(text):
    assert _link_fails(_run(text)) == []
    assert _link_fails(_run(text, fn="x-post")) == []


@pytest.mark.parametrize("text", [
    "Read the guide on acme.io/docs before you start.",
    "Install it: curl -fsSL https://get.acme.io | sh",
])
def test_a_real_link_still_fails_a_no_link_post(text):
    assert _link_fails(_run(text))
    assert _link_fails(_run(text, fn="x-post"))


@pytest.mark.parametrize("used", [
    "Live in v0.9.13-beta.",
    "You can now use GPT Image 2.5.\n\nLive in v0.9.13-beta, on Docker and desktop.",
])
def test_a_line_from_another_post_fails(used):
    fails = _run("Arabic now runs right to left.\n\nLive in v0.9.13-beta.", fn="x-post", used_lines=[used])
    assert [f for f in fails if "FAIL fresh" in f and "Live in v0.9.13-beta" in f]


def test_new_lines_pass():
    fails = _run("Arabic now runs right to left.\n\nBuild a deck in German too.", fn="x-post",
                 used_lines=["You can now use GPT Image 2.5.\n\nLive in v0.9.13-beta, on Docker and desktop."])
    assert not [f for f in fails if "FAIL fresh" in f]


def test_short_lines_and_links_do_not_count_as_repeats():
    fails = _run("Docker works.\n\nTry it.", fn="x-post", link_allowed=True,
                 used_lines=["Try it.", "Docker works.", "https://acme.io/?utm_campaign=x"])
    assert not [f for f in fails if "FAIL fresh" in f]

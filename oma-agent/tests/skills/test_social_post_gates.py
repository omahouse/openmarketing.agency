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


@pytest.mark.parametrize("shared", ["scripts/gates.py", "references/contract-2.md", "references/claim-check.md"])
def test_copies_stay_identical(shared):
    digests = {hashlib.sha256((p.parents[1] / shared).read_bytes()).hexdigest() for p in COPIES}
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


def _post_with_comment(fn, body, comment, link_allowed=True, **brief):
    inp = {"brand": {"name": "Acme"}, "account": {"platform": "x" if fn == "x-post" else "linkedin"},
           "brief": {"link_allowed": link_allowed, "material_ids": ["m1"], "link": LINK, **brief},
           "material": [{"id": "m1", "kind": "product", "text": "Acme runs in Docker.", "permission": True}], "limits": {}}
    pages = [{"n": n, "role": "cover" if n == 1 else "point", "headline": "Acme", "body": "It runs in Docker."}
             for n in range(1, 6)]
    words = {"caption": body, "pages": pages} if fn == "linkedin-carousel" else {"text": body}
    draft = {**words, "first_comment": comment, "uses": ["m1"],
             "claims": [{"n": 1, "text": "Acme runs in Docker", "ids": ["m1"]}]}
    out = {"function": fn, "status": "ok", "contract": 2, "pick": "A",
           "drafts": [{**draft, "label": "A"}, {**draft, "label": "B"}]}
    return [fail for fail in gates.check(inp, out)[0] if "link" in fail or "comment" in fail]


LINK = "https://acme.example/docs?ref=docker-li"
GUIDE = f"Two sites on one server? The guide covers that too. {LINK}"


@pytest.mark.parametrize("fn", ["x-post", "linkedin-post", "linkedin-carousel"])
def test_an_allowed_link_goes_in_the_first_comment(fn):
    assert _post_with_comment(fn, "Acme runs in Docker.", GUIDE) == []
    other = _post_with_comment(fn, "Acme runs in Docker.", GUIDE.replace("docker-li", "docker-x"))
    assert any("is not the brief's link" in fail for fail in other)
    tagged = _post_with_comment(fn, "Acme runs in Docker.", GUIDE.replace("?ref=", "?utm_source=x&utm_content="))
    assert any("tracking tags that readers see" in fail for fail in tagged)
    assert any("does not allow links" in fail for fail in _post_with_comment(fn, "Acme runs in Docker.", GUIDE, False))


@pytest.mark.parametrize("fn", ["x-post", "linkedin-post", "linkedin-carousel"])
def test_an_allowed_link_stays_out_of_the_post_itself(fn):
    fails = _post_with_comment(fn, f"Acme runs in Docker.\n{GUIDE}", "")
    assert any("it goes in first_comment" in fail for fail in fails)


def test_a_brief_can_put_a_linkedin_link_in_the_post():
    in_post = f"Acme runs in Docker.\n\nThe guide: {LINK}"
    assert _post_with_comment("linkedin-post", in_post, "", link_place="post") == []
    both = _post_with_comment("linkedin-post", in_post, GUIDE, link_place="post")
    assert any("last line of the post" in fail for fail in both)


@pytest.mark.parametrize("fn", ["linkedin-post", "linkedin-carousel"])
def test_a_linkedin_comment_is_more_than_a_label_and_a_link(fn):
    bare = _post_with_comment(fn, "Acme runs in Docker.", f"The guide: {LINK}")
    assert any("something the reader can use" in fail for fail in bare)


def test_a_linkedin_first_comment_fits_its_limit():
    fails = _post_with_comment("linkedin-post", "Acme runs in Docker.", "a" * 1251)
    assert any("a LinkedIn comment has 1,250 at most" in fail for fail in fails)


PLAIN = "We moved the rota page to the new server on Tuesday and nothing broke, which surprised me more than anybody else."
LONG = ("I spent most of Sunday reading the old rotas with Joel, and what I took home is that the hard part was never the "
        "tool but the ten minutes on Friday night when somebody calls in sick and nobody knows who is free.")


def _voice(text, samples, fn="linkedin-post", kind="person", limits=None, verdict=None):
    inp = {"brand": {"name": "Acme"}, "account": {"platform": "linkedin", "kind": kind},
           "voice": {"samples": samples}, "brief": {"material_ids": ["m1"]},
           "material": [{"id": "m1", "kind": "product", "text": "Acme runs in Docker.", "permission": True}],
           "limits": limits or {}}
    draft = {"text": text, "uses": ["m1"], "claims": [{"n": 1, "text": "Acme runs in Docker", "ids": ["m1"]}]}
    out = {"function": fn, "status": "ok", "contract": 2, "pick": "A",
           "drafts": [{**draft, "label": "A"}, {**draft, "label": "B"}]}
    return gates.check(inp, out, verdict=verdict)


@pytest.mark.parametrize(("line", "question"), [
    ("Do you run your own server?", True),
    ("Tired of rotas? We were too.", True),
    ("“Who works on Friday?”", True),
    ("“Does it work offline?” a customer asked me on Monday.", False),
    ("Acme runs in Docker. Why does that matter?", False),
])
def test_a_linkedin_post_does_not_open_with_a_question(line, question):
    fails, _ = _voice(f"{line}\n\nAcme runs in Docker.", [])
    assert any("line 1 is a question" in fail for fail in fails) is question
    assert not any("line 1 is a question" in fail for fail in _run(line, fn="x-post")), "X has no such rule"


@pytest.mark.parametrize("mark", ["🚀", "—"])
def test_an_emoji_or_em_dash_the_founder_never_uses_fails(mark):
    text = f"Acme runs in Docker {mark} today."
    assert any("FAIL voice" in fail for fail in _voice(text, [PLAIN] * 5)[0])
    assert not any("FAIL voice" in fail for fail in _voice(text, [PLAIN] * 4 + [f"{PLAIN} {mark}"])[0])
    assert not any("FAIL voice" in fail for fail in _voice(text, [PLAIN] * 4)[0]), "too few samples to say never"
    assert not any("FAIL voice" in fail for fail in _voice(text, [PLAIN] * 5, kind="company")[0])


def test_a_rhythm_far_from_the_samples_is_a_hint_and_never_a_failure():
    choppy = "Acme runs in Docker.\n\nThat is it.\n\n" + "Small. Fast. Done. No setup. No calls.\n\n" * 8
    fails, warns = _voice(choppy, [LONG] * 5)
    hints = [warn for warn in warns if "WARN voice" in warn and "unlike the samples" in warn]
    assert len(hints) == 2 and all("words in a sentence" in hint for hint in hints), "one for each draft"
    assert not any("unlike the samples" in fail for fail in fails)
    same = LONG.replace("Sunday", "Monday") + " " + LONG.replace("Joel", "Ana")
    assert not any("unlike the samples" in warn for warn in _voice(same, [LONG] * 5)[1])
    assert not any("unlike the samples" in warn for warn in _voice(choppy, ["Shipped it."] * 5)[1]), "samples too short"
    readable = "I read the old rotas with Joel on Sunday, and the hard part was the ten minutes when somebody calls in sick. " * 4
    assert not any("unlike the samples" in warn for warn in _voice(readable, [LONG] * 5)[1]), "shorter than the samples, and easy to read"
    steps = "\n".join(f"{n}. Open the page." for n in range(1, 9))
    assert not any("unlike the samples" in warn for warn in _voice(f"{same}\n\n{steps}", [LONG] * 5)[1]), "a list is no prose"


def test_a_topic_the_founder_keeps_out_fails_by_word_and_by_the_claim_checks_reading():
    limits = {"no_topics": ["funding"]}
    assert any("'funding'" in fail for fail in _voice("Acme runs in Docker. Funding came later.", [], limits=limits)[0])
    assert not any("keeps out" in fail for fail in _voice("Acme runs in Docker.", [], limits=limits)[0])
    text = "Acme runs in Docker. We closed our seed round."
    verdict = {"drafts": [{"label": label, "claims": [{"n": 1, "verdict": "supported"}], "unlisted": [],
                           "off_limits": [{"text": "We closed our seed round.", "topic": "funding"}]} for label in "AB"]}
    assert any("seed round" in fail and "keeps out" in fail
               for fail in _voice(text, [], limits=limits, verdict=verdict)[0])
    silent = {"drafts": [{key: value for key, value in draft.items() if key != "off_limits"} for draft in verdict["drafts"]]}
    assert any("did not say" in fail for fail in _voice(text, [], limits=limits, verdict=silent)[0])
    assert not any("did not say" in fail for fail in _voice(text, [], verdict=silent)[0]), "no topics, nothing to say"
    assert any("'C++'" in fail for fail in _voice("Acme runs C++ in Docker.", [], limits={"no_topics": ["C++"]})[0])


@pytest.mark.parametrize("copy", COPIES, ids=lambda path: path.parents[1].name)
def test_the_claim_checker_gets_the_topics_only_when_there_are_some(copy):
    spec = importlib.util.spec_from_file_location("social_claimcheck", copy.with_name("claimcheck.py"))
    claimcheck = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(claimcheck)
    out = {"function": "linkedin-post", "drafts": []}
    assert claimcheck.pack({"limits": {"no_topics": ["funding"]}}, out, "p")["no_topics"] == ["funding"]
    assert "no_topics" not in claimcheck.pack({"limits": {}}, out, "p")

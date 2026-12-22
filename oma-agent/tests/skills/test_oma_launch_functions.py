"""Behaviour contracts of the Product Hunt launch functions in oma-bundle/skills/functions.

Each function's gates run as the agents run them (``python3 -I scripts/<gates>.py``) on made-up inputs:
a clean draft passes, and the drafts that break a launch rule (a vote ask, a rank promise, a comment left half
written or about the maker's own product, a list that never opted in) fail with the reason.
"""

import json
import subprocess
import sys
from pathlib import Path

import pytest

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions"
WRITING = ("launch-page", "social-caption", "maker-notes", "launch-email")

BRAND = {"name": "Tidewell", "product": "Meeting notes for small product teams", "audience": "Product teams of 3 to 20",
         "url": "https://tidewell.example", "conversion": "start the free plan"}
LAUNCH = {"board": "product-hunt", "day": "2027-01-12", "live": False, "url": None, "maker": "Ana Ruiz",
          "offer": "Team plan free for 3 months, launch week only"}
MATERIAL = [
    {"id": "m1", "kind": "product", "source": "changelog", "permission": True,
     "text": "Decision tracking: every decision in the call goes to a Linear issue with who decided and when."},
    {"id": "m2", "kind": "product", "source": "site", "permission": True,
     "text": "Joins Zoom and Google Meet; writes action items into Notion or Linear."},
    {"id": "m3", "kind": "number", "source": "analytics", "permission": False, "text": "2,400 teams use Tidewell weekly."},
    {"id": "o1", "kind": "option", "field": "topic", "text": "Meetings", "source": "get_launch_context"},
    {"id": "o2", "kind": "option", "field": "topic", "text": "Productivity", "source": "get_launch_context"},
    {"id": "c7", "kind": "launch", "text": "Does it work with Jira?", "source": "https://www.producthunt.com/posts/t?comment=1"},
]
CLAIMS = [{"n": 1, "text": "Writes action items into Notion or Linear", "ids": ["m2"]},
          {"n": 2, "text": "Each decision becomes a Linear issue", "ids": ["m1"]},
          {"n": 3, "text": "Team plan free for 3 months", "ids": ["launch"]}]


def _input(platform="instagram", audience_opted_in=True, **brief):
    return {"brand": BRAND, "launch": LAUNCH, "account": {"platform": platform, "kind": "brand", "handle": "@tidewell"},
            "brief": brief, "material": MATERIAL, "audience": {"list": "Updates", "opted_in": audience_opted_in}}


def _output(function, drafts):
    return {"function": function, "version": 1, "contract": 6, "status": "ok", "needs": [], "pick": "A",
            "drafts": [{"label": label, **d} for label, d in zip("AB", drafts)]}


def _page(tagline, **extra):
    return {"page": {"name": "Tidewell", "tagline": tagline, "pricing": "free_options", "topics": ["Meetings", "Productivity"],
                     "description": "Tidewell joins your Zoom or Google Meet call and writes action items into Notion or "
                                    "Linear. Each decision becomes a Linear issue. Launch week: team plan free for 3 months.",
                     "first_comment": "I'm Ana. Our decisions got lost after every call, so I built Tidewell: it writes "
                                      "each one into Linear. What does your team keep re-deciding?",
                     **extra},
            "uses": ["m1", "m2", "o1", "o2"], "claims": CLAIMS}


def _caption(text, uses=("m1",)):
    return {"text": text, "uses": list(uses), "claims": [{"n": 1, "text": "fact", "ids": list(uses)}]}


def _gates(tmp_path, function, inp, out, script="gates_launch.py"):
    (tmp_path / "in.json").write_text(json.dumps(inp))
    (tmp_path / "out.json").write_text(json.dumps(out))
    run = subprocess.run([sys.executable, "-I", str(FUNCTIONS / function / "scripts" / script),
                          str(tmp_path / "in.json"), str(tmp_path / "out.json"), "--json"],
                         capture_output=True, text=True, timeout=60, check=False)
    verdict = json.loads(run.stdout)
    assert run.returncode == (0 if verdict["pass"] else 1)
    return verdict


def _fails(verdict):
    return "\n".join(verdict["fails"])


def test_writing_functions_ship_the_same_contract_and_gates():
    for name in ("scripts/gates_launch.py", "scripts/claimcheck.py", "references/contract-6.md", "references/claim-check.md"):
        copies = {(FUNCTIONS / f / name).read_bytes() for f in WRITING}
        assert len(copies) == 1, f"{name} differs between the writing functions"
    for f in WRITING:
        head = (FUNCTIONS / f / "SKILL.md").read_text().split("---")[1]
        assert f"name: {f}" in head and "contract: 6" in head and "humanize: false" in head


def test_a_clear_launch_page_passes(tmp_path):
    out = _output("launch-page", [_page("Meeting notes that turn decisions into Linear issues"),
                                  _page("Your call's decisions, filed in Linear")])
    verdict = _gates(tmp_path, "launch-page", _input(moment="page", material_ids=["m1", "m2", "o1", "o2"]), out)
    assert verdict["pass"], verdict["fails"]


def test_launch_page_refuses_vote_asks_ranks_guessed_topics_and_a_first_comment_that_asks_for_votes(tmp_path):
    bad = _page("The #1 meeting tool for every team, please upvote and support us today",
                first_comment="Hi Product Hunt! We're finally here, please upvote us.")
    bad["page"]["topics"] = ["AI"]
    silent = _page("Your call's decisions, filed in Linear", first_comment="I'm Ana and I built Tidewell.")
    out = _output("launch-page", [bad, silent])
    fails = _fails(_gates(tmp_path, "launch-page", _input(moment="page", material_ids=["m1", "m2", "o1", "o2"]), out))
    for reason in ("upvote", "support us", "rank", "Product Hunt allows 60", "not a topic read from Product Hunt",
                   "ask one specific question"):
        assert reason in fails
    # The page drafts the maker's first comment for them to edit and approve: it can't be left out.
    missing = _page("Your call's decisions, filed in Linear")
    del missing["page"]["first_comment"]
    out = _output("launch-page", [missing, _page("Meeting notes that turn decisions into Linear issues")])
    assert "draft the maker's first comment" in _fails(
        _gates(tmp_path, "launch-page", _input(moment="page", material_ids=["m1", "m2", "o1", "o2"]), out))


def test_a_first_comment_is_complete_as_drafted(tmp_path):
    # A note left for the maker inside the comment would be posted as it is; the draft writes the line in full.
    ids = ["m1", "m2", "o1", "o2"]
    holes = ("[Ana: two lines on the moment you started. Replace this line before you approve.]",
             "Here's why I built it: TODO.", "Tell the story in your own words here.")
    for hole in holes:
        out = _output("launch-page", [_page("Your call's decisions, filed in Linear",
                                            first_comment=f"I'm Ana.\n\n{hole}\n\nWhat does your team keep re-deciding?"),
                                      _page("Meeting notes that turn decisions into Linear issues")])
        assert "a placeholder or note to the maker" in _fails(_gates(tmp_path, "launch-page", _input(moment="page",
                                                                                              material_ids=ids), out))
    # A Markdown link is not a placeholder, and a long comment is only a warning.
    linked = _page("Your call's decisions, filed in Linear", first_comment=(
        "I'm Ana. Our decisions got lost after every call, so I built Tidewell: it writes each one into Linear. "
        "[Try it free](https://tidewell.example/?ref=producthunt). " + "It files the owner and the date. " * 60
        + "What does your team keep re-deciding?"))
    verdict = _gates(tmp_path, "launch-page", _input(moment="page", material_ids=ids),
                     _output("launch-page", [linked, _page("Meeting notes that turn decisions into Linear issues")]))
    assert verdict["pass"], verdict["fails"]
    assert any("strong first comments run 150 to 250" in w for w in verdict["warns"])


def test_countdown_caption_cannot_say_live_or_break_the_platform(tmp_path):
    good = _output("social-caption", [_caption("Every decision in your call becomes a Linear issue.\n\nComing to "
                                               "Product Hunt on 12 January. Follow Ana there to hear first.")] * 2)
    inp = _input(moment="countdown", material_ids=["m1"], link_allowed=False)
    assert _gates(tmp_path, "social-caption", inp, good)["pass"]
    bad = _output("social-caption", [_caption("We're live! Help us reach #1 https://tidewell.example #a #b #c #d #e #f")] * 2)
    fails = _fails(_gates(tmp_path, "social-caption", inp, bad))
    for reason in ("live in a countdown post", "help to rank", "6 hashtags", "does not allow links"):
        assert reason in fails


def test_captions_leave_x_and_linkedin_to_their_own_functions(tmp_path):
    out = _output("social-caption", [_caption("Decisions land in Linear.")] * 2)
    fails = _fails(_gates(tmp_path, "social-caption", _input(platform="x", moment="live", material_ids=["m1"]), out))
    assert "x-post" in fails


def test_a_number_without_permission_fails(tmp_path):
    out = _output("social-caption", [_caption("2,400 teams use Tidewell weekly.", uses=("m3",))] * 2)
    fails = _fails(_gates(tmp_path, "social-caption", _input(moment="build-up", material_ids=["m3"]), out))
    assert "without permission" in fails


def test_a_reply_is_finished_for_the_maker_to_post_never_a_note_to_fill_in(tmp_path):
    note = {"id": "c7", "url": "https://www.producthunt.com/posts/t?comment=1", "asked": "Does it work with Jira?",
            "comment": "Not yet: today Tidewell writes action items into Notion or Linear. Jira isn't on the roadmap "
                       "I can share yet, but I'd love to hear how your team runs decisions in it.",
            "facts": [{"text": "Writes action items into Notion or Linear", "ids": ["m2"]},
                      {"text": "Asks about Jira", "ids": ["c7"]}]}
    inp = _input(moment="reply", material_ids=["m2", "c7"])
    good = _output("maker-notes", [{"notes": [note], "uses": ["m2", "c7"]}])
    assert _gates(tmp_path, "maker-notes", inp, good)["pass"]
    for comment, reason in (("", "needs the finished 'comment'"),
                            ("Not yet. [Shiva: say whether Jira is planned.]", "a placeholder"),
                            ("Not yet, ask the maker about Jira.", "a placeholder"),
                            ("Not yet, but an upvote helps us build it faster!", "upvotes")):
        broken = _output("maker-notes", [{"notes": [dict(note, comment=comment)], "uses": ["m2", "c7"]}])
        assert reason in _fails(_gates(tmp_path, "maker-notes", inp, broken))


PICKS = [
    {"id": "p1", "kind": "context", "source": "https://www.producthunt.com/posts/huddle",
     "text": "Huddle: async standups that summarise blockers for the team lead."},
    {"id": "p2", "kind": "context", "source": "https://www.producthunt.com/posts/scopebot",
     "text": "Scopebot: turns a client brief into a scoped project plan with estimates."},
    {"id": "p3", "kind": "context", "source": "https://www.producthunt.com/posts/recall",
     "text": "Recall: searches every past meeting recording by what was said."},
]
COMMENTS = [
    "Summarising blockers for the lead is the part of standups that always gets lost in our team. Does Huddle "
    "flag a blocker that comes up two days running, or does each day start fresh?",
    "Turning a client brief straight into estimates would have saved me a lot of back-and-forth last quarter. How "
    "does Scopebot handle a brief that leaves the budget out entirely?",
    "Searching recordings by what was said is the thing I keep wishing for after calls. I'd use it to find the "
    "moment a decision got made. Can it jump to the exact second?",
]


def _picks(comments):
    return [{"id": p["id"], "url": p["source"], "what": p["text"].split(": ", 1)[1], "why": "A tool small teams use",
             "comment": c, "facts": [{"text": p["text"], "ids": [p["id"]]}]} for p, c in zip(PICKS, comments)]


def test_each_daily_pick_has_its_own_finished_comment_about_that_launch(tmp_path):
    inp = {**_input(moment="daily-pick", material_ids=["p1", "p2", "p3"]), "material": MATERIAL + PICKS}
    uses = ["p1", "p2", "p3"]
    assert _gates(tmp_path, "maker-notes", inp, _output("maker-notes", [{"notes": _picks(COMMENTS), "uses": uses}]))["pass"]
    for broken, reason in (
            ([COMMENTS[0], COMMENTS[1], "Congrats on the launch! Searching recordings by what was said is something "
              "I keep wishing for after calls."], "opens on praise"),
            ([COMMENTS[0], COMMENTS[1], "Searching recordings is exactly what Tidewell's users ask us for, so I'd "
              "love to compare notes with your team on it."], "names 'Tidewell'"),
            ([COMMENTS[0], COMMENTS[1], "Searching recordings by what was said is great. Have a look at "
              "https://tidewell.example for how we do it."], "reads as promotion"),
            ([COMMENTS[0], COMMENTS[1], "Nice."], "comment of 1 words"),
            ([COMMENTS[0], COMMENTS[1], "Summarising blockers for the lead matters, and searching past recordings by "
              "what was said would help the same people."], "starts like note p1")):
        fails = _fails(_gates(tmp_path, "maker-notes", inp, _output("maker-notes", [{"notes": _picks(broken), "uses": uses}])))
        assert reason in fails, (reason, fails)


def test_launch_email_goes_only_to_an_opted_in_list_with_an_unsubscribe(tmp_path):
    draft = {"subject": "Your decisions now land in Linear", "preheader": "Decision tracking is out today.",
             "text": "Every decision in a call now becomes a Linear issue.\n\nhttps://tidewell.example\n\n{{unsubscribe}}",
             "uses": ["m1"], "claims": [{"n": 1, "text": "decisions", "ids": ["m1"]}]}
    out = _output("launch-email", [draft, draft])
    assert _gates(tmp_path, "launch-email", _input(moment="live", material_ids=["m1"]), out)["pass"]
    fails = _fails(_gates(tmp_path, "launch-email", _input(audience_opted_in=False, moment="live", material_ids=["m1"]),
                          _output("launch-email", [dict(draft, text="Vote for us https://spam.example")] * 2)))
    for reason in ("opted_in", "{{unsubscribe}}", "neither the brand's site", "mentions votes"):
        assert reason in fails


def test_claim_check_pack_hides_the_writers_reasoning(tmp_path):
    out = _output("launch-page", [dict(_page("Meeting notes that turn decisions into Linear issues"), why="secret plan")] * 2)
    (tmp_path / "in.json").write_text(json.dumps(_input(moment="page", material_ids=["m1", "m2", "o1", "o2"])))
    (tmp_path / "out.json").write_text(json.dumps(out))
    run = subprocess.run([sys.executable, "-I", str(FUNCTIONS / "launch-page" / "scripts" / "claimcheck.py"), "pack",
                          str(tmp_path / "in.json"), str(tmp_path / "out.json")], capture_output=True, text=True, timeout=60, check=False)
    pack = json.loads(run.stdout)
    assert "secret plan" not in run.stdout
    assert {i["id"] for i in pack["items"]} == {"m1", "m2", "o1", "o2"}
    assert "[tagline]" in pack["drafts"][0]["text"]


@pytest.mark.parametrize("function", WRITING)
def test_needs_input_returns_no_drafts(tmp_path, function):
    out = {"function": function, "version": 1, "contract": 6, "status": "needs_input", "needs": ["A product item"], "drafts": []}
    assert _gates(tmp_path, function, _input(moment="live", material_ids=[]), out)["pass"]

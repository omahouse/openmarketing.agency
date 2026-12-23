"""Behaviour contracts of the directory listing functions in oma-bundle/skills/functions.

listing-copy's gates run as the agents run them (``python3 -I scripts/gates_listing.py``) on made-up inputs: a
clean deck and a clean fit pass, and copy that breaks a listing rule (hype, a rank, a value the form doesn't offer,
a tracking link, the same text as an earlier directory) fails with the reason. listing-kit's gates measure real
files that ffmpeg makes, and OMA's own Chromium renders the kit when it is installed. listing-desk's programs run on
made-up campaigns.
"""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from hermes_cli.oma_campaigns.directory_catalog import get_directory, load_catalog
from hermes_cli.oma_campaigns.directory_routes import DIRECTORY_ROUTES
from hermes_cli.oma_campaigns.launch_catalog import is_launch

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions"
GATES = FUNCTIONS / "listing-copy" / "scripts" / "gates_listing.py"
CLAIMS = FUNCTIONS / "listing-copy" / "scripts" / "claimcheck.py"
KIT = FUNCTIONS / "listing-kit" / "scripts" / "listing_kit.py"
DESK = FUNCTIONS / "listing-desk" / "scripts"
FFMPEG = shutil.which("ffmpeg")
needs_ffmpeg = pytest.mark.skipif(FFMPEG is None, reason="ffmpeg is not installed")

BRAND = {"name": "Tidewell", "product": "Meeting notes for small product teams", "audience": "Product teams of 3 to 20",
         "url": "https://tidewell.example/", "conversion": "start the free plan"}
MATERIAL = [
    {"id": "m1", "kind": "product", "source": "https://tidewell.example/", "permission": True,
     "text": "Joins Zoom and Google Meet calls and writes action items and decisions into Notion or Linear."},
    {"id": "m2", "kind": "product", "source": "https://tidewell.example/features", "permission": True,
     "text": "Every decision made in a call becomes a Linear issue that says who decided and when."},
    {"id": "p1", "kind": "pricing", "source": "https://tidewell.example/pricing", "permission": True,
     "text": "Free plan for up to 3 people; Team plan $12 per user a month."},
    {"id": "n1", "kind": "number", "source": "analytics", "permission": False, "text": "2,400 teams use Tidewell weekly."},
    {"id": "c1", "kind": "competitor", "source": "research", "permission": True, "text": "Otter.ai"},
    {"id": "c2", "kind": "competitor", "source": "research", "permission": True, "text": "Fireflies.ai"},
]
NAMED = ["m1", "m2", "p1", "c1", "c2"]
LONG = ("Tidewell is a meeting-notes tool for small product teams who plan in calls and work in Notion or Linear. "
        "It joins your Zoom or Google Meet call and writes the action items and decisions while you talk, so nobody "
        "has to take notes. Every decision made in the call becomes a Linear issue that says who decided and when, "
        "which keeps the reasons next to the work instead of in a notes document nobody opens again. Teams use it "
        "for weekly planning, design reviews and customer calls, where a decision is easy to lose and expensive to "
        "make twice. There is a free plan for up to 3 people, and the Team plan costs $12 per user a month. Setup "
        "takes a calendar connection and a Notion or Linear workspace. Tidewell is for product teams of 3 to 20 "
        "people who want the decisions from their calls to land where the work happens.")
DECK = {
    "name": "Tidewell",
    "tagline_40": "Meeting notes that file decisions",
    "tagline_60": "Meeting notes that turn decisions into Linear issues",
    "summary_100": "Joins your Zoom or Meet call and writes action items and decisions into Notion or Linear.",
    "summary_160": "For product teams who plan in calls: Tidewell joins Zoom or Google Meet and files each decision as "
                   "a Linear issue with who decided and when.",
    "description_500": "Tidewell joins your Zoom or Google Meet call and writes the action items and decisions into "
                       "Notion or Linear. Every decision becomes a Linear issue that says who decided and when, so "
                       "the reasons stay next to the work. There is a free plan for up to 3 people; the Team plan "
                       "is $12 per user a month.",
    "description_long": LONG,
    "features": ["Joins Zoom and Google Meet calls", "Writes action items into Notion or Linear",
                 "Files each decision as a Linear issue with who decided and when"],
    "use_cases": ["Weekly planning: every decision lands in Linear before the call ends",
                  "Design reviews: the reasons for a choice stay next to the issue"],
    "audience": "Product teams of 3 to 20",
    "pricing": {"model": "freemium", "starting_price": "$12 per user a month", "free_tier": "Free plan for up to 3 people"},
    "categories": ["Meeting notes", "Productivity"],
    "tags": ["meeting notes", "linear", "notion", "zoom"],
    "alternatives": ["Otter.ai", "Fireflies.ai"],
    "about": "We are a small product team that kept losing decisions after planning calls. We built Tidewell so the "
             "decisions from a call land in the tools where the work happens.",
}
CLAIMS_DECK = [{"n": 1, "text": "Joins Zoom and Google Meet; writes into Notion or Linear", "ids": ["m1"]},
               {"n": 2, "text": "Each decision becomes a Linear issue with who and when", "ids": ["m2"]},
               {"n": 3, "text": "Free plan for 3 people; Team plan $12 per user a month", "ids": ["p1"]},
               {"n": 4, "text": "Buyers compare it with Otter.ai and Fireflies.ai", "ids": ["c1", "c2"]}]
DIRECTORY = {"id": "saashub-com", "name": "SaaSHub", "format": "text", "fields": [
    {"name": "tagline", "kind": "text", "limit": 80, "required": True},
    {"name": "description", "kind": "text", "min": 200, "limit": 1000, "required": True},
    {"name": "category", "kind": "choice", "options": ["Productivity", "Meeting Software"], "required": True},
    {"name": "tags", "kind": "list", "max_items": 5, "limit": 30},
    {"name": "website", "kind": "url", "required": True}]}
FIT_DESCRIPTION = ("Product teams that plan in calls lose decisions to notes nobody reads. Tidewell sits in the Zoom or "
                   "Google Meet call, writes the action items into Notion or Linear, and turns every decision into a "
                   "Linear issue naming who decided and when. Free for up to 3 people; Team is $12 per user a month.")


def _run(*args, cwd=None, env=None):
    return subprocess.run([sys.executable, "-I", *map(str, args)], capture_output=True, text=True, timeout=300,
                          cwd=cwd, env=env, check=False)


def _gates(tmp_path, inp, out, *extra):
    (tmp_path / "INPUT.json").write_text(json.dumps(inp))
    (tmp_path / "OUTPUT.json").write_text(json.dumps(out))
    run = _run(GATES, tmp_path / "INPUT.json", tmp_path / "OUTPUT.json", "--json", *extra)
    verdict = json.loads(run.stdout)
    assert run.returncode == (0 if verdict["pass"] else 1)
    return verdict


def _deck_input():
    return {"brand": BRAND, "listing": {"job": "deck", "product_url": "https://tidewell.example/"},
            "brief": {"material_ids": NAMED}, "material": MATERIAL}


def _deck_output(**changes):
    deck = {**DECK, **changes}
    drafts = [{"label": label, "deck": deck, "uses": NAMED, "claims": CLAIMS_DECK, "why": "plain"} for label in "AB"]
    return {"function": "listing-copy", "version": 1, "contract": 8, "status": "ok", "needs": [], "job": "deck",
            "drafts": drafts, "pick": "A"}


def _fit_input(earlier=()):
    return {"brand": BRAND, "listing": {"job": "fit", "product_url": "https://tidewell.example/"}, "deck": DECK,
            "directory": DIRECTORY, "earlier": list(earlier), "brief": {"material_ids": NAMED}, "material": MATERIAL}


def _fit_output(**fields):
    values = {"tagline": DECK["tagline_60"], "description": FIT_DESCRIPTION, "category": "Meeting Software",
              "tags": ["meeting notes", "linear"], "website": "https://tidewell.example/", **fields}
    values = {k: v for k, v in values.items() if v is not None}
    return {"function": "listing-copy", "version": 1, "contract": 8, "status": "ok", "needs": [], "job": "fit",
            "pick": "A", "drafts": [{"label": "A", "fields": values,
                                     "content": {"title": "Tidewell", "text": "\n".join(f"{k}: {v}" for k, v in values.items())},
                                     "uses": [], "claims": [{"n": 1, "text": "The deck's facts", "ids": ["deck"]}],
                                     "why": "opens with the problem"}]}


# listing-copy ------------------------------------------------------------------------------------


def test_listing_functions_ship_the_same_contract():
    assert (FUNCTIONS / "listing-copy/references/contract-8.md").read_bytes() == \
        (FUNCTIONS / "listing-kit/references/contract-8.md").read_bytes()


def test_a_plain_deck_with_every_length_passes(tmp_path):
    verdict = _gates(tmp_path, _deck_input(), _deck_output())
    assert verdict["pass"], verdict["fails"]


@pytest.mark.parametrize("change, reason", [
    ({"tagline_60": "The #1 meeting assistant for product teams"}, "rank or superlative"),
    ({"tagline_60": "Revolutionary notes for product teams"}, "hype word"),
    ({"summary_100": "Your meetings, finally under control! Notion and Linear included."}, "exclamation mark"),
    ({"tagline_40": "Meeting notes that file decisions 🚀"}, "an emoji"),
    ({"tagline_60": "Meeting notes that turn every single decision into a Linear issue"}, "60 at most"),
    ({"alternatives": ["Otter.ai", "Notion AI"]}, "not a named `competitor` item"),
    ({"summary_160": "Used by 2,400 teams: Tidewell joins Zoom or Google Meet and files each decision in Linear."},
     "not in the input"),
    ({"pricing": {"model": "cheap"}}, "pricing.model"),
    ({"features": ["Joins calls"]}, "1 items; 3 to 6"),
])
def test_deck_refuses_ads_ranks_guesses_and_overlong_fields(tmp_path, change, reason):
    verdict = _gates(tmp_path, _deck_input(), _deck_output(**change))
    assert not verdict["pass"]
    assert any(reason in line for line in verdict["fails"]), verdict["fails"]


def test_a_number_without_permission_fails_even_when_named(tmp_path):
    inp = {**_deck_input(), "brief": {"material_ids": [*NAMED, "n1"]}}
    out = _deck_output(summary_160="For product teams who plan in calls: 2,400 teams use Tidewell to file each "
                                   "decision as a Linear issue.")
    for draft in out["drafts"]:
        draft["uses"] = [*NAMED, "n1"]
        draft["claims"] = [*CLAIMS_DECK, {"n": 5, "text": "2,400 teams use it", "ids": ["n1"]}]
    verdict = _gates(tmp_path, inp, out)
    assert any("without permission" in line for line in verdict["fails"])


def test_a_clean_fit_passes_and_reads_differently_from_earlier_listings(tmp_path):
    earlier = [{"directory": "dodopayments-com", "text": DECK["description_500"]}]
    verdict = _gates(tmp_path, _fit_input(earlier), _fit_output())
    assert verdict["pass"], verdict["fails"]


@pytest.mark.parametrize("fields, reason", [
    ({"category": "Note Taking"}, "not among the form's options"),
    ({"website": "https://tidewell.example/?ref=directory"}, "query or fragment"),
    ({"website": "https://tidewell-notes.app/"}, "not on the product's host"),
    ({"description": None}, "required by the form, and empty"),
    ({"description": "Meeting notes for teams."}, "at least 200"),
    ({"tags": ["a", "b", "c", "d", "e", "f"]}, "the form takes 5"),
    ({"pricing_page": "https://tidewell.example/pricing"}, "no such field"),
])
def test_fit_refuses_what_the_form_does_not_take(tmp_path, fields, reason):
    verdict = _gates(tmp_path, _fit_input(), _fit_output(**fields))
    assert any(reason in line for line in verdict["fails"]), verdict["fails"]


def test_fit_refuses_the_same_description_as_an_earlier_directory(tmp_path):
    earlier = [{"directory": "dodopayments-com", "text": FIT_DESCRIPTION}]
    verdict = _gates(tmp_path, _fit_input(earlier), _fit_output())
    assert any("reads like the listing sent to dodopayments-com" in line for line in verdict["fails"])


def test_fit_keeps_the_decks_name_and_reads_the_form_first(tmp_path):
    out = _fit_output()
    out["drafts"][0]["content"]["title"] = "Tidewell – AI notes"
    verdict = _gates(tmp_path, _fit_input(), out)
    assert any("must be the deck's name" in line for line in verdict["fails"])
    inp = {**_fit_input(), "directory": {**DIRECTORY, "fields": [{"name": "category", "kind": "choice"}]}}
    verdict = _gates(tmp_path, inp, _fit_output(tagline=None, description=None, tags=None, website=None))
    assert any("read the form's own values first" in line for line in verdict["fails"])


def test_a_json_route_gets_the_fields_as_a_json_object(tmp_path):
    inp = {**_fit_input(), "directory": {**DIRECTORY, "format": "json"}}
    out = _fit_output()
    verdict = _gates(tmp_path, inp, out)
    assert any("as a JSON object" in line for line in verdict["fails"])
    out["drafts"][0]["content"]["text"] = json.dumps(out["drafts"][0]["fields"])
    assert _gates(tmp_path, inp, out)["pass"]


def test_needs_input_returns_no_drafts_and_an_unsupported_claim_fails(tmp_path):
    needs = {"function": "listing-copy", "version": 1, "contract": 8, "status": "needs_input",
             "needs": ["The pricing page's plans"], "drafts": []}
    assert _gates(tmp_path, _deck_input(), needs, "--expect", "needs_input")["pass"]
    verdict_path = tmp_path / "VERDICT.json"
    verdict_path.write_text(json.dumps({"id": "P1", "drafts": [
        {"label": label, "claims": [{"n": 1, "verdict": "supported"}, {"n": 2, "verdict": "unsupported",
                                                                       "why": "m2 says Linear only"},
                                    {"n": 3, "verdict": "supported"}, {"n": 4, "verdict": "supported"}],
         "unlisted": []} for label in "AB"]}))
    verdict = _gates(tmp_path, _deck_input(), _deck_output(), "--claims", str(verdict_path))
    assert any("claim check: unsupported" in line for line in verdict["fails"])


def test_claim_check_pack_hides_the_writers_reasoning_and_carries_the_deck_for_a_fit(tmp_path):
    (tmp_path / "INPUT.json").write_text(json.dumps(_fit_input()))
    (tmp_path / "OUTPUT.json").write_text(json.dumps(_fit_output()))
    run = _run(CLAIMS, "pack", tmp_path / "INPUT.json", tmp_path / "OUTPUT.json")
    assert run.returncode == 0, run.stderr
    pack = json.loads(run.stdout)
    assert pack["job"] == "fit" and pack["deck"]["name"] == "Tidewell"
    assert "[description]" in pack["drafts"][0]["text"]
    assert "why" not in json.dumps(pack["drafts"]) and "directory" not in pack
    assert {item["id"] for item in pack["items"]} == set(NAMED)


# listing-kit -------------------------------------------------------------------------------------


def _chromium():
    if os.environ.get("CHROME_PATH"):  # set in agent terminals; the test env may not resolve pm's Chromium
        return os.environ["CHROME_PATH"]
    try:
        from hermes_cli.browser_runtime import chromium_executable
        return chromium_executable(allow_override=False)
    except Exception:
        return None


def _ffmpeg(*args):
    subprocess.run([FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=120)


def _png(path, w, h, source="testsrc2"):
    joiner = ":" if "=" in source else "="
    _ffmpeg("-f", "lavfi", "-i", f"{source}{joiner}size={w}x{h}", "-frames:v", "1", str(path))


def _kit_spec(tmp_path, checked=True, headline=None):
    cap = tmp_path / "captures"
    cap.mkdir(exist_ok=True)
    _png(cap / "s1.png", 2560, 1600)
    _png(cap / "s2.png", 2560, 1600, source="mandelbrot")
    (cap / "manifest.json").write_text(json.dumps({"site": "https://tidewell.example", "shots": [
        {"id": sid, "url": f"https://app.tidewell.example/{sid}", "file": f"{sid}.png", "kind": "screen",
         "pii_checked": checked} for sid in ("s1", "s2")]}))
    brand = tmp_path / "brand"
    brand.mkdir(exist_ok=True)
    _ffmpeg("-f", "lavfi", "-i", "color=c=0x3B5BDB:s=400x400,drawbox=x=100:y=100:w=200:h=200:color=white:t=fill",
            "-frames:v", "1", str(brand / "logo.png"))
    spec = {"function": "listing-kit", "version": 1, "contract": 8, "status": "ok", "needs": [],
            "style": {"logo": "brand/logo.png", "name": "Tidewell"}, "captures": "captures/manifest.json",
            "cover": {"capture": "s1", "headline": headline or DECK["tagline_60"]},
            "screens": [{"n": 1, "capture": "s1"}, {"n": 2, "capture": "s2"}]}
    (tmp_path / "SPEC.json").write_text(json.dumps(spec))
    (tmp_path / "INPUT.json").write_text(json.dumps({"deck": DECK}))
    return tmp_path / "SPEC.json"


def _fake_kit(out, blank=None, wrong=None):
    """Every file the kit holds, made by ffmpeg at its size, so the gates measure real files without Chromium."""
    out.mkdir(exist_ok=True)
    sizes = {**{f"logo-{n}.png": (n, n) for n in (1024, 512, 256)}, "logo-512-bg.png": (512, 512),
             "icon-64.png": (64, 64), "cover-1200x630.png": (1200, 630)}
    for n in (1, 2):
        for label in ("1920x1080", "1280x800", "1270x760"):
            width, height = (int(v) for v in label.split("x"))
            sizes[f"screen-{n:02d}-{label}.png"] = (width, height)
    for name, (w, h) in sizes.items():
        if name == wrong:
            w += 10
        source = "color=c=white" if name == blank else "testsrc2"
        _png(out / name, w, h, source=source)
        if name.startswith(("cover", "screen")):
            _ffmpeg("-i", str(out / name), "-q:v", "4", str(out / (name[:-4] + ".jpg")))


def _kit_check(spec, out):
    run = _run(KIT, "check", spec, out, "--input", spec.parent / "INPUT.json", "--json",
               env={**os.environ, **({"FFMPEG": FFMPEG} if FFMPEG else {})})
    verdict = json.loads(run.stdout)
    assert run.returncode == (0 if verdict["pass"] else 1)
    return verdict


@needs_ffmpeg
def test_kit_gates_measure_every_file(tmp_path):
    spec = _kit_spec(tmp_path)
    _fake_kit(tmp_path / "OUT")
    assert _kit_check(spec, tmp_path / "OUT")["pass"]
    (tmp_path / "OUT" / "screen-02-1280x800.jpg").unlink()
    _fake_kit(tmp_path / "BAD", blank="cover-1200x630.png", wrong="logo-256.png")
    (tmp_path / "BAD" / "screen-02-1280x800.jpg").unlink()
    fails = "\n".join(_kit_check(spec, tmp_path / "BAD")["fails"])
    assert "cover-1200x630.png: blank" in fails
    assert "logo-256.png: 266 x 256; the kit needs 256 x 256" in fails
    assert "screen-02-1280x800.jpg: missing" in fails


@needs_ffmpeg
def test_kit_shows_only_checked_captures_and_the_decks_own_words(tmp_path):
    spec = _kit_spec(tmp_path, checked=False, headline="The fastest meeting notes")
    _fake_kit(tmp_path / "OUT")
    fails = "\n".join(_kit_check(spec, tmp_path / "OUT")["fails"])
    assert "not checked for personal data" in fails
    assert "must be the approved deck's tagline_60 or tagline_40" in fails


@needs_ffmpeg
def test_kit_renders_in_omas_chromium(tmp_path):
    chromium = _chromium()
    if not chromium:
        pytest.skip("OMA's Chromium is not installed here")
    spec = _kit_spec(tmp_path)
    env = {**os.environ, "CHROME_PATH": chromium, "FFMPEG": FFMPEG}
    run = _run(KIT, "render", spec, tmp_path / "OUT", env=env)
    assert run.returncode == 0, run.stderr
    kit = json.loads((tmp_path / "OUT" / "kit.json").read_text())
    assert {"logo-512.png", "cover-1200x630.jpg", "screen-02-1920x1080.png"} <= {f["file"] for f in kit["files"]}
    assert _kit_check(spec, tmp_path / "OUT")["pass"]


def test_kit_gives_chromium_a_temp_root_short_enough_for_its_socket(tmp_path):
    # A campaign role's TMPDIR is deep in its profile; Chromium's singleton socket under it passes the Unix socket
    # limit and Chromium aborts ("Socket path too long"). The stand-in records the TMPDIR Chromium was started with.
    spec = _kit_spec(tmp_path)
    deep = tmp_path / ("profile-" + "x" * 40) / "cache" / "scratch"
    deep.mkdir(parents=True)
    seen = tmp_path / "chromium-tmpdir.txt"
    fake = tmp_path / "chromium"
    fake.write_text(f"#!/bin/sh\necho \"$TMPDIR\" >> {seen}\nexit 1\n")
    fake.chmod(0o755)
    env = {**os.environ, "CHROME_PATH": str(fake), "FFMPEG": FFMPEG or "ffmpeg", "TMPDIR": str(deep)}
    run = _run(KIT, "render", spec, tmp_path / "OUT", env=env)
    assert run.returncode == 1 and seen.is_file()
    assert {len(line) <= 60 for line in seen.read_text().split()} == {True}


def test_kit_never_starts_an_installed_browser(tmp_path):
    spec = tmp_path / "SPEC.json"
    (tmp_path / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    spec.write_text(json.dumps({"function": "listing-kit", "contract": 8, "style": {"logo": "logo.png"}, "screens": []}))
    env = {k: v for k, v in os.environ.items() if k != "CHROME_PATH"}
    run = _run(KIT, "render", spec, tmp_path / "OUT", env=env)
    assert run.returncode == 1 and "CHROME_PATH is not set" in run.stderr


# listing-desk ------------------------------------------------------------------------------------


def _directory(did, cost="free", dr=None, niche="General startups/SaaS"):
    return {"id": did, "name": did.title(), "cost": cost, "domain_rating": dr, "niche": niche,
            "submission_url": f"https://{did}.example/submit"}


DIRECTORIES = {"directories": [
    _directory("alpha", dr=40), _directory("bravo", dr=88), _directory("charlie", cost="unknown", dr=95),
    _directory("delta", cost="free_with_badge", dr=99), _directory("echo", dr=None), _directory("foxtrot", dr=70),
    _directory("golf", dr=60), _directory("hotel", dr=20), _directory("india", dr=75, niche="Local business"),
    _directory("juliet", dr=65), _directory("kilo", dr=50), _directory("lima", cost="free_with_badge", dr=30)]}


def _shortlist(tmp_path, listings=(), existing=(), *extra, today="2027-01-12", started="2027-01-12", badges=None):
    (tmp_path / "DIRS.json").write_text(json.dumps(DIRECTORIES))
    (tmp_path / "EXISTING.json").write_text(json.dumps(list(existing)))
    saved = {"campaign_id": "directory-listings", "listings": list(listings), **({"badges": badges} if badges else {})}
    (tmp_path / "LISTINGS.json").write_text(json.dumps(saved))
    run = _run(DESK / "shortlist.py", "--directories", tmp_path / "DIRS.json", "--existing", tmp_path / "EXISTING.json",
               "--listings", tmp_path / "LISTINGS.json", "--today", today, "--started", started,
               "--utc-offset", "+05:45", "--niche", "General startups/SaaS", *extra)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def _listing(did, stage, created="2027-01-12T04:00:00+00:00", **extra):
    return {"publication_id": f"p-{did}", "directory": did, "name": did.title(), "stage": stage,
            "created_at": created, "updated_at": created, **extra}


def test_shortlist_starts_with_five_free_listings_by_domain_rating(tmp_path):
    plan = _shortlist(tmp_path)
    assert [p["id"] for p in plan["picks"]] == ["bravo", "foxtrot", "juliet", "golf", "kilo"]
    assert plan["quota"] == 5 and plan["badge_batch"]["waiting_for"].startswith("GitHub")
    assert {row["id"]: row["reason"] for row in plan["set_aside"]} == {"india": "niche 'Local business' does not fit"}
    assert not plan["done"]


def test_shortlist_puts_free_tiers_that_ask_more_after_the_plain_free_ones(tmp_path):
    added = tmp_path / "TERMS.json"
    added.write_text(json.dumps({"directories": [
        {**_directory("slowlane", dr=97), "free_terms": {"wait_days": 180, "nofollow": True, "checked_on": "2026-12-17"}},
        {**_directory("quickpass", dr=96), "free_terms": {"wait_days": 14}}]}))
    plan = _shortlist(tmp_path, (), (), "--directories", added, "--first", "20")
    picked = [p["id"] for p in plan["picks"]]
    # A short queue asks nothing more; a long queue with a nofollow link waits behind every plain free directory,
    # though it still comes before a directory whose free tier is not confirmed.
    assert picked[:5] == ["quickpass", "bravo", "foxtrot", "juliet", "golf"]
    assert picked[-3:] == ["echo", "slowlane", "charlie"]
    assert plan["picks"][0]["free_terms"] == {"wait_days": 14}
    assert plan["picks"][-2]["free_terms"] == {"wait_days": 180, "nofollow": True}


def test_shortlist_picks_directories_a_refill_added_from_the_web(tmp_path):
    added = tmp_path / "ADDED.json"
    added.write_text(json.dumps({"directories": [_directory("webfind", dr=92, niche="Added by a campaign")]}))
    plan = _shortlist(tmp_path, (), (), "--directories", added)
    # The plan names its catalog niches; a directory the researcher added for this product is never set aside.
    assert plan["picks"][0]["id"] == "webfind"
    assert "webfind" not in {row["id"] for row in plan["set_aside"]}


def test_shortlist_then_goes_three_a_day_and_parked_listings_give_their_place(tmp_path):
    listings = [_listing("bravo", "live", "2027-01-12T04:00:00+00:00"),
                _listing("foxtrot", "in_review", "2027-01-12T04:00:00+00:00"),
                _listing("juliet", "parked", "2027-01-13T03:00:00+00:00", next_step="needs_input"),
                _listing("golf", "waiting_approval", "2027-01-13T03:00:00+00:00"),
                _listing("kilo", "skipped", "2027-01-12T04:00:00+00:00", next_step="paid_only")]
    plan = _shortlist(tmp_path, listings, (), "--queued", "alpha", today="2027-01-13")
    # Day 2: three a day; golf (saved today) and alpha (card open) count, juliet parked does not.
    assert plan["quota"] == 3 and plan["new_today"] == 1
    assert [p["id"] for p in plan["picks"]] == ["hotel"]
    assert [p["id"] for p in plan["parked"]] == ["juliet"] and plan["parked"][0]["waits_on"] == "needs_input"
    assert plan["refill"]["needed"] and "directory-add" in plan["refill"]["ask"]


def test_shortlist_skips_listed_and_skipped_directories_and_flags_stuck_ones(tmp_path):
    existing = [{"directory": "bravo", "name": "Bravo", "listed": True, "url": "https://bravo.example/t"},
                {"directory": "foxtrot", "name": "Foxtrot", "listed": False, "skipped": "paid", "detail": "$49"}]
    listings = [_listing("juliet", "confirming", "2027-01-05T04:00:00+00:00")]
    plan = _shortlist(tmp_path, listings, existing, today="2027-01-12", started="2027-01-05")
    picked = [p["id"] for p in plan["picks"]]
    assert "bravo" not in picked and "foxtrot" not in picked
    assert {"id": "foxtrot", "reason": "skipped: paid ($49)"}.items() <= next(
        r for r in plan["set_aside"] if r["id"] == "foxtrot").items()
    assert plan["stuck"][0]["id"] == "juliet" and plan["stuck"][0]["days"] == 7
    assert plan["review_existing"] == []  # existing listings are reviewed once the new ones are done


def test_badge_directories_go_together_once_the_free_ones_are_done(tmp_path):
    done = [_listing(d, "live", "2027-01-02T04:00:00+00:00") for d in
            ("alpha", "bravo", "charlie", "echo", "foxtrot", "golf", "hotel", "juliet", "kilo")]
    existing = [{"directory": "india", "listed": True, "url": "https://india.example/t"}]
    plan = _shortlist(tmp_path, done, existing, "--badges", today="2027-01-20", started="2027-01-02")
    assert plan["picks"] == [] and plan["badge_batch"]["ready"]
    assert [d["id"] for d in plan["badge_batch"]["directories"]] == ["delta", "lima"]
    assert [r["id"] for r in plan["review_existing"]] == ["india"] and not plan["done"]
    reviewed = [{**existing[0], "reviewed_at": "2027-01-19T09:00:00+00:00"}]
    without = _shortlist(tmp_path, done, reviewed, "--refill-empty", today="2027-01-20", started="2027-01-02")
    # Without GitHub the badge directories wait, and the rest of the campaign is done.
    assert not without["badge_batch"]["ready"] and without["badge_batch"]["waiting_for"].startswith("GitHub")
    assert without["done"] and without["badge_left"] == 2
    # directory-list says GitHub is connected: the same batch, without a flag from the model.
    assert _shortlist(tmp_path, done, existing, today="2027-01-20", started="2027-01-02",
                      badges="github")["badge_batch"]["ready"]


def test_every_badge_directory_goes_in_the_one_pull_request(tmp_path):
    more = tmp_path / "MORE.json"
    more.write_text(json.dumps({"directories": [_directory(f"badge{n}", cost="free_with_badge") for n in range(12)]}))
    done = [_listing(d, "live", "2027-01-02T04:00:00+00:00") for d in
            ("alpha", "bravo", "charlie", "echo", "foxtrot", "golf", "hotel", "juliet", "kilo")]
    plan = _shortlist(tmp_path, done, (), "--directories", more, today="2027-01-20", started="2027-01-02", badges="github")
    assert len(plan["badge_batch"]["directories"]) == plan["badge_left"] == 14


def test_the_campaign_is_done_only_after_the_reviews_and_an_empty_refill(tmp_path):
    done = [_listing(d, "live", "2027-01-02T04:00:00+00:00") for d in
            ("alpha", "bravo", "charlie", "echo", "foxtrot", "golf", "hotel", "juliet", "kilo")]
    # Found on day 1: one outside the plan's niches, one only this campaign's own draft ran into. The launch board
    # and the campaign's own listing are records too, and nobody has to review those here.
    existing = [{"directory": "india", "listed": True, "url": "https://india.example/t", "how": "searched"},
                {"directory": "zulu", "name": "Zulu", "listed": True, "how": "searched"},
                {"directory": "kilo", "listed": True, "how": "OMA already submitted"},
                {"directory": "product-hunt", "listed": True, "how": "OMA already submitted"}]
    found = [*done[:-1], _listing("kilo", "already_listed", "2027-01-02T04:00:00+00:00")]

    def plan(records, *extra, listings=done):
        return _shortlist(tmp_path, listings, records, *extra, today="2027-01-20", started="2027-01-02")

    assert [r["id"] for r in plan(existing)["review_existing"]] == ["india", "zulu"]
    assert [r["id"] for r in plan(existing, listings=found)["review_existing"]] == ["india", "kilo", "zulu"]
    assert not plan(existing, "--refill-empty")["done"]
    reviewed = [{**entry, "reviewed_at": "2027-01-19T09:00:00+00:00"} for entry in existing]
    # Reviewed, but nobody has searched for more yet: the refill still comes first.
    assert not plan(reviewed)["done"] and plan(reviewed)["refill"]["needed"]
    finished = plan(reviewed, "--refill-empty")
    assert finished["done"] and finished["refill"] == {"needed": False, "ask": None}
    # A listing card that is still open is work left.
    assert not plan(reviewed, "--refill-empty", "--queued", "india")["done"]


def test_a_directory_with_a_direct_route_is_known_by_both_its_names(tmp_path):
    """A listing sent through a direct route is saved under the route's ID (`curlship`), the catalog says
    `curlship-com`. Every route's own catalog row must name it, or the directory is picked and drafted again."""
    routes = {route for route in DIRECTORY_ROUTES if not is_launch(route)}
    rows = [row for row in load_catalog()["directories"] if "automation" in row]
    assert {row["automation"]["platform"] for row in rows} == routes
    assert any(get_directory(route) is None for route in routes)  # the names do differ
    catalog = tmp_path / "ROUTED.json"
    catalog.write_text(json.dumps({"directories": rows}))
    ids = {row["id"] for row in rows}

    def picked(listings=(), existing=(), *extra):
        plan = _shortlist(tmp_path, listings, existing, "--directories", catalog, "--niche", "AI tools", "--niche",
                          "Dev tools", "--first", "100", "--daily", "100", *extra, badges="owner")
        return {row["id"] for row in plan["picks"]} & ids, plan

    assert picked()[0] == ids
    assert picked([_listing(route, "in_review") for route in routes])[0] == set()
    # Another campaign sent them, and this one's own search, which missed them, said "not listed".
    sent = [{"directory": route, "listed": True, "how": "OMA already submitted"} for route in routes]
    missed = [{"directory": did, "listed": False, "how": "searched"} for did in ids]
    others = [_listing(row["id"], "live", "2027-01-02T04:00:00+00:00") for row in DIRECTORIES["directories"]]
    again, plan = picked(others, [*sent, *missed])
    assert again == set() and {row["id"] for row in plan["review_existing"]} == routes
    # Left out by the plan, or on a card that isn't saved yet, under the route's name.
    named = [part for route in routes for part in ("--queued", route)]
    assert picked((), (), *named)[0] == set()


def test_the_owners_badge_choice_decides_where_badge_directories_go(tmp_path):
    done = [_listing(d, "live", "2027-01-02T04:00:00+00:00") for d in
            ("alpha", "bravo", "charlie", "echo", "foxtrot", "golf", "hotel", "juliet")]
    # The owner adds badges: badge directories are picked one by one after the others, with no pull request.
    owner = _shortlist(tmp_path, done, (), today="2027-01-20", started="2027-01-02", badges="owner")
    assert [p["id"] for p in owner["picks"]] == ["kilo", "delta", "lima"]
    assert not owner["badge_batch"]["ready"] and owner["badge_left"] == 0 and owner["badges"] == "owner"
    # The owner left them out: they are set aside and the campaign can finish.
    skip = _shortlist(tmp_path, done, (), today="2027-01-20", started="2027-01-02", badges="skip")
    assert [p["id"] for p in skip["picks"]] == ["kilo"]
    reasons = {row["id"]: row["reason"] for row in skip["set_aside"]}
    assert reasons["delta"] == reasons["lima"] == "badge: the owner chose to leave badge directories out"


def test_a_badge_the_form_read_found_makes_a_free_directory_a_badge_directory(tmp_path):
    existing = [{"directory": "bravo", "name": "Bravo", "listed": False, "badge": True,
                 "badge_rule": "Free once the Bravo badge is in the site's HTML"}]
    waiting = _shortlist(tmp_path, (), existing)
    assert "bravo" not in [p["id"] for p in waiting["picks"]] and waiting["badge_left"] == 3
    owner = _shortlist(tmp_path, (), existing, "--first", "20", badges="owner")
    bravo = next(p for p in owner["picks"] if p["id"] == "bravo")
    assert bravo["cost"] == "free_with_badge" and bravo["badge_rule"].startswith("Free once")
    # The publisher stopped it for its badge before GitHub was connected: it comes back with the badge batch.
    stopped = [_listing("bravo", "skipped", next_step="badge_only")]
    assert "bravo" not in [p["id"] for p in _shortlist(tmp_path, stopped, existing, "--first", "20")["picks"]]
    again = _shortlist(tmp_path, stopped, existing, "--first", "20", badges="owner")
    assert "bravo" in [p["id"] for p in again["picks"]]


def _page(tmp_path, did, html):
    pages = tmp_path / "pages"
    pages.mkdir(exist_ok=True)
    (pages / f"{did}.html").write_text(html)


def test_linkcheck_reads_saved_pages_and_tells_a_followed_link_from_a_nofollow_one(tmp_path):
    listings = [_listing("bravo", "live", listing_url="https://bravo.example/tools/tidewell", domain_rating=88),
                _listing("foxtrot", "submitted", listing_url="https://foxtrot.example/t/tidewell", domain_rating=70),
                _listing("golf", "live", listing_url="https://golf.example/p/tidewell"),
                _listing("hotel", "live", listing_url="https://hotel.example/go"),
                _listing("juliet", "waiting_approval")]
    _page(tmp_path, "bravo", '<a href="https://www.tidewell.example/?ref=bravo">Visit Tidewell</a>')
    _page(tmp_path, "foxtrot", '<a rel="nofollow ugc" href="https://tidewell.example/">Website</a>')
    _page(tmp_path, "golf", "<html><a href='/about'>About</a></html>")
    _page(tmp_path, "hotel", '<a href="/out?u=https%3A%2F%2Ftidewell.example%2F">Visit</a>')
    (tmp_path / "LISTINGS.json").write_text(json.dumps({"listings": listings}))
    (tmp_path / "PREV.json").write_text(json.dumps({"results": [{"directory": "golf", "status": "linked"}]}))
    run = _run(DESK / "linkcheck.py", "--product", "https://tidewell.example/", "--listings", tmp_path / "LISTINGS.json",
               "--html", tmp_path / "pages", "--previous", tmp_path / "PREV.json")
    assert run.returncode == 0, run.stderr
    links = json.loads(run.stdout)
    got = {r["directory"]: r for r in links["results"]}
    assert set(got) == {"bravo", "foxtrot", "golf", "hotel"}
    assert got["bravo"]["status"] == "linked" and got["bravo"]["dofollow"] and got["bravo"]["anchor"] == "Visit Tidewell"
    assert got["foxtrot"]["status"] == "linked" and not got["foxtrot"]["dofollow"]
    assert got["golf"]["status"] == "no_link" and got["golf"]["lost"]
    assert got["hotel"]["status"] == "linked_redirect"
    assert links["summary"]["lost"] == 1 and any("edit page" in a for a in links["summary"]["actions"])
    (tmp_path / "LINKS.json").write_text(run.stdout)
    existing = [{"directory": "kilo", "name": "Kilo", "listed": False, "skipped": "paid", "detail": "$29 once"}]
    (tmp_path / "EXISTING.json").write_text(json.dumps(existing))
    (tmp_path / "REF.json").write_text(json.dumps([{"source": "bravo.example", "visits": 31, "signups": 2},
                                                   {"source": "unrelated.example", "visits": 9, "signups": 0}]))
    report = _run(DESK / "report.py", "--listings", tmp_path / "LISTINGS.json", "--links", tmp_path / "LINKS.json",
                  "--existing", tmp_path / "EXISTING.json", "--referrals", tmp_path / "REF.json")
    assert report.returncode == 0, report.stderr
    week = json.loads(report.stdout)
    assert week["linked"] == 3 and week["dofollow"] == 1 and week["lost"] == ["golf"]
    assert week["by_tier"] == {"DR 70+": 2, "DR unknown": 1}
    assert week["referrals"]["by_directory"] == [{"directory": "bravo", "name": "Bravo", "visits": 31, "signups": 2}]
    assert week["paid_left_out"] == [{"directory": "kilo", "name": "Kilo", "price": "$29 once"}]
    assert any("31 visits, 2 signups" in line for line in week["note"])
    unmeasured = _run(DESK / "report.py", "--listings", tmp_path / "LISTINGS.json", "--links", tmp_path / "LINKS.json")
    assert any("no analytics tool connected" in line for line in json.loads(unmeasured.stdout)["note"])

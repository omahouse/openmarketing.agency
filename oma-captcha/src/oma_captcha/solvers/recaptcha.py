"""Google reCAPTCHA v2 (checkbox, and the invisible badge once it opens a puzzle).

Order, as the working open-source solvers do it: tick the box (a trusted browser often passes there) -> the audio
challenge, transcribed offline -> the picture grid, tile by tile with the vision model. "Try again later" means
Google stopped serving this browser puzzles for a while: report it, a later run passes."""

from __future__ import annotations

import base64
import time

from .. import audio
from ..browser import BrowserError
from ..detect import Challenge
from ..engine import Context, Outcome
from ..vision import VisionError
from . import grid

ANCHOR = "#recaptcha-anchor"
AUDIO_BUTTON = "#recaptcha-audio-button"
IMAGE_BUTTON = "#recaptcha-image-button"
AUDIO_INPUT = "#audio-response"
VERIFY = "#recaptcha-verify-button"
RELOAD = "#recaptcha-reload-button"
TILE = ".rc-imageselect-tile"


def _bframe(ctx: Context) -> tuple[Challenge | None, dict]:
    challenge = ctx.find("recaptcha")
    if challenge is None or "bframe" not in challenge.frames:
        return challenge, {}
    return challenge, ctx.facts(challenge.frames["bframe"]).get("recaptcha", {})


def _solve_audio(ctx: Context, frame: int, round_number: int) -> str:
    """Returns "" when the answer went in, else why audio can't be used."""
    _, facts = _bframe(ctx)
    if not facts.get("audio"):
        ctx.browser.click_in(ctx.tab, frame, AUDIO_BUTTON)
        ctx.wait(2.5)
        ctx.rescan()
        _, facts = _bframe(ctx)
    if facts.get("rateLimited"):
        return "rate-limited"
    source = facts.get("audioSrc") or ""
    if not source:
        return "no audio offered"
    try:
        clip = ctx.browser.fetch(ctx.tab, frame, source)
    except BrowserError:
        caught = ctx.browser.media(ctx.tab, kind="audio")
        if not caught:
            return "the audio could not be downloaded"
        clip = base64.b64decode(caught[-1]["data"])
    answer = audio.transcribe(clip)
    ctx.note(f"recaptcha audio round {round_number}: heard {answer!r}")
    if not answer:
        ctx.browser.click_in(ctx.tab, frame, RELOAD)
        ctx.wait(2)
        return ""
    ctx.browser.click_in(ctx.tab, frame, AUDIO_INPUT)
    ctx.browser.type_keys(ctx.tab, answer, delay=90)
    ctx.wait(0.4)
    ctx.browser.click_in(ctx.tab, frame, VERIFY)
    return ""


def _solve_pictures(ctx: Context, frame: int, facts: dict) -> str:
    if ctx.vision is None:
        return "no model to read the pictures"
    instruction = facts.get("desc") or ""
    target = grid.target_of(instruction)
    dynamic = "none left" in instruction.lower()
    tiles = grid.tile_boxes(ctx.browser.locate(ctx.tab, frame, TILE))
    if not tiles:
        return "no tiles found"
    try:
        if len(tiles) == 16:
            picks = grid.classify_cells(ctx, target, tiles, "recaptcha-cells")
        else:
            picks = grid.classify_tiles(ctx, target, tiles, "recaptcha-tiles")
    except VisionError as error:
        return f"the model could not read the pictures: {error}"
    ctx.note(f"recaptcha pictures: '{target}', {len(tiles)} tiles, picked {[p + 1 for p in picks]}")
    for index in picks:
        ctx.browser.click_in(ctx.tab, frame, TILE, index)
        ctx.wait(0.35)
    # "Click verify once there are none left": each picked tile fades into a new picture; check those again.
    rounds = 0
    while dynamic and picks and rounds < 6 and ctx.remaining() > 20:
        rounds += 1
        ctx.wait(4.5)
        fresh = grid.tile_boxes(ctx.browser.locate(ctx.tab, frame, TILE))
        if len(fresh) != len(tiles):
            break
        again = grid.classify_tiles(ctx, target, [fresh[i] for i in picks], f"recaptcha-new{rounds}")
        picks = [picks[i] for i in again]
        for index in picks:
            ctx.browser.click_in(ctx.tab, frame, TILE, index)
            ctx.wait(0.35)
    ctx.wait(0.6)
    ctx.browser.click_in(ctx.tab, frame, VERIFY)
    return ""


AUDIO_REFUSAL_HOURS = 6


def _refusal_file(ctx: Context):
    """Shared by this role's runs (beside the per-run evidence folders)."""
    return ctx.evidence.parent / "recaptcha-audio-refused"


def _audio_refused_lately(ctx: Context) -> bool:
    try:
        return time.time() - float(_refusal_file(ctx).read_text().strip()) < AUDIO_REFUSAL_HOURS * 3600
    except (OSError, ValueError):
        return False


def _remember_refusal(ctx: Context) -> None:
    try:
        _refusal_file(ctx).parent.mkdir(parents=True, exist_ok=True)
        _refusal_file(ctx).write_text(f"{time.time():.0f}\n")
    except OSError:
        pass


def _reset(ctx: Context) -> bool:
    """A fresh widget (after "try again later" on audio, or an expired puzzle): the page's own grecaptcha.reset()."""
    try:
        done = ctx.browser.evaluate(ctx.tab, "(() => { try { if (window.grecaptcha && grecaptcha.reset) "
                                             "{ grecaptcha.reset(); return true; } } catch (e) {} return false; })()")
    except BrowserError:
        done = False
    ctx.wait(2)
    ctx.rescan()
    return bool(done)


def solve(ctx: Context, challenge: Challenge) -> Outcome:
    """Audio first: one transcribed clip clears it, while a server address needs several picture rounds. But Google
    refuses audio to such addresses after a few tries ("try again later") for hours: once it has, pictures go first
    (when a model can read them) until the refusal is old."""
    if challenge.state == "checkbox":
        ctx.browser.click_in(ctx.tab, challenge.frames["anchor"], ANCHOR)
        ctx.wait(2.5)
        if ctx.wait_until_solved("recaptcha", 4):
            return Outcome("recaptcha", "solved", "checkbox")
    if ctx.vision is None:
        methods = ["audio"]
    elif _audio_refused_lately(ctx):
        methods = ["pictures", "audio"]
        ctx.note("recaptcha: Google refused audio here lately; pictures first")
    else:
        methods = ["audio", "pictures"]
    method, picture_rounds, resets, ticks = methods[0], 0, 0, 0
    for round_number in range(1, 13):
        if ctx.remaining() < 10:
            break
        current, facts = _bframe(ctx)
        if current is None or current.solved:
            return Outcome("recaptcha", "solved", method, rounds=round_number - 1)
        ctx.note(f"recaptcha round {round_number} ({method}): {current.state}, audio={bool(facts.get('audio'))} "
                 f"pictures={bool(facts.get('image'))} error={facts.get('error') or '-'}")
        if current.state == "checkbox":                  # the puzzle closed or expired: tick again
            ticks += 1
            if ticks > 3:
                break
            ctx.browser.click_in(ctx.tab, current.frames["anchor"], ANCHOR)
            ctx.wait(2.5)
            continue
        if current.state != "open":
            ctx.wait(2)
            ctx.rescan()
            continue
        frame = current.frames["bframe"]
        if facts.get("rateLimited"):
            _remember_refusal(ctx)
            if "audio" in methods:
                methods.remove("audio")
            if not methods or resets >= 2:
                return Outcome("recaptcha", "unsolved", method, "Google says try again later: it stopped serving this "
                               "browser puzzles for now", rounds=round_number)
            resets += 1
            method = methods[0]
            ctx.note("recaptcha: audio refused (try again later); a fresh widget for the pictures")
            _reset(ctx)
            continue
        if method == "audio":
            problem = _solve_audio(ctx, frame, round_number)
            if problem:
                ctx.note(f"recaptcha audio unavailable: {problem}")
                if problem == "rate-limited":
                    _remember_refusal(ctx)
                methods = [m for m in methods if m != "audio"]
                if not methods:
                    return Outcome("recaptcha", "unsolved", "audio", problem, rounds=round_number)
                method = methods[0]
                ctx.rescan()
                continue
        else:
            if facts.get("audio") and not facts.get("image"):
                ctx.browser.click_in(ctx.tab, frame, IMAGE_BUTTON)
                ctx.wait(2)
                ctx.rescan()
                current, facts = _bframe(ctx)
            problem = _solve_pictures(ctx, frame, facts)
            picture_rounds += 1
            if problem:
                ctx.note(f"recaptcha pictures: {problem}")
            if problem or picture_rounds >= 7:
                methods = [m for m in methods if m != "pictures"]
                if not methods:
                    return Outcome("recaptcha", "unsolved", "pictures", problem or "not accepted in 7 picture rounds",
                                   rounds=round_number)
                method = methods[0]
                current, facts = _bframe(ctx)
                if not facts.get("audio") and current is not None and current.state == "open":
                    ctx.browser.click_in(ctx.tab, frame, AUDIO_BUTTON)
                    ctx.wait(2)
        ctx.wait(3)
        if ctx.solved_now("recaptcha"):
            return Outcome("recaptcha", "solved", method, rounds=round_number)
    return Outcome("recaptcha", "unsolved", method, "not accepted in 12 rounds", rounds=12)

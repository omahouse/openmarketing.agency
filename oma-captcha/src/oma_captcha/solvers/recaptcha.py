"""Google reCAPTCHA v2 (checkbox, and the invisible badge once it opens a puzzle).

Order, as the working open-source solvers do it: tick the box (a trusted browser often passes there) -> the audio
challenge, transcribed offline -> the picture grid, tile by tile with the vision model. "Try again later" means
Google stopped serving this browser puzzles for a while: report it, a later run passes."""

from __future__ import annotations

import base64

from .. import audio
from ..browser import BrowserError
from ..detect import Challenge
from ..engine import Context, Outcome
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
    ctx.note(f"recaptcha audio round {round_number}: heard {len(answer.split())} words")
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
    if len(tiles) == 16:
        picks = grid.classify_cells(ctx, target, tiles, "recaptcha-cells")
    else:
        picks = grid.classify_tiles(ctx, target, tiles, "recaptcha-tiles")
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


def solve(ctx: Context, challenge: Challenge) -> Outcome:
    if challenge.state == "checkbox":
        ctx.browser.click_in(ctx.tab, challenge.frames["anchor"], ANCHOR)
        ctx.wait(2.5)
        if ctx.wait_until_solved("recaptcha", 4):
            return Outcome("recaptcha", "solved", "checkbox")
    audio_blocked = ""
    for round_number in range(1, 9):
        if ctx.remaining() < 10:
            break
        current, facts = _bframe(ctx)
        if current is None or current.solved:
            return Outcome("recaptcha", "solved", "audio" if not audio_blocked else "pictures", rounds=round_number - 1)
        if current.state != "open":
            ctx.wait(2)
            ctx.rescan()
            continue
        frame = current.frames["bframe"]
        if facts.get("rateLimited") and audio_blocked:
            return Outcome("recaptcha", "unsolved", "audio", "Google says try again later: it stopped serving this "
                           "browser puzzles for now", rounds=round_number)
        if not audio_blocked:
            audio_blocked = _solve_audio(ctx, frame, round_number)
            if audio_blocked:
                ctx.note(f"recaptcha audio unavailable: {audio_blocked}")
                ctx.rescan()
                current, facts = _bframe(ctx)
                if facts.get("audio") and not facts.get("rateLimited"):
                    ctx.browser.click_in(ctx.tab, frame, IMAGE_BUTTON)
                    ctx.wait(2)
                elif facts.get("rateLimited"):
                    return Outcome("recaptcha", "unsolved", "audio", "Google says try again later: it stopped "
                                   "serving this browser puzzles for now", rounds=round_number)
                continue
        else:
            problem = _solve_pictures(ctx, frame, facts)
            if problem:
                return Outcome("recaptcha", "unsolved", "pictures", problem, rounds=round_number)
        ctx.wait(3)
        if ctx.solved_now("recaptcha"):
            return Outcome("recaptcha", "solved", "pictures" if audio_blocked else "audio", rounds=round_number)
    return Outcome("recaptcha", "unsolved", "pictures" if audio_blocked else "audio", "not accepted in 8 rounds", rounds=8)

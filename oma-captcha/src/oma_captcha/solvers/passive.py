"""Checks a real browser clears by itself or with one trusted gesture: Cloudflare (Turnstile and its full-page
check), proof-of-work widgets (Friendly Captcha, ALTCHA, Cap), HUMAN/PerimeterX press-and-hold, and score-only
reCAPTCHA v3/Enterprise (nothing to solve: the page's own script scores the browser)."""

from __future__ import annotations

import random

from ..browser import BrowserError
from ..detect import Challenge
from ..engine import Context, Outcome


def _turnstile_point(ctx: Context, challenge: Challenge) -> tuple[float, float] | None:
    """The checkbox inside the Turnstile widget. Its frame keeps the box behind a closed shadow root, so when the
    frame can't show it, aim where Turnstile always draws it: about 30 px in from the left, vertically centred."""
    if challenge.frames.get("widget") is not None:
        try:
            for item in ctx.browser.locate(ctx.tab, challenge.frames["widget"], "input[type=checkbox], label.cb-lb"):
                if item.get("visible") and item.get("box"):
                    box = item["box"]
                    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        except BrowserError:
            pass
    box = challenge.box
    if box is None or box.width < 30:
        return None
    return box.x + min(30.0, box.width * 0.1) + random.uniform(-3, 3), box.y + box.height / 2 + random.uniform(-3, 3)


def turnstile(ctx: Context, challenge: Challenge) -> Outcome:
    # Managed and invisible widgets usually pass alone in a trusted browser: give them a moment first.
    if ctx.wait_until_solved("turnstile", 7):
        return Outcome("turnstile", "solved", "passed by itself")
    for attempt in range(1, 4):
        current = ctx.find("turnstile")
        if current is None or current.solved:
            return Outcome("turnstile", "solved", "passed by itself", rounds=attempt)
        point = _turnstile_point(ctx, current)
        if point is None:
            ctx.wait(3)
            ctx.rescan()
            continue
        ctx.human_click(*point)
        if ctx.wait_until_solved("turnstile", 12):
            return Outcome("turnstile", "solved", "checkbox", rounds=attempt)
    return Outcome("turnstile", "unsolved", "checkbox", "Cloudflare kept the check after three clicks", rounds=3)


def cloudflare(ctx: Context, challenge: Challenge) -> Outcome:
    """The full-page "Just a moment..." check: it usually passes alone, else it shows a Turnstile box (clicked once
    it is there). When it neither passes nor shows a box, Cloudflare has judged this browser: report it in time."""
    clicked = False
    for _ in range(10):
        if ctx.remaining() < 8:
            break
        ctx.rescan()
        if ctx.find("cloudflare") is None:
            return Outcome("cloudflare", "solved", "checkbox" if clicked else "passed by itself")
        widget = ctx.find("turnstile")
        if widget is not None and not widget.solved and widget.box is not None and not clicked:
            ctx.wait(2)                                    # let it draw its checkbox
            point = _turnstile_point(ctx, widget)
            if point is not None:
                ctx.note("cloudflare: clicking its Turnstile box")
                ctx.human_click(*point)
                clicked = True
                ctx.wait(6)
                continue
        ctx.wait(3)
    ctx.rescan()
    if ctx.find("cloudflare") is None:
        return Outcome("cloudflare", "solved", "checkbox" if clicked else "passed by itself")
    return Outcome("cloudflare", "unsolved", "checkbox" if clicked else "waited",
                   "Cloudflare's page check did not let this browser through" +
                   ("" if clicked else " and never showed a box to click"))


POW_BUTTONS = {"friendly": ".frc-button, .frc-container button", "altcha": "altcha-widget input[type=checkbox], .altcha-checkbox input",
               "cap": "cap-widget"}


def proof_of_work(ctx: Context, challenge: Challenge) -> Outcome:
    """The widget computes its answer itself; some only start once ticked."""
    if ctx.wait_until_solved(challenge.kind, 4):
        return Outcome(challenge.kind, "solved", "computed by itself")
    try:
        ctx.browser.click_in(ctx.tab, challenge.frame, POW_BUTTONS.get(challenge.kind, "button"))
    except BrowserError:
        if challenge.box:
            ctx.human_click(*challenge.box.at(0.12, 0.5))
    if ctx.wait_until_solved(challenge.kind, 40, every=2.5):
        return Outcome(challenge.kind, "solved", "started and computed")
    return Outcome(challenge.kind, "unsolved", "waited", "the proof-of-work widget did not finish in 40 s")


def press_and_hold(ctx: Context, challenge: Challenge) -> Outcome:
    """HUMAN (PerimeterX): press the button and keep holding while its bar fills (about 6-12 s)."""
    for attempt, hold in enumerate((10500, 14500), start=1):
        items = ctx.browser.locate(ctx.tab, challenge.frame, "#px-captcha")
        box = next((item["box"] for item in items if item.get("visible") and item.get("box")), None)
        if box is None:
            return Outcome("perimeterx", "solved", "gone", rounds=attempt)
        x = box["x"] + box["width"] * random.uniform(0.4, 0.6)
        y = box["y"] + box["height"] * random.uniform(0.4, 0.6)
        ctx.browser.mouse(ctx.tab, [
            {"type": "move", "x": x + random.uniform(-60, 60), "y": y + random.uniform(40, 90), "steps": 5},
            {"type": "move", "x": x, "y": y, "steps": 14},
            {"type": "wait", "ms": random.randint(150, 300)},
            {"type": "down"}, {"type": "wait", "ms": hold}, {"type": "up"},
        ])
        if ctx.wait_until_solved("perimeterx", 8):
            return Outcome("perimeterx", "solved", "press and hold", rounds=attempt)
    return Outcome("perimeterx", "unsolved", "press and hold", "the hold did not pass twice")


def score_only(ctx: Context, challenge: Challenge) -> Outcome:
    return Outcome(challenge.kind, "score", "nothing to solve",
                   "score-based: the page's own script rates the browser when the form is sent")

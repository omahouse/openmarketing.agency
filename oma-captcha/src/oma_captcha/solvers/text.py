"""Classic text CAPTCHAs: a distorted-text image next to an input. Read offline with ddddocr; the vision model
gives a second reading when the first looks wrong. The answer is typed in; the form's own submit checks it."""

from __future__ import annotations

from .. import imaging, readers
from ..browser import Box
from ..detect import Challenge
from ..engine import Context, Outcome


def solve(ctx: Context, challenge: Challenge) -> Outcome:
    image_box = Box.of((challenge.facts.get("image") or {}).get("box"))
    input_box = Box.of((challenge.facts.get("input") or {}).get("box"))
    if image_box is None or input_box is None:
        return Outcome("text", "unsolved", "ocr", "no image and answer field side by side")
    screen, scale = ctx.screen()
    picture = imaging.crop(screen, image_box, scale)
    ctx.save("text", picture)
    png = imaging.to_png(picture)
    answer = ""
    try:
        answer = readers.read_text(png)
    except Exception as error:   # the OCR model failing to load is not a reason to skip the vision reading
        ctx.note(f"ocr failed: {error}")
    if (len(answer) < 3 or len(answer) > 10) and ctx.vision is not None:
        second = "".join(ch for ch in ctx.vision.read_text(png) if ch.isalnum())
        ctx.note(f"text: ocr gave {len(answer)} characters, vision gave {len(second)}")
        answer = second or answer
    if not answer:
        return Outcome("text", "unsolved", "ocr", "nothing readable in the image")
    ctx.human_click(*input_box.center)
    ctx.browser.press(ctx.tab, "Control+a")
    ctx.browser.type_keys(ctx.tab, answer, delay=110)
    return Outcome("text", "filled", "ocr", f"typed {len(answer)} characters")


def mtcaptcha(ctx: Context, challenge: Challenge) -> Outcome:
    """MTCaptcha: distorted text inside its own frame. It checks the answer as it is typed and fills its own token when
    right; a wrong answer brings a new picture, so read and type again."""
    for attempt in range(1, 4):
        current = ctx.find("mtcaptcha") or challenge
        if current.solved:
            return Outcome("mtcaptcha", "solved", "ocr", rounds=attempt - 1)
        if not current.facts.get("image"):
            return Outcome("mtcaptcha", "unsolved", "ocr", "its picture and answer field were not found")
        typed = solve(ctx, current)
        ctx.note(f"mtcaptcha round {attempt}: {typed.detail}")
        if typed.status != "filled":
            return Outcome("mtcaptcha", "unsolved", "ocr", typed.detail, rounds=attempt)
        ctx.browser.press(ctx.tab, "Enter")
        if ctx.wait_until_solved("mtcaptcha", 6):
            return Outcome("mtcaptcha", "solved", "ocr", rounds=attempt)
        ctx.rescan()
    return Outcome("mtcaptcha", "unsolved", "ocr", "three readings were refused", rounds=3)

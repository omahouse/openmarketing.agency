"""hCaptcha: tick the box (often enough in a trusted browser), then each round of its puzzle. Picture grids
("click each image containing a bicycle") are classified tile by tile; area-select, drag-and-drop and multiple-choice
rounds go to the vision loop, as hcaptcha-challenger's multimodal agent does them."""

from __future__ import annotations

from ..detect import Challenge
from ..engine import Context, Outcome
from . import grid, visual

CHECKBOX = "#checkbox"
TASK = ".task-image, .task-grid .task, .challenge-view .task"
SUBMIT = ".button-submit"


def solve(ctx: Context, challenge: Challenge) -> Outcome:
    if challenge.state == "checkbox":
        ctx.browser.click_in(ctx.tab, challenge.frames["checkbox"], CHECKBOX)
        if ctx.wait_until_solved("hcaptcha", 5):
            return Outcome("hcaptcha", "solved", "checkbox")
    for round_number in range(1, 9):
        if ctx.remaining() < 10:
            break
        ctx.rescan()
        current = ctx.find("hcaptcha")
        if current is None or current.solved:
            return Outcome("hcaptcha", "solved", "pictures", rounds=round_number - 1)
        if current.state != "open":
            ctx.wait(2)
            continue
        frame = current.frames["challenge"]
        facts = ctx.facts(frame).get("hcaptcha", {})
        prompt = facts.get("prompt") or ""
        tiles = grid.tile_boxes(ctx.browser.locate(ctx.tab, frame, TASK)) if facts.get("tasks", 0) >= 4 else []
        if tiles and ctx.vision is not None:
            target = grid.target_of(prompt)
            picks = grid.classify_tiles(ctx, target, tiles, f"hcaptcha-r{round_number}")
            ctx.note(f"hcaptcha: '{target}', {len(tiles)} tiles, picked {[p + 1 for p in picks]}")
            for index in picks:
                ctx.browser.click_in(ctx.tab, frame, TASK, index)
                ctx.wait(0.3)
            ctx.wait(0.5)
            ctx.browser.click_in(ctx.tab, frame, SUBMIT)
        else:
            outcome = visual.visual(ctx, current, rounds=1,
                                    instruction=f"It is an hCaptcha round. Its instruction reads: {prompt!r}.")
            if outcome.status == "solved":
                return Outcome("hcaptcha", "solved", "vision", rounds=round_number)
            if ctx.vision is None or "no action" in outcome.detail or "no usable" in outcome.detail:
                return Outcome("hcaptcha", "unsolved", "vision", outcome.detail, rounds=round_number)
        ctx.wait(2.5)
    ctx.rescan()
    current = ctx.find("hcaptcha")
    if current is None or current.solved:
        return Outcome("hcaptcha", "solved", "pictures", rounds=8)
    return Outcome("hcaptcha", "unsolved", "pictures", "not accepted in 8 rounds", rounds=8)

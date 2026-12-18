"""Any picture puzzle without a dedicated solver (Arkose/FunCaptcha games, AWS WAF, Yandex, Tencent, DataDome and
other sliders, Lemin, Procaptcha, unknown widgets), and the fallback for the hosted ones: show the model the
puzzle, carry out the pointer actions it names, check, repeat. Drags use a hand-like path."""

from __future__ import annotations

import math

from .. import imaging
from ..browser import Box, BrowserError
from ..detect import Challenge
from ..engine import Context, Outcome, region_of
from ..readers import drag_path

INSTRUCTIONS = {
    "arkose": "It is an Arkose/FunCaptcha game (for example: rotate the animal upright, pick the matching image, "
              "use the arrows): use the arrows or click the right picture.",
    "awswaf": "It is an AWS WAF check: pick the matching images, then confirm.",
    "datadome": "It is a DataDome check, usually a slider: drag the piece into the gap it fits.",
    "tencent": "It is a Tencent check, usually a slider: drag the piece into the gap it fits.",
    "yandex": "It is a Yandex SmartCaptcha: click the shapes in the order shown, or as the instruction says.",
    "slider": "It is a slider: drag the handle (to the end, or until the piece fits the gap).",
    "geetest": "It is a GeeTest check: click the icons or words in the order shown, or drag the piece into its gap.",
    "lemin": "It is a Lemin cropped puzzle: drag the piece where it fits.",
    "procaptcha": "It is a Procaptcha image check: pick the matching images, then submit.",
}


def to_viewport(region: Box, point) -> tuple[float, float]:
    x, y = float(point[0]), float(point[1])
    return region.x + region.width * min(max(x, 0), 1000) / 1000, region.y + region.height * min(max(y, 0), 1000) / 1000


def drag(ctx: Context, start: tuple[float, float], end: tuple[float, float]) -> None:
    """A hand-like drag along the line from start to end (rotated version of the slider path)."""
    dx, dy = end[0] - start[0], end[1] - start[1]
    distance = math.hypot(dx, dy)
    angle = math.atan2(dy, dx)
    steps = drag_path(start, distance)
    cos, sin = math.cos(angle), math.sin(angle)
    for step in steps:
        if step["type"] == "move":
            rx, ry = step["x"] - start[0], step["y"] - start[1]
            step["x"] = round(start[0] + rx * cos - ry * sin, 1)
            step["y"] = round(start[1] + rx * sin + ry * cos, 1)
    ctx.browser.mouse(ctx.tab, steps)


def act(ctx: Context, region: Box, plan: dict) -> int:
    done = 0
    for action in plan.get("actions") or []:
        if not isinstance(action, dict):
            continue
        if isinstance(action.get("click"), (list, tuple)) and len(action["click"]) == 2:
            ctx.human_click(*to_viewport(region, action["click"]))
            ctx.wait(0.4)
        elif isinstance(action.get("drag"), (list, tuple)) and len(action["drag"]) == 2:
            drag(ctx, to_viewport(region, action["drag"][0]), to_viewport(region, action["drag"][1]))
            ctx.wait(0.6)
        elif isinstance(action.get("type"), str) and action["type"].strip():
            ctx.browser.type_keys(ctx.tab, action["type"].strip())
        else:
            continue
        done += 1
    submit = plan.get("submit")
    if isinstance(submit, (list, tuple)) and len(submit) == 2:
        ctx.wait(0.5)
        ctx.human_click(*to_viewport(region, submit))
        done += 1
    return done


def visual(ctx: Context, challenge: Challenge, *, rounds: int = 6, instruction: str = "") -> Outcome:
    if ctx.vision is None:
        return Outcome(challenge.kind, "unsolved", "vision", "no model is configured to read the puzzle")
    hint = instruction or INSTRUCTIONS.get(challenge.kind, "")
    for round_number in range(1, rounds + 1):
        if ctx.remaining() < 20:
            return Outcome(challenge.kind, "unsolved", "vision", "out of time", rounds=round_number - 1)
        current = ctx.find(challenge.kind) or challenge
        if current.solved:
            return Outcome(challenge.kind, "solved", "vision", rounds=round_number - 1)
        region = region_of(ctx, current)
        if region is None:
            return Outcome(challenge.kind, "unsolved", "vision", "the puzzle is not on screen")
        screen, scale = ctx.screen()
        picture = imaging.crop(screen, region, scale)
        ctx.save(f"{challenge.kind}-r{round_number}", picture)
        try:
            plan = ctx.vision.plan(hint, imaging.to_png(imaging.ruler(picture)))
        except Exception as error:
            return Outcome(challenge.kind, "unsolved", "vision", f"model: {error}", rounds=round_number)
        if not plan:
            return Outcome(challenge.kind, "unsolved", "vision", "the model gave no usable answer", rounds=round_number)
        if plan.get("done"):
            ctx.rescan()
            current = ctx.find(challenge.kind)
            if current is None or current.solved:
                return Outcome(challenge.kind, "solved", "vision", rounds=round_number)
        try:
            acted = act(ctx, region, plan)
        except BrowserError as error:
            return Outcome(challenge.kind, "unsolved", "vision", f"browser: {error}", rounds=round_number)
        if not acted:
            return Outcome(challenge.kind, "unsolved", "vision", "the model named no action", rounds=round_number)
        ctx.wait(2.5)
        ctx.rescan()
        current = ctx.find(challenge.kind)
        if current is None or current.solved:
            return Outcome(challenge.kind, "solved", "vision", rounds=round_number)
    return Outcome(challenge.kind, "unsolved", "vision", f"still there after {rounds} rounds", rounds=rounds)

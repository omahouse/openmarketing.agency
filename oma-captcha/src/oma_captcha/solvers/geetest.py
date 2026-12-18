"""GeeTest (v3 and v4 adaptive): the slider puzzle is matched offline, the piece against the background, then
dragged along a hand-like path. Icon and word-order variants go to the vision loop."""

from __future__ import annotations

import io
import urllib.request

from PIL import Image

from .. import readers
from ..browser import Box, BrowserError
from ..detect import Challenge
from ..engine import Context, Outcome
from . import visual

BG = ".geetest_bg, .geetest_canvas_bg"
SLICE = ".geetest_slice_bg, .geetest_slice, .geetest_canvas_slice"
BUTTON = ".geetest_btn, .geetest_slider_button"
# The "Click to verify" button both versions show first; the puzzle panel opens only after it is pressed.
OPENER = ".geetest_btn_click, .geetest_radar_tip, .geetest_radar_btn"


def _download(ctx: Context, frame: int, url: str) -> bytes | None:
    if not url:
        return None
    if url.startswith("//"):
        url = "https:" + url
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
            return r.read()
    except (OSError, ValueError):
        try:
            return ctx.browser.fetch(ctx.tab, frame, url)
        except BrowserError:
            return None


def _first_box(ctx: Context, frame: int, selector: str) -> Box | None:
    for item in ctx.browser.locate(ctx.tab, frame, selector):
        box = Box.of(item.get("box"))
        if box is not None and item.get("visible"):
            return box
    return None


def _left_margin(png: bytes) -> int:
    """Transparent columns on the piece image's left: the matcher measures from the opaque part."""
    image = Image.open(io.BytesIO(png))
    if image.mode != "RGBA":
        return 0
    alpha = image.getchannel("A")
    bbox = alpha.getbbox()
    return bbox[0] if bbox else 0


def solve(ctx: Context, challenge: Challenge) -> Outcome:
    drags, opened = 0, 0
    for attempt in range(1, 6):
        ctx.rescan()
        current = ctx.find("geetest")
        if current is None or current.solved:
            return Outcome("geetest", "solved", "slider", rounds=attempt - 1)
        facts = ctx.facts(current.frame).get("geetest", {})
        frame = current.frame
        bg_box, slice_box, button = (_first_box(ctx, frame, BG), _first_box(ctx, frame, SLICE),
                                     _first_box(ctx, frame, BUTTON))
        if not (bg_box and button):
            opener = _first_box(ctx, frame, OPENER)
            if opener is not None and opened < 2:
                opened += 1
                ctx.note("geetest: pressing its verify button to open the puzzle")
                ctx.human_click(*opener.center)
                ctx.wait(2.5)
                continue
            if facts.get("panel"):
                return visual.visual(ctx, current, rounds=4)   # icon / word-order variants
            ctx.wait(2)
            continue
        background = _download(ctx, frame, facts.get("bg", ""))
        piece = _download(ctx, frame, facts.get("slice", ""))
        distance = None
        if background and piece:
            gap = readers.gap_from_piece(piece, background)
            natural = Image.open(io.BytesIO(background)).width
            if gap is not None and natural:
                scale = bg_box.width / natural
                start = (slice_box.x - bg_box.x) if slice_box else 0.0
                distance = (gap - _left_margin(piece)) * scale - start
        if distance is None:
            # No images to download (v3 canvas): find the hole's shadow in a picture of the panel.
            shot, _ = ctx.browser.shot(ctx.tab, clip=bg_box)
            image = Image.open(io.BytesIO(shot))
            shift = (slice_box.width if slice_box else bg_box.width * 0.18) * image.width / bg_box.width
            gap = readers.gap_from_shadow(shot, start=int(shift))
            if gap is not None:
                distance = gap * bg_box.width / image.width
        if distance is None or distance < 5:
            return Outcome("geetest", "unsolved", "slider", "could not find the gap", rounds=attempt)
        drags += 1
        ctx.note(f"geetest: drag {distance:.0f}px")
        ctx.save("geetest-before-drag", ctx.screen()[0])
        ctx.browser.mouse(ctx.tab, readers.drag_path(button.center, distance))
        if ctx.wait_until_solved("geetest", 5):
            return Outcome("geetest", "solved", "slider", rounds=attempt)
        ctx.wait(2)   # a miss shows the puzzle again after a moment
        if drags >= 3:
            break
    if not drags:
        return Outcome("geetest", "unsolved", "slider", "the puzzle never opened", rounds=opened)
    return Outcome("geetest", "unsolved", "slider", f"{drags} drags missed", rounds=drags)

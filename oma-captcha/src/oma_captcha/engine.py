"""The solve loop: scan the page, take the most blocking unsolved challenge, run its solver, scan again."""

from __future__ import annotations

import json
import random
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

from PIL import Image

from . import imaging
from .browser import Box, Browser, BrowserError
from .detect import Challenge, classify, summary, viewport_size
from .vision import Vision

# How many times one kind may be attempted in one run before the run reports it unsolved.
MAX_TRIES = {"recaptcha": 2, "hcaptcha": 2, "turnstile": 2, "cloudflare": 2, "geetest": 3, "text": 1}


@dataclass
class Outcome:
    kind: str
    status: str            # solved | filled | unsolved | score | waiting
    method: str = ""
    detail: str = ""
    rounds: int = 0


@dataclass
class Context:
    browser: Browser
    tab: str
    vision: Vision | None
    deadline: float
    evidence: Path
    notes: list[str] = field(default_factory=list)
    scan: dict = field(default_factory=dict)
    challenges: list[Challenge] = field(default_factory=list)
    shots: int = 0

    def remaining(self) -> float:
        return self.deadline - time.monotonic()

    def note(self, text: str) -> None:
        self.notes.append(f"{time.strftime('%H:%M:%S')} {text}")

    def rescan(self) -> list[Challenge]:
        self.scan = self.browser.scan(self.tab)
        self.challenges = classify(self.scan)
        return self.challenges

    def find(self, kind: str) -> Challenge | None:
        return next((c for c in self.challenges if c.kind == kind), None)

    def facts(self, frame: int) -> dict:
        for item in self.scan.get("frames", []):
            if int(item.get("index", -1)) == frame:
                return item.get("facts") or {}
        return {}

    def viewport_width(self) -> float:
        return viewport_size(self.scan)[0]

    def screen(self) -> tuple[Image.Image, float]:
        image = imaging.load(self.browser.screenshot(self.tab))
        return image, imaging.scale_of(image, self.viewport_width())

    def save(self, name: str, image: bytes | Image.Image) -> None:
        try:
            self.evidence.mkdir(parents=True, exist_ok=True)
            self.shots += 1
            data = imaging.to_png(image) if isinstance(image, Image.Image) else image
            (self.evidence / f"{self.shots:02d}-{name}.png").write_bytes(data)
        except OSError:
            pass

    def wait(self, seconds: float) -> None:
        time.sleep(max(0.0, min(seconds, self.remaining())))

    def human_click(self, x: float, y: float) -> None:
        """Approach the point along a short path, pause, click: trusted native events through Camoufox."""
        ox, oy = x + random.uniform(-90, 90), y + random.uniform(30, 110)
        self.browser.mouse(self.tab, [
            {"type": "move", "x": round(ox, 1), "y": round(oy, 1), "steps": 4},
            {"type": "move", "x": round(x + random.uniform(-2, 2), 1), "y": round(y + random.uniform(-2, 2), 1),
             "steps": random.randint(10, 18)},
            {"type": "wait", "ms": random.randint(90, 220)},
            {"type": "click", "x": round(x, 1), "y": round(y, 1), "delay": random.randint(50, 110)},
        ])

    def solved_now(self, kind: str) -> bool:
        self.rescan()
        challenge = self.find(kind)
        return challenge is None or challenge.solved

    def wait_until_solved(self, kind: str, seconds: float, every: float = 1.5) -> bool:
        end = time.monotonic() + min(seconds, max(0.0, self.remaining()))
        while True:
            if self.solved_now(kind):
                return True
            if time.monotonic() >= end:
                return False
            self.wait(every)


@dataclass
class Report:
    status: str                         # solved | no_captcha | score_only | blocked | unsolved
    url: str
    seconds: float
    found: list[dict]
    left: list[dict]
    attempts: list[dict]
    next: str
    evidence: str
    notes: list[str]

    def to_json(self) -> str:
        return json.dumps(asdict(self), indent=2)


def _next_step(status: str, left: list[Challenge], attempts: list[Outcome]) -> str:
    if status == "solved":
        if any(a.status == "filled" for a in attempts):
            return ("The check's answer is typed in. Submit the form now; if the page says the answer was wrong, run "
                    "the solver again on the new image.")
        return "Cleared. Submit the form now: a solved check expires in about two minutes."
    if status == "no_captcha":
        return "No human check is on this page. Carry on."
    if status == "score_only":
        return ("Only a score-based check is on the page (no puzzle to solve). Submit; if the site refuses, its trust "
                "in this browser is low: hold the task and try again later.")
    if status == "blocked":
        reason = next((c.facts.get("reason") for c in left if c.kind == "blocked"), "") or "a firewall block page"
        return (f"The site refuses this browser outright (\"{reason}\"). That is a firewall block, not a check: there "
                "is nothing to solve, and a person can't clear it from OMA's browser either. Don't retry now or hand it "
                "to the person; leave this site and try it again in a day or more.")
    names = ", ".join(sorted({c.kind for c in left})) or "the check"
    reasons = "; ".join(f"{a.kind}: {a.detail}" for a in attempts if a.status == "unsolved" and a.detail)
    return (f"OMA's solver could not clear {names}" + (f" ({reasons})" if reasons else "") +
            ". Go on with the CAPTCHA steps: hold the task and try again later, or hand the check to the person.")


def out_of_time(ctx: Context, started: float) -> Report:
    """The report when a solver call blocked past the run's time: what was found, and the last thing it did."""
    left = [c for c in ctx.challenges if not c.solved and c.state not in ("score", "blocked")]
    last = ctx.notes[-1][9:] if ctx.notes else "the first look at the page"
    names = ", ".join(sorted({c.kind for c in left})) or "the check"
    return Report(status="unsolved", url=str(ctx.scan.get("url", "")), seconds=round(time.monotonic() - started, 1),
                  found=summary(ctx.challenges), left=summary(left), attempts=[],
                  next=(f"OMA's solver ran out of time on {names} (stuck after: {last}). Go on with the CAPTCHA steps: "
                        "hold the task and try again later, or hand the check to the person."),
                  evidence=str(ctx.evidence), notes=ctx.notes[-40:] + [f"{time.strftime('%H:%M:%S')} out of time"])


def solve(ctx: Context, kinds: set[str] | None = None) -> Report:
    from .solvers import SOLVERS   # the solvers import this module

    started = time.monotonic()
    found = ctx.rescan()
    first = summary(found)
    attempts: list[Outcome] = []
    tries: dict[str, int] = {}
    done: set[str] = set()

    while ctx.remaining() > 4:
        pending = [c for c in ctx.challenges if not c.solved and c.state not in ("score", "blocked")
                   and c.kind not in done and (not kinds or c.kind in kinds)]
        if not pending:
            break
        challenge = pending[0]
        tries[challenge.kind] = tries.get(challenge.kind, 0) + 1
        if tries[challenge.kind] > MAX_TRIES.get(challenge.kind, 2):
            done.add(challenge.kind)
            continue
        solver = SOLVERS.get(challenge.kind) or SOLVERS["generic"]
        ctx.note(f"{challenge.kind}: {challenge.state} in frame {challenge.frame}")
        try:
            outcome = solver(ctx, challenge)
        except BrowserError as error:
            outcome = Outcome(challenge.kind, "unsolved", "error", f"browser: {error}")
        except Exception as error:  # a solver bug must not hide what the others did
            outcome = Outcome(challenge.kind, "unsolved", "error", f"{type(error).__name__}: {error}")
        attempts.append(outcome)
        ctx.note(f"{challenge.kind}: {outcome.status} {outcome.method} {outcome.detail}".strip())
        if outcome.status in ("filled", "score"):
            done.add(challenge.kind)
        try:
            ctx.rescan()
        except BrowserError as error:
            ctx.note(f"rescan failed: {error}")
            break

    left = [c for c in ctx.challenges if not c.solved and c.state != "score"
            and not any(a.kind == c.kind and a.status == "filled" for a in attempts)]
    if not first:
        status = "no_captcha"
    elif any(c.state == "blocked" for c in left):
        status = "blocked"
    elif left:
        status = "unsolved"
    elif all(c["state"] == "score" for c in first) and not attempts:
        status = "score_only"
    else:
        status = "solved"
    return Report(status=status, url=str(ctx.scan.get("url", "")), seconds=round(time.monotonic() - started, 1),
                  found=first, left=summary(left), attempts=[asdict(a) for a in attempts],
                  next=_next_step(status, left, attempts), evidence=str(ctx.evidence), notes=ctx.notes[-40:])


def region_of(ctx: Context, challenge: Challenge) -> Box | None:
    """Where the challenge is on screen: its frame or widget box, else the whole viewport."""
    if challenge.box:
        return challenge.box
    if ctx.scan.get("frames"):
        width, height = viewport_size(ctx.scan)
        return Box(0, 0, width, height)
    return None

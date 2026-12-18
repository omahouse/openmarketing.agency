"""Turn the plugin's raw per-frame facts into the challenges on the page: what kind, where, and whether solved."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .browser import Box

# Frame address patterns of hosted challenges. Order matters only for readability; each frame gets one kind.
FRAME_KINDS: list[tuple[str, str, re.Pattern]] = [
    ("recaptcha", "anchor", re.compile(r"/recaptcha/(api2|enterprise)/anchor", re.I)),
    ("recaptcha", "bframe", re.compile(r"/recaptcha/(api2|enterprise)/bframe", re.I)),
    ("hcaptcha", "checkbox", re.compile(r"hcaptcha\.com/.*frame=checkbox", re.I)),
    ("hcaptcha", "challenge", re.compile(r"hcaptcha\.com/.*frame=challenge", re.I)),
    ("turnstile", "widget", re.compile(r"challenges\.cloudflare\.com/", re.I)),
    ("arkose", "game", re.compile(r"arkoselabs\.com|funcaptcha\.com", re.I)),
    ("datadome", "challenge", re.compile(r"captcha-delivery\.com|ct\.captcha-delivery", re.I)),
    ("awswaf", "challenge", re.compile(r"awswaf|captcha\.awswaf", re.I)),
    ("yandex", "challenge", re.compile(r"smartcaptcha\.yandexcloud\.net|captcha-api\.yandex", re.I)),
    ("mtcaptcha", "widget", re.compile(r"mtcaptcha\.com", re.I)),
    ("tencent", "challenge", re.compile(r"captcha\.qq\.com|captcha\.qcloud\.com|turing\.captcha", re.I)),
    ("procaptcha", "challenge", re.compile(r"prosopo|procaptcha", re.I)),
    ("geetest", "challenge", re.compile(r"geetest\.com", re.I)),
    ("lemin", "challenge", re.compile(r"leminnow|lemin\.", re.I)),
]

TOKEN_FOR = {
    "recaptcha": "g-recaptcha-response", "hcaptcha": "h-captcha-response", "turnstile": "cf-turnstile-response",
    "friendly": "frc-captcha-solution", "altcha": "altcha", "cap": "cap-token", "mtcaptcha": "mtcaptcha-verifiedtoken",
    "procaptcha": "procaptcha-response", "yandex": "smart-token",
}
POW_KINDS = {"friendly", "altcha", "cap"}

# Which kind to work on first when a page shows several: a page-wide check blocks everything else, an open
# puzzle comes before the checkbox that opened it, and score-based checks (nothing to do) come last.
PRIORITY = {"cloudflare": 0, "perimeterx": 1, "datadome": 2, "recaptcha": 3, "hcaptcha": 3, "arkose": 3, "awswaf": 3,
            "yandex": 3, "tencent": 3, "procaptcha": 3, "lemin": 3, "geetest": 4, "turnstile": 5, "mtcaptcha": 6,
            "text": 6, "slider": 7, "friendly": 8, "altcha": 8, "cap": 8, "generic": 9, "recaptcha-invisible": 10}


@dataclass
class Challenge:
    kind: str
    frame: int = 0                      # the frame to act in (the puzzle's frame once one is open)
    box: Box | None = None              # where it is on screen, in viewport pixels
    state: str = "open"                 # open | checkbox | solved | waiting | score
    sitekey: str = ""
    frames: dict[str, int] = field(default_factory=dict)   # role -> frame index (anchor, bframe, checkbox, challenge)
    boxes: dict[str, Box] = field(default_factory=dict)    # role -> that frame's box on screen
    facts: dict = field(default_factory=dict)

    def use(self, role: str, state: str) -> None:
        """Act in the frame that plays `role` (the open puzzle, or its checkbox)."""
        self.state = state
        self.frame = self.frames.get(role, self.frame)
        self.box = self.boxes.get(role, self.box)

    @property
    def solved(self) -> bool:
        return self.state == "solved"

    def describe(self) -> dict:
        return {"kind": self.kind, "state": self.state, "frame": self.frame,
                "box": self.box.as_dict() if self.box else None, "sitekey": self.sitekey}


def _visible(box: Box | None, viewport: tuple[float, float]) -> bool:
    if box is None or box.width < 10 or box.height < 10:
        return False
    width, height = viewport
    return box.x < width and box.y < height and box.x + box.width > 0 and box.y + box.height > 0


def _on_screen(value, frame: dict) -> Box | None:
    """A box the probe measured inside a frame, moved to viewport coordinates (frames report their own)."""
    box = Box.of(value)
    offset = None if frame.get("main") else Box.of(frame.get("box"))
    if box is not None and offset is not None:
        box = Box(box.x + offset.x, box.y + offset.y, box.width, box.height)
    return box


def _closest_pair(facts: dict, frame: dict):
    """The CAPTCHA picture and the answer field that belong together: the nearest pair. A page can show other images
    that mention captcha (a logo, an advert's preview); the real one sits right beside its field."""
    images = [(item, _on_screen(item.get("box"), frame)) for item in facts.get("images") or []]
    inputs = [(item, _on_screen(item.get("box"), frame)) for item in facts.get("inputs") or []]
    pairs = [((image, a), (answer, b)) for image, a in images if a is not None for answer, b in inputs if b is not None]
    if not pairs:
        return None

    def gap(pair) -> float:
        (_, a), (_, b) = pair
        dx = max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0.0)
        dy = max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0.0)
        return (dx * dx + dy * dy) ** 0.5

    best = min(pairs, key=gap)
    return best if gap(best) <= 250 else None


def _main_facts(scan: dict) -> dict:
    for frame in scan.get("frames", []):
        if frame.get("main"):
            return frame.get("facts") or {}
    return {}


def page_tokens(scan: dict) -> dict[str, int]:
    """The longest value of each response-token field across every frame."""
    tokens: dict[str, int] = {}
    for frame in scan.get("frames", []):
        for name, length in ((frame.get("facts") or {}).get("tokens") or {}).items():
            tokens[name] = max(tokens.get(name, 0), int(length or 0))
    return tokens


def viewport_size(scan: dict) -> tuple[float, float]:
    """The page's real size in CSS pixels. Camoufox fakes innerWidth/innerHeight (and the screen) as part of its
    fingerprint, so they can disagree with what is drawn: use the browser's own viewport, then the layout's
    clientWidth/clientHeight, and innerWidth only as a last resort."""
    main = _main_facts(scan)
    real = scan.get("viewport") or {}
    width = real.get("width") or main.get("clientWidth") or main.get("width") or 1920
    height = real.get("height") or main.get("clientHeight") or main.get("height") or 1080
    return float(width), float(height)


def classify(scan: dict) -> list[Challenge]:
    main = _main_facts(scan)
    viewport = viewport_size(scan)
    tokens = page_tokens(scan)
    found: dict[str, Challenge] = {}

    def get(kind: str) -> Challenge:
        if kind not in found:
            found[kind] = Challenge(kind=kind)
        return found[kind]

    if main.get("cloudflare"):
        get("cloudflare").facts["title"] = main.get("title", "")

    hosted: set[int] = set()   # frames that belong to a hosted challenge (their own images and fields aren't a text CAPTCHA)

    for frame in scan.get("frames", []):
        if frame.get("main"):
            continue
        url = str(frame.get("url") or "")
        box = Box.of(frame.get("box"))
        for kind, role, pattern in FRAME_KINDS:
            if pattern.search(url):
                shown = _visible(box, viewport)
                if not shown and role not in ("anchor", "checkbox", "widget"):
                    break   # a puzzle frame that hasn't opened yet
                if kind == "recaptcha" and role == "anchor" and re.search(r"[?&]size=invisible", url):
                    # The invisible badge and v3 load an anchor too, with no checkbox in it: a score check. If Google
                    # opens a puzzle for it, the shown challenge frame makes it an open reCAPTCHA.
                    get("recaptcha-invisible").frames["anchor"] = int(frame["index"])
                    hosted.add(int(frame["index"]))
                    break
                challenge = get(kind)
                challenge.frames[role] = int(frame["index"])
                hosted.add(int(frame["index"]))
                challenge.facts[role] = frame.get("facts") or {}
                if box is not None:
                    challenge.boxes[role] = box
                challenge.frame, challenge.box = challenge.frames[role], challenge.box or box
                break

    for frame in scan.get("frames", []):
        facts = frame.get("facts") or {}
        for widget in facts.get("widgets") or []:
            kind = widget.get("kind")
            if kind in ("recaptcha", "hcaptcha", "turnstile") and kind in found:
                found[kind].sitekey = found[kind].sitekey or widget.get("sitekey", "")
                continue
            if kind == "recaptcha" and widget.get("size") == "invisible":
                get("recaptcha-invisible").sitekey = widget.get("sitekey", "")
                continue
            if kind in ("recaptcha", "hcaptcha", "turnstile"):
                continue   # a widget whose frame isn't there yet; its frame scan decides
            if not widget.get("visible") and kind not in POW_KINDS:
                continue
            challenge = get(kind)
            challenge.box = challenge.box or _on_screen(widget.get("box"), frame)
            challenge.sitekey = challenge.sitekey or widget.get("sitekey", "")
            challenge.frame = int(frame.get("index", 0))
            challenge.facts.setdefault("widget", widget)
        if facts.get("pressHold"):
            get("perimeterx").frame = int(frame.get("index", 0))
        geetest = facts.get("geetest") or {}
        if geetest.get("panel") or geetest.get("slider") and (geetest.get("bg") or geetest.get("v3canvas")):
            challenge = get("geetest")
            challenge.frame = int(frame.get("index", 0))
            challenge.facts["geetest"] = geetest
        pair = _closest_pair(facts, frame)
        if pair is not None and int(frame.get("index", 0)) not in hosted:
            (image_fact, image), (input_fact, answer) = pair
            challenge = get("text")
            challenge.frame = int(frame.get("index", 0))
            challenge.box = image
            challenge.facts.update(image={**image_fact, "box": image.as_dict()},
                                   input={**input_fact, "box": answer.as_dict()})
        if facts.get("slider") and "geetest" not in found and int(frame.get("index", 0)) not in hosted:
            get("slider").frame = int(frame.get("index", 0))
        # Turnstile whose frame can't be seen (closed shadow root): act on the widget's host box instead.
        hosts = [b for b in (_on_screen(h, frame) for h in facts.get("turnstileHosts") or []) if b is not None]
        if hosts and "turnstile" not in found and (facts.get("tokens") or {}).get("cf-turnstile-response", 1) == 0:
            challenge = get("turnstile")
            challenge.frame = int(frame.get("index", 0))
            challenge.box = hosts[0]
            challenge.facts["host"] = hosts[0].as_dict()

    # States from the facts gathered above.
    for kind, challenge in found.items():
        token = TOKEN_FOR.get(kind, "")
        if kind == "recaptcha":
            anchor = (challenge.facts.get("anchor") or {}).get("recaptcha", {}).get("anchor") or {}
            bframe = (challenge.facts.get("bframe") or {}).get("recaptcha", {})
            if anchor.get("checked") or tokens.get(token, 0) > 0:
                challenge.use("anchor", "solved")
            elif "bframe" in challenge.frames and (bframe.get("image") or bframe.get("audio") or bframe.get("rateLimited")):
                challenge.use("bframe", "open")
            elif "anchor" in challenge.frames:
                challenge.use("anchor", "checkbox")
            else:
                challenge.state = "score"
        elif kind == "hcaptcha":
            checkbox = (challenge.facts.get("checkbox") or {}).get("hcaptcha", {}).get("checkbox") or {}
            if checkbox.get("checked") or tokens.get(token, 0) > 0:
                challenge.use("checkbox", "solved")
            elif "challenge" in challenge.frames:
                challenge.use("challenge", "open")
            elif "checkbox" in challenge.frames:
                challenge.use("checkbox", "checkbox")
        elif kind == "turnstile":
            challenge.use("widget", "solved" if tokens.get(token, 0) > 0 else "checkbox")
        elif kind == "mtcaptcha" and tokens.get(token, 0) == 0 and "widget" in challenge.boxes:
            # A distorted-text check inside its own frame: its picture and answer field, in viewport coordinates.
            pair = _closest_pair(challenge.facts.get("widget") or {},
                                 {"main": False, "box": challenge.boxes["widget"].as_dict()})
            if pair is not None:
                (image_fact, image), (input_fact, answer) = pair
                challenge.facts.update(image={**image_fact, "box": image.as_dict()},
                                       input={**input_fact, "box": answer.as_dict()})
            challenge.state = "open"
        elif kind == "geetest" and (tokens.get("geetest_validate", 0) > 0 or tokens.get("pass_token", 0) > 0
                                    or (challenge.facts.get("geetest") or {}).get("success")):
            challenge.state = "solved"              # its answer fields in the form, or its widget showing success
        elif kind in POW_KINDS:
            challenge.state = "solved" if tokens.get(token, 0) > 0 else "waiting"
        elif kind == "recaptcha-invisible":
            challenge.state = "solved" if tokens.get("g-recaptcha-response", 0) > 0 else "score"
        elif token and tokens.get(token, 0) > 0:
            challenge.state = "solved"
        elif kind not in ("cloudflare", "text", "slider", "geetest", "perimeterx") and challenge.frames:
            challenge.frame = next(iter(challenge.frames.values()))

    if "recaptcha" in found and found["recaptcha"].state != "score":
        found.pop("recaptcha-invisible", None)
    elif "recaptcha" in found:
        found.pop("recaptcha")   # anchorless reCAPTCHA = the invisible one
    # A firewall's outright refusal with nothing to solve on it: no amount of waiting or clicking passes it.
    if main.get("blocked") and set(found) <= {"cloudflare"}:
        return [Challenge(kind="blocked", state="blocked", facts={"reason": str(main["blocked"])})]
    if not found and set(main.get("phrases") or []) & {
            "select all images", "press and hold", "press & hold", "slide to", "complete the puzzle",
            "verify you are human", "i'm not a robot", "type the characters", "enter the characters"}:
        get("generic").facts["phrases"] = main.get("phrases")
    return sorted(found.values(), key=lambda c: (PRIORITY.get(c.kind, 9), c.kind))


def summary(challenges: list[Challenge]) -> list[dict]:
    return [challenge.describe() for challenge in challenges]

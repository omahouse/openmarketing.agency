"""The solve loop end to end against a simulated browser (no network, no models, simulated time)."""

import pytest

from oma_captcha import audio, engine, readers
from oma_captcha.engine import Context, solve
from oma_captcha.imaging import to_png
from PIL import Image


class Clock:
    def __init__(self):
        self.now = 1000.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += max(seconds, 0.05)

    @staticmethod
    def strftime(fmt):
        return "12:00:00"


@pytest.fixture
def clock(monkeypatch):
    fake = Clock()
    monkeypatch.setattr(engine, "time", fake)
    return fake


MAIN = {"width": 1600, "height": 900, "tokens": {}, "widgets": [], "images": [], "inputs": [], "phrases": []}


class FakeBrowser:
    """A page whose frames change as the solver acts on it."""

    def __init__(self, frames=(), main=None):
        self.frames = list(frames)
        self.main = {**MAIN, **(main or {})}
        self.actions = []

    def scan(self, tab):
        return {"url": "https://example.com/signup", "frames": [
            {"index": 0, "url": "https://example.com/signup", "main": True, "box": None, "facts": self.main},
            *self.frames]}

    def screenshot(self, tab):
        return to_png(Image.new("RGB", (1600, 900), "white"))

    def mouse(self, tab, steps):
        clicks = [s for s in steps if s["type"] == "click"]
        if clicks:
            self.actions.append(("click", round(clicks[-1]["x"]), round(clicks[-1]["y"])))
            self.clicked(clicks[-1]["x"], clicks[-1]["y"])

    def clicked(self, x, y):
        pass

    def click_in(self, tab, frame, selector, index=0):
        self.actions.append(("click_in", frame, selector))
        self.clicked_in(frame, selector)
        return {"ok": True}

    def clicked_in(self, frame, selector):
        pass

    def locate(self, tab, frame, selector):
        return []

    def press(self, tab, key):
        self.actions.append(("press", key))

    def type_keys(self, tab, text, delay=70):
        self.actions.append(("type", text))
        self.typed(text)

    def typed(self, text):
        pass

    def fetch(self, tab, frame, url):
        self.actions.append(("fetch", url))
        return b"ID3audio"

    def media(self, tab, kind=None, since=0):
        return []


def context(browser, tmp_path, clock, seconds=150):
    return Context(browser=browser, tab="t1", vision=None, deadline=clock.now + seconds, evidence=tmp_path)


TURNSTILE = {"index": 1, "url": "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/x",
             "main": False, "box": {"x": 100, "y": 300, "width": 300, "height": 65}, "facts": {}}


def test_turnstile_passes_on_a_click_at_its_checkbox(tmp_path, clock):
    class Page(FakeBrowser):
        def clicked(self, x, y):
            if 110 <= x <= 140 and 320 <= y <= 345:
                self.main["tokens"] = {"cf-turnstile-response": 600}

    browser = Page([TURNSTILE])
    report = solve(context(browser, tmp_path, clock))
    assert report.status == "solved" and report.attempts[0]["method"] == "checkbox"
    assert "Submit the form now" in report.next
    assert [a[0] for a in browser.actions] == ["click"]


def test_a_check_that_never_passes_is_reported_with_what_to_do(tmp_path, clock):
    report = solve(context(FakeBrowser([TURNSTILE]), tmp_path, clock))
    assert report.status == "unsolved"
    assert report.left[0]["kind"] == "turnstile"
    assert "could not clear turnstile" in report.next and "hand the check to the person" in report.next


def test_a_text_captcha_gets_its_answer_typed(tmp_path, clock, monkeypatch):
    monkeypatch.setattr(readers, "read_text", lambda image: "AB12C")
    main = {"images": [{"box": {"x": 300, "y": 600, "width": 150, "height": 50}}],
            "inputs": [{"box": {"x": 470, "y": 610, "width": 160, "height": 32}, "name": "captcha"}]}
    browser = FakeBrowser(main=main)
    report = solve(context(browser, tmp_path, clock))
    assert report.status == "solved" and report.attempts[0]["status"] == "filled"
    assert ("type", "AB12C") in browser.actions and ("press", "Control+a") in browser.actions
    assert "answer is typed in" in report.next


ANCHOR = "https://www.google.com/recaptcha/api2/anchor?k=abc"
BFRAME = "https://www.google.com/recaptcha/api2/bframe?k=abc"


def test_recaptcha_is_cleared_through_its_audio_challenge(tmp_path, clock, monkeypatch):
    heard = []
    monkeypatch.setattr(audio, "transcribe", lambda clip: heard.append(clip) or "seven three nine")

    class Page(FakeBrowser):
        def __init__(self):
            self.state = {"checked": False, "image": False, "audio": False, "answer": ""}
            super().__init__()

        def scan(self, tab):
            s = self.state
            self.frames = [
                {"index": 1, "url": ANCHOR, "main": False, "box": {"x": 50, "y": 400, "width": 304, "height": 78},
                 "facts": {"recaptcha": {"anchor": {"checked": s["checked"]}}}},
                {"index": 2, "url": BFRAME, "main": False,
                 "box": {"x": 60, "y": 100, "width": 400, "height": 580} if s["image"] or s["audio"] else
                 {"x": -9999, "y": -9999, "width": 400, "height": 580},
                 "facts": {"recaptcha": {"image": s["image"], "audio": s["audio"],
                                         "audioSrc": "https://www.google.com/recaptcha/api2/payload/audio.mp3?p=x" if s["audio"] else ""}}},
            ]
            return super().scan(tab)

        def clicked_in(self, frame, selector):
            s = self.state
            if selector == "#recaptcha-anchor":
                s["image"] = True
            elif selector == "#recaptcha-audio-button":
                s["image"], s["audio"] = False, True
            elif selector == "#recaptcha-verify-button" and s["answer"] == "seven three nine":
                s["checked"], s["audio"] = True, False

        def typed(self, text):
            self.state["answer"] = text

    browser = Page()
    report = solve(context(browser, tmp_path, clock))
    assert report.status == "solved", report.notes
    assert report.attempts[-1]["method"] == "audio" and heard == [b"ID3audio"]
    selectors = [a[2] for a in browser.actions if a[0] == "click_in"]
    assert selectors[:2] == ["#recaptcha-anchor", "#recaptcha-audio-button"]
    assert selectors[-2:] == ["#audio-response", "#recaptcha-verify-button"]


def test_a_page_without_a_check(tmp_path, clock):
    report = solve(context(FakeBrowser(), tmp_path, clock))
    assert (report.status, report.attempts) == ("no_captcha", [])


def test_a_firewall_block_page_is_reported_at_once_not_waited_on(tmp_path, clock):
    # hcaptcha.com's own demo, from a server address: Cloudflare's "Sorry, you have been blocked" page.
    browser = FakeBrowser(main={"title": "Attention Required! | Cloudflare", "cloudflare": True,
                                "blocked": "Sorry, you have been blocked"})
    report = solve(context(browser, tmp_path, clock))
    assert (report.status, report.attempts, browser.actions) == ("blocked", [], [])
    assert "firewall block, not a check" in report.next and "Sorry, you have been blocked" in report.next
    assert clock.now - 1000.0 < 5


def test_a_blocked_browser_call_cannot_outlive_the_budget(tmp_path, monkeypatch):
    # nopecha.com's hCaptcha demo: a call into the page never returned, and solve ran past its time limit.
    import threading
    from oma_captcha import cli

    release = threading.Event()

    class Stuck(FakeBrowser):
        def scan(self, tab):
            if getattr(self, "seen", False):
                release.wait(30)                        # the second look at the page never comes back
            self.seen = True
            return {"url": "https://nopecha.com/demo/hcaptcha", "frames": [
                {"index": 0, "url": "https://nopecha.com/demo/hcaptcha", "main": True, "box": None,
                 "facts": {**MAIN}}, {**TURNSTILE}]}

    monkeypatch.setattr(cli, "GRACE", 0.3)
    browser = Stuck()
    ctx = Context(browser=browser, tab="t1", vision=None,  # type: ignore[arg-type]
                  deadline=engine.time.monotonic() + 20, evidence=tmp_path)
    started = engine.time.monotonic()
    report = cli.run_with_watchdog(ctx, None, 0.5)
    release.set()
    assert engine.time.monotonic() - started < 3
    assert report.status == "unsolved" and "ran out of time on turnstile" in report.next
    assert report.notes[-1].endswith("out of time")

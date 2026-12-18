"""A small client for OMA's browser: Camofox's core API plus the oma-captcha plugin routes."""

from __future__ import annotations

import base64
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from .config import BrowserSettings


class BrowserError(RuntimeError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@dataclass
class Box:
    x: float
    y: float
    width: float
    height: float

    @classmethod
    def of(cls, value: dict | None) -> "Box | None":
        if not isinstance(value, dict):
            return None
        try:
            box = cls(float(value["x"]), float(value["y"]), float(value["width"]), float(value["height"]))
        except (KeyError, TypeError, ValueError):
            return None
        return box if box.width > 1 and box.height > 1 else None

    @property
    def center(self) -> tuple[float, float]:
        return self.x + self.width / 2, self.y + self.height / 2

    def at(self, fx: float, fy: float) -> tuple[float, float]:
        """The point at fractions (0..1) of the box."""
        return self.x + self.width * fx, self.y + self.height * fy

    def as_dict(self) -> dict:
        return {"x": self.x, "y": self.y, "width": self.width, "height": self.height}


class Browser:
    """One Camofox session (a role's browser). Every call names the tab it acts on."""

    def __init__(self, settings: BrowserSettings, timeout: float = 45.0):
        self.base = settings.url
        self.user = settings.user
        self.timeout = timeout
        self._headers = {"Authorization": f"Bearer {settings.key}"} if settings.key else {}
        self.calls = 0

    def _request(self, method: str, path: str, *, params: dict | None = None, body: dict | None = None,
                 raw: bool = False, timeout: float | None = None):
        query = urllib.parse.urlencode({"userId": self.user, **(params or {})})
        url = f"{self.base}{path}?{query}"
        data = None
        headers = dict(self._headers)
        if body is not None:
            data = json.dumps({"userId": self.user, **body}).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=data, method=method, headers=headers)
        self.calls += 1
        try:
            with urllib.request.urlopen(request, timeout=timeout or self.timeout) as response:
                payload = response.read()
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")[:400]
            try:
                text = json.loads(text).get("error", text)
            except (ValueError, AttributeError):
                pass
            raise BrowserError(error.code, f"{method} {path}: {text}") from None
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise BrowserError(0, f"{method} {path}: {error}") from None
        return payload if raw else json.loads(payload or b"{}")

    # Core Camofox API
    def tabs(self) -> list[dict]:
        tabs = self._request("GET", "/tabs").get("tabs", [])
        return [tab for tab in tabs if isinstance(tab, dict)]

    def screenshot(self, tab: str) -> bytes:
        return self._request("GET", f"/tabs/{tab}/screenshot", raw=True)

    def click_point(self, tab: str, x: float, y: float) -> None:
        self._request("POST", f"/tabs/{tab}/click", body={"coordinates": {"x": round(x, 1), "y": round(y, 1)}})

    def type_keys(self, tab: str, text: str, delay: int = 70) -> None:
        self._request("POST", f"/tabs/{tab}/type", body={"text": text, "mode": "keyboard", "delay": delay})

    def press(self, tab: str, key: str) -> None:
        self._request("POST", f"/tabs/{tab}/press", body={"key": key})

    def drag(self, tab: str, start: tuple[float, float], end: tuple[float, float], steps: int = 30,
             duration_ms: int = 900) -> None:
        self._request("POST", f"/tabs/{tab}/drag", body={
            "start": {"x": round(start[0], 1), "y": round(start[1], 1)},
            "end": {"x": round(end[0], 1), "y": round(end[1], 1)}, "steps": steps, "durationMs": duration_ms})

    def evaluate(self, tab: str, expression: str):
        return self._request("POST", f"/tabs/{tab}/evaluate", body={"expression": expression}).get("result")

    # oma-captcha plugin
    def scan(self, tab: str) -> dict:
        return self._request("GET", f"/tabs/{tab}/captcha/scan", timeout=60)

    def frame_eval(self, tab: str, frame, expression: str):
        return self._request("POST", f"/tabs/{tab}/captcha/eval", body={"frame": frame, "expression": expression}).get("result")

    def locate(self, tab: str, frame, selector: str) -> list[dict]:
        return self._request("POST", f"/tabs/{tab}/captcha/locate", body={"frame": frame, "selector": selector}).get("items", [])

    def click_in(self, tab: str, frame, selector: str, index: int = 0) -> dict:
        return self._request("POST", f"/tabs/{tab}/captcha/click", body={"frame": frame, "selector": selector, "index": index})

    def mouse(self, tab: str, steps: list[dict]) -> None:
        self._request("POST", f"/tabs/{tab}/captcha/mouse", body={"steps": steps}, timeout=60)

    def shot(self, tab: str, *, frame=None, selector: str | None = None, index: int = 0,
             clip: Box | None = None) -> tuple[bytes, Box | None]:
        body: dict = {}
        if clip is not None:
            body["clip"] = clip.as_dict()
        else:
            body["frame"] = frame if frame is not None else "main"
            if selector:
                body.update(selector=selector, index=index)
        result = self._request("POST", f"/tabs/{tab}/captcha/shot", body=body)
        return base64.b64decode(result["png"]), Box.of(result.get("box"))

    def fetch(self, tab: str, frame, url: str) -> bytes:
        result = self._request("POST", f"/tabs/{tab}/captcha/fetch", body={"frame": frame, "url": url}, timeout=40)
        if int(result.get("status") or 0) >= 400 or not result.get("data"):
            raise BrowserError(int(result.get("status") or 0), f"fetch {url[:80]}: status {result.get('status')}")
        return base64.b64decode(result["data"])

    def media(self, tab: str, kind: str | None = None, since: float = 0) -> list[dict]:
        params: dict[str, object] = {"since": int(since * 1000)}
        if kind:
            params["kind"] = kind
        return self._request("GET", f"/tabs/{tab}/captcha/media", params=params).get("media", [])

    def has_plugin(self, tab: str) -> bool:
        try:
            self.scan(tab)
            return True
        except BrowserError as error:
            if error.status == 404 and "tab not found" not in str(error) and "session" not in str(error):
                return False
            raise

    def pick_tab(self, tab: str | None = None, url_contains: str | None = None) -> dict:
        tabs = self.tabs()
        if tab:
            for item in tabs:
                if str(item.get("tabId")) == tab:
                    return item
            raise BrowserError(404, f"tab {tab} is not open in this session")
        if url_contains:
            matches = [item for item in tabs if url_contains.lower() in str(item.get("url", "")).lower()]
            if matches:
                return matches[-1]
            raise BrowserError(404, f"no open tab's address contains {url_contains!r}")
        if not tabs:
            raise BrowserError(404, "this session has no open tab")
        return tabs[-1]


def sleep(seconds: float) -> None:
    time.sleep(max(0.0, seconds))

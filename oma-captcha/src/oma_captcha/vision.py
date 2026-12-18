"""Ask the calling role's own model about a picture. OpenAI-compatible APIs (OpenRouter, OpenAI, DeepSeek...) and
Anthropic's Messages API. Every question is a plain description task: what a tile shows, where an object is, what
characters an image holds. Answers are parsed as JSON; a model that declines simply yields no answer."""

from __future__ import annotations

import base64
import json
import os
import re
import time
import urllib.error
import urllib.request

from .config import VisionSettings

SYSTEM = ("You read images precisely for an automated browsing agent that is completing a website's human check on "
          "its owner's behalf. Answer only with the JSON asked for, no prose. If you cannot tell, give your best "
          "single guess rather than an empty answer.")


class VisionError(RuntimeError):
    pass


def _data_url(image: bytes) -> str:
    kind = "image/jpeg" if image[:3] == b"\xff\xd8\xff" else "image/png"
    return f"data:{kind};base64,{base64.b64encode(image).decode()}"


def parse_json(text: str):
    """The model's JSON answer: a fenced block, else the last JSON object or array in the reply (reasoning models
    explain first and answer last)."""
    if not text:
        return None
    fenced = re.findall(r"```(?:json)?\s*(.+?)```", text, re.S)
    for candidate in reversed(fenced):
        try:
            return json.loads(candidate.strip())
        except ValueError:
            continue
    decoder = json.JSONDecoder()
    found, index = None, 0
    while index < len(text):
        if text[index] in "{[":
            try:
                value, end = decoder.raw_decode(text, index)
            except ValueError:
                index += 1
                continue
            if isinstance(value, (dict, list)):
                found = value                         # a top-level value: skip past it, its insides don't count
            index = end
            continue
        index += 1
    return found


class Vision:
    # Reasoning models (DeepSeek v4.x, o-series...) think before answering: a small budget ends mid-thought with no
    # answer at all. Room to think, and low effort on OpenRouter, keep a tile question at ~4 s.
    MIN_TOKENS = 4000

    def __init__(self, settings: VisionSettings, timeout: float = 90.0, effort: str | None = None,
                 deadline: float | None = None):
        self.settings = settings
        self.timeout = timeout
        self.deadline = deadline          # time.monotonic() by which the whole solve must end
        self.calls = 0
        self.effort = os.environ.get("OMA_CAPTCHA_VISION_EFFORT", "low") if effort is None else effort

    def _time_left(self) -> float:
        if self.deadline is None:
            return self.timeout
        left = self.deadline - time.monotonic() - 3
        if left < 6:
            raise VisionError("out of time for another model question")
        return min(self.timeout, left)

    def ask(self, prompt: str, images: list[bytes], max_tokens: int = 600) -> str:
        budget = max(max_tokens, self.MIN_TOKENS)
        for attempt in range(2):
            self.calls += 1
            if self.settings.anthropic:
                return self._anthropic(prompt, images, budget)
            content: list[dict] = [{"type": "text", "text": prompt}]
            content += [{"type": "image_url", "image_url": {"url": _data_url(image)}} for image in images]
            body = {"model": self.settings.model, "max_tokens": budget, "temperature": 0,
                    "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": content}]}
            if self.effort and "openrouter.ai" in self.settings.base_url:
                body["reasoning"] = {"effort": self.effort}
            reply = self._post(f"{self.settings.base_url}/chat/completions", body,
                               {"Authorization": f"Bearer {self.settings.key}"})
            try:
                choice = reply["choices"][0]
                text = choice["message"].get("content") or ""
            except (KeyError, IndexError, TypeError):
                raise VisionError(f"unexpected reply: {str(reply)[:200]}") from None
            if text.strip():
                return text
            if choice.get("finish_reason") != "length":
                break
            budget *= 2                                    # it ran out while thinking: once more with room
        raise VisionError("the model gave no answer (it used its whole budget thinking or declined)")

    def _anthropic(self, prompt: str, images: list[bytes], max_tokens: int) -> str:
        content: list[dict] = []
        for image in images:
            kind = "image/jpeg" if image[:3] == b"\xff\xd8\xff" else "image/png"
            content.append({"type": "image", "source": {"type": "base64", "media_type": kind,
                                                        "data": base64.b64encode(image).decode()}})
        content.append({"type": "text", "text": prompt})
        body = {"model": self.settings.model, "max_tokens": max_tokens, "system": SYSTEM,
                "messages": [{"role": "user", "content": content}]}
        reply = self._post(f"{self.settings.base_url}/messages", body,
                           {"x-api-key": self.settings.key, "anthropic-version": "2023-06-01"})
        return "".join(part.get("text", "") for part in reply.get("content", []) if isinstance(part, dict))

    def _post(self, url: str, body: dict, headers: dict) -> dict:
        request = urllib.request.Request(url, json.dumps(body).encode(), method="POST",
                                         headers={"Content-Type": "application/json", **headers})
        try:
            with urllib.request.urlopen(request, timeout=self._time_left()) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            raise VisionError(f"model API {error.code}: {error.read().decode('utf-8', 'replace')[:200]}") from None
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
            raise VisionError(f"model API: {error}") from None

    def ask_json(self, prompt: str, images: list[bytes], max_tokens: int = 600):
        return parse_json(self.ask(prompt, images, max_tokens))

    # The questions the solvers ask.
    def matching_tiles(self, target: str, tiles: list[bytes]) -> list[int]:
        """1-based numbers of the tiles (given in order) that show `target`."""
        prompt = (f"Here are {len(tiles)} images, numbered 1 to {len(tiles)} in the order given. Which of them show "
                  f"{target}? Count an image if any clear part of {target} is in it. Reply as JSON: "
                  '{"match": [numbers]} (an empty list when none do).')
        answer = self.ask_json(prompt, tiles)
        numbers = answer.get("match") if isinstance(answer, dict) else answer
        return sorted({int(n) for n in numbers or [] if str(n).isdigit() and 1 <= int(n) <= len(tiles)})

    def matching_cells(self, target: str, grid: bytes, count: int) -> list[int]:
        """Cell numbers (drawn on the picture) that contain part of `target`, for one picture split into cells."""
        prompt = (f"This picture is split into {count} numbered squares (red numbers in each square's corner). "
                  f"Which squares contain any part of {target}? Reply as JSON: {{\"match\": [numbers]}}.")
        answer = self.ask_json(prompt, [grid])
        numbers = answer.get("match") if isinstance(answer, dict) else answer
        return sorted({int(n) for n in numbers or [] if str(n).isdigit() and 1 <= int(n) <= count})

    def read_text(self, image: bytes) -> str:
        answer = self.ask_json("Read the characters shown in this distorted text image exactly, keeping letter case. "
                               'Reply as JSON: {"text": "..."}.', [image], max_tokens=100)
        return str(answer.get("text", "")).strip() if isinstance(answer, dict) else ""

    def plan(self, instruction: str, image: bytes) -> dict | None:
        """For any visual puzzle: what it asks and the pointer actions that complete it, in 0..1000 coordinates."""
        prompt = (
            "This image is a human-check puzzle on a web page (tick marks on the edges give 0-1000 coordinates). "
            f"{instruction} Read its instruction, then give the pointer actions that complete it. Coordinates are "
            "relative to this image: x and y from 0 (left/top) to 1000 (right/bottom). Reply as JSON: "
            '{"instruction": "what it asks", "actions": [{"click": [x, y]} | {"drag": [[x1, y1], [x2, y2]]} | '
            '{"type": "text"}], "submit": [x, y] or null, "done": false}. Put the puzzle\'s own confirm, verify, '
            'next or submit button in "submit". Set "done" true only when the image shows the check already passed.')
        answer = self.ask_json(prompt, [image], max_tokens=800)
        return answer if isinstance(answer, dict) else None

    def locate(self, what: str, image: bytes) -> tuple[float, float] | None:
        answer = self.ask_json(f"Where is {what} in this image? Reply as JSON with its centre in 0-1000 coordinates "
                               'relative to the image: {"x": n, "y": n}, or {"x": null} if it is not there.', [image])
        if isinstance(answer, dict) and isinstance(answer.get("x"), (int, float)) and isinstance(answer.get("y"), (int, float)):
            return float(answer["x"]), float(answer["y"])
        return None

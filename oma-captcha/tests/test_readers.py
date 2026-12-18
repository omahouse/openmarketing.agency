"""Readers and helpers that need no browser: instructions, drag paths, gap finding, OCR, vision replies, config."""

import io
import json
import random

import pytest
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

from oma_captcha import config, readers
from oma_captcha.solvers.grid import target_of
from oma_captcha.vision import Vision, VisionError, parse_json


@pytest.mark.parametrize("instruction, target", [
    ("Select all images with buses Click verify once there are none left.", "buses"),
    ("Select all squares with traffic lights If there are none, click skip", "traffic lights"),
    ("Select all images with a fire hydrant", "fire hydrant"),
    ("Please click each image containing a bicycle", "bicycle"),
    ("Please click on all images containing an elephant.", "elephant"),
])
def test_what_to_look_for(instruction, target):
    assert target_of(instruction) == target


def test_a_drag_starts_pressed_ends_released_and_lands_on_the_distance():
    steps = readers.drag_path((100, 200), 187, seed=7)
    kinds = [step["type"] for step in steps]
    assert kinds.index("down") < kinds.index("up") == len(kinds) - 1
    moves = [step for step in steps if step["type"] == "move"]
    assert moves[0]["x"] == 100 and abs(moves[-1]["x"] - 287) < 0.2
    assert max(step["x"] for step in moves) > 287          # overshoots, then comes back
    assert all(abs(step["y"] - 200) < 3.5 for step in moves[1:])
    xs = [step["x"] for step in moves[:-1]]
    assert xs == sorted(xs)                                  # forward only until the correction


def png(image):
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def test_the_gap_is_found_from_its_shadow():
    random.seed(3)
    image = Image.new("L", (320, 160))
    pixels = image.load()
    for x in range(320):
        for y in range(160):
            pixels[x, y] = 150 + random.randint(-12, 12)
    draw = ImageDraw.Draw(image)
    draw.rectangle((212, 50, 262, 100), fill=40)             # the hole's dark shadow
    gap = readers.gap_from_shadow(png(image.convert("RGB")), start=60)
    assert gap is not None and 205 <= gap <= 216


def test_the_gap_is_found_from_the_piece():
    pytest.importorskip("cv2")
    random.seed(5)
    background = Image.new("RGB", (300, 150))
    px = background.load()
    for x in range(300):
        for y in range(150):
            px[x, y] = ((x * 7 + y * 3) % 255, (x * 3 + y * 11) % 255, random.randint(60, 200))
    # The piece: the hole's content with a light border, on a transparent strip as tall as the picture.
    piece = Image.new("RGBA", (60, 150), (0, 0, 0, 0))
    region = background.crop((180, 45, 230, 95)).convert("RGBA")
    ImageDraw.Draw(region).rectangle((0, 0, 49, 49), outline=(255, 255, 255, 255), width=2)
    piece.paste(region, (5, 45))
    # The hole: the same square darkened, with the same border, as GeeTest draws it.
    hole = ImageEnhance.Brightness(background.crop((180, 45, 230, 95))).enhance(0.5)
    ImageDraw.Draw(hole).rectangle((0, 0, 49, 49), outline=(255, 255, 255), width=2)
    background.paste(hole, (180, 45))
    gap = readers.gap_from_piece(png(piece), png(background))
    assert gap is not None and abs(gap - 180) <= 3


def test_text_captcha_ocr_reads_plain_characters():
    pytest.importorskip("ddddocr")
    image = Image.new("RGB", (160, 60), "white")
    ImageDraw.Draw(image).text((18, 10), "7K3P9", fill="black", font=ImageFont.load_default(size=36))
    assert readers.read_text(png(image)).upper() == "7K3P9"


@pytest.mark.parametrize("reply, expected", [
    ('{"match": [1, 4]}', {"match": [1, 4]}),
    ('Sure!\n```json\n{"match": []}\n```', {"match": []}),
    ("[2, 3]", [2, 3]),
    ("I can't help with that.", None),
    # A reasoning model explains first and answers last; {braces} in its prose must not win.
    ('Square 3 has a {white} van.\n\nSquares showing cars: 3, 8, 9.\n\n{"match": [3, 8, 9]}', {"match": [3, 8, 9]}),
])
def test_model_replies_are_read_as_json(reply, expected):
    assert parse_json(reply) == expected


def _vision(replies, url="https://openrouter.ai/api/v1"):
    vision = Vision(config.VisionSettings(base_url=url, model="deepseek/deepseek-v4.1-flash", key="k"), effort="low")
    sent = []

    def post(url, body, headers):
        sent.append(body)
        return replies.pop(0)

    vision._post = post  # type: ignore[method-assign]
    return vision, sent


def test_a_reasoning_model_gets_room_and_a_second_try_when_it_runs_out():
    cut = {"choices": [{"finish_reason": "length", "message": {"content": None, "reasoning": "Square 1: trees..."}}]}
    vision, sent = _vision([cut, {"choices": [{"finish_reason": "stop", "message": {"content": '{"match": [8]}'}}]}])
    assert vision.ask_json("which?", [b"x"]) == {"match": [8]}
    assert [body["max_tokens"] for body in sent] == [4000, 8000]
    assert sent[0]["reasoning"] == {"effort": "low"}

    vision, _ = _vision([cut, cut])
    with pytest.raises(VisionError, match="no answer"):
        vision.ask("which?", [b"x"])
    vision, sent = _vision([{"choices": [{"finish_reason": "stop", "message": {"content": "ok"}}]}],
                           url="https://api.deepseek.com/v1")
    vision.ask("which?", [b"x"])
    assert "reasoning" not in sent[0]                     # only OpenRouter takes the effort setting


class Scripted(Vision):
    def __init__(self, reply):
        self.reply, self.asked = reply, []

    def ask(self, prompt, images, max_tokens=600):
        self.asked.append((prompt, len(images)))
        return self.reply


def test_tile_answers_are_kept_inside_the_grid():
    vision = Scripted('{"match": [2, "3", 9, 0, "x"]}')
    assert vision.matching_tiles("buses", [b"a"] * 4) == [2, 3]
    assert vision.asked[0][1] == 4 and "buses" in vision.asked[0][0]


def test_a_declining_model_yields_no_answer():
    assert Scripted("Sorry, I can't do that.").matching_tiles("buses", [b"a"] * 9) == []
    assert Scripted("no").plan("", b"x") is None


def test_settings_come_from_the_roles_own_home(tmp_path, monkeypatch):
    for name in ("CAMOFOX_URL", "CAMOFOX_API_KEY", "OPENROUTER_API_KEY", "OMA_CAPTCHA_VISION_MODEL", "OMA_CAPTCHA_USER"):
        monkeypatch.delenv(name, raising=False)
    (tmp_path / "config.yaml").write_text(
        "model:\n  provider: openrouter\n  default: deepseek/deepseek-v4.1-flash\n  api_key: ${OPENROUTER_API_KEY}\n"
        "browser:\n  camofox:\n    user_id: oma-demo__publisher\n")
    (tmp_path / ".env").write_text("CAMOFOX_URL=http://127.0.0.1:19377/\nCAMOFOX_API_KEY=k1\nOPENROUTER_API_KEY='sk-or-x'\n")
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    browser = config.browser_settings()
    assert (browser.url, browser.key, browser.user) == ("http://127.0.0.1:19377", "k1", "oma-demo__publisher")
    vision = config.vision_settings()
    assert (vision.base_url, vision.model, vision.key, vision.anthropic) == (
        "https://openrouter.ai/api/v1", "deepseek/deepseek-v4.1-flash", "sk-or-x", False)
    assert json.dumps(browser.__dict__).count("k1") == 1


def test_no_browser_settings_is_a_clear_error(tmp_path, monkeypatch):
    monkeypatch.delenv("CAMOFOX_URL", raising=False)
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    with pytest.raises(config.ConfigError, match="CAMOFOX_URL"):
        config.browser_settings()


def test_a_roles_model_key_can_live_in_the_workspace_home(tmp_path, monkeypatch):
    for name in ("OPENROUTER_API_KEY", "OMA_CAPTCHA_VISION_MODEL"):
        monkeypatch.delenv(name, raising=False)
    agent = tmp_path / "agent"
    role = agent / "profiles" / "demo__publisher"
    role.mkdir(parents=True)
    (agent / "config.yaml").write_text("model:\n  provider: openrouter\n  default: deepseek/deepseek-v4.1-flash\n")
    (agent / ".env").write_text("OPENROUTER_API_KEY=sk-or-workspace\n")
    (role / "config.yaml").write_text("browser:\n  camofox:\n    user_id: oma-demo__publisher\n")
    (role / ".env").write_text("CAMOFOX_URL=http://127.0.0.1:19377\n")
    monkeypatch.setenv("HERMES_HOME", str(role))
    vision = config.vision_settings()
    assert vision is not None and (vision.model, vision.key) == ("deepseek/deepseek-v4.1-flash", "sk-or-workspace")
    assert config.browser_settings().user == "oma-demo__publisher"

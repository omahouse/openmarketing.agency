"""Which solver clears which kind of challenge. Kinds without a dedicated solver use the vision loop."""

from __future__ import annotations

from collections.abc import Callable

from ..detect import Challenge
from ..engine import Context, Outcome
from . import geetest, hcaptcha, passive, recaptcha, text, visual

Solver = Callable[[Context, Challenge], Outcome]

SOLVERS: dict[str, Solver] = {
    "cloudflare": passive.cloudflare,
    "turnstile": passive.turnstile,
    "friendly": passive.proof_of_work,
    "altcha": passive.proof_of_work,
    "cap": passive.proof_of_work,
    "perimeterx": passive.press_and_hold,
    "recaptcha-invisible": passive.score_only,
    "recaptcha": recaptcha.solve,
    "hcaptcha": hcaptcha.solve,
    "geetest": geetest.solve,
    "text": text.solve,
    "mtcaptcha": text.mtcaptcha,
    "generic": visual.visual,
}
for _kind in ("arkose", "awswaf", "datadome", "yandex", "tencent", "lemin", "procaptcha", "slider"):
    SOLVERS[_kind] = visual.visual

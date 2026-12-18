"""oma-captcha: find and clear the human checks on a page open in OMA's browser.

  oma-captcha scan  [--tab ID | --url TEXT]            what checks the page shows, and their state
  oma-captcha solve [--tab ID | --url TEXT] [--timeout S] [--kind K]...
                                                       clear them; prints a JSON report ending with what to do next
  oma-captcha doctor [--fetch-models]                  is everything it needs in place

Run it from a campaign role's terminal: it finds that role's browser session itself. Exit codes: 0 cleared or
nothing to clear, 2 not cleared (read "next"), 1 could not run.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time

from . import __version__
from .browser import Browser, BrowserError
from .config import ConfigError, browser_settings, evidence_dir, vision_settings
from .detect import classify, summary
from .engine import Context, Report, out_of_time, solve
from .vision import Vision


def _browser(args) -> tuple[Browser, str, str]:
    browser = Browser(browser_settings(args.user))
    tab = browser.pick_tab(args.tab, args.url)
    return browser, str(tab.get("tabId")), str(tab.get("url", ""))


def cmd_scan(args) -> int:
    browser, tab, url = _browser(args)
    scan = browser.scan(tab)
    print(json.dumps({"tab": tab, "url": url, "challenges": summary(classify(scan))}, indent=2))
    return 0


GRACE = 15.0   # seconds past the budget before the watchdog answers for a blocked solver


def run_with_watchdog(ctx: Context, kinds: set[str] | None, budget: float) -> Report:
    """Solve in a worker thread and answer by budget + GRACE whatever happens: a browser or model call that blocks
    must never leave the agent waiting on this command."""
    started = time.monotonic()
    result: dict = {}

    def work() -> None:
        try:
            result["report"] = solve(ctx, kinds)
        except Exception as error:   # reported like any failed attempt
            result["error"] = error

    worker = threading.Thread(target=work, name="oma-captcha-solve", daemon=True)
    worker.start()
    worker.join(budget + GRACE)
    if "report" in result:
        return result["report"]
    if "error" in result:
        ctx.note(f"solver failed: {type(result['error']).__name__}: {result['error']}")
    return out_of_time(ctx, started)


def cmd_solve(args) -> int:
    browser, tab, _url = _browser(args)
    settings = vision_settings()
    run = evidence_dir() / time.strftime("%Y%m%d-%H%M%S")
    deadline = time.monotonic() + args.timeout
    ctx = Context(browser=browser, tab=tab, vision=Vision(settings, deadline=deadline) if settings else None,
                  deadline=deadline, evidence=run)
    if settings is None:
        ctx.note("no vision model configured: picture puzzles can't be read")
    report = run_with_watchdog(ctx, set(args.kind) if args.kind else None, args.timeout)
    print(report.to_json(), flush=True)
    return 0 if report.status in ("solved", "no_captcha", "score_only") else 2


def cmd_doctor(args) -> int:
    checks: dict[str, str] = {"version": __version__}
    try:
        browser = Browser(browser_settings(args.user))
        tabs = browser.tabs()
        checks["browser"] = f"ok ({len(tabs)} tabs in session {browser.user})"
        if tabs:
            checks["plugin"] = "ok" if browser.has_plugin(str(tabs[-1].get("tabId"))) else \
                "missing: the Camofox container needs the oma-captcha plugin (OMA_CAPTCHA_PLUGIN=1)"
        else:
            checks["plugin"] = "not checked (no tab open)"
    except (ConfigError, BrowserError) as error:
        checks["browser"] = f"not reachable: {error}"
    settings = vision_settings()
    checks["vision"] = f"ok ({settings.model})" if settings and settings.key else \
        "missing: no model with a key in this role's config; picture puzzles can't be read"
    try:
        from . import readers

        readers._ocr()
        checks["ocr"] = "ok"
    except Exception as error:
        checks["ocr"] = f"broken: {error}"
    try:
        from . import audio

        if args.fetch_models:
            checks["speech"] = f"ok ({audio.fetch_model()})"
        else:
            import faster_whisper  # noqa: F401

            checks["speech"] = "ok (model downloads on first audio challenge; --fetch-models to fetch now)"
    except Exception as error:
        checks["speech"] = f"broken: {error}"
    print(json.dumps(checks, indent=2))
    return 0 if all(not v.startswith(("broken", "not reachable")) for v in checks.values()) else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="oma-captcha", description="Find and clear the human checks on a page "
                                     "open in OMA's browser.")
    parser.add_argument("--user", help="Camofox session (default: this role's browser.camofox.user_id)")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("scan", "solve"):
        command = sub.add_parser(name)
        command.add_argument("--tab", help="tab id (default: the session's newest tab)")
        command.add_argument("--url", help="the open tab whose address contains this text")
        if name == "solve":
            command.add_argument("--timeout", type=float, default=150.0, help="seconds to spend at most (default 150)")
            command.add_argument("--kind", action="append", help="only these kinds (repeatable)")
    doctor = sub.add_parser("doctor")
    doctor.add_argument("--fetch-models", action="store_true", help="download the speech model now")
    args = parser.parse_args(argv)
    try:
        return {"scan": cmd_scan, "solve": cmd_solve, "doctor": cmd_doctor}[args.command](args)
    except (ConfigError, BrowserError) as error:
        print(json.dumps({"status": "error", "error": str(error)}), file=sys.stdout)
        return 1


if __name__ == "__main__":
    sys.exit(main())

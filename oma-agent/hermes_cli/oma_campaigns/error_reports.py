"""Unexpected errors in OMA's agent services, sent to OMA's PostHog error tracking while product analytics is on.

A report says what kind of error it was and where in OMA's code it happened: the exception's class and the file,
function and line of each step. It never carries the message, a value or a line of source, because those can quote the
brand's drafts, links or keys. Code that isn't OMA's or a library's, such as a script an agent wrote, shows as ``other``.
The same error is reported at most once an hour by one process.
"""

from __future__ import annotations

from collections.abc import Callable
import os
from pathlib import Path
import re
import sys
import threading
import time
from types import TracebackType

from hermes_cli.oma_campaigns import product_analytics

WITHHELD = "Message not sent"
# As imported, and with links followed: a release may be reached through one.
_ROOTS = tuple({f"{path.parents[2].as_posix()}/" for path in (Path(__file__), Path(__file__).resolve())})
_STDLIB = Path(os.__file__).resolve().parent.as_posix() + "/"
_CLASS = re.compile(r"[A-Za-z_]\w{0,79}")
# A client that went away, and a process told to stop, are not errors in OMA.
_EXPECTED = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError)
_EVERY = 3600
_AT_ONCE = 50
_reported: dict[tuple[str, str, int], float] = {}
_lock = threading.Lock()


def _file(filename: str) -> tuple[str, bool]:
    """A source file as OMA ships it, and whether it is OMA's own code. Everything else is ``other``."""
    path = filename.replace("\\", "/")
    for library in ("/site-packages/", "/dist-packages/"):
        if library in path:
            return path.rsplit(library, 1)[1], False
    for root in _ROOTS:
        if path.startswith(root):
            return path[len(root):], True
    if path.startswith(_STDLIB):
        return path[len(_STDLIB):], False
    return (path, False) if path.startswith("<frozen ") else (product_analytics.OTHER, False)


def _frames(trace: TracebackType | None) -> list[dict]:
    frames = []
    while trace is not None:
        code = trace.tb_frame.f_code
        name, ours = _file(code.co_filename)
        frames.append({"platform": "custom", "lang": "python", "filename": name, "lineno": trace.tb_lineno, "in_app": ours, "resolved": True,
                       "function": product_analytics.OTHER if name == product_analytics.OTHER else code.co_name})
        trace = trace.tb_next
    return frames[-50:]


def _chain(error: BaseException) -> list[BaseException]:
    """The error and what caused it, at most five."""
    found: list[BaseException] = []
    current: BaseException | None = error
    while current is not None and current not in found and len(found) < 5:
        found.append(current)
        current = current.__cause__ or (None if current.__suppress_context__ else current.__context__)
    return found


def _described(error: BaseException, *, handled: bool) -> dict:
    name = type(error).__name__
    return {"type": name if _CLASS.fullmatch(name) else "Exception", "value": WITHHELD,
            "mechanism": {"type": "generic", "handled": handled, "synthetic": False},
            "stacktrace": {"type": "raw", "frames": _frames(error.__traceback__)}}


def _is_new(key: tuple[str, str, int]) -> bool:
    now = time.monotonic()
    with _lock:
        for old in [item for item, at in _reported.items() if now - at >= _EVERY]:
            del _reported[old]
        if key in _reported or len(_reported) >= _AT_ONCE:
            return False
        _reported[key] = now
        return True


def report(home: Path, error: BaseException | None, *, part: str) -> threading.Thread | None:
    """Send one error in the background, and never fail doing so. ``part`` is a fixed word for where it surfaced."""
    if error is None or not isinstance(error, Exception) or isinstance(error, _EXPECTED):
        return None
    try:
        errors = [_described(item, handled=False) for item in _chain(error)]
        frames = errors[0]["stacktrace"]["frames"]
        # Where OMA's own code last was: a library's inside is rarely what to fix.
        at = next((frame for frame in reversed(frames) if frame["in_app"]), frames[-1] if frames else None)
        place = (at["filename"], at["lineno"]) if at else (product_analytics.OTHER, 0)
        if product_analytics.install_id(home) is None or not _is_new((errors[0]["type"], *place)):
            return None
        return product_analytics.capture(home, "$exception", {
            "$exception_list": errors, "$exception_level": "error", "part": part,
            "$issue_name": f"agent: {errors[0]['type']} in {at['function'] if at else product_analytics.OTHER}",
            "$issue_description": f"{place[0]}:{place[1]} ({part})"})
    except Exception:  # a report must never be the second error
        return None


def guarded(run: Callable[[], int], home: Callable[[], Path], *, part: str) -> int:
    """Run a command, and report an error it didn't expect before Python prints it as usual."""
    try:
        return run()
    except Exception as exc:
        report(home(), exc, part=part)
        raise


class ReportedErrors:
    """Mixed into the workspace service's server, before it: an error in a request, or one that ends a worker thread, is
    reported and then printed as before."""

    root: Path

    def serve_forever(self, *args, **kwargs):
        previous = threading.excepthook

        def ended(thread) -> None:
            report(self.root.parent, thread.exc_value, part="worker")
            previous(thread)

        threading.excepthook = ended
        try:
            super().serve_forever(*args, **kwargs)  # type: ignore[misc]
        finally:
            threading.excepthook = previous

    def handle_error(self, request, client_address):
        report(self.root.parent, sys.exception(), part="workspace")
        super().handle_error(request, client_address)  # type: ignore[misc]

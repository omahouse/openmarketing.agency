"""Sign in with Claude from Console: installs Claude Code when it is missing and runs ``claude setup-token``.

Anthropic's own client does the sign-in and makes the token; this module only gives it a terminal. ``setup-token`` is
a full-screen program that repaints just the cells that changed, so its output is read off a small screen model:
stripping the escape codes would drop characters from the link and the token.

The token stays in this process. Console gets a reference (``claude-sign-in:<session>``) that it saves like a typed
API key, and ``resolve`` swaps in the token when an agent or a campaign syncs."""

import codecs
from collections import defaultdict
from dataclasses import dataclass, field
import logging
import os
from pathlib import Path
from queue import Empty, SimpleQueue
import re
import secrets
import shlex
import shutil
import struct
import subprocess
import sys
import tempfile
from threading import Event, Lock, Thread
import time
from urllib.parse import urlsplit

from hermes_cli._subprocess_compat import kill_process_tree
from hermes_cli.process_identity import release_process_group_once_empty, spawn_owned

from .errors import WorkspaceError
from .model_catalog import CLAUDE_TOKEN_PREFIX

PATH = "/workspace/agents/claude-sign-in"
REFERENCE = "claude-sign-in:"
INSTALL_SECONDS = 10 * 60
SIGN_IN_SECONDS = 15 * 60
# Saving settings syncs several agents, and a campaign can start with the same reference later.
TOKEN_SECONDS = 60 * 60
# The installer downloads in full before any of it runs.
INSTALL = 'script=$(curl -fsSL https://claude.ai/install.sh) && exec bash -c "$script"'

_LOG = logging.getLogger(__name__)
_ACTIVE = {"starting", "installing", "waiting", "finishing"}
_SESSION = re.compile(r"[A-Za-z0-9_-]{16,64}")
_CODE = re.compile(r"[A-Za-z0-9._~#=&%+/-]{8,512}")
_TOKEN = re.compile(re.escape(CLAUDE_TOKEN_PREFIX) + r"[A-Za-z0-9_-]{20,}")
_LINK = re.compile(r"https://[^\s'\"<>]+")
_LINK_HOSTS = ("claude.ai", "claude.com", "anthropic.com")
# What the sign-in needs from this process; its API keys and agent settings stay out.
_ENV = ("HOME", "PATH", "LANG", "LC_ALL", "TMPDIR", "USER", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
        "http_proxy", "https_proxy", "no_proxy", "all_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS")
# Wide enough that neither the link nor the token wraps.
_ROWS, _COLUMNS = 50, 1000
_TERMINAL = re.compile(
    r"\x1b[\]P_^][^\x07\x1b]*(?:\x07|\x1b\\)"      # strings, such as a link target or the window title
    r"|\x1b\[([0-?]*)[ -/]*([@-~])"                 # cursor moves, erases and colours
    r"|\x1b[ -/][0-~]|\x1b[0-OQ-Z\\`-~]"            # character sets and single-letter codes
    r"|([\x00-\x1a\x1c-\x1f])|([^\x00-\x1f]+)")
_FAILED = "Claude couldn’t finish the sign-in. Start again. It needs a Claude Pro or Max plan."


class _SignInError(Exception):
    """A failure whose message is written for the owner."""


class _Screen:
    """The cells a terminal program has painted. Rows are unbounded; nothing scrolls away."""

    def __init__(self):
        self.cells, self.row, self.column, self.rest = defaultdict(dict), 0, 0, ""

    def feed(self, text: str) -> None:
        text, at = self.rest + text, 0
        while match := _TERMINAL.match(text, at):
            at = match.end()
            parameters, final, control, printed = match.groups()
            if printed:
                for character in printed:
                    self.cells[self.row][self.column] = character
                    self.column += 1
            elif control:
                self._control(control)
            elif final:
                self._command(final, parameters)
        self.rest = text[at:]  # an escape code cut short by the read

    def _control(self, control: str) -> None:
        if control == "\r":
            self.column = 0
        elif control == "\n":
            self.row += 1
        elif control == "\b":
            self.column = max(0, self.column - 1)

    def _command(self, final: str, parameters: str) -> None:
        numbers = [int(part) if part.isdecimal() else 0 for part in parameters.split(";")]
        count = numbers[0] or 1
        if final in "AF":
            self.row = max(0, self.row - count)
        elif final in "BE":
            self.row += count
        elif final == "C":
            self.column += count
        elif final == "D":
            self.column = max(0, self.column - count)
        elif final == "G":
            self.column = count - 1
        elif final in "Hf":
            self.row, self.column = count - 1, ((numbers[1] if len(numbers) > 1 else 0) or 1) - 1
        elif final == "K":
            self._erase(self.row, numbers[0])
        elif final == "J":
            for row in list(self.cells):
                if row == self.row:
                    self._erase(row, numbers[0])
                elif numbers[0] >= 2 or (row > self.row) == (numbers[0] == 0):
                    del self.cells[row]
        if final in "EF":
            self.column = 0

    def _erase(self, row: int, mode: int) -> None:
        """Mode 0 erases from the cursor to the end of the row, 1 up to the cursor, 2 all of it."""
        self.cells[row] = {column: character for column, character in self.cells[row].items()
                           if (mode == 0 and column < self.column) or (mode == 1 and column > self.column)}

    def lines(self) -> list[str]:
        return ["".join(cells.get(column, " ") for column in range(max(cells) + 1)).rstrip()
                for _, cells in sorted(self.cells.items()) if cells]


@dataclass
class _Session:
    id: str
    status: str = "starting"
    message: str = ""
    callback_url: str = ""  # finishes by itself when the browser runs on this machine
    code_url: str = ""      # works from any browser and ends with a code to paste
    token: str = field(default="", repr=False)
    token_expires: float = 0.0
    models: list[str] | None = None  # what Anthropic lists for this account, once asked
    codes: SimpleQueue = field(default_factory=SimpleQueue, repr=False)
    cancelled: Event = field(default_factory=Event, repr=False)

    def view(self) -> dict:
        return {"sessionId": self.id, "status": self.status, "message": self.message,
                "callbackUrl": self.callback_url, "codeUrl": self.code_url}


_lock = Lock()
_sessions: dict[str, _Session] = {}


def _environment(**extra) -> dict[str, str]:
    return {**{name: os.environ[name] for name in _ENV if name in os.environ}, "DISABLE_AUTOUPDATER": "1", **extra}


def _stop(process) -> None:
    if process.poll() is None:
        kill_process_tree(process)
    release_process_group_once_empty(process.pid, proc=process)


def _install(session: _Session) -> str:
    """Install Claude Code for the account this agent runs as, with Anthropic's own installer."""
    from agent.anthropic_adapter import find_claude_code_cli

    session.status = "installing"
    with tempfile.TemporaryFile() as output:
        process = spawn_owned(["bash", "-c", INSTALL], purpose="claude-install", stdin=subprocess.DEVNULL,
                              stdout=output, stderr=subprocess.STDOUT, env=_environment())
        try:
            deadline = time.monotonic() + INSTALL_SECONDS
            while process.poll() is None and time.monotonic() < deadline and not session.cancelled.wait(0.25):
                pass
            finished = process.poll()
        finally:
            _stop(process)
        if session.cancelled.is_set():
            return ""
        cli = find_claude_code_cli("claude")
        if finished != 0 or not cli:
            output.seek(0)
            _LOG.warning("Claude Code install failed (exit %s): %s", finished,
                         output.read()[-600:].decode(errors="replace").strip())
            raise _SignInError("Couldn’t install Claude Code on the agent’s computer. Check its internet connection "
                               "and free disk space, then try again.")
    return cli


def _link(text: str) -> str:
    """The first Anthropic sign-in link in ``text``; any other address is ignored."""
    for link in _LINK.findall(text):
        host = urlsplit(link).hostname or ""
        if any(host == name or host.endswith("." + name) for name in _LINK_HOSTS):
            return link
    return ""


class _Terminal:
    """``claude setup-token`` on a pseudo-terminal, with the browser it opens recorded instead of started."""

    def __init__(self, cli: str, workdir: Path):
        import fcntl
        import pty
        import termios

        from terminal_backends.fd_wait import open_fd_waiter

        self.opened = workdir / "opened"
        browser = workdir / "browser"
        browser.write_text(f'#!/bin/sh\nprintf "%s\\n" "$1" >> {shlex.quote(str(self.opened))}\n', encoding="utf-8")
        browser.chmod(0o700)
        self.screen, self.decoder = _Screen(), codecs.getincrementaldecoder("utf-8")("replace")
        self.fd, child = pty.openpty()
        try:
            fcntl.ioctl(child, termios.TIOCSWINSZ, struct.pack("HHHH", _ROWS, _COLUMNS, 0, 0))
            self.waiter = open_fd_waiter(self.fd)
            # A private config folder: the owner's own Claude Code login on this account is not read or changed.
            self.process = spawn_owned([cli, "setup-token"], purpose="claude-sign-in", stdin=child, stdout=child,
                                       stderr=child, cwd=str(workdir), env=_environment(
                                           TERM="xterm-256color", BROWSER=str(browser),
                                           CLAUDE_CONFIG_DIR=str(workdir / "config")))
        except BaseException:
            os.close(self.fd)
            raise
        finally:
            os.close(child)

    def read(self) -> bool | None:
        """True after new output, False when nothing came for a moment, None once the program has ended."""
        if not self.waiter.wait(0.25):
            return False
        try:
            chunk = os.read(self.fd, 65536)
        except OSError:  # Linux reports the closed terminal as an I/O error
            chunk = b""
        self.screen.feed(self.decoder.decode(chunk))
        return True if chunk else None

    def type(self, code: str) -> None:
        os.write(self.fd, code.encode())
        time.sleep(0.5)  # Enter in the same write counts as part of the pasted text
        os.write(self.fd, b"\r")

    def close(self) -> None:
        _stop(self.process)
        self.waiter.close()
        os.close(self.fd)


def _run_terminal(session: _Session, terminal: _Terminal) -> None:
    deadline, quiet_since = time.monotonic() + SIGN_IN_SECONDS, time.monotonic()
    while not session.cancelled.is_set():
        if time.monotonic() > deadline:
            session.status, session.message = "expired", "The Claude sign-in timed out. Start again."
            return
        news = terminal.read()
        if news:
            quiet_since = time.monotonic()
        text = "\n".join(terminal.screen.lines())
        # A token still being painted looks complete, so wait until the screen settles.
        if (token := _TOKEN.search(text)) and (news is None or time.monotonic() - quiet_since >= 1):
            session.token, session.token_expires = token[0], time.monotonic() + TOKEN_SECONDS
            session.status = "approved"
            return
        if "OAuth error" in text or (news is None and not token):
            said = [line.strip() for line in _LINK.sub("", _TOKEN.sub("", text)).splitlines() if line.strip()]
            _LOG.warning("Claude sign-in failed: %s", " / ".join(said[-3:])[-400:])
            raise _SignInError("Claude didn’t accept that code. Start again to get a new one."
                               if session.status == "finishing" else _FAILED)
        if session.status == "starting":
            if not session.callback_url and terminal.opened.exists():
                session.callback_url = _link(terminal.opened.read_text(encoding="utf-8-sig"))
            session.code_url = session.code_url or _link(text)
            if session.code_url:
                session.status = "waiting"
        elif session.status == "waiting":
            try:
                code = session.codes.get_nowait()
            except Empty:
                continue
            session.status = "finishing"
            terminal.type(code)


def _run(session: _Session) -> None:
    from agent.anthropic_adapter import find_claude_code_cli

    try:
        cli = find_claude_code_cli("claude") or _install(session)
        if session.cancelled.is_set():
            return
        session.status = "starting"
        workdir = Path(tempfile.mkdtemp(prefix="oma-claude-"))
        try:
            terminal = _Terminal(cli, workdir)
            try:
                _run_terminal(session, terminal)
            finally:
                terminal.close()
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
    except _SignInError as error:
        session.status, session.message = "error", str(error)
    except Exception:  # health: allow BLE001 -- the thread has no caller; Console reads the status
        _LOG.exception("Claude sign-in stopped")
        session.status, session.message = "error", _FAILED
    finally:
        if session.cancelled.is_set():
            session.status, session.message, session.token = "cancelled", "Sign-in cancelled.", ""


def _find(request) -> _Session:
    session = request["sessionId"]
    if not isinstance(session, str) or not _SESSION.fullmatch(session):
        raise WorkspaceError(422, "This sign-in session is not valid.")
    with _lock:
        found = _sessions.get(session)
    if found is None:
        raise WorkspaceError(404, "This Claude sign-in has ended. Start again.")
    return found


def _start(_request) -> _Session:
    if sys.platform == "win32":
        raise WorkspaceError(422, "Claude sign-in from Console needs an agent on macOS or Linux.")
    session = _Session(secrets.token_urlsafe(16))
    with _lock:
        for key, other in list(_sessions.items()):
            if other.status in _ACTIVE:
                other.cancelled.set()  # one sign-in at a time; its thread cleans up
            if other.status != "approved" or time.monotonic() > other.token_expires:
                del _sessions[key]
        _sessions[session.id] = session
    Thread(target=_run, args=(session,), daemon=True, name="claude-sign-in").start()
    return session


def _submit(request) -> _Session:
    session, code = _find(request), request["code"]
    if not isinstance(code, str) or not _CODE.fullmatch(code.strip()):
        raise WorkspaceError(422, "Paste the whole code that Claude shows.")
    if session.status != "waiting":
        raise WorkspaceError(409, "This Claude sign-in isn’t waiting for a code.")
    session.codes.put(code.strip())
    return session


def _cancel(request) -> _Session:
    session = _find(request)
    session.cancelled.set()
    with _lock:
        _sessions.pop(session.id, None)
    session.status, session.message, session.token = "cancelled", "Sign-in cancelled.", ""
    return session


_ACTIONS = {
    "start": ({"action"}, _start), "poll": ({"action", "sessionId"}, _find),
    "submit": ({"action", "sessionId", "code"}, _submit), "cancel": ({"action", "sessionId"}, _cancel),
}


def update(_home, request) -> dict:
    fields, action = _ACTIONS.get(request.get("action") if isinstance(request, dict) else None, (None, None))
    if action is None or set(request) != fields:
        raise WorkspaceError(422, "Choose a sign-in action.")
    return action(request).view()


def account_models(*, refresh: bool = False) -> list[str]:
    """Anthropic's own model list for the newest finished sign-in, which the owner may not have saved yet.
    Empty without one, or when Anthropic doesn't answer."""
    from hermes_cli.models import _fetch_anthropic_models

    with _lock:
        ready = [session for session in _sessions.values() if session.token and time.monotonic() <= session.token_expires]
    if not ready:
        return []
    session = ready[-1]
    if refresh or session.models is None:
        session.models = _fetch_anthropic_models(api_key=session.token) or session.models or []
    return session.models


def resolve(value):
    """The token behind a sign-in reference; any other key is returned as it is."""
    if not isinstance(value, str) or not value.startswith(REFERENCE):
        return value
    with _lock:
        session = _sessions.get(value.removeprefix(REFERENCE))
    if session is None or not session.token or time.monotonic() > session.token_expires:
        raise WorkspaceError(422, "This Claude sign-in has expired. Sign in with Claude again, then save.")
    return session.token

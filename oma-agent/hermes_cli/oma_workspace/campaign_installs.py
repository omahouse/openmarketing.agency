"""Install each picked campaign of the onboarding plan as soon as its own plan is written.

The onboarding job does the same every ten minutes, but here the owner is waiting on the screen. A campaign is installed
paused: only its owner starts it.
"""

import logging
from pathlib import Path
from threading import Event, Thread
import time

from . import onboarding
from .errors import WorkspaceError

_LOG = logging.getLogger(__name__)
_SECONDS = 5
_LATER_SECONDS = 5 * 60
_STOP_SECONDS = 5
_LOOK = Event()
_PICKED = Event()


def look_again(picked: bool = False) -> None:
    """The owner picked a campaign or is on its tools, so look now instead of at the next round. A pick also ends the
    wait after an installation that failed: it may be another campaign, or the same one tried again."""
    if picked:
        _PICKED.set()
    _LOOK.set()


class CampaignInstallWorker:
    def __init__(self, home: Path):
        self._stop = Event()
        self._install_after = 0.0
        self._thread = Thread(target=self._loop, args=(home,), name="oma-campaign-installs", daemon=True)
        self._thread.start()

    def _install_planned(self, home: Path) -> bool:
        """Install the picked campaigns whose plan is done; true while the owner waits for one."""
        if _PICKED.is_set():
            _PICKED.clear()
            self._install_after = 0.0
        setups = onboarding.onboarding_progress(home)["setup"]
        if any(entry["state"] == "installing" for entry in setups) and time.monotonic() >= self._install_after:
            try:
                onboarding.install_planned(home)
            except WorkspaceError:
                self._install_after = time.monotonic() + _LATER_SECONDS
                raise
        return any(entry["state"] in ("planning", "installing") for entry in setups)

    def _loop(self, home: Path) -> None:
        while True:
            _LOOK.clear()
            if self._stop.is_set():  # after the clear, so a stop is never missed
                return
            busy = False
            try:
                busy = self._install_planned(home)
            except (OSError, ValueError, WorkspaceError):
                _LOG.warning("Could not install the planned campaigns yet.")
            _LOOK.wait(_SECONDS if busy else _LATER_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        _LOOK.set()
        # An installation takes minutes, so it is not waited for: it goes on in its own process, and if that ends too, the
        # next start finishes it.
        self._thread.join(timeout=_STOP_SECONDS)

"""Whether a hosting service supplies this installation's model and Composio keys (``hostKeys`` in
``oma configure-agents``). The Composio project and its wallet are then the host's, so OMA doesn't ask the owner to
set either up. The Console keeps its own record for its screens; this one is for the agent, which can't read it.

A marker file, not a key in the agent's record: an older OMA, after a rollback, would refuse a record it doesn't know.
"""

from pathlib import Path

from utils import atomic_write_text

MARKER = "host-keys"


def supplied(root: Path) -> bool:
    return (root / MARKER).is_file()


def record(root: Path) -> None:
    if not supplied(root):
        atomic_write_text(root / MARKER, "The hosting service supplies the model and Composio keys.\n")

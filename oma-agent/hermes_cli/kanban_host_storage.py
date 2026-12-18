"""A host storage fault is not a Kanban card's failure.

When the host's disk is full (ENOSPC, out of inodes) or the session store cannot be written, a
worker stops before it can save its turn, and the profile owner may refuse the claim because it
cannot read or write its own state. None of that says anything about the card. Counting it against
``consecutive_failures`` blocked the card for good, and every card that waited on it.

The worker reports the fault with ``KANBAN_HOST_STORAGE_EXIT_CODE``; the dispatcher books such a
run like a rate-limited one: requeued without counting a failure, retried after the cooldown.
Only our own words count as evidence here, never the model's: the turn's machine-readable cause
(``session_persistence_failed:disk``), the gateway's own "couldn't save this conversation to disk"
sentence, and a submitter's ``Kanban owner refused:`` line that names a full disk.
"""

from __future__ import annotations

from typing import Optional

# ``agent.turn_finalizer`` stamps this ``failure_reason`` when the session store refused the turn's
# write with the ``disk`` cause: full, read-only or no permission.
PERSISTENCE_DISK_FAILURE_REASON = "session_persistence_failed:disk"
# The owner's refusal code when the claim could not be read because the host's disk is full.
HOST_STORAGE_REFUSAL = "kanban_host_storage_full"
# The submitter's own prefix for an owner refusal (``kanban_worker_client._submit``).
OWNER_REFUSED_PREFIX = "Kanban owner refused:"
# The gateway's "no reply" text for a ``disk`` persistence failure (``locales/*.yaml``).
_PERSISTENCE_DISK_KEY = "explainer.persistence.disk"
# How far after ``OWNER_REFUSED_PREFIX`` the refusal's own words reach.
_REFUSAL_SPAN = 240


def is_host_storage_error(exc: Optional[BaseException]) -> bool:
    """True when ``exc`` or an exception it chains from says the disk is full (ENOSPC, SQLITE_FULL)."""
    from storage_errors import is_disk_full_error
    seen = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        if is_disk_full_error(exc):
            return True
        exc = exc.__cause__ or exc.__context__
    return False


def is_host_storage_refusal(exc: BaseException) -> bool:
    """The submitter's view: the owner refused the claim for a full disk, or the submitter's own
    I/O hit one."""
    return str(exc) == HOST_STORAGE_REFUSAL or is_host_storage_error(exc)


def _first_sentence(template: str) -> str:
    """The template's text before its first placeholder, cut to its first sentence."""
    head = template.split("{", 1)[0].strip()
    sentence, dot, _ = head.partition(". ")
    return (sentence + dot.strip()) if dot else head


def _persistence_disk_sentences() -> tuple[str, ...]:
    """The gateway's disk-failure sentence in English and in the active language."""
    from agent.i18n import t
    sentences = []
    for lang in ("en", None):
        try:
            template = t(_PERSISTENCE_DISK_KEY, lang=lang) if lang else t(_PERSISTENCE_DISK_KEY)
        except Exception:
            continue
        if template and template != _PERSISTENCE_DISK_KEY:
            sentence = _first_sentence(template)
            if len(sentence) >= 20 and sentence not in sentences:
                sentences.append(sentence)
    return tuple(sentences)


def is_host_storage_output(text: Optional[str]) -> bool:
    """True when a dead worker's output is our own report of a host storage fault.

    Matches the gateway's disk-failure sentence, or a ``Kanban owner refused:`` line whose own
    words name ``HOST_STORAGE_REFUSAL`` or a full disk (errno 28). Any other text, including a
    model reply that mentions a full disk, is not evidence: a real card error must still count.
    """
    if not text:
        return False
    if any(sentence in text for sentence in _persistence_disk_sentences()):
        return True
    from storage_errors import is_disk_full_error
    start = text.find(OWNER_REFUSED_PREFIX)
    while start != -1:
        refusal = text[start + len(OWNER_REFUSED_PREFIX):start + len(OWNER_REFUSED_PREFIX) + _REFUSAL_SPAN]
        if HOST_STORAGE_REFUSAL in refusal or "[errno 28]" in refusal.lower() or is_disk_full_error(refusal):
            return True
        start = text.find(OWNER_REFUSED_PREFIX, start + 1)
    return False

"""Turn-result exit policy shared by CLI views and authority-owned workers.

Worker identity is supplied by the caller, not inferred from a daemon's environment.
"""

# Provider walls do not spend a Kanban task's retry budget.
TRANSIENT_PROVIDER_REASONS = frozenset({
    "rate_limit", "upstream_rate_limit", "billing", "overloaded", "server_error", "timeout",
})
# These failures need an operator change; the dispatcher parks the task immediately.
TERMINAL_PROVIDER_REASONS = frozenset({
    "auth", "auth_permanent", "model_not_found", "ssl_cert_verification", "upstream_blocked",
})


def is_spent_provider_account(result) -> bool:
    """True when a failed turn ended on the model provider's money or key limit.

    Only a ``billing`` verdict the classifier is sure of: an ambiguous body (Anthropic's
    "out of extra usage" is also its content-filter reply, #82154) or a usage window that
    resets by itself stays an ordinary rate-limited exit."""
    return (isinstance(result, dict) and result.get("failure_reason") == "billing"
            and not result.get("billing_unverified") and not result.get("usage_window_message")
            and not result.get("failure_resets_at"))


def turn_exit_code(
    result, *, kanban_worker: bool, credentials_rate_limited: bool = False,
    credentials_terminal: bool = False, host_storage: bool = False,
    transient_reasons=TRANSIENT_PROVIDER_REASONS, terminal_reasons=TERMINAL_PROVIDER_REASONS,
) -> int:
    """Preserve completion, interruption and retryable/terminal provider outcomes.

    A Kanban worker whose host could not save its work (disk full, store not writable) exits
    ``KANBAN_HOST_STORAGE_EXIT_CODE``: the card did not fail, so the dispatcher must not count it."""
    if not isinstance(result, dict):
        if host_storage and kanban_worker:
            from hermes_cli.kanban_db import KANBAN_HOST_STORAGE_EXIT_CODE
            return KANBAN_HOST_STORAGE_EXIT_CODE
        if credentials_rate_limited and kanban_worker:
            from hermes_cli.kanban_db import KANBAN_RATE_LIMIT_EXIT_CODE
            return KANBAN_RATE_LIMIT_EXIT_CODE
        if credentials_terminal and kanban_worker:
            from hermes_cli.kanban_db import KANBAN_TERMINAL_PROVIDER_EXIT_CODE
            return KANBAN_TERMINAL_PROVIDER_EXIT_CODE
        return 1
    if result.get("interrupted"):
        return 130
    if kanban_worker and result.get("turn_exit_reason") == "guardrail_halt":
        # The tool-loop guardrail stopped the turn: the card is unfinished, so rc=0 would book a
        # bogus protocol violation. A backend outage (the browser's VM stopped) is not the card's
        # failure: requeue it without counting one, so it resumes once the service is back.
        guardrail = result.get("guardrail")
        if isinstance(guardrail, dict) and guardrail.get("service_unreachable") is True:
            from hermes_cli.kanban_db import KANBAN_RATE_LIMIT_EXIT_CODE
            return KANBAN_RATE_LIMIT_EXIT_CODE
        return 1
    if not (result.get("failed") or result.get("partial") or result.get("completed") is False):
        return 0
    if kanban_worker:
        reason = result.get("failure_reason")
        from hermes_cli.kanban_host_storage import PERSISTENCE_DISK_FAILURE_REASON
        if reason == PERSISTENCE_DISK_FAILURE_REASON:
            from hermes_cli.kanban_db import KANBAN_HOST_STORAGE_EXIT_CODE
            return KANBAN_HOST_STORAGE_EXIT_CODE
        if reason in transient_reasons and is_spent_provider_account(result):
            # Still transient (no failure counted), but its own code: the dispatcher spaces the
            # retries longer and the owner learns the money ran out instead of seeing slow cards.
            from hermes_cli.kanban_db import KANBAN_BILLING_EXIT_CODE
            return KANBAN_BILLING_EXIT_CODE
        if reason in transient_reasons:
            from hermes_cli.kanban_db import KANBAN_RATE_LIMIT_EXIT_CODE
            return KANBAN_RATE_LIMIT_EXIT_CODE
        if reason in terminal_reasons:
            from hermes_cli.kanban_db import KANBAN_TERMINAL_PROVIDER_EXIT_CODE
            return KANBAN_TERMINAL_PROVIDER_EXIT_CODE
    return 1


def credential_failure_flags(exc) -> dict:
    """``turn_exit_code`` credential kwargs for an exception raised before any turn result exists.

    Same predicates as the one-shot CLI's ``_ensure_runtime_credentials``: a quota/rate-limit
    ``AuthError`` is transient, only an explicit re-authentication requirement is terminal. The
    cause chain is walked because agent construction wraps the resolver's error."""
    from hermes_cli.auth import AuthError, is_rate_limited_auth_error
    seen = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        if isinstance(exc, AuthError):
            return {"credentials_rate_limited": is_rate_limited_auth_error(exc),
                    "credentials_terminal": bool(exc.relogin_required)}
        exc = exc.__cause__ or exc.__context__
    return {}


def worker_failure_flags(exc) -> dict:
    """``turn_exit_code`` kwargs for a Kanban worker's exception before any turn result exists:
    the credential flags, plus ``host_storage`` when the host's disk refused a write."""
    from hermes_cli.kanban_host_storage import is_host_storage_error
    flags = credential_failure_flags(exc)
    if is_host_storage_error(exc):
        flags["host_storage"] = True
    return flags

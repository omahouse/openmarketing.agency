"""Provider error bodies observed in real sessions, through the real SDK exception types.

Every row is a body Hermes actually received (relay traces + agent.log, scrubbed of request ids
and account data), raised as the exception class the OpenAI SDK / httpx raises for it, so a
classifier change is checked against what providers really send rather than hand-written
strings. Add a row whenever a new production body shows up in a bug report or trace.

OpenRouter's "can only afford N tokens" 402 (#49769) stays ``billing`` here; the main loop's
recovery chain retries it once with the lowered cap (see that test's docstring).
"""

from __future__ import annotations

import httpx
import openai
import pytest

from agent.error_classifier import FailoverReason, classify_api_error
from agent.message_sanitization import _looks_like_image_content_rejection

_REQUEST = httpx.Request("POST", "https://example.invalid/v1/chat/completions")


def _status(cls: type, code: int, body: dict) -> Exception:
    return cls(f"Error code: {code} - {body}", response=httpx.Response(code, request=_REQUEST, json=body), body=body)


AFFORD_402 = {"error": {"message": (
    "This request requires more credits, or fewer max_tokens. You requested up to 128000 tokens, but can only "
    "afford 81664. To increase, visit https://openrouter.ai/settings/credits and upgrade to a paid account"),
    "code": 402}}
NOT_MULTIMODAL_400 = {"error": {"message": "glm-5.2-fp8 is not a multimodal model", "type": "BadRequestError",
                                "param": None, "code": 400}}
# An OpenRouter key whose own spending limit is used up (test VM, 2026-12-17; key hash scrubbed).
KEY_LIMIT_403 = {"error": {"message": (
    "Key limit exceeded (total limit). Manage it using https://openrouter.ai/workspaces/default/keys/<hash> "
    "$50.00 of $50.00 used; does not reset. Limit: Per-API key limit."), "code": 403, "metadata": {
    "limit_source": "openrouter_key_limit",
    "remedy_hint": "Raise or remove this API key's usage limit at https://openrouter.ai/workspaces/default/keys/<hash>"}}}
NO_CREDITS_402 = {"error": {"message": "Insufficient credits. Add more using https://openrouter.ai/settings/credits",
                            "code": 402}}

# (id, provider, exception, expected reason, retryable, should_fallback)
OBSERVED = [
    ("connection-error", "custom", openai.APIConnectionError(request=_REQUEST), FailoverReason.timeout, True, False),
    ("broken-pipe", "nous", httpx.ReadError("[Errno 32] Broken pipe", request=_REQUEST),
     FailoverReason.timeout, True, False),
    ("peer-closed-mid-body", "custom", httpx.RemoteProtocolError(
        "peer closed connection without sending complete message body (incomplete chunked read)", request=_REQUEST),
     FailoverReason.timeout, True, False),
    ("request-timeout", "nous", openai.APITimeoutError(request=_REQUEST), FailoverReason.timeout, True, False),
    ("nous-404-no-credits", "nous", _status(openai.NotFoundError, 404, {"status": 404, "message": (
        "Model 'anthropic/claude-opus-5' requires available credits. Your account balance is too low to use paid "
        "models — add credits at https://portal.nousresearch.com or pick a free model.")}),
     FailoverReason.billing, False, True),
    ("nous-401-invalid-key", "nous", _status(openai.AuthenticationError, 401, {"status": 401, "message": (
        "Your API key is invalid, blocked or out of funds. Please go visit the portal to sort that out: "
        "https://portal.nousresearch.com ")}),
     FailoverReason.auth, False, True),
    ("cloudflare-502", "nous", _status(openai.InternalServerError, 502, {
        "type": "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/"
                "error-502/", "title": "Error 502: Bad gateway", "status": 502,
        "detail": "The origin web server returned an invalid or incomplete response to Cloudflare.",
        "error_code": 502, "error_name": "origin_bad_gateway", "error_category": "origin"}),
     FailoverReason.server_error, True, False),
    ("nous-500-unexpected", "nous", _status(openai.InternalServerError, 500, {"status": 500, "message": (
        "Something unexpected happened while processing your request. Please try again in a moment, or contact us "
        "if the issue persists.")}),
     FailoverReason.server_error, True, False),
    ("router-no-workers", "custom", _status(openai.InternalServerError, 500, {"error": {
        "message": "No available workers (all circuits open or unhealthy)"}}),
     FailoverReason.server_error, True, False),
    # llama-server's router, asked for a model whose file is no longer in its models folder (a chat
    # resumed after the model was removed). The id sits between "model" and "not found".
    ("llama-router-model-not-installed", "custom", _status(openai.BadRequestError, 400, {"error": {
        "code": 400, "message": "model 'Inkling-2-Mini-UD-IQ3_XXS' not found", "type": "invalid_request_error"}}),
     FailoverReason.model_not_found, False, True),
    # A spent key or account is money, not a bad credential and not a throttle.
    ("openrouter-403-key-limit", "openrouter", _status(openai.PermissionDeniedError, 403, KEY_LIMIT_403),
     FailoverReason.billing, False, True),
    ("openrouter-402-no-credits", "openrouter", _status(openai.APIStatusError, 402, NO_CREDITS_402),
     FailoverReason.billing, False, True),
]


@pytest.mark.parametrize("provider,error,reason,retryable,fallback", [r[1:] for r in OBSERVED],
                         ids=[r[0] for r in OBSERVED])
def test_observed_body_routes_to_its_recovery(provider, error, reason, retryable, fallback):
    result = classify_api_error(error, provider=provider, model="test-model")
    assert (result.reason, result.retryable, result.should_fallback) == (reason, retryable, fallback)


def test_affordable_402_classifies_as_billing_with_a_parseable_budget():
    """#49769 is recovered in the main loop, not by the classifier: the 402 stays ``billing`` and the
    recovery chain retries once with the cap lowered to the budget it names
    (``tests/agent/test_affordable_402_main_loop.py`` drives that retry end to end)."""
    from agent.auxiliary_client import _affordable_max_tokens_from_error

    error = _status(openai.APIStatusError, 402, AFFORD_402)
    result = classify_api_error(error, provider="openrouter", model="anthropic/claude-opus-5.5")
    assert result.reason == FailoverReason.billing
    assert _affordable_max_tokens_from_error(error) == 81664 - 64


def test_not_a_multimodal_model_is_an_image_rejection():
    body = str(_status(openai.BadRequestError, 400, NOT_MULTIMODAL_400))
    assert _looks_like_image_content_rejection(body), f"image rejection not recognised: {body[:120]}"


def test_openrouter_key_limit_403_is_billing_by_its_limit_source_alone():
    """The structured ``limit_source`` keeps a reworded key-limit 403 billing (it is the account's money)."""
    body = {"error": {"message": "Forbidden", "code": 403, "metadata": {"limit_source": "openrouter_key_limit"}}}
    result = classify_api_error(_status(openai.PermissionDeniedError, 403, body), provider="openrouter", model="m")
    assert result.reason == FailoverReason.billing and not result.billing_unverified


@pytest.mark.parametrize("body", [
    {"error": {"message": "Forbidden", "code": 403}},
    {"error": {"message": "Forbidden", "code": 403, "metadata": {"limit_source": "something_else"}}},
    {"error": {"message": "This model is not available in your region", "code": 403}},
], ids=["bare", "other-limit-source", "region"])
def test_an_ordinary_403_stays_a_credential_failure(body):
    result = classify_api_error(_status(openai.PermissionDeniedError, 403, body), provider="openrouter", model="m")
    assert result.reason != FailoverReason.billing

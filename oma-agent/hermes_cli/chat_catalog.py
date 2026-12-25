"""Admit only chat models into shared chat catalogs.

Generation models are identified by the capability type or name shape the
catalog already publishes. Missing, malformed, or unknown metadata fails open.
No single model id is special-cased.
"""

from __future__ import annotations

import re
import time
from collections.abc import Collection
from typing import Any

# Structured catalog types that mean "this row is not a chat completion".
_GENERATION_TYPES = frozenset({
    "image",
    "image_generation",
    "image-generation",
    "image-gen",
    "video",
    "video_generation",
    "video-generation",
    "video-gen",
})

_GENERATION_OUTPUTS = frozenset({"image", "video"})
_CHAT_OUTPUTS = frozenset({"text", "chat"})

# Separator-qualified generation tokens, plus the generation id tokens the
# DeepInfra chat catalog already excludes. ``vision`` / ``vl`` are not tokens
# here — those remain chat models.
_GENERATION_ID_RE = re.compile(
    r"(?i)(?:^|[/_.-])(?:"
    r"image(?:[/_.-]gen(?:eration)?)?|"
    r"video(?:[/_.-]gen(?:eration)?)?|"
    r"text[/_.-]to[/_.-](?:image|video)|"
    r"stable-diffusion|sdxl|flux"
    r")(?=$|[/_.-])"
)

# Ids a live catalog item already proved are generation-only, even when the
# id itself has no generation token. Process-local: the proof came from this
# process's catalog parse.
_seen_generation_ids: set[str] = set()


# A GPT id with a generation number and named variants; a dated snapshot (``gpt-6-2026-01-31``) isn't one.
_OPENAI_GPT_RE = re.compile(r"gpt-(\d+)(?:\.\d+)?((?:-[a-z][a-z0-9]*)*)")
# OpenAI's ``/v1/models`` gives no capability, so a variant that isn't an agent model shows by name only.
_OPENAI_NON_AGENT_VARIANTS = frozenset({
    "audio", "chat", "deep", "embedding", "image", "instruct", "live", "moderation", "realtime", "search",
    "transcribe", "translate", "tts", "video", "whisper",
})


def new_openai_chat_models(live: list[str], known: list[str]) -> list[str]:
    """The *live* OpenAI ids missing from *known* that are chat models of its newest generation or a later
    one. Older ids stay out: *known* already left them out on purpose."""
    newest = max((int(m[1]) for model in known if (m := _OPENAI_GPT_RE.fullmatch(model.lower()))), default=0)
    return [
        model for model in live
        if model not in known and (m := _OPENAI_GPT_RE.fullmatch(model.lower())) and int(m[1]) >= newest
        and _OPENAI_NON_AGENT_VARIANTS.isdisjoint(m[2].split("-"))]


def new_claude_models(public: dict[str, Any], known: Collection[str]) -> list[str]:
    """The ids missing from *known* that models.dev's *public* Anthropic list dates no earlier than the
    newest known one, newest first. Older ids stay out: *known* already left them out on purpose."""
    dates = {model: str(item.get("release_date") or "") for model, item in public.items()
             if isinstance(item, dict) and item.get("tool_call")}
    newest = max((date for model, date in dates.items() if model in known), default="")
    new = [model for model, date in dates.items()
           if newest and date >= newest and model not in known and re.sub(r"-\d{8}$", "", model) not in known]
    return sorted(new, key=lambda model: dates[model], reverse=True)


# How long a model OpenRouter added stays listed without a place in the curated list.
OPENROUTER_NEW_MODEL_SECONDS = 90 * 24 * 3600


def new_openrouter_models(live: dict[str, dict[str, Any]], known: Collection[str]) -> list[str]:
    """The *live* OpenRouter ids missing from *known* that were added lately, newest first: models that
    call tools and write only text. ``~vendor/x-latest`` aliases stay out, and so does a ``:batch`` or
    ``:free`` variant of a listed model. A model sold only as a variant shows."""
    oldest = time.time() - OPENROUTER_NEW_MODEL_SECONDS

    def is_new(model_id: str, item: dict[str, Any]) -> bool:
        base, _, variant = model_id.partition(":")
        if model_id in known or model_id.startswith("~") or (variant and (base in live or base in known)):
            return False
        created, tools, kind = item.get("created"), item.get("supported_parameters"), item.get("architecture")
        return (isinstance(created, (int, float)) and created >= oldest
                and isinstance(tools, list) and "tools" in tools
                and isinstance(kind, dict) and kind.get("output_modalities") == ["text"])

    new = [model_id for model_id, item in live.items() if is_new(model_id, item)]
    return sorted(new, key=lambda model_id: live[model_id]["created"], reverse=True)


def note_generation_model(model_id: Any) -> None:
    key = str(model_id or "").strip().lower()
    if key:
        _seen_generation_ids.add(key)


def model_id_is_generation(model_id: Any) -> bool:
    """Whether *model_id* names an image/video generation surface."""
    return bool(_GENERATION_ID_RE.search(str(model_id or "").strip()))


def _tag_list_is_generation(tags: Any) -> bool:
    if not isinstance(tags, list):
        return False
    return any(str(tag or "").strip().lower() in _GENERATION_TYPES for tag in tags)


def _output_modalities_are_generation(outputs: Any) -> bool:
    if not isinstance(outputs, list) or not outputs:
        return False
    kinds = {str(item or "").strip().lower() for item in outputs if str(item or "").strip()}
    return bool(kinds & _GENERATION_OUTPUTS) and not bool(kinds & _CHAT_OUTPUTS)


def catalog_item_is_generation(item: Any) -> bool:
    """Fail open unless this catalog row's own type or name proves it is generation-only."""
    if not isinstance(item, dict):
        return False
    if model_id_is_generation(item.get("id")):
        return True
    capabilities = item.get("capabilities")
    if isinstance(capabilities, dict):
        model_type = str(capabilities.get("type") or "").strip().lower()
        if model_type in _GENERATION_TYPES:
            return True
        if _tag_list_is_generation(capabilities.get("tags")):
            return True
    top_type = item.get("type")
    if isinstance(top_type, str) and top_type.strip().lower() in _GENERATION_TYPES:
        return True
    if _tag_list_is_generation(item.get("tags")):
        return True
    architecture = item.get("architecture")
    if isinstance(architecture, dict) and _output_modalities_are_generation(architecture.get("output_modalities")):
        return True
    metadata = item.get("metadata")
    if isinstance(metadata, dict) and _tag_list_is_generation(metadata.get("tags")):
        return True
    return False


def note_catalog_item(item: Any) -> bool:
    """Remember a generation row and report whether it must leave the chat catalog."""
    if not catalog_item_is_generation(item):
        return False
    if isinstance(item, dict):
        note_generation_model(item.get("id"))
    return True


def is_known_non_chat_model(model_id: Any) -> bool:
    """True when the id's name shape, or a catalog item already parsed, says it is not chat."""
    mid = str(model_id or "").strip()
    return model_id_is_generation(mid) or mid.lower() in _seen_generation_ids


def without_generation_models(models):
    """Drop generation ids, preserving a list subclass (curated-fallback marker)."""
    if not models:
        return models
    kept = [model for model in models if not is_known_non_chat_model(model)]
    if len(kept) == len(list(models)):
        return models
    try:
        return type(models)(kept)
    except TypeError:
        return kept


def chat_catalog_ids(items: Any) -> list[str]:
    """Model ids from a ``/models`` payload, minus generation rows."""
    if not isinstance(items, list):
        return []
    ids: list[str] = []
    for item in items:
        if not isinstance(item, dict) or "id" not in item:
            continue
        if note_catalog_item(item):
            continue
        ids.append(item["id"])
    return ids

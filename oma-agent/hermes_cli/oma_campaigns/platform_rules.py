"""Check a publication draft against what its social platform accepts, before anyone reviews it."""

from functools import cache
import json
from pathlib import Path
import re

_RULES = Path(__file__).with_name("schemas") / "platform-rules.json"
_HASHTAG = re.compile(r"(?<![\w&])#\w+")
# A thread is one publication whose posts are separated by a line holding only "---".
_THREAD_BREAK = re.compile(r"\n[ \t]*---[ \t]*\n")
_MEDIA_WORDS = {"image": "an image", "video": "a video", "document": "a document"}


@cache
def rules() -> dict:
    """Every platform's rules, keyed by integration ID."""
    return json.loads(_RULES.read_text(encoding="utf-8"))["platforms"]


def channel_file(platform: str) -> str:
    """The channel rules file an agent should read for this platform."""
    rule = rules().get(platform)
    return f"channels/{rule['channel']}.md" if rule else "channels/README.md"


def action(draft: dict) -> str | None:
    """Which of the platform's actions this draft is: post, reply (on the brand's own posts and messages),
    reply_elsewhere (in someone else's thread), message or profile. None for kinds no platform rule covers."""
    kind, target = draft.get("kind"), draft.get("target") or {}
    if kind == "profile-update":
        return "profile"
    if kind == "post":
        return "post"
    if kind != "reply":
        return None
    if target.get("type") == "message":
        return "message"
    return "reply_elsewhere" if target.get("elsewhere") else "reply"


def person_only(draft: dict) -> bool:
    """Whether only a person can send this on its platform: the API can't, or the platform's rules forbid
    automating it. A platform that isn't connected yet is a different case: connecting it lets OMA post."""
    rule = rules().get(draft.get("platform")) if isinstance(draft.get("platform"), str) else None
    step = action(draft)
    return bool(rule and step and rule.get("who_posts", {}).get(step) == "person")


def connect_route(platform: str) -> str | None:
    """How a platform gets connected: composio (sign in) or own_app (the brand's developer app first)."""
    rule = rules().get(platform)
    return rule.get("who_posts", {}).get("connect") if rule else None


def _either(kinds: list[str]) -> str:
    words = [_MEDIA_WORDS[kind] for kind in kinds]
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " or " + words[-1]


def check(draft: dict) -> tuple[list[str], list[str]]:
    """The problems that stop this draft being saved for review, and advice that does not."""
    platform, kind = draft.get("platform"), draft.get("kind")
    rule = rules().get(platform) if isinstance(platform, str) else None
    if rule is not None and kind == "profile-update" and person_only(draft) and draft.get("delivery") != "person":
        return [f"{rule['name']} doesn't let OMA change the profile through its API. Set delivery to person so the "
                f"owner makes the change (see {channel_file(platform)})."], []
    if rule is None or kind not in ("post", "reply"):
        return [], []
    limits = rule["post" if kind == "post" else "reply"]
    content = draft.get("content") or {}
    text = content.get("text") or ""
    every: list = [item for item in content.get("media") or [] if isinstance(item, dict)]
    # A cover goes with the video; it isn't one of the post's pictures, so it doesn't count against them.
    covers = [item for item in every if item.get("role") == "cover"]
    media = [item for item in every if item.get("role") != "cover"]
    name, guide = rule["name"], channel_file(platform)
    errors: list[str] = []
    warnings: list[str] = []
    if person_only(draft) and draft.get("delivery") != "person":
        errors.append(f"{name} doesn't let OMA send this {action(draft).replace('_', ' ')} through its API. Set "
                      f"delivery to person so the owner sends it from the app (see {guide}).")
        return errors, warnings
    if covers and kind != "post":
        errors.append("Only a video post takes a cover image; leave `role: cover` out of this reply.")
    if kind == "post":
        allowed = limits.get("media_kinds", [])
        if limits.get("media") == "required" and not media:
            errors.append(f"{name} posts need {_either(allowed)} ({limits['formats']}). Add a compatible cleared "
                          "or original asset to content.media and save again "
                          f"(see {guide} and references/social-publishing.md).")
        wrong = sorted({item.get("kind") for item in media} - set(allowed))
        if wrong:
            errors.append(f"{name} posts take {_either(allowed)}, not {', '.join(wrong)}.")
        if len(media) > limits.get("max_media", len(media)):
            errors.append(f"{name} posts take at most {limits['max_media']} media items; this has {len(media)}.")
        if limits.get("single_video") and any(item.get("kind") == "video" for item in media) and len(media) > 1:
            errors.append(f"A {name} video post has exactly one video and nothing else.")
        if covers:
            videos = [item for item in media if item.get("kind") == "video"]
            if not limits.get("cover"):
                errors.append(f"{name} doesn't take a cover image for a video through its API; leave the cover out.")
            elif len(covers) > 1 or covers[0].get("kind") != "image" or len(videos) != 1:
                errors.append(f"A {name} cover is one image (`role: cover`) that goes with the post's one video.")
        if limits.get("public_media_url") and any(not str(item.get("url", "")).startswith("https://")
                                                  and not (limits.get("media_upload") and item.get("preview"))
                                                  for item in every):
            uploads = " or a preview file (`preview`)" if limits.get("media_upload") else ""
            errors.append(f"{name} fetches media from a public link: give every media item a public https `url`"
                          f"{uploads}.")
        title = content.get("title") or ""
        if limits.get("title") == "required" and not title.strip():
            errors.append(f"{name} posts need a title in content.title.")
        if title and len(title) > limits.get("max_title", len(title)):
            errors.append(f"{name} titles are at most {limits['max_title']} characters; this has {len(title)}.")
        hashtags = len(_HASHTAG.findall(text))
        if hashtags > limits.get("max_hashtags", hashtags):
            errors.append(f"{name} allows at most {limits['max_hashtags']} hashtags; this has {hashtags}.")
    limit = limits.get("max_text_with_media") if media and limits.get("max_text_with_media") else limits.get("max_text")
    parts = _THREAD_BREAK.split(text) if limits.get("thread") else [text]
    for number, part in enumerate(parts, 1):
        if limit and len(part) > limit:
            what = "captions with media" if limit == limits.get("max_text_with_media") else f"{kind}s"
            subject = f"post {number} of the thread" if len(parts) > 1 else "this"
            errors.append(f"{name} {what} are at most {limit:,} characters; {subject} has {len(part):,}.")
    soft = limits.get("soft_max_text")
    if soft and any(len(part) > soft for part in parts) and not errors:
        warnings.append(limits.get("soft_max_text_note") or f"{name} {kind}s usually stay under {soft} characters.")
    return errors, warnings

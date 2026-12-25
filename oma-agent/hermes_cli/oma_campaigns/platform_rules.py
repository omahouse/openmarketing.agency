"""Check a publication draft against what its social platform accepts, before anyone reviews it."""

from functools import cache
import json
from pathlib import Path
import re

_RULES = Path(__file__).with_name("schemas") / "platform-rules.json"
_HASHTAG = re.compile(r"(?<![\w&])#\w+")
# A profile field that holds only a web address, with or without its scheme.
_LINK = re.compile(r"(?:https?://|[\w-]+(?:\.[\w-]+)+(?:[/?#]|$))\S*", re.IGNORECASE)
_TAGGED_LINK = re.compile(r"https?://\S*[?&]utm_\w+=")
# A thread is one publication whose posts are separated by a line holding only "---".
_THREAD_BREAK = re.compile(r"\n[ \t]*---[ \t]*\n")
# Where posts take a first comment (LinkedIn), the same line separates the post from that comment.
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


def owners_choice(draft: dict) -> bool:
    """Whether who sends this is the owner's to choose, also where the API could send it: an answer in someone else's
    thread speaks for them among people who don't know the brand, so a "you post" answer there stays with them."""
    return action(draft) == "reply_elsewhere"


def _comment_parts(draft: dict) -> list[str]:
    """The post's own words, then what follows each break, where the platform's posts take a first comment."""
    platform, text = draft.get("platform"), (draft.get("content") or {}).get("text")
    rule = rules().get(platform) if isinstance(platform, str) else None
    if rule is None or draft.get("kind") != "post" or not rule["post"].get("first_comment") or not isinstance(text, str):
        return []
    # The added line end also finds a break that the text ends on.
    return [part.strip() for part in _THREAD_BREAK.split(text + "\n")]


def first_comment(draft: dict) -> tuple[str, str] | None:
    """A post's own words and the first comment OMA adds under it, or None for a draft without one."""
    parts = _comment_parts(draft)
    return (parts[0], parts[1]) if len(parts) > 1 else None


def _first_comment_errors(rule: dict, comments: list[str]) -> list[str]:
    name, limit = rule["name"], rule["reply"]["max_text"]
    if len(comments) > 1:
        return [f"A {name} post takes one first comment, after one line holding only `---`; this has {len(comments)}. "
                "Leave one."]
    if comments and not comments[0]:
        return ["The first comment after the `---` line is empty: write it, or remove the line."]
    if comments and len(comments[0]) > limit:
        return [f"{name} comments are at most {limit:,} characters; the first comment has {len(comments[0]):,}."]
    return []


def connect_route(platform: str) -> str | None:
    """How a platform gets connected: composio (sign in) or own_app (the brand's developer app first)."""
    rule = rules().get(platform)
    return rule.get("who_posts", {}).get("connect") if rule else None


def _either(kinds: list[str]) -> str:
    words = [_MEDIA_WORDS[kind] for kind in kinds]
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " or " + words[-1]


def _document_errors(kind: object, every: list[dict]) -> list[str]:
    """What any draft gets wrong about a document and its pages, whatever the platform: only a document has a title,
    and page pictures belong to a post's one document."""
    errors = []
    if any("title" in item for item in every if item.get("kind") != "document"):
        errors.append("Only a document has a `title`; leave it out of pictures and videos.")
    pages = [item for item in every if item.get("role") == "page"]
    if not pages:
        return errors
    if kind != "post" or sum(item.get("kind") == "document" for item in every) != 1:
        errors.append("Page pictures (`role: page`) show the pages of a post's one document: save them in a post "
                      "with exactly one `kind: document` item, or leave them out.")
    if any(item.get("kind") != "image" for item in pages):
        errors.append("A page (`role: page`) is a picture of one page of the document: give it `kind: image`.")
    if any(not isinstance(item.get("preview"), dict) for item in pages):
        errors.append("Each page picture (`role: page`) is a file of a published preview: give it `preview`.")
    return errors


def _document_post_errors(name: str, limits: dict, media: list[dict], pages: list[dict],
                          covers: list[dict], reviewer: bool = False) -> list[str]:
    """What the platform refuses in a post's document: page pictures where it doesn't show pages, and (LinkedIn) a
    document beside other media, without a title, or without its page pictures."""
    errors = []
    documents = [item for item in media if item.get("kind") == "document"]
    if pages and not limits.get("document_pages"):
        errors.append(f"{name} doesn't show a document page by page; leave the page pictures (`role: page`) out.")
    if documents and limits.get("single_document") and (len(media) > 1 or covers):
        errors.append(f"A {name} document post carries one document (`kind: document`) and its page pictures "
                      "(`role: page`), nothing else.")
    if limits.get("document_title") == "required" and any(not str(item.get("title") or "").strip()
                                                           for item in documents):
        errors.append(f"Give the {name} document a `title`: {name} shows it on the document.")
    # The pages are for the owner to look through, who knows the document they put in themselves.
    if documents and limits.get("document_pages") == "required" and not pages and not reviewer:
        errors.append("Add one picture per page of the document (`kind: image`, `role: page`, in page order) so the "
                      "owner sees the pages in Approvals.")
    if len(pages) > limits.get("max_document_pages", len(pages)):
        errors.append(f"A {name} document has at most {limits['max_document_pages']} pages; this has {len(pages)} "
                      "page pictures.")
    return errors


def _profile_link_errors(rule: dict, content: dict) -> list[str]:
    """A profile's website link that is longer than the platform's field, which the owner could not save."""
    limit = rule.get("profile", {}).get("max_link")
    if not limit:
        return []
    return [f"The {rule['name']} profile's {field['label']} link is at most {limit} characters; this has "
            f"{len(field['value'].strip())}. Give it one short `ref` and no other tag; if it is still too long, "
            "use the plain link."
            for field in content.get("fields") or []
            if _LINK.fullmatch(field["value"].strip()) and len(field["value"].strip()) > limit]


def check(draft: dict, *, reviewer: bool = False) -> tuple[list[str], list[str]]:
    """The problems that stop this draft being saved for review, and advice that does not. ``reviewer`` is the owner's
    own edit of it."""
    platform, kind = draft.get("platform"), draft.get("kind")
    rule = rules().get(platform) if isinstance(platform, str) else None
    content = draft.get("content") or {}
    every: list = [item for item in content.get("media") or [] if isinstance(item, dict)]
    errors: list[str] = _document_errors(kind, every)
    if rule is not None and kind == "profile-update" and person_only(draft) and draft.get("delivery") != "person":
        return [f"{rule['name']} doesn't let OMA change the profile through its API. Set delivery to person so the "
                f"owner makes the change (see {channel_file(platform)})."], []
    if rule is not None and kind == "profile-update":
        links = " ".join(field["value"] for field in content.get("fields") or [])
        return errors + _profile_link_errors(rule, content), _tag_advice(links)
    if rule is None or kind not in ("post", "reply"):
        return errors, []
    limits = rule["post" if kind == "post" else "reply"]
    text = content.get("text") or ""
    # A cover goes with the video, and a page picture shows a page of the document for the owner's preview; neither is
    # one of the post's pictures, so they don't count against them.
    covers = [item for item in every if item.get("role") == "cover"]
    pages = [item for item in every if item.get("role") == "page"]
    media = [item for item in every if item.get("role") not in ("cover", "page")]
    name, guide = rule["name"], channel_file(platform)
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
        errors += _document_post_errors(name, limits, media, pages, covers, reviewer)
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
    if own := _comment_parts(draft):
        text = own[0]
        errors += _first_comment_errors(rule, own[1:])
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
    return errors, warnings + _tag_advice(content.get("text") or "")


def _tag_advice(text: str) -> list[str]:
    """Advice for a link whose tracking tags the readers of a post, a reply or a profile would see."""
    if not _TAGGED_LINK.search(text):
        return []
    return ["Readers see the tracking tags in this link. Give the link one short name instead, such as "
            "`?ref=pricing-li`, or a short link (references/tracked-links.md), and save again."]

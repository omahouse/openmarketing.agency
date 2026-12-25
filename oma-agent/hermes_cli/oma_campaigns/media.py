"""Media for social publications without a public host.

A media item may name a file in one of the campaign's published previews (``preview: {name, version, file}``) in
place of a public ``url``. Reviewers see the file in Approvals through the signed preview route; nothing is public
before approval. At delivery the publisher runs ``upload``, which prints per media item a public ``url`` the platform
fetches (Instagram ``image_url`` / ``video_url``, Facebook ``url``, Threads ``image_url`` / ``video_url``, Pinterest
image sources, LinkedIn ``document_url``):

- When the Console has a public HTTPS address, the approved file is copied into the Console's public files
  (``hermes_cli.oma_workspace.public_files``) and ``url`` is its permanent ``/static/...`` link. Its ID is derived
  from the publication, revision and asset, so a retry reuses the same link.
- Otherwise Composio hosts it (``hermes_cli.oma_workspace.composio_files``, any key type). The item then also has
  ``file`` (``{name, mimetype, s3key}``, for Instagram ``image_file`` / ``video_file`` and Facebook ``photo`` /
  ``video``), and ``url`` is a direct signed link valid for about an hour.
- ``--files`` has Composio host it in either case, for tools that take only a file reference (LinkedIn ``images``,
  X ``TWITTER_UPLOAD_MEDIA``, YouTube ``videoFilePath``); ``url`` stays the Console's permanent link where there is one.

A document post's page pictures (``role: page``) are the owner's preview of the document's pages: ``upload`` leaves
them out, and ``--pages`` gives only them, in page order, for when the platform refuses the document.

The owner changes a post's media on its edit page: ``edited_media`` is the list they save, ``add_upload`` keeps a file
from their computer as an asset of the campaign, so a post can carry it like any an agent made, and ``public_link``
gives a picture a link for the launch and listing forms that take nothing else.
"""

import argparse
from collections.abc import Callable
from hashlib import sha256
import json
from pathlib import Path
import re
from secrets import token_hex
import sys
from typing import TypeVar

from hermes_cli.oma_workspace import composio_files, public_files, uploads
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.previews import (
    PreviewError, file_parts, media_type, preview_file_digest, previews_root, publish, read_preview_file, valid_slug,
)

from .launch_film import OWN_CUT, film_item
from .platform_rules import rules
from .publications import PublicationError, _agent_campaign, _campaign, _publisher, get_publication

_KINDS = {"image": "image/", "video": "video/", "document": "application/pdf"}
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")
PAGE = "page"
_T = TypeVar("_T")
# A page object in a PDF; pages inside compressed object streams aren't counted (the count is then unknown).
_PDF_PAGE = re.compile(rb"/Type\s*/Page(?![A-Za-z])")


# The files a post can carry, each by its type and the way its bytes start.
_ISO_BOXES = (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip")
_STARTS: dict[str, Callable[[bytes], bool]] = {
    **uploads.INLINE,
    **dict.fromkeys(("video/mp4", "video/quicktime", "video/x-m4v"), lambda data: data[4:8] in _ISO_BOXES),
    "video/webm": lambda data: data.startswith(b"\x1aE\xdf\xa3"),
}


def file_kind(name: str) -> str | None:
    """What a post carries a file of this name as (image, video or document), or None for one no post can carry."""
    kind = media_type(name).split(";")[0]
    return None if kind not in _STARTS else "document" if kind == "application/pdf" else kind.split("/")[0]


def _free_id(name: str, taken: set[str]) -> str:
    """An ID for a new media item, after its file and unlike the post's others; it joins ``taken``."""
    base = _SAFE_NAME.sub("-", name).strip("-")[:200] or "file"
    asset_id = next(each for each in (base, *(f"{base}-{n}" for n in range(2, 400))) if each not in taken)
    taken.add(asset_id)
    return asset_id


def edited_media(draft: dict, media: object) -> list[dict]:
    """A post's media as its reviewer left it, in their order. Each entry is an item the post has, by its ``asset_id``
    alone; a file of the campaign's assets (``preview``, with ``role: cover`` for a video's cover); or a file already
    online (``url`` with its ``kind``), for a platform that takes nothing else (TikTok). Page pictures aren't named:
    they stay with the document they show, and go with it. A video in the launch film's place is marked as the film, so
    the owner is asked about it and the launch page gets its link just the same."""
    if draft["kind"] not in _OWN_MEDIA_KINDS:
        raise PublicationError(422, "Only a post's pictures and videos can be changed this way.")
    wrong = PublicationError(422, "The post's pictures and videos couldn't be read. Refresh and try again.")
    if not isinstance(media, list) or len(media) > 20:
        raise wrong
    had = draft["content"].get("media") or []
    left = {item["asset_id"]: item for item in had if item.get("role") != PAGE}
    taken = {item["asset_id"] for item in had}
    cut = {"role": OWN_CUT} if film_item(draft) else {}
    items: list[dict] = []
    for entry in media:
        if not isinstance(entry, dict):
            raise wrong
        if set(entry) == {"asset_id"}:
            item = left.pop(entry["asset_id"], None) if isinstance(entry["asset_id"], str) else None
            if item is None:
                raise wrong
            items.append(item)
            continue
        if set(entry) == {"url", "kind"} and entry["kind"] in ("image", "video") and isinstance(entry["url"], str):
            url = entry["url"].strip()
            if not re.fullmatch(r"https://[^\s/]+/\S+", url) or len(url) > 2000:
                raise PublicationError(422, "Paste the file's full link, starting with https://.")
            asset_id = _free_id(Path(url.split("?")[0]).stem, taken)
            items.append({"asset_id": asset_id, "kind": entry["kind"], **(cut if entry["kind"] == "video" else {}), "url": url})
            continue
        ref = entry.get("preview")
        if (not {"preview"} <= set(entry) <= {"preview", "role"} or entry.get("role", "cover") != "cover"
                or not isinstance(ref, dict) or set(ref) != {"name", "version", "file"} or not valid_slug(ref["name"])
                or type(ref["version"]) is not int or file_parts(ref["file"]) is None):
            raise wrong
        kind = file_kind(ref["file"])
        if kind is None:
            raise PublicationError(422, f"{Path(ref['file']).name} {_NOT_FOR_POSTS}")
        asset_id = _free_id(f"{ref['name']}-v{ref['version']}-{Path(ref['file']).stem}", taken)
        items.append({"asset_id": asset_id, "kind": kind,
                      **({"role": "cover"} if "role" in entry else cut if kind == "video" else {}),
                      **({"title": Path(ref["file"]).stem[:300]} if kind == "document" else {}), "preview": ref})
    kept = {item["asset_id"] for item in items}
    if any(item.get("kind") == "document" and item["asset_id"] in kept for item in had):
        items += [item for item in had if item.get("role") == PAGE]
    return items


_NOT_FOR_POSTS = ("can’t go in a post. Use a PNG, JPEG, GIF or WebP picture, an MP4, MOV or WebM video, or a PDF.")


def add_upload(home: Path, campaign_id: str, upload_id: object) -> dict:
    """Keep a file the owner uploaded as an asset of the campaign, under a name no other asset has."""
    _campaign(home, campaign_id)
    try:
        path = uploads.uploaded_file(home, upload_id)
    except WorkspaceError as error:
        raise PublicationError(error.status, str(error)) from None
    kind, stem = file_kind(path.name), path.stem
    with path.open("rb") as file:
        start = file.read(16)
    if kind is None or not _STARTS[media_type(path.name).split(";")[0]](start):
        raise PublicationError(422, f"{path.name} {_NOT_FOR_POSTS}")
    base = re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")[:56].strip("-") or f"your-{kind}"
    folder = previews_root(home) / campaign_id
    name = next(name for name in (base, *(f"{base}-{n}" for n in range(2, 10_000))) if not (folder / name).exists())
    try:
        meta = publish(campaign_id, name, path, title=stem, home=home)
    except PreviewError as error:
        raise PublicationError(error.status, str(error)) from None
    return {"campaign": campaign_id, "name": name, "version": meta["version"], "file": path.name, "title": meta["title"],
            "kind": kind, "size": meta["files"][0]["size"]}


def public_link(home: Path, campaign_id: str, name: object, version: object, file: object) -> dict:
    """A lasting public link to a picture of the campaign's assets. It is online at once, as the pictures agents put
    in these forms are."""
    _campaign(home, campaign_id)
    if not isinstance(name, str) or type(version) is not int or not isinstance(file, str) or file_kind(file) != "image":
        raise PublicationError(422, "Pick a PNG, JPEG, GIF or WebP picture.")
    base = public_files.public_base()
    if not base:
        raise PublicationError(409, "This form takes only links, and OMA has no public web address to give the picture "
                                    "one. Put the picture online yourself and paste its link.")
    try:
        content, _ = read_preview_file(home / "oma", campaign_id, name, version, file)
        safe = _SAFE_NAME.sub("-", Path(file).name).strip("-.") or "picture"
        return {"url": base + public_files.publish_content(safe, content, token_hex(16))}
    except PreviewError as error:
        raise PublicationError(error.status, str(error)) from None
    except public_files.PublicFileError as error:
        raise PublicationError(422, str(error)) from None


def preview_media(draft: dict) -> list[dict]:
    """The media items that point at a preview file instead of a public link."""
    media = (draft.get("content") or {}).get("media") or []
    return [item for item in media if isinstance(item, dict) and isinstance(item.get("preview"), dict)]


def _from_preview(read: Callable[..., tuple[_T, str]], home: Path, campaign_id: str, item: dict) -> tuple[_T, str]:
    """What ``read`` gives for the item's preview file, and its media type, which must fit the item's kind."""
    ref = item["preview"]
    label = f"Media {item.get('asset_id')}: preview {ref.get('name')} v{ref.get('version')} {ref.get('file')}"
    try:
        found, media_type = read(home / "oma", campaign_id, ref.get("name"), ref.get("version"), ref.get("file"))
    except PreviewError:
        raise PublicationError(422, f"{label} isn't published for this campaign.") from None
    media_type = media_type.split(";")[0]
    prefix = _KINDS.get(item.get("kind"))
    if prefix is None or not media_type.startswith(prefix):
        what = "a PDF document" if item.get("kind") == "document" else item.get("kind")
        raise PublicationError(422, f"{label} is {media_type}, not {what}.")
    if isinstance(found, bytes) and item.get("kind") == "document" and not found.startswith(b"%PDF-"):
        raise PublicationError(422, f"{label} is named .pdf but isn't a PDF file.")
    return found, media_type


def pdf_pages(content: bytes) -> int | None:
    """How many pages a PDF has, or None when its pages are compressed out of sight."""
    return len(_PDF_PAGE.findall(content)) or None


def check_draft_media(home: Path, campaign_id: str, draft: dict, *, publication_id: str | None = None,
                      reviewer: bool = False) -> None:
    """Refuse a draft whose preview media is missing or of the wrong kind, or whose image or video another post of
    the campaign already uses, before anyone reviews it. A ``reviewer`` who picks a file another post uses means it."""
    pages: dict[int, int | None] = {}
    digests: dict[int, str] = {}
    for item in preview_media(draft):
        if item.get("kind") == "document":
            content = _from_preview(read_preview_file, home, campaign_id, item)[0]
            pages[id(item)] = pdf_pages(content)
            digests[id(item)] = sha256(content).hexdigest()
        else:  # Videos are large, so only their digest is kept.
            digests[id(item)] = _from_preview(preview_file_digest, home, campaign_id, item)[0]
    _check_document_pages(draft, pages)
    if draft.get("kind") in _OWN_MEDIA_KINDS:
        _check_media_is_new(home, campaign_id, draft, publication_id, digests, reviewer)


def _check_document_pages(draft: dict, counted: dict[int, int | None]) -> None:
    platform = draft.get("platform")
    rule = rules().get(platform) if isinstance(platform, str) else None
    most = ((rule or {}).get("post") or {}).get("max_document_pages")
    for item in (draft.get("content") or {}).get("media") or []:
        if not isinstance(item, dict) or item.get("kind") != "document" or id(item) not in counted:
            continue
        pages = counted[id(item)]
        if most and pages and pages > most:
            raise PublicationError(422, f"Media {item.get('asset_id')} has {pages} pages; a {rule['name']} document "
                                        f"has at most {most}.")


# Kinds whose media is a post's own picture or video; listings, launches and pull requests carry the brand's files.
_OWN_MEDIA_KINDS = ("post", "reply")
# A failed publication never went out and a deleted one is gone, so their media is free again.
_HOLDING_STATUSES = ("draft", "pending_approval", "approved", "publishing", "published")


def _media_key(item: dict, digest: str | None) -> str | None:
    """The same bytes, or the same public link, are the same asset whatever the file is called."""
    if digest is not None:
        return "sha256:" + digest
    url = item.get("url")
    return "url:" + url.strip() if isinstance(url, str) and url.strip() else None


def _without_ids(content: object) -> str:
    """The content without publication IDs: one post saved for two accounts differs only by the ID in its links."""
    return re.sub(r"[0-9a-f]{32}", "", json.dumps(content, ensure_ascii=False, sort_keys=True))


def _check_media_is_new(home: Path, campaign_id: str, draft: dict, publication_id: str | None,
                        digests: dict[int, str], reviewer: bool = False) -> None:
    from .storage import connect_campaign_data

    # A page picture shows a page of the post's own document, whose PDF is checked here; carousels often end on the
    # same page, so page pictures aren't compared.
    media = [item for item in (draft.get("content") or {}).get("media") or []
             if isinstance(item, dict) and item.get("role") != PAGE]
    mine: dict[str, str] = {}
    for item in media:
        key = _media_key(item, digests.get(id(item)))
        if key is None:
            continue
        if key in mine:
            raise PublicationError(422, f"Media {item.get('asset_id')} is the same file as {mine[key]} in this post. "
                                        "Use each image or video once.")
        mine[key] = str(item.get("asset_id"))
    if not mine or reviewer:
        return
    directory, _config = _campaign(home, campaign_id)
    slots = ",".join("?" for _ in _HOLDING_STATUSES)
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(
            "SELECT p.id, p.status, r.draft FROM publications p JOIN publication_revisions r "
            f"ON r.publication_id = p.id AND r.revision = p.revision WHERE p.status IN ({slots}) AND p.id != ?",
            (*_HOLDING_STATUSES, publication_id or ""),
        ).fetchall() if conn else []
    read: dict[tuple, str | None] = {}
    content = _without_ids(draft.get("content"))
    for other_id, status, other_draft in rows:
        other = json.loads(other_draft)
        # The same post sent to another account is one post with several destinations, not media reused.
        if other.get("kind") not in _OWN_MEDIA_KINDS or _without_ids(other.get("content")) == content:
            continue
        for item in (other.get("content") or {}).get("media") or []:
            if not isinstance(item, dict) or item.get("role") == PAGE:
                continue
            ref = item.get("preview")
            digest = None
            if isinstance(ref, dict):
                where = (ref.get("name"), ref.get("version"), ref.get("file"))
                if not (isinstance(where[0], str) and isinstance(where[1], int) and isinstance(where[2], str)):
                    continue
                if where not in read:
                    try:
                        read[where] = preview_file_digest(home / "oma", campaign_id, *where)[0]
                    except PreviewError:
                        read[where] = None  # The asset was deleted since: nothing left to compare.
                digest = read[where]
                if digest is None:
                    continue
            key = _media_key(item, digest)
            if key in mine:
                raise PublicationError(422, (
                    f"Media {mine[key]} is already used by publication {other_id} ({other.get('platform')}, "
                    f"{status.replace('_', ' ')}). Every post needs its own image or video: make a new one or pick "
                    "another, even for the same idea on another platform."))


def _public_url(publication_id: str, revision: int, asset_id: str, name: str, content: bytes) -> str | None:
    """The approved file's permanent public link on the Console, or None when the Console can't serve one."""
    base = public_files.public_base()
    if not base:
        return None
    file_id = sha256(f"{publication_id}:{revision}:{asset_id}".encode()).hexdigest()[:32]
    try:
        return base + public_files.publish_content(name, content, file_id)
    except public_files.PublicFileError:
        return None  # Not set up on this install; the Composio upload still works.


def upload(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int, *,
           files: bool = False, pages: bool = False, run_cells=None, transport=None) -> list[dict]:
    """Make the publication's approved preview media fetchable and return each item's link (and file reference).

    ``files`` adds a Composio file reference also when the Console serves the file. ``pages`` returns only a
    document's page pictures, which are otherwise left out."""
    _directory, config = _campaign(home, campaign_id)
    publisher, _board = _publisher(home, config)
    if agent_id != publisher:
        raise PublicationError(403, "Only the campaign publisher uploads media at delivery.")
    record = get_publication(home, campaign_id, agent_id, publication_id)
    if record["revision"] != revision:
        raise PublicationError(409, "This revision is not the current one.")
    if record.get("status") in ("draft", "pending_approval"):
        raise PublicationError(409, "This publication isn't approved yet, so its media stays private.")
    uploaded = []
    for item in preview_media(record):
        if (item.get("role") == PAGE) != pages:
            continue
        content, media_type = _from_preview(read_preview_file, home, campaign_id, item)
        name = _SAFE_NAME.sub("-", Path(item["preview"]["file"]).name).strip("-") or "media"
        # A cover keeps its role, so the publisher passes it as the cover and not as one more picture.
        role = {"role": item["role"]} if item.get("role") else {}
        # A document carries its title, which the platform shows on it.
        title = {"title": item["title"]} if item.get("kind") == "document" and item.get("title") else {}
        entry = {"asset_id": item["asset_id"], "kind": item["kind"], **role, **title}
        url = _public_url(publication_id, revision, item["asset_id"], name, content)
        if url and not files:
            uploaded.append({**entry, "url": url})
            continue
        path = f"/mnt/files/oma/{publication_id}-{revision}/{_SAFE_NAME.sub('-', item['asset_id'])}-{name}"
        try:
            hosted = composio_files.upload(home, path, content, media_type, name=name,
                                           label=f"Media {item['asset_id']}", run=run_cells, transport=transport)
        except composio_files.ComposioFileError as error:
            if error.status == 409:
                fix = ("Pass the media's url where the tool takes a link." if url
                       else "Give the media a public https url instead.")
                raise PublicationError(409, "Composio isn't connected for this workspace, so preview media can't be "
                                            f"uploaded there. {fix}") from None
            raise PublicationError(error.status, f"{error} Try again with `publications retry`.") from None
        # The Console's link doesn't expire, so it stays the link when there is one.
        uploaded.append({**entry, "file": hosted["file"], "url": url or hosted["url"]})
    return uploaded


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    up = commands.add_parser("upload", help="Upload a publication's preview media at delivery (publisher only)")
    up.add_argument("publication_id")
    up.add_argument("revision", type=int)
    up.add_argument("--files", action="store_true",
                    help="Also give each item a Composio file reference, for tools that take only a file")
    up.add_argument("--pages", action="store_true",
                    help="Only a document's page pictures (role page), in page order, for when the document is refused")
    args = parser.parse_args(argv)
    try:
        home, campaign_id, agent_id = _agent_campaign()
        result = upload(home, campaign_id, agent_id, args.publication_id, args.revision, files=args.files,
                        pages=args.pages)
    except PublicationError as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        return 1
    print(json.dumps({"media": result}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

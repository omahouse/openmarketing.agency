"""The launch film's way from YouTube into the launch page.

Product Hunt plays a film only from its YouTube watch link, so the campaign that made the film uploads it as a YouTube
``post`` publication. The film is the 16:9 video of the campaign's ``launch-film`` preview. In every campaign mode the
owner is asked whether they like it (``publications._needs_person``), whenever they get to it. A yes uploads it. A no
that says what to change has the film made again and asked about again, and a no without one launches without a film
(``skips``), until they say yes after all. OMA checks the upload when it is saved, and puts its link into the Product
Hunt page: when the upload has gone out, and whenever the page is saved after that. No agent has to carry the link
across.
"""

from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import re
import sqlite3
from typing import Any

from hermes_cli.oma_campaigns.launch_catalog import LAUNCH_KIND
from hermes_cli.oma_campaigns.storage import connect_campaign_data

FILM = "launch-film"
# What a launch page without its film waits for, in the words its writer reads, and why the writer leaves it out.
VIDEO_LINK = "the video's YouTube link"
LINK_COMES = " Leave the video's link out: OMA puts it in by itself once the film's YouTube upload has gone out."
# What the owner's yes to the film does next, as a chat tells them.
YES_SENDS = "OMA uploads the film to YouTube, then adds it to the Product Hunt launch."
_UPRIGHT = "9x16"  # the film's vertical cut, for the social campaigns; Product Hunt plays the 16:9 film
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_IN_LINK = re.compile(r"(?:youtu\.be/|/(?:shorts|embed|live)/|[?&]v=)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])")
# A licence that asks for credit, as credits files write it: by its link or by its name.
_ATTRIBUTION = re.compile(r"creativecommons\.org/licenses/by(?:-sa)?/(\d\.\d)|\bCC[ -]BY(?:-SA)?[ -](\d\.\d)", re.IGNORECASE)
_LOG = logging.getLogger(__name__)


def film_item(draft: object) -> dict | None:
    """The launch film among a YouTube post's media, or None when the draft is anything else."""
    if not isinstance(draft, dict) or draft.get("platform") != "youtube" or draft.get("kind") != "post":
        return None
    for item in (draft.get("content") or {}).get("media") or []:
        preview = item.get("preview") if isinstance(item, dict) else None
        if (isinstance(preview, dict) and item.get("kind") == "video" and preview.get("name") == FILM
                and _UPRIGHT not in str(preview.get("file"))):
            return item
    return None


def _was_film(directory: Path, publication_id: object) -> bool:
    """Whether this upload was saved with the launch film. It stays the film's upload when the owner puts their own cut
    in the film's place, so the launch page still gets its link."""
    with connect_campaign_data(directory) as conn:
        rows = conn.execute("SELECT draft FROM publication_revisions WHERE publication_id = ? ORDER BY revision",
                            (publication_id,)).fetchall() if conn else []
    return any(film_item(json.loads(row["draft"])) for row in rows)


def upload_faults(home: Path, campaign_id: str, draft: dict) -> list[str]:
    """What a launch film's upload still lacks, each with its fix: the cover, which Product Hunt shows until someone
    plays the film, and the credit its music's licence asks for."""
    item = film_item(draft)
    if item is None:
        return []
    from hermes_cli.oma_workspace.previews import PreviewError, read_preview_file

    content, preview, faults = draft["content"], item["preview"], []
    if not any(isinstance(other, dict) and other.get("role") == "cover" for other in content["media"]):
        cover = {"asset_id": "film-cover", "kind": "image", "role": "cover",
                 "preview": {"name": FILM, "version": preview.get("version"), "file": "cover.jpg"}}
        faults.append("The launch film needs its cover, the picture Product Hunt shows until someone plays the film. Add "
                      f"it to content.media: {json.dumps(cover)}.")
    folder = str(preview.get("file")).rpartition("/")[0]
    try:
        credits = read_preview_file(home / "oma", campaign_id, FILM, preview.get("version"),
                                    f"{folder}/CREDITS.md" if folder else "CREDITS.md")[0].decode("utf-8", "replace")
    except PreviewError:
        return [*faults, "The launch film's preview has no CREDITS.md beside the film, so OMA can't tell what its music's "
                         "licence asks for. Publish the preview again with it."]
    if _ATTRIBUTION.search(credits) and not _ATTRIBUTION.search(str(content.get("text"))):
        faults.append("The launch film uses work under a Creative Commons Attribution licence. Put its credit lines from the "
                      "preview's CREDITS.md in the description: the work, who made it, the licence and the licence's link.")
    return faults


def watch_link(result: object) -> str | None:
    """A finished upload as the full watch link, the only form Product Hunt plays."""
    if not isinstance(result, dict):
        return None
    found = _VIDEO_ID.fullmatch(str(result.get("provider_id") or "")) or _IN_LINK.search(str(result.get("url") or ""))
    return f"https://www.youtube.com/watch?v={found.group(found.lastindex or 0)}" if found else None


def _rows(directory: Path, where: str) -> list[sqlite3.Row]:
    with connect_campaign_data(directory) as conn:
        return conn.execute("SELECT p.*, r.draft FROM publications p JOIN publication_revisions r "
                            f"ON r.publication_id = p.id AND r.revision = p.revision WHERE {where} "
                            "ORDER BY p.updated_at DESC, p.seq DESC").fetchall() if conn else []


def film_link(directory: Path) -> str | None:
    """The watch link of the campaign's launch film, from its newest upload that went out."""
    for row in _rows(directory, "p.status = 'published'"):
        if ((link := watch_link(json.loads(row["result"] or "null")))
                and (film_item(json.loads(row["draft"])) or _was_film(directory, row["id"]))):
            return link
    return None


def _page(draft: object, *, refused: bool = False) -> dict | None:
    """The fields of a Product Hunt page that has no film, else None. One that says it goes without a film counts only
    with ``refused``."""
    if not isinstance(draft, dict) or draft.get("kind") != LAUNCH_KIND or draft.get("platform") != "product-hunt":
        return None
    try:
        fields = json.loads((draft.get("content") or {}).get("text") or "")
    except (AttributeError, TypeError, ValueError, RecursionError):
        return None
    if not isinstance(fields, dict) or fields.get("video_url") or ("without_video" in fields and not refused):
        return None
    return fields


def with_film(directory: Path, draft: Any) -> Any:
    """The launch page with the film's link in it, once the film's upload has gone out. A page that names its video, or
    says it goes without one, stays as it is, and so does every other draft."""
    fields = _page(draft)
    link = film_link(directory) if fields is not None else None
    if fields is None or link is None:
        return draft
    text = json.dumps({**fields, "video_url": link}, ensure_ascii=False)
    return {**draft, "content": {**draft["content"], "text": text}}


def finish_page(home: Path, campaign_id: str, upload: dict) -> dict | None:
    """Save the launch page that waits for this film again, now with its link, and say where the page stands. A page saved
    to go without a film takes it too when the owner said yes to the film after that: their last word counts. None when
    ``upload`` isn't a launch film that went out, or no page takes one."""
    if upload.get("status") != "published":
        return None
    from hermes_cli.oma_campaigns.publications import PublicationError, _campaign, _now, save_publication

    directory, _config = _campaign(home, campaign_id)
    if film_item(upload) is None and not _was_film(directory, upload.get("id")):
        return None
    yes = (upload.get("approval") or {}).get("at") or ""
    for row in _rows(directory, "p.status IN ('draft', 'pending_approval')"):
        draft = json.loads(row["draft"])
        fields = _page(draft, refused=row["updated_at"] < yes)
        if fields is None:
            continue
        text = json.dumps({key: value for key, value in fields.items() if key != "without_video"}, ensure_ascii=False)
        # A page is submitted once it is approved. The time it was saved with may be days old, which a save refuses.
        at = max(row["scheduled_at"] or "", datetime.fromisoformat(_now()).astimezone(UTC).isoformat())
        try:
            page = save_publication(home, campaign_id, row["author"],
                                    {**draft, "content": {**draft["content"], "text": text}, "scheduled_at": at},
                                    publication_id=row["id"], revision=row["revision"])
        except (PublicationError, OSError, sqlite3.Error, ValueError):
            # The upload is recorded. The page takes the link when its writer saves it next.
            _LOG.warning("Could not put the launch film's link into the launch page %s.", row["id"])
            return None
        return {"id": page["id"], "revision": page["revision"], "status": page["status"],
                **({"warnings": page["warnings"]} if page.get("warnings") else {})}
    return None

"""Files Composio hosts for a short time, for when the Console has no public HTTPS address.

Through the workspace's Composio router (any key type, including a For You consumer key, which Composio's REST file
API refuses), a file is rebuilt in the Composio sandbox in base64 cells, checked against its MD5, and stored with the
sandbox's ``upload_local_file``. That returns a file reference (``{name, mimetype, s3key}``) that Composio tools
take as a file input (Instagram ``image_file`` / ``video_file``, Facebook ``photo`` / ``video``) and a short link
that redirects to a direct signed link anyone can fetch.

Composio's limits: the signed link is valid for one hour (``X-Amz-Expires=3600``; For You has no setting to change
it), the file is deleted after 24 hours and can't be taken offline sooner, and each cell is one Composio tool call.
"""

from __future__ import annotations

from base64 import b64encode
from datetime import UTC, datetime, timedelta
from hashlib import md5
import json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

WORKBENCH = "COMPOSIO_REMOTE_WORKBENCH"
CHUNK = 384 * 1024  # Raw bytes per sandbox cell; about 512 KB once base64-encoded.
MARK = "OMA_UPLOAD "
# Each cell is a Composio tool call, so a file costs about one call per 384 KB; keep uploads to what a post needs.
MAX_FILE_SIZE = 100 * 1024 * 1024


class ComposioFileError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def cells(path: str, content: bytes) -> list[str]:
    """Sandbox cells that rebuild the file at ``path``, check it, and store it with ``upload_local_file``."""
    batch = []
    for start in range(0, max(len(content), 1), CHUNK):
        mode = "wb" if start == 0 else "ab"
        chunk = b64encode(content[start:start + CHUNK]).decode("ascii")
        batch.append(f"import base64, os\nos.makedirs(os.path.dirname({path!r}), exist_ok=True)\n"
                     f"open({path!r}, {mode!r}).write(base64.b64decode({chunk!r}))\nprint('OMA_OK')")
    batch.append(
        "import hashlib, json\n"
        f"data = open({path!r}, 'rb').read()\n"
        f"if hashlib.md5(data).hexdigest() != {md5(content, usedforsecurity=False).hexdigest()!r}:\n"
        "    print('OMA_MISMATCH')\n"
        "else:\n"
        f"    result, error = upload_local_file({path!r})\n"
        f"    print({MARK!r} + json.dumps({{'s3key': (result or {{}}).get('s3key'), \"\n"
        "'s3_url': (result or {}).get('s3_url'), 'error': error}))")
    return batch


def run_cells(home: Path, batch: list[str]) -> list[str]:
    """Run sandbox cells in order through the workspace's Composio router and return each cell's stdout."""
    import anyio
    import httpx2
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    from hermes_cli.oma_workspace.server import composio_credentials
    from tools.mcp_tool_errors import _make_mcp_body_cap_transport

    router, key = composio_credentials(home / "oma")
    if not isinstance(router, dict) or not router.get("url") or not key:
        raise ComposioFileError(409, "Composio isn't connected for this workspace.")

    async def request():
        transport = _make_mcp_body_cap_transport(httpx2, httpx2.AsyncHTTPTransport(), 1024 * 1024)
        async with httpx2.AsyncClient(timeout=200, follow_redirects=False, trust_env=False, transport=transport,
                                      headers={router["header"]: key, "Accept-Encoding": "identity"}) as client:
            async with streamable_http_client(router["url"], http_client=client) as streams:
                async with ClientSession(*streams[:2]) as session:
                    await session.initialize()
                    outputs = []
                    for cell in batch:
                        result = await session.call_tool(WORKBENCH, {
                            "code_to_execute": cell, "thought": "Put a file online for OMA",
                            "current_step": "UPLOADING_FILE"})
                        text = "".join(getattr(part, "text", "") for part in result.content)
                        try:
                            data = json.loads(text).get("data") or {}
                        except (ValueError, AttributeError):
                            data = {}
                        outputs.append(str(data.get("stdout") or ""))
                        if data.get("error") or data.get("stderr"):
                            break
                    return outputs

    try:
        return anyio.run(request)
    except Exception:
        # Router errors can echo request details; keep the key and file bytes out of the message.
        raise ComposioFileError(502, "The Composio sandbox upload failed.") from None


def signed_url(short_url: object, *, transport=None) -> str | None:
    """Resolve Composio's redirecting file link to the direct signed link a platform can fetch."""
    import httpx2

    parts = urlsplit(short_url) if isinstance(short_url, str) else None
    if not isinstance(short_url, str) or not parts or parts.scheme != "https" \
            or not (parts.hostname or "").endswith("composio.dev"):
        return None
    try:
        with httpx2.Client(timeout=30, follow_redirects=False, trust_env=False, transport=transport) as client:
            response = client.head(short_url)
    except httpx2.HTTPError:
        return None
    target = response.headers.get("location") if response.status_code in (301, 302, 303, 307, 308) else None
    return target if isinstance(target, str) and urlsplit(target).scheme == "https" else None


def expires_at(url: str | None) -> str | None:
    """When a signed link stops working (UTC, ISO 8601), read from its X-Amz-Date and X-Amz-Expires."""
    query = parse_qs(urlsplit(url).query) if url else {}
    try:
        start = datetime.strptime(query["X-Amz-Date"][0], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
        return (start + timedelta(seconds=int(query["X-Amz-Expires"][0]))).isoformat().replace("+00:00", "Z")
    except (KeyError, IndexError, ValueError):
        return None


def upload(home: Path, path: str, content: bytes, mimetype: str, *, label: str, name: str | None = None, run=None,
           transport=None) -> dict:
    """Host ``content`` at ``path`` in the Composio sandbox's file mount and return its reference and links.

    Returns ``{"file": {name, mimetype, s3key}, "url": <direct signed link or None>, "short_url": <redirecting
    link or None>}``. ``label`` names the file in errors ("Media hero", "card.png"); ``name`` is the file reference's
    name, by default the last part of ``path``.
    """
    if len(content) > MAX_FILE_SIZE:
        raise ComposioFileError(413, f"{label} is larger than the {MAX_FILE_SIZE // 1024 // 1024} MB OMA uploads "
                                     "to Composio.")
    outputs = (run or run_cells)(home, cells(path, content))
    last = outputs[-1] if outputs else ""
    if "OMA_MISMATCH" in last:
        raise ComposioFileError(502, f"{label} arrived incomplete in the Composio sandbox.")
    line = next((line for line in last.splitlines() if line.startswith(MARK)), None)
    result = json.loads(line[len(MARK):]) if line else {}
    if not isinstance(result.get("s3key"), str) or not result["s3key"]:
        detail = f": {str(result['error'])[:200]}" if result.get("error") else ""
        raise ComposioFileError(502, f"Composio didn't store {label[:1].lower() + label[1:]}{detail}.")
    short = result.get("s3_url") if isinstance(result.get("s3_url"), str) else None
    return {"file": {"name": name or Path(path).name, "mimetype": mimetype, "s3key": result["s3key"]},
            "url": signed_url(short, transport=transport), "short_url": short}

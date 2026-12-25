"""Support browser delivery to any catalog or added directory that has no dedicated adapter.

The publisher drives its own browser through the directory's sign-up, sign-in and
submission forms. This module gives it the two things a browser cannot: a
per-directory account kept private in the Workspace, and the confirmation link or
one-time code the directory mailed to the listing inbox (Gmail through Composio, or
any IMAP inbox saved with ``directory-imap``).
"""

from contextlib import contextmanager
from email.utils import getaddresses
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import stat
import string
from time import time
from urllib.parse import quote, quote_plus, urlsplit

from .directory_catalog import excluded, get_directory, load_catalog
from .directory_imap import ImapMailbox, check_settings
from .directory_mail_policy import imitates, mail_policy
from .directory_provider import (DirectoryGmail, DirectoryProviderError, _headers, _message_body, _message_time,
                                 _public_url, _result_clauses, resolve_tracking_link)
from .directory_routes import DIRECTORY_ROUTES
from .launch_catalog import browser_launch, get_launch
from .source import _member

_ACCOUNTS = "web-accounts.json"
_MAX_ACCOUNTS_BYTES = 1024 * 1024
_MAX_LOOKBACK = 7 * 24 * 60 * 60
_CODE_CONTEXT = re.compile(
    r"(?:code|otp|one[- ]time|passcode|pin|verification|verify|confirm|security|login|sign[- ]in)"
    r"[^0-9]{0,30}?(?<![0-9A-Za-z])([0-9]{4,8}|[A-Z0-9]{6,8})(?![0-9A-Za-z])",
    re.IGNORECASE,
)
_CODE_BEFORE = re.compile(r"(?<![0-9A-Za-z])([0-9]{4,8})(?![0-9A-Za-z])[^0-9A-Za-z]{0,20}"
                          r"(?:is your|is the)\s+(?:verification|confirmation|login|sign[- ]in|one[- ]time)?\s*code",
                          re.IGNORECASE)
_LINK_STEP = re.compile(r"(?:confirm|verif|activat|magic|login|sign[-_]?in|auth|callback|token|validate)", re.IGNORECASE)
_LINK_CONFIRM = re.compile(r"(?:confirm|verif|activat|validat)", re.IGNORECASE)
_MESSAGE_ID = re.compile(r"<([\w.!#$%&'*+/=?^~|-]{1,200}@[\w.:\[\]-]{1,200})>", re.ASCII)
_GMAIL_HOSTS = {"gmail.com", "googlemail.com"}
_LINK_SKIP = re.compile(r"(?:unsubscribe|preferences|privacy|terms|/legal|support|help|twitter\.|facebook\.|linkedin\.)",
                        re.IGNORECASE)


def web_directory(platform: str) -> dict | None:
    """The catalog entry for a directory or launch board delivered through the browser, or None for adapter routes."""
    if not isinstance(platform, str) or platform in DIRECTORY_ROUTES:
        return None
    if (launch := browser_launch(platform)) is not None:
        return launch
    if excluded(platform):
        return None
    return get_directory(platform)


def _registrable(host: str) -> str:
    labels = host.lower().removeprefix("www.").split(".")
    # Keep three labels for common second-level public suffixes such as co.uk or com.au.
    if len(labels) >= 3 and labels[-2] in {"co", "com", "org", "net", "ac", "gov", "edu"} and len(labels[-1]) == 2:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


def venue_domains(entry: dict) -> set[str]:
    """Domains the directory may mail from or link to: its website and its submission host."""
    domains = set()
    for key in ("website", "submission_url"):
        host = urlsplit(entry.get(key) or "").hostname
        if host:
            domains.add(_registrable(host))
    return domains


def _on_domain(host: str | None, domains: set[str]) -> bool:
    host = (host or "").lower().rstrip(".")
    return any(host == domain or host.endswith("." + domain) for domain in domains)


# Account storage -------------------------------------------------------------------------------

def _store(home: Path) -> Path:
    directory = _member(_member(home, "oma"), "directory-submissions")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    mode = directory.stat().st_mode
    if not stat.S_ISDIR(mode) or (os.name == "posix" and mode & 0o077):
        raise OSError("Directory submission storage must be a private directory.")
    return _member(directory, _ACCOUNTS)


@contextmanager
def _locked_accounts(home: Path):
    path = _store(home)
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or (os.name == "posix" and info.st_mode & 0o077):
            raise OSError("Directory account storage must be a private file.")
        fcntl.flock(fd, fcntl.LOCK_EX)
        raw = os.pread(fd, _MAX_ACCOUNTS_BYTES + 1, 0)
        if len(raw) > _MAX_ACCOUNTS_BYTES:
            raise OSError("Directory account storage is too large.")
        accounts = json.loads(raw) if raw.strip() else {}
        if not isinstance(accounts, dict):
            raise OSError("Directory account storage is unreadable.")
        yield accounts
        data = json.dumps(accounts, sort_keys=True).encode()
        os.ftruncate(fd, 0)
        os.pwrite(fd, data, 0)
        os.fsync(fd)
    finally:
        os.close(fd)


def _password() -> str:
    # Satisfy common password rules: upper, lower, digit and symbol, 20 characters.
    alphabet = string.ascii_letters + string.digits
    core = [secrets.choice(alphabet) for _ in range(16)]
    extra = [secrets.choice(string.ascii_uppercase), secrets.choice(string.ascii_lowercase),
             secrets.choice(string.digits), secrets.choice("!@#$%*-_")]
    chars = core + extra
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def directory_account(home: Path, directory_id: str, email: str, *, gmail: DirectoryGmail | None = None) -> dict:
    """Return the directory account for this inbox, creating its password the first time."""
    entry = web_directory(directory_id)
    if entry is None:
        raise ValueError("Choose a catalog or added directory without a dedicated route (add a new one with directory-add <url>). Adapter routes manage their own accounts.")
    email = email.strip().lower()
    if imap_settings(home, email) is None:
        (gmail or DirectoryGmail(home)).mailbox(email)
    key = f"{directory_id}:{email}"
    with _locked_accounts(home) as accounts:
        account = accounts.get(key)
        created = account is None
        if created:
            account = {"password": _password(), "created_at": int(time())}
            accounts[key] = account
    result = {
        "directory": directory_id, "name": entry["name"], "email": email, "password": account["password"],
        "created": created, "submission_url": entry.get("submission_url") or entry.get("website"),
        "sign_in": entry.get("sign_in", []), "captcha": entry.get("captcha"), "cost": entry.get("cost"),
        # OMA made this password for this directory alone, so the vault's rule against typing passwords does not
        # cover it. The person sees it in Approvals.
        "use": f"Type this email and password yourself into {entry['name']}'s own sign-up, sign-in or reset form "
               "only. It is OMA's account for this directory, not a saved login: do not use browser_vault for it.",
    }
    if account.get("reset_requested_at") and not account.get("reset_at"):
        # The person chose a reset: use the directory's "Forgot password" link with the inbox command, set exactly
        # this password, then run directory-account again with --mark reset.
        result["reset_password"] = True
    return result


def record_account(home: Path, directory_id: str, email: str, state: str) -> dict:
    """Remember whether the account was registered or confirmed, so later runs sign in instead."""
    if state not in {"registered", "confirmed", "reset"}:
        raise ValueError("Account state must be registered, confirmed or reset.")
    key = f"{directory_id}:{email.strip().lower()}"
    with _locked_accounts(home) as accounts:
        if key not in accounts:
            raise ValueError("Create the directory account first.")
        accounts[key][state + "_at"] = int(time())
        if state == "confirmed":
            accounts.pop(_MAIL + key, None)  # The question about its confirmation mail is settled.
        return {"directory": directory_id, "email": email.strip().lower(), "state": state}


# Inbox ------------------------------------------------------------------------------------------

# Form builders and sending services that mail on a directory's behalf from their own domain.
# Their mail is trusted only when it passes DMARC for that service and names the directory.
SENDING_SERVICES = {
    "google.com", "typeform.com", "tally.so", "jotform.com", "paperform.co", "airtable.com", "notion.so",
    "formspree.io", "getform.io", "fillout.com", "sendgrid.net", "mailgun.org", "amazonses.com", "resend.dev",
    "postmarkapp.com", "mandrillapp.com", "mailchimpapp.net", "sparkpostmail.com", "brevo.com", "sendinblue.com",
    "customeriomail.com", "mailerlite.com", "convertkit.com", "beehiiv.com", "substack.com", "loops.so",
    "supabase.io",
}
# Sign-in services that mail a site's confirmation from the site's own project host
# (noreply@<project>.firebaseapp.com), signed with the service's DKIM key, and link back to that host.
AUTH_SERVICES = {"firebaseapp.com"}
# Mail hosts that write their checks under another domain than the one people connect to.
_STAMPS_AS = {"gmail.com": "google.com", "googlemail.com": "google.com", "fastmail.com": "messagingengine.com",
              "zoho.com": "zohomail.com", "zoho.eu": "zohomail.eu", "zoho.in": "zohomail.in", "me.com": "icloud.com", "aol.com": "yahoo.com"}
# Microsoft leaves its name out of the checks it writes on every message.
_UNNAMED_STAMPS = {"office365.com", "outlook.com"}
_MISMATCH_LIMIT = 3
# A directory's own mail may arrive a little after its form was accepted.
_SIGN_UP_WINDOW = 15 * 60
# How long a one-time code is worth typing: sites end them after about this long.
_CODE_LIFE = 15 * 60
_CONFIRM = re.compile(r"\b(?:verif(?:y|ication)|confirm(?:ation)?|activat(?:e|ion)|validat(?:e|ion))\b", re.IGNORECASE)
_RESET = re.compile(r"reset|forgot|password|recover", re.IGNORECASE)
_MAIL = "mail:"
# Why OMA left a mail closed. The owner can have it opened for the first two; `fake` and `no_link` it never opens.
UNSURE, OTHER_SENDER, FAKE, NO_LINK = "unsure", "other_sender", "fake", "no_link"
_IMAGE_LIMIT = 5


def save_imap(home: Path, email: str, settings: dict) -> dict:
    """Keep IMAP access for a listing inbox that is not on Gmail, private to the Workspace."""
    email = email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[a-z]{2,63}", email):
        raise ValueError("Enter the listing email address.")
    settings = check_settings(settings)
    ImapMailbox(settings).fetch(int(time()) - 3600, limit=1)
    with _locked_accounts(home) as accounts:
        accounts["imap:" + email] = settings
    return {"email": email, "imap": settings["host"], "configured": True}


def imap_settings(home: Path, email: str) -> dict | None:
    with _locked_accounts(home) as accounts:
        value = accounts.get("imap:" + email.strip().lower())
    return dict(value) if isinstance(value, dict) else None


def _wrote_checks(message: dict, name: str) -> bool:
    """Whether the listing inbox's own mail server wrote the topmost Authentication-Results, going by its name.

    A server puts its checks above the sender's headers and removes ones that claim its own name (RFC 8601). One
    that writes none leaves the sender's on top, so the name must be the server's: the domain of the IMAP host or of
    the server that delivered the message (the topmost Received). On a server that neither writes checks nor removes
    forged ones, a sender who guesses its name still passes."""
    account = message["_imap"]
    if account.get("authserv_id"):
        return name == account["authserv_id"]
    host = _registrable(account["host"])
    if not name or "=" in name:
        return host in _UNNAMED_STAMPS
    route = re.sub(r"\([^()]*\)", " ", _headers(message).get("received", "").lower())
    delivered = re.search(r"\bby\s+([a-z0-9-]+(?:\.[a-z0-9-]+)+)", route)
    own = {host, _STAMPS_AS.get(host, host)}
    if delivered:
        own.add(_registrable(delivered.group(1)))
    return _registrable(name.split()[0]) in own


def _checks(message: dict) -> list[str]:
    """The receiving mail server's own checks for this message, one per entry, or none when it didn't write them."""
    clauses = _result_clauses(_headers(message).get("authentication-results", ""))
    if not clauses:
        return []
    return clauses if (_wrote_checks(message, clauses[0]) if message.get("_imap") else clauses[0] == "mx.google.com") else []


def _addressed_to(headers: dict, address: str) -> bool:
    return address in {email.lower() for _, email in getaddresses([headers.get("to", "")])}


def _signers(message: dict) -> set[str]:
    """Domains whose own DKIM signature on this message the receiving server found good."""
    return {found.group(1) for check in _checks(message)
            if (found := re.match(r"dkim=pass\b.*?\bheader\.(?:i=[^\s@]*@|d=)([a-z0-9.-]+)(?=\s|$)", check))}


def _auth_domains(message: dict) -> tuple[set[str], str]:
    """Domains that passed DMARC (or aligned DKIM) for this message, from the receiving server's own header."""
    checks = _checks(message)
    passed = {found.group(1) for check in checks
              if (found := re.match(r"dmarc=pass\b.*?\bheader\.from=([a-z0-9.-]+)", check))}
    found = re.search(r"@([a-z0-9.-]+)>?\s*$", _headers(message).get("from", "").lower())
    sender = found.group(1) if found else ""
    # A domain that publishes no DMARC record gets no DMARC result, however well it signs its mail. Its own good
    # signature (or its parent's or subdomain's) is the same proof DMARC would have accepted.
    if sender and not any(check.startswith("dmarc=") for check in checks) \
            and any(_on_domain(sender, {signer}) or _on_domain(signer, {sender}) for signer in _signers(message)):
        passed.add(sender)
    return passed, sender


def _trusted(message: dict, address: str, entry: dict, domains: set[str], since: int) -> bool:
    headers = _headers(message)
    if not _addressed_to(headers, address) or _message_time(message, headers) < since:
        return False
    passed, sender = _auth_domains(message)
    if any(_on_domain(domain, domains) for domain in passed) and _on_domain(sender, domains):
        return True
    # A sign-in service: the site's own project host, named after the directory or naming it.
    if (host := _auth_host(message)) and (_project(host) in {_project(domain) for domain in domains}
                                          or _names_directory(message, entry, domains)):
        return True
    # A sending service: DMARC passes for the service itself and the message names the directory.
    if any(_on_domain(domain, SENDING_SERVICES) for domain in passed) and _on_domain(sender, SENDING_SERVICES):
        return _names_directory(message, entry, domains)
    return False


def _expected(message: dict, address: str, domains: set[str], account: dict, since: int, policy) -> bool:
    """Whether this is the confirmation mail OMA's own sign-up asked for, sent by the mail service the directory uses
    but not signed with the directory's name, as small sites often leave it. All of this must hold: it is from the
    directory's address and asks to confirm, it came within minutes of the sign-up, a known mail service signed it,
    and the directory's own DNS names that service and doesn't ask to refuse such mail. Only its confirmation link to
    the directory's own site may be used, never a code or a password reset."""
    headers = _headers(message)
    sender, subject = _auth_domains(message)[1], headers.get("subject", "")
    created, signed_up = account.get("created_at"), account.get("registered_at") or account.get("created_at")
    if (not _on_domain(sender, domains) or not _addressed_to(headers, address) or not created
            or account.get("confirmed_at") or account.get("reset_requested_at") or account.get("reset_at")
            or not max(created, since) <= _message_time(message, headers) <= signed_up + _SIGN_UP_WINDOW
            or not _CONFIRM.search(subject) or _RESET.search(subject)):
        return False
    services = {_registrable(signer) for signer in _signers(message) if _on_domain(signer, SENDING_SERVICES)}
    published = policy(sender, _registrable(sender)) if services else None
    return (published is not None and published.dmarc in (None, "none")
            and bool(services & {_registrable(name) for name in published.senders}))


def _why_closed(message: dict, domains: set[str], policy) -> str:
    """Why OMA left this mail closed, for the owner's question."""
    if not _checks(message):
        return UNSURE  # The inbox's server wrote no checks, so nothing speaks for or against it.
    passed, sender = _auth_domains(message)
    if _on_domain(sender, domains):
        if not _signers(message):
            return FAKE
        published = policy(sender, _registrable(sender))
        return FAKE if published is not None and published.dmarc in ("quarantine", "reject") else UNSURE
    return OTHER_SENDER if sender in passed and not imitates(sender, domains) else FAKE


def _names_directory(message: dict, entry: dict, domains: set[str]) -> bool:
    body = (_headers(message).get("subject", "") + "\n" + _message_body(message)).lower()
    return any(name and name in body for name in {entry["name"].lower()} | domains)


def _auth_host(message: dict) -> str | None:
    """The sign-in service's project host a message came from, when the service itself signed it.

    Firebase mails as noreply@<project>.firebaseapp.com and signs with firebaseapp.com's DKIM key; it
    publishes no DMARC result for the project host, so the aligned DKIM pass is the proof (what DMARC's
    relaxed alignment would check). Only the service can send as one of its projects' hosts.
    """
    passed, sender = _auth_domains(message)
    labels = sender.split(".")
    service = ".".join(labels[1:])
    if len(labels) != 3 or service not in AUTH_SERVICES:
        return None
    signed = any(re.match(rf"dkim=pass\b.*\bheader\.(?:i=@|d=){re.escape(service)}(?=\s|$)", check)
                 for check in _checks(message))
    return sender if sender in passed or signed else None


def _project(host: str) -> str:
    # brofindai.com and brofindai.firebaseapp.com name the same site.
    return host.split(".")[0].replace("-", "")


def _code(text: str) -> str | None:
    # Read only visible words: link targets and markup carry tokens that look like codes.
    text = re.sub(r"<[^>]*>", " ", re.sub(r"https?://\S+", " ", text))
    for pattern in (_CODE_BEFORE, _CODE_CONTEXT):
        found = {match.group(1) for match in pattern.finditer(text)}
        # Require at least one digit so words like "CONFIRM" are never taken as codes.
        found = {value for value in found if any(char.isdigit() for char in value)}
        if len(found) == 1:
            return found.pop()
    return None


_ANCHOR = re.compile(r"<a\b[^>]*\bhref=[\"'](https://[^\"']+)[\"'][^>]*>(.*?)</a>", re.IGNORECASE | re.DOTALL)
_ANCHOR_STEP = re.compile(r"confirm|verif|activat|sign ?in|log ?in|get started|continue|complete|publish|approve",
                          re.IGNORECASE)


def _links(body: str, domains: set[str], *, resolve=resolve_tracking_link, confirm_only=False) -> list[str]:
    candidates = [(url, "") for url in re.findall(r"https://[^\s<>\"']+", body)]
    candidates += [(url, re.sub(r"<[^>]*>", " ", text)) for url, text in _ANCHOR.findall(body)]
    links, resolved = [], 0
    for raw, label in candidates:
        parsed = _public_url(raw.replace("&amp;", "&").rstrip(".,)"))
        if not parsed or _LINK_SKIP.search(parsed.geturl()):
            continue
        url = parsed.geturl()
        if not _on_domain(parsed.hostname, domains):
            # Click-tracking links hide the destination; follow labelled ones to the directory.
            if not _ANCHOR_STEP.search(label) or resolved >= 6:
                continue
            resolved += 1
            url = resolve(url, domains)
            parsed = _public_url(url) if url else None
            if not parsed:
                continue
        if confirm_only and (_RESET.search(url) or _RESET.search(label)
                             or not (_CONFIRM.search(label) or _LINK_CONFIRM.search(parsed.path + "?" + parsed.query))):
            continue
        if (_LINK_STEP.search(parsed.path) or _LINK_STEP.search(parsed.query) or _ANCHOR_STEP.search(label)) \
                and url not in links:
            links.append(url)
    return links


def _image_dir(home: Path) -> Path:
    directory = _member(_member(_member(home, "oma"), "directory-submissions"), "inbox-images")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    return directory


def _save_image(home: Path, data: bytes, kind: str) -> str:
    suffix = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}.get(kind, ".img")
    path = _image_dir(home) / (secrets.token_hex(8) + suffix)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as stream:
        stream.write(data)
    return str(path)


def _images(home: Path, message: dict, gmail, account_id: str | None) -> list[str]:
    """Images that may carry a code: remote images in the body and image attachments saved privately."""
    from base64 import urlsafe_b64decode

    found = []
    body = _message_body(message)
    for tag in re.findall(r"<img\b[^>]*>", body, re.IGNORECASE):
        if re.search(r"\b(?:width|height)=[\"']?1[\"'\s>]", tag):
            continue  # tracking pixel
        src = re.search(r"\bsrc=[\"'](https://[^\"']+)[\"']", tag)
        if src and _public_url(src.group(1)):
            found.append(src.group(1))
    for image in message.get("_images", []):
        found.append(_save_image(home, image["data"], image["mimeType"]))
    parts = [message.get("payload")]
    while parts and len(found) < _IMAGE_LIMIT:
        part = parts.pop()
        if not isinstance(part, dict):
            continue
        parts.extend(part.get("parts") or [])
        kind, data = part.get("mimeType", ""), part.get("body") or {}
        if not kind.startswith("image/"):
            continue
        try:
            if isinstance(data.get("data"), str):
                found.append(_save_image(home, urlsafe_b64decode(data["data"] + "=" * (-len(data["data"]) % 4)), kind))
            elif isinstance(data.get("attachmentId"), str) and gmail is not None and message.get("messageId"):
                result = gmail._execute("GMAIL_GET_ATTACHMENT", {
                    "user_id": "me", "message_id": message["messageId"], "attachment_id": data["attachmentId"],
                    "file_name": part.get("filename") or "image"}, account=account_id)
                file = result.get("file") if isinstance(result.get("file"), dict) else result
                url = file.get("s3url") or file.get("url")
                if isinstance(file.get("data"), str):
                    found.append(_save_image(home, urlsafe_b64decode(file["data"] + "=" * (-len(file["data"]) % 4)), kind))
                elif isinstance(url, str) and _public_url(url):
                    found.append(url)
        except (ValueError, DirectoryProviderError, OSError):
            continue
    return found[:_IMAGE_LIMIT]


def directory_inbox(home: Path, directory_id: str, email: str, since: int, *, gmail: DirectoryGmail | None = None,
                    imap: ImapMailbox | None = None, resolve=resolve_tracking_link, policy=mail_policy) -> dict:
    """Read the newest trusted email from the directory and return its confirmation link, code, or code images."""
    # A launch board with an API may still need a browser sign-in once, such as SaaS Page's key page.
    entry = web_directory(directory_id) or get_launch(directory_id)
    if entry is None:
        raise ValueError("Choose a catalog or added directory without a dedicated route, or a launch board.")
    return read_venue_mail(home, directory_id, entry, email, since, gmail=gmail, imap=imap, resolve=resolve,
                           policy=policy)


def read_venue_mail(home: Path, directory_id: str, entry: dict, email: str, since: int, *,
                    gmail: DirectoryGmail | None = None, imap: ImapMailbox | None = None,
                    resolve=resolve_tracking_link, policy=mail_policy) -> dict:
    """Read the newest trusted email from a venue (``entry`` names it and its website) for its link or code. With
    none, it lists in ``mismatch`` who sent mail that names the venue but isn't trusted, and keeps the newest one so
    the owner can decide. A mail the owner said is real is read whatever ``since`` is, but not for an old code: a site
    takes a code for minutes only, and the owner may answer hours later."""
    now = time()
    if type(since) is not int or not now - _MAX_LOOKBACK <= since <= now + 60:
        raise ValueError("Pass --since as the Unix time the directory step started, within the last 7 days.")
    email = email.strip().lower()
    domains = venue_domains(entry)
    key = f"{directory_id}:{email}"
    with _locked_accounts(home) as accounts:
        account = dict(accounts.get(key) or {})
        real = (accounts.get(_MAIL + key) or {}).get("real")
    # Once read, its link or code is spent for a later step: a resent mail asks again.
    if real and (real["received_at"] < now - _MAX_LOOKBACK or since > real.get("used_at", since)):
        real = None
    account_id = None
    settings = imap_settings(home, email) if imap is None and gmail is None else None
    if imap is not None or settings is not None:
        imap = imap or ImapMailbox(settings)
        messages = named = imap.fetch(min(since, real["received_at"]) if real else since)
        gmail = None
    else:
        gmail = gmail or DirectoryGmail(home)
        account_id = gmail.mailbox(email)
        senders = sorted(domains | SENDING_SERVICES | AUTH_SERVICES)
        query = "{" + " ".join(f"from:{domain}" for domain in senders) + "}"
        messages = gmail.fetch_messages(account_id, email, f'{query} to:"{email}" after:{since}')
        named = None
    old_code = False

    def read(message: dict, *, hosts: set[str] = frozenset(), confirm_only: bool = False) -> dict | None:
        headers, body = _headers(message), _message_body(message)
        links = _links(body, domains | hosts, resolve=resolve, confirm_only=confirm_only)
        code = None if confirm_only else _code(headers.get("subject", "") + "\n" + body)
        return {"directory": directory_id, "found": True, "subject": headers.get("subject", "")[:200],
                "received_at": int(_message_time(message, headers)), "links": links[:3], "code": code} \
            if links or code else None

    ordered = sorted((message for message in messages if isinstance(message, dict)),
                     key=lambda message: _message_time(message, _headers(message)), reverse=True)
    trusted = [message for message in ordered if _trusted(message, email, entry, domains, since)]
    for message in trusted:
        # A sign-in service's confirmation links to its project host, which only this message may add.
        auth_host = _auth_host(message)
        if result := read(message, hosts={auth_host} if auth_host else set()):
            return result
    for message in trusted:
        images = _images(home, message, gmail, account_id)
        if images:
            headers = _headers(message)
            return {"directory": directory_id, "found": True, "subject": headers.get("subject", "")[:200],
                    "received_at": int(_message_time(message, headers)), "links": [], "code": None, "images": images,
                    "hint": "The email shows its code only as an image. Read it with vision_analyze, then type it."}
    if real:
        if gmail is not None:
            theirs = gmail.fetch_messages(account_id, email,
                                          f'from:{real["from"]} to:"{email}" after:{real["received_at"] - 1}')
        else:
            theirs = messages
        approved = [message for message in theirs if isinstance(message, dict) and _is_real(message, email, real)]
        for message in sorted(approved, key=lambda item: _message_time(item, _headers(item)), reverse=True):
            passed, sender = _auth_domains(message)
            # The sender's own site counts only when the sender is proven; else only the directory's own site.
            if result := read(message, hosts={_registrable(sender)} if sender in passed else set()):
                if not result["links"] and result["received_at"] < now - _CODE_LIFE:
                    old_code = True
                    continue
                with _locked_accounts(home) as accounts:
                    if kept := (accounts.get(_MAIL + key) or {}).get("real"):
                        kept.setdefault("used_at", int(time()))
                return {**result, "owner_approved": True}
        if approved and not old_code:
            asked = {"from": real["from"], "received_at": real["received_at"], "why": NO_LINK}
            first = min(approved, key=lambda message: _message_time(message, _headers(message)))
            _keep_question(home, key, {**asked, **_where(first, email)})
            return {"directory": directory_id, "found": False, "checked": len(messages), "mismatch": [asked],
                    "hint": "The owner says this mail is real, but it has no link OMA may open and no code. Follow the "
                            "task's rule for a sender mismatch, or on a card that delivers no listing call "
                            "`kanban_block` with kind `needs_input` and mail "
                            f"{json.dumps({'directory_id': directory_id, 'email': email})}: the owner confirms the "
                            "account themselves."}
    for message in ordered:
        if _expected(message, email, domains, account, since, policy) and (result := read(message, confirm_only=True)):
            return result
    if named is None:
        # The sender search above never returns mail from another domain, so look for mail naming the venue.
        names = " ".join(sorted({f'"{entry["name"].replace(chr(34), "")}"'} | domains))
        named = gmail.fetch_messages(account_id, email, f'{{{names}}} to:"{email}" after:{since}', limit=_MISMATCH_LIMIT)
    closed = [(mail, message) for mail, message in _mismatches(named, email, entry, domains, since, policy)
              if not old_code or (mail["from"], mail["received_at"]) != (real["from"], real["received_at"])]
    if closed:
        mismatch = [mail for mail, _message in closed]
        _keep_question(home, key, {**mismatch[0], **_where(closed[0][1], email)})
        return {"directory": directory_id, "found": False, "checked": len(messages), "mismatch": mismatch,
                "hint": f"Mail that names {entry['name']} came from a sender OMA can't trust. Don't open it or use "
                        "its links or code: the owner decides. On a card that delivers this listing or launch, follow "
                        "its rule for a sender mismatch. On any other card, such as reading a form, call `kanban_block` "
                        f"with kind `needs_input` and mail {json.dumps({'directory_id': directory_id, 'email': email})}, "
                        "then end the run: OMA writes the question and its answers."}
    if old_code:
        return {"directory": directory_id, "found": False, "checked": len(messages),
                "hint": f"The owner says the mail from {real['from']} is real, but its code is too old to work. Ask the "
                        "site for a new code, then run this again with --since that moment."}
    return {"directory": directory_id, "found": False, "checked": len(messages),
            "hint": "Nothing yet. Wait 20–60 seconds and check again, or resend the email from the directory."}


def _is_real(message: dict, address: str, real: dict) -> bool:
    """Whether this is the mail the owner said is real, or a later one its proven sender sent (a resent link)."""
    headers = _headers(message)
    sender = re.search(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", headers.get("from", "").lower())
    if not sender or sender.group(0) != real["from"] or not _addressed_to(headers, address):
        return False
    at = int(_message_time(message, headers))
    passed, domain = _auth_domains(message)
    return at == real["received_at"] or (domain in passed and at > real["received_at"])


# The owner's question -----------------------------------------------------------------------------

def _keep_question(home: Path, key: str, mail: dict) -> None:
    with _locked_accounts(home) as accounts:
        accounts[_MAIL + key] = {**(accounts.get(_MAIL + key) or {}), "asked": mail}


def _where(message: dict, email: str) -> dict:
    """Where the owner finds this mail to look at it: its ``inbox`` and, on Gmail, a ``link`` that opens this one mail,
    in Spam too. The link holds the mail's Message-ID, which its sender wrote, so only a plain one is used."""
    imap = message.get("_imap")
    found = _MESSAGE_ID.fullmatch(_headers(message).get("message-id", "").strip())
    if not found or (imap and _registrable(imap["host"]) not in _GMAIL_HOSTS):
        return {"inbox": email}
    account = quote(imap["username"] if imap else email, safe="")
    return {"inbox": email, "link": f"https://mail.google.com/mail/?authuser={account}"
                                    f"#search/{quote_plus(f'in:anywhere rfc822msgid:{found.group(1)}')}"}


def mail_question(home: Path, directory_id: str, email: str) -> dict | None:
    """The mail OMA left closed for this directory: who sent it, when it came, why OMA didn't open it and where the
    owner finds it. Never its words, links or code."""
    with _locked_accounts(home) as accounts:
        asked = (accounts.get(f"{_MAIL}{directory_id}:{email.strip().lower()}") or {}).get("asked")
    return dict(asked) if asked else None


def answer_mail(home: Path, directory_id: str, email: str, mail: dict, answer: str) -> None:
    """Keep the owner's answer about that mail: ``open`` (it is real, OMA may read it) or ``confirmed`` (they
    confirmed the account themselves). Only the owner's own action in Approvals calls this."""
    key = f"{directory_id}:{email.strip().lower()}"
    if answer == "open" and mail["why"] not in (UNSURE, OTHER_SENDER):
        raise ValueError("OMA can't open this mail. Confirm the account yourself, or stop this listing.")
    with _locked_accounts(home) as accounts:
        if answer == "open":
            accounts[_MAIL + key] = {"asked": mail, "real": {"from": mail["from"], "received_at": mail["received_at"]}}
            return
        accounts.pop(_MAIL + key, None)
        if key in accounts:
            accounts[key]["confirmed_at"] = int(time())


def _mismatches(messages: list, email: str, entry: dict, domains: set[str], since: int,
                policy) -> list[tuple[dict, dict]]:
    """Who sent mail that names the venue but isn't trusted (another domain, or a failed sender check), when, and why,
    each with its message. The publisher never gets the message's links, code or words: the owner looks and decides."""
    found = {}
    for message in messages:
        if not isinstance(message, dict) or _trusted(message, email, entry, domains, since):
            continue
        headers = _headers(message)
        at = _message_time(message, headers)
        sender = re.search(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", headers.get("from", "").lower())
        text = "\n".join((headers.get("from", ""), headers.get("subject", ""), _message_body(message))).lower()
        if (sender and email in headers.get("to", "").lower() and at >= since
                and any(name in text for name in {entry["name"].lower()} | domains)):
            if int(at) > found.get(sender.group(0), (0, None))[0]:
                found[sender.group(0)] = (int(at), message)
    newest = sorted(found.items(), key=lambda item: item[1][0], reverse=True)[:_MISMATCH_LIMIT]
    return [({"from": sender, "received_at": at, "why": _why_closed(message, domains, policy)}, message)
            for sender, (at, message) in newest]

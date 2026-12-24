"""What a directory's own public DNS says about mail sent in its name, and whether an address only imitates it."""

from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher
import re

# Read over HTTPS: the agent image has no DNS client, and Python can't look up TXT records.
_RESOLVERS = ("https://cloudflare-dns.com/dns-query", "https://dns.google/resolve")


@dataclass(frozen=True)
class MailPolicy:
    dmarc: str | None  # what the domain asks for mail that fails its check: none, quarantine or reject; None: no record
    senders: frozenset[str]  # the mail services its SPF record names


def _txt(name: str, client) -> list[str] | None:
    """The TXT records of *name*, or None when no resolver answered."""
    import httpx2

    for resolver in _RESOLVERS:
        try:
            response = client.get(resolver, params={"name": name, "type": "TXT"},
                                  headers={"Accept": "application/dns-json"})
            answer = response.json() if response.status_code == 200 else {}
        except (httpx2.HTTPError, ValueError):
            continue
        if isinstance(answer, dict) and answer.get("Status") in (0, 3):  # found, or no such name
            return ["".join(re.findall(r'"([^"]*)"', record["data"])) or record["data"]
                    for record in answer.get("Answer") or []
                    if isinstance(record, dict) and record.get("type") == 16 and isinstance(record.get("data"), str)]
    return None


def mail_policy(sender: str, domain: str, *, client=None) -> MailPolicy | None:
    """The published policy for mail from *sender* (a host of *domain*), or None when it can't be read."""
    import httpx2

    own = client is None
    client = client or httpx2.Client(timeout=5, follow_redirects=False, trust_env=False)
    try:
        dmarc = None
        for host in dict.fromkeys((sender, domain)):
            records = _txt("_dmarc." + host, client)
            if records is None:
                return None
            if record := next((text for text in records if re.match(r"v=DMARC1\b", text, re.IGNORECASE)), None):
                tags = dict(re.findall(r"\b(sp|p)\s*=\s*(\w+)", record.lower()))
                # `sp` is what the domain asks for its subdomains. A record without a readable policy counts as strict.
                dmarc = (tags.get("sp") if host != sender else None) or tags.get("p") or "reject"
                break
        senders = set()
        for host in dict.fromkeys((sender, domain)):
            records = _txt(host, client)
            if records is None:
                return None
            for record in records:
                if re.match(r"v=spf1\b", record, re.IGNORECASE):
                    senders.update(re.findall(r"(?<![\w?~-])\+?include:([a-z0-9._-]+)", record.lower()))
        return MailPolicy(dmarc, frozenset(senders))
    finally:
        if own:
            client.close()


def imitates(host: str, domains: set[str]) -> bool:
    """Whether *host* isn't one of *domains* but its name reads like one, such as toolhub-mail.com for toolhub.com."""
    def label(name):
        return name.removeprefix("www.").split(".")[0].replace("-", "")

    # The registrable name's first label carries the brand: mail.toolhub-login.com is judged by toolhub-login.
    names = {label(".".join(host.split(".")[at:])) for at in range(max(1, host.count(".")))}
    return any(len(own := label(domain)) >= 5 and (own in name or SequenceMatcher(None, own, name).ratio() >= 0.85)
               for domain in domains for name in names)

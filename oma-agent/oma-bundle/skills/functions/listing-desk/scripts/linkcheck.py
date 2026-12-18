"""Check that each listing is on its directory and links to the product.

Usage:
  python3 -I linkcheck.py --product https://tidewell.example/ --listings LISTINGS.json [--html DIR]
                          [--previous LINKS.json] [--timeout 20]

LISTINGS.json is `directory-list` as it prints ({"listings": [...]}); listings with a listing link (submitted, live or
already listed) are read. A page the web can't read (Cloudflare, a sign-in wall) comes back `blocked`: read it in the
agent browser, save its HTML as DIR/<directory>.html, and run again with --html DIR, which reads saved pages instead
of fetching them. --previous is last week's output: a listing that linked then and doesn't now is `lost`.

Prints JSON: for each listing its status (linked, linked_redirect, no_link, not_found, blocked, unreachable), whether
the link passes authority (dofollow), the anchor text, and a summary with the actions. Standard library only.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit

READ_STAGES = {"submitted", "live", "already_listed"}
BLOCKED_CODES = {401, 403, 429, 503}
GONE_CODES = {404, 410}
CHALLENGE = ("cf-challenge", "challenge-platform", "just a moment...", "attention required", "captcha")
NO_AUTHORITY = {"nofollow", "ugc", "sponsored"}
AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) OMA-listing-check"
MAX_BYTES = 3 * 1024 * 1024


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links, self._open = [], None

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            a = dict(attrs)
            self._open = {"href": a.get("href") or "", "rel": (a.get("rel") or "").lower().split(), "text": ""}

    def handle_data(self, data):
        if self._open is not None:
            self._open["text"] += data

    def handle_endtag(self, tag):
        if tag == "a" and self._open is not None:
            self._open["text"] = " ".join(self._open["text"].split())[:120]
            self.links.append(self._open)
            self._open = None


def host_of(url):
    try:
        return (urlsplit(url).hostname or "").lower().removeprefix("www.")
    except ValueError:
        return ""


def fetch(url, timeout):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "text/html"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read(MAX_BYTES).decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, ""
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return None, ""


def judge(page_url, page, product_host):
    parser = Anchors()
    parser.feed(page)
    direct, wrapped = [], []
    for link in parser.links:
        target = urljoin(page_url, link["href"])
        host = host_of(target)
        if host == product_host or host.endswith("." + product_host):
            direct.append(link)
        elif product_host in unquote(target).lower():
            wrapped.append(link)
    if direct:
        best = next((a for a in direct if not NO_AUTHORITY & set(a["rel"])), direct[0])
        return {"status": "linked", "dofollow": not NO_AUTHORITY & set(best["rel"]), "anchor": best["text"],
                "rel": best["rel"]}
    if wrapped:
        return {"status": "linked_redirect", "dofollow": False, "anchor": wrapped[0]["text"], "rel": wrapped[0]["rel"]}
    lowered = page.lower()
    if any(marker in lowered for marker in CHALLENGE) and len(parser.links) < 5:
        return {"status": "blocked", "dofollow": False}
    return {"status": "no_link", "dofollow": False}


def check(listings, product, html_dir=None, previous=None, timeout=20):
    product_host = host_of(product)
    before = {r["directory"]: r for r in (previous or {}).get("results", [])}
    results = []
    for item in listings:
        url = item.get("listing_url")
        if item.get("stage") not in READ_STAGES or not url:
            continue
        did = item.get("directory")
        row = {"directory": did, "name": item.get("name") or did, "url": url,
               "domain_rating": item.get("domain_rating"), "stage": item.get("stage")}
        saved = os.path.join(html_dir, f"{did}.html") if html_dir else None
        if saved and os.path.exists(saved):
            with open(saved, encoding="utf-8", errors="replace") as f:
                code, page, row["read"] = 200, f.read(), "saved page"
        else:
            code, page = fetch(url, timeout)
            row["read"] = "web"
        if code in GONE_CODES:
            row.update(status="not_found", dofollow=False)
        elif code in BLOCKED_CODES:
            row.update(status="blocked", dofollow=False)
        elif code is None or code >= 400:
            row.update(status="unreachable", dofollow=False)
        else:
            row.update(judge(url, page, product_host))
        was = before.get(did, {}).get("status")
        if was in ("linked", "linked_redirect") and row["status"] in ("no_link", "not_found"):
            row["lost"] = True
        results.append(row)
    return {"product": product, "results": results, "summary": summary(results)}


def summary(results):
    count = {}
    for r in results:
        count[r["status"]] = count.get(r["status"], 0) + 1
    actions = []
    for r in results:
        if r.get("lost"):
            actions.append(f"{r['name']}: the link to the product is gone; open the listing with OMA's account and "
                           "correct it through its edit page")
        elif r["status"] == "blocked":
            actions.append(f"{r['name']}: read {r['url']} in the agent browser, save the HTML as "
                           f"{r['directory']}.html and run again with --html")
        elif r["status"] == "not_found":
            actions.append(f"{r['name']}: the listing page is gone; check directory-status and the directory's "
                           "own search before anything else")
        elif r["status"] == "no_link" and r["stage"] == "submitted":
            actions.append(f"{r['name']}: not live yet or live without a link; look again next week")
    return {"read": len(results), **count,
            "dofollow": sum(1 for r in results if r.get("dofollow")),
            "lost": sum(1 for r in results if r.get("lost")), "actions": actions}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--product", required=True)
    ap.add_argument("--listings", required=True)
    ap.add_argument("--html")
    ap.add_argument("--previous")
    ap.add_argument("--timeout", type=int, default=20)
    a = ap.parse_args()
    with open(a.listings, encoding="utf-8") as f:
        listings = json.load(f)
    listings = listings.get("listings", []) if isinstance(listings, dict) else listings
    previous = None
    if a.previous and os.path.exists(a.previous):
        with open(a.previous, encoding="utf-8") as f:
            previous = json.load(f)
    print(json.dumps(check(listings, a.product, a.html, previous, a.timeout), indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

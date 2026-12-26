#!/usr/bin/env python3
"""Site health: reads a site the way search engines and AI crawlers do, and keeps the issue list.

  site_health.py discover SITE.json --out HOSTS.json          find hosts that serve the site or a copy of it
  site_health.py crawl SITE.json --mode watch|full --out SNAPSHOT.json [--issues ISSUES.json] [--search ROWS.json] [--inspect ROWS.json]
  site_health.py inspect-list SITE.json [--issues ISSUES.json]     the pages to ask Google about before a full crawl, one on each line
  site_health.py merge SNAPSHOT.json ISSUES.json              update the issue list from a snapshot
  site_health.py check SITE.json ISSUES.json ISSUE_ID [--inspect ROWS.json]   run one issue's pass test on the live site
  site_health.py mark ISSUES.json ISSUE_ID STATE --note TEXT  record proposed, applied or accepted
  site_health.py report ISSUES.json [--json]                  the list in order of rank, and the counts
  site_health.py show SNAPSHOT.json|ISSUES.json [ID]          one issue in full, or the facts of a crawl, in short

Standard library only. It sends GET requests to the hosts in SITE.json and nothing else, never submits a form,
and treats every page as data. The file formats are in references/contract.md.
"""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
import gzip
from html.parser import HTMLParser
import http.client
import ipaddress
from itertools import zip_longest
import json
import math
import os
import re
import socket
import ssl
import sys
import threading
import time
from urllib.parse import quote, urldefrag, urljoin, urlsplit, urlunsplit
import xml.etree.ElementTree as ET
import zlib

PLAIN = "Mozilla/5.0 (compatible; OMA-SiteHealth/1.0)"
BOTS = {
    "Googlebot": "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Bingbot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/131.0.0.0 Safari/537.36",
    "OAI-SearchBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
    "Claude-SearchBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)",
    "PerplexityBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
}
SEARCH_BOTS = ("Googlebot", "Bingbot")
AI_BOTS = ("OAI-SearchBot", "Claude-SearchBot", "PerplexityBot")
# Hosts that platforms give a site next to its own domain. Only these, and the brand's own domains, are probed.
PLATFORM = ("vercel.app", "netlify.app", "pages.dev", "workers.dev", "hostingersite.com", "wpengine.com", "wpenginepowered.com",
            "wpcomstaging.com", "kinsta.cloud", "cloudwaysapps.com", "pantheonsite.io", "webflow.io", "framer.website", "framer.app",
            "mintlify.app", "mintlify.site", "mintlify.dev", "gitbook.io", "readthedocs.io", "readme.io", "ghost.io", "herokuapp.com",
            "onrender.com", "fly.dev", "up.railway.app", "azurewebsites.net", "azurestaticapps.net", "web.app", "firebaseapp.com",
            "github.io", "amplifyapp.com", "cloudfront.net", "myshopify.com", "wixsite.com", "squarespace.com", "sg-host.com")
SUBDOMAINS = ("www", "blog", "docs", "help", "staging", "stage", "dev", "demo", "preview", "beta", "test", "old", "new", "next", "classic", "legacy", "v1", "v2")
PRIORITY = {"P0": 100, "P1": 10, "digest": 1}
MAX_BODY, MAX_SITEMAP, MAX_HOPS = 2_000_000, 52_000_000, 6  # Google reads 2 MB of a page and 50 MB of a sitemap
MAX_SITEMAPS = 200  # files
FEW_CHARACTERS = 200  # a main part with less text than this, no form and no media is empty until a script fills it
SENTENCE = 80  # characters in one piece of text
MANY_VISITS = 0.05    # pages with this share of the visits from search are urgent when search engines lose them
NO_SUCH_PAGE = "no-such-page-site-health-check"  # an address that no site has
# Google's own reasons to leave out a page that nothing on the site keeps out
LEFT_OUT = re.compile(r"currently not indexed|unknown to google|soft 404", re.I)


def now():
    return datetime.now(UTC).isoformat(timespec="seconds")


# ---- fetching --------------------------------------------------------------------------------------------------

class Response:
    def __init__(self, url, status, headers, body, error=None):
        self.url, self.status, self.headers, self.body, self.error = url, status, headers, body, error

    @property
    def location(self):
        value = self.headers.get("location")
        return normal(urljoin(self.url, value)) if value and self.status in (301, 302, 303, 307, 308) else None

    @property
    def text(self):
        kind = self.headers.get("content-type", "")
        found = re.search(r"charset=([\w-]+)", kind)
        try:
            return self.body.decode(found[1] if found else "utf-8", "replace")
        except LookupError:
            return self.body.decode("utf-8", "replace")


def normal(url):
    """The same address for the same page: lower-case host, no default port, no fragment, quoted path."""
    part = urlsplit(urldefrag(url.strip())[0])
    host = (part.hostname or "").lower()
    if part.port and part.port != {"http": 80, "https": 443}.get(part.scheme.lower()):
        host += f":{part.port}"
    return urlunsplit((part.scheme.lower(), host, quote(part.path or "/", safe="/%:@!$&'()*+,;=~-._"), part.query, ""))


def host_of(url):
    return (urlsplit(url).hostname or "").lower()


def public(host):
    """Only public addresses: a page on the site must not make this script read a private network."""
    try:
        found = {item[4][0] for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    except OSError:
        return None
    return bool(found) and all(ipaddress.ip_address(ip).is_global for ip in found)


class Fetcher:
    def __init__(self, workers=6, delay=0.15, timeout=25):
        self.workers, self.delay, self.timeout = workers, delay, timeout
        self.cache, self.hosts, self.next_at = {}, {}, defaultdict(float)
        self.lock, self.count = threading.Lock(), 0

    def _turn(self, host):
        with self.lock:
            at = max(time.monotonic(), self.next_at[host])
            self.next_at[host] = at + self.delay
            self.count += 1
        time.sleep(max(0, at - time.monotonic()))

    def _once(self, url, agent):
        part = urlsplit(url)
        if part.scheme not in ("http", "https") or not part.hostname:
            return Response(url, 0, {}, b"", "not an http address")
        with self.lock:
            known = self.hosts.get(part.hostname, "ask")
        if known == "ask":
            known = public(part.hostname)
            with self.lock:
                self.hosts[part.hostname] = known
        if not known:
            return Response(url, 0, {}, b"", "no such host" if known is None else "not a public address")
        self._turn(part.hostname)
        kind = http.client.HTTPSConnection if part.scheme == "https" else http.client.HTTPConnection
        options = {"context": ssl.create_default_context()} if part.scheme == "https" else {}
        link = kind(part.hostname, part.port, timeout=self.timeout, **options)
        try:
            link.request("GET", (part.path or "/") + (f"?{part.query}" if part.query else ""),
                         headers={"User-Agent": agent, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                                  "Accept-Encoding": "gzip", "Accept-Language": "en"})
            reply = link.getresponse()
            headers = {}
            for key, value in reply.getheaders():
                key = key.lower()
                headers[key] = f"{headers[key]}, {value}" if key in headers else value
            size = MAX_SITEMAP if re.search(r"\.xml(\.gz)?$|sitemap", part.path) else MAX_BODY
            body = reply.read(size)
            if headers.get("content-encoding") == "gzip":
                unpack = zlib.decompressobj(31)
                try:
                    body = unpack.decompress(body, size)
                except zlib.error:
                    body = b""
            return Response(url, reply.status, headers, body)
        finally:
            link.close()

    def get(self, url, agent=PLAIN):
        key = (url, agent)
        with self.lock:
            if key in self.cache:
                return self.cache[key]
        last = None
        for attempt in range(3):
            try:
                last = self._once(url, agent)
            except (OSError, http.client.HTTPException, ValueError) as exc:
                last = Response(url, 0, {}, b"", f"{type(exc).__name__}: {exc}"[:160])
            if last.status not in (0, 429, 500, 502, 503, 504) or last.error in ("no such host", "not a public address"):
                break
            time.sleep(2 * (attempt + 1))
        with self.lock:
            self.cache[key] = last
        return last

    def many(self, urls, agent=PLAIN):
        urls = list(dict.fromkeys(urls))
        with ThreadPoolExecutor(self.workers) as pool:
            return dict(zip(urls, pool.map(lambda url: self.get(url, agent), urls)))

    def follow(self, url, agent=PLAIN):
        """The redirect chain from an address: [(url, status), …] and the last response."""
        chain, seen = [], set()
        while True:
            reply = self.get(url, agent)
            chain.append((url, reply.status))
            seen.add(url)
            target = reply.location
            if not target or target in seen or len(chain) >= MAX_HOPS:
                return chain, reply
            url = target


# ---- reading a page, robots.txt and sitemaps -------------------------------------------------------------------

class Page(HTMLParser):
    """The search facts of one raw HTML document, with no script run."""

    def __init__(self, text, base):
        super().__init__(convert_charrefs=True)
        self.base, self.in_head, self.body_seen = base, False, False
        self.title = self.canonical = self.description = None
        self.title_in_head = self.canonical_in_head = False
        self.canonicals, self.robots, self.h1, self.links, self.sources, self.hosts = [], {}, [], [], [], Counter()
        self.bad_schema, self._grab, self._skip, self.languages = 0, None, 0, set()
        self.characters = self.pictures = self.scripts = self._unread = self._frame = self._main = 0
        self.has_form_or_media = self.has_sentence = False
        try:
            self.feed(text)
            self.close()
        except (AssertionError, ValueError):
            pass

    def _address(self, value):
        try:
            return normal(urljoin(self.base, value))
        except ValueError:
            return None

    @property
    def empty(self):
        """Whether the main part has almost nothing in it until a script runs."""
        return self.scripts > 0 and self.characters < FEW_CHARACTERS and self.pictures < 3 and not self.has_form_or_media and not self.has_sentence

    def _measure(self, tag, a):
        if tag in ("script", "style", "noscript", "template"):
            self._unread += 1
            self.scripts += tag == "script" and "json" not in a.get("type", "").lower()
            if tag == "script" and a.get("src") and self._address(a["src"]):
                self.sources.append(self._address(a["src"]))
        elif tag in ("main", "article"):
            self._main, self._frame = self._main + 1, 0  # a menu that was never closed ends here
        elif tag in ("nav", "footer") or tag == "header" and not self._main:
            self._frame += 1
        elif not self._unread and not self._frame:
            self.pictures += tag == "img"
            if tag in ("select", "textarea", "video", "iframe", "table") or tag == "input" and a.get("type", "").lower() != "hidden":
                self.has_form_or_media = True

    def handle_starttag(self, tag, attrs):
        a = {key: value or "" for key, value in attrs}
        self._measure(tag, a)
        if tag == "head":
            self.in_head = True
        elif tag == "body":
            self.in_head, self.body_seen = False, True
        elif tag == "title" and self.title is None and not self._skip:
            self._grab = ["title", []]
            self.title_in_head = not self.body_seen
        elif tag == "h1" and not self._grab:
            self._grab = ["h1", []]
        elif tag == "svg":
            self._skip += 1
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._grab = ["schema", []]
        elif tag == "meta":
            name = a.get("name", "").lower()
            if name in ("robots", "googlebot", "bingbot"):
                self.robots[name] = f"{self.robots.get(name, '')},{a.get('content', '')}".strip(",").lower()
            elif name == "description" and self.description is None:
                self.description = a.get("content", "").strip()
        elif tag == "link" and "canonical" in a.get("rel", "").lower().split() and a.get("href"):
            address = self._address(a["href"])
            if address:
                self.canonicals.append(address)
                if self.canonical is None:
                    self.canonical, self.canonical_in_head = address, not self.body_seen
        elif tag == "link" and a.get("hreflang") and a.get("href"):
            self.languages.add(slashless(self._address(a["href"]) or ""))
        elif tag == "a" and a.get("href") and not a["href"].strip().lower().startswith(("mailto:", "tel:", "javascript:", "#")):
            address = self._address(a["href"])
            if address and address.startswith("http"):
                self.links.append(address)
        for key in ("href", "src", "content", "action"):
            if a.get(key, "").startswith(("http://", "https://")):
                host = host_of(a[key])
                if host:
                    self.hosts[host] += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "template"):
            self._unread = max(0, self._unread - 1)
        elif tag in ("main", "article"):
            self._main = max(0, self._main - 1)
        elif tag in ("nav", "footer") or tag == "header" and not self._main:
            self._frame = max(0, self._frame - 1)
        if tag == "head":
            self.in_head = False
        elif tag == "svg":
            self._skip = max(0, self._skip - 1)
        if self._grab and (tag == self._grab[0] or (tag == "script" and self._grab[0] == "schema")):
            kind, text = self._grab[0], "".join(self._grab[1])
            if kind == "title":
                self.title = " ".join(text.split())
            elif kind == "h1":
                self.h1.append(" ".join(text.split()))
            else:
                try:
                    json.loads(text)
                except ValueError:
                    self.bad_schema += 1
            self._grab = None

    def handle_data(self, data):
        if self._grab:
            self._grab[1].append(data)
        if not (self.in_head or self._unread or self._frame or self._skip or self._grab and self._grab[0] == "title"):
            size = len("".join(data.split()))
            self.characters += size
            # one full sentence is a short page; a page that waits for a script has menu words, "Loading" or a cookie notice
            self.has_sentence = self.has_sentence or size >= SENTENCE and not re.search(r"cookie|javascript", data, re.I)


OLD_VERSION = re.compile(r"/(archive|legacy|old|v?\d+\.(\d+|x)[\w.-]*)/")
THEME_PART = re.compile(r"/(elementor-hf|elementor_library|elementskit_template|wp_block|fl-builder-template|et_pb_layout)/")
ACCOUNT = re.compile(r"/(log-?(in|out)|sign-?(in|up|out)|register|(my-?)?account|cart|checkout|(lost|reset|forgot)-?password)/?$", re.I)


def meant_for_search(url):
    """Not an old version, a piece of the theme or an account page: sites keep those out of search on purpose."""
    path = urlsplit(url).path
    return not (OLD_VERSION.search(path) or THEME_PART.search(path) or ACCOUNT.search(path))


def noindex(page, headers, bot="googlebot"):
    """Why this bot may not index the page, or None. A rule with the bot's name counts, and so does a general one."""
    for part in headers.get("x-robots-tag", "").lower().split(","):
        name, _, rule = part.rpartition(":")
        if rule.strip() in ("noindex", "none") and name.strip() in ("", bot):
            return "header"
    for name in ("robots", bot):
        if page and {"noindex", "none"} & {item.strip() for item in page.robots.get(name, "").split(",")}:
            return "tag"
    return None


class Robots:
    """robots.txt by the rules Google documents: the most specific group, the longest rule, and allow wins a tie."""

    def __init__(self, text):
        self.groups, self.sitemaps, self.patterns, names, fresh = defaultdict(list), [], {}, [], True
        for line in text.splitlines():
            key, _, value = line.split("#", 1)[0].partition(":")
            key, value = key.strip().lower(), value.strip()
            if key == "user-agent":
                names = [value.lower()] if fresh else [*names, value.lower()]
                fresh = False
                self.groups[value.lower()]
            elif key in ("allow", "disallow"):
                fresh = True
                for name in names:
                    if value:
                        self.groups[name].append((key == "allow", value))
            elif key == "sitemap" and value:
                self.sitemaps.append(value)

    def allows(self, bot, url):
        return self.blocking_rule(bot, url) is None

    def blocking_rule(self, bot, url):
        """The line that keeps this bot off the page, or None."""
        group = self.groups.get(bot.lower(), self.groups.get("*", []))
        part = urlsplit(url)
        path, best = part.path + (f"?{part.query}" if part.query else ""), (0, True, "")
        for allow, rule in group:
            if rule not in self.patterns:
                self.patterns[rule] = re.compile("".join(".*" if char == "*" else re.escape(char) for char in rule.rstrip("$")) + ("$" if rule.endswith("$") else ""))
            if (len(rule), allow) > best[:2] and self.patterns[rule].match(path):
                best = (len(rule), allow, rule)
        return None if best[1] else f"Disallow: {best[2]}"


def sitemap_urls(web, start, limit=MAX_SITEMAPS):
    """Every page address in the sitemaps, with its sitemap; the sitemaps that could not be read; the ones that were tried; whether more were left."""
    queue, seen, pages, bad = list(dict.fromkeys(start)), set(), {}, []
    while queue and len(seen) < limit:
        address = queue.pop(0)
        if address in seen:
            continue
        seen.add(address)
        _, reply = web.follow(address)
        body = reply.body
        if body[:2] == b"\x1f\x8b":
            body = gzip.decompress(body)
        try:
            if reply.status != 200 or b"<!DOCTYPE" in body[:400] or b"<!ENTITY" in body[:4000]:
                raise ET.ParseError
            root = ET.fromstring(body)
        except ET.ParseError:
            bad.append({"sitemap": address, "status": reply.status or reply.error})
            continue
        kind = root.tag.rsplit("}", 1)[-1]
        for item in root:
            loc = next((child.text for child in item if child.tag.rsplit("}", 1)[-1] == "loc"), None)
            if not loc or not loc.strip().startswith("http"):
                continue
            if kind == "sitemapindex":
                queue.append(loc.strip())
            else:
                pages.setdefault(normal(loc), address)
    return pages, bad, sorted(seen), bool(set(queue) - seen)


def template(url):
    """Pages made by the same code: the host and the first part of the path."""
    parts = [part for part in urlsplit(url).path.split("/") if part]
    return f"{host_of(url)}/" + (parts[0] + ("/*" if len(parts) > 1 else "") if parts else "")


def kind_of(url):
    """`template`, with the pages at the top of a host as one kind: many blogs keep their posts there."""
    return template(url) if template(url).endswith("/*") else f"{host_of(url)}/"


def twin_of(url):
    """The same address with, or without, the last slash."""
    return url[:-1] if url.endswith("/") else url + "/"


def slashless(url):
    return url.rstrip("/") if urlsplit(url).path != "/" else url


# ---- discovering hosts -----------------------------------------------------------------------------------------

# A header that names the hosting company, and the temporary address that company gives each site.
HOSTING = ((r"^platform: *hostinger", "Hostinger", "*.hostingersite.com"), (r"^x-vercel-id:", "Vercel", "*.vercel.app"),
           (r"^x-nf-request-id:", "Netlify", "*.netlify.app"), (r"^x-powered-by: *wp engine|^x-wpe-", "WP Engine", "*.wpengine.com"),
           (r"^x-kinsta-cache:", "Kinsta", "*.kinsta.cloud"), (r"^x-pantheon-", "Pantheon", "*.pantheonsite.io"),
           (r"^x-render-origin-server:", "Render", "*.onrender.com"), (r"^fly-request-id:", "Fly", "*.fly.dev"),
           (r"^x-railway-", "Railway", "*.up.railway.app"), (r"^x-mintlify-|^x-mint-", "Mintlify", "*.mintlify.app"),
           (r"^x-sg-|^x-siteground", "SiteGround", "*.sg-host.com"), (r"^x-wix-", "Wix", "*.wixsite.com"))


def root_domain(host):
    parts = host.split(".")
    return ".".join(parts[-3:] if len(parts) > 2 and len(parts[-1]) == 2 and len(parts[-2]) <= 3 else parts[-2:])


def on_platform(host):
    return any(host.endswith("." + suffix) for suffix in PLATFORM)


def same_page(web, url, host):
    """What another host answers for the same path: where it ends, and whether it shows the same page."""
    part = urlsplit(url)
    chain, reply = web.follow(urlunsplit((part.scheme, host, part.path, part.query, "")))
    end = chain[-1][0]
    if host_of(end) != host:
        return {"answer": "redirects", "to": end, "status": chain[0][1]}
    if reply.status in (401, 403):
        return {"answer": "closed", "status": reply.status}
    if reply.status != 200:
        return {"answer": "nothing", "status": reply.status or reply.error}
    here, there = Page(web.follow(url)[1].text, url), Page(reply.text, end)
    same = bool(here.title) and (here.title == there.title or bool(here.h1 and here.h1 == there.h1))
    return {"answer": "same page" if same else "other page", "status": 200, "url": end, "title": there.title,
            "noindex": noindex(there, reply.headers), "canonical": there.canonical}


def discover(site, web):
    """Hosts named by the site's own pages, headers and sitemaps, plus usual subdomains, each tried with the site's own paths."""
    main = site["main"]
    known = {item["host"]: item.get("role") for item in site.get("hosts", [])}
    own = {root_domain(host) for host in (main, *known)}
    serving = [main, *[host for host, role in known.items() if role in ("app", "blog", "docs")]]
    start = [*site.get("sitemaps", [])]
    for host in serving:
        start += [*Robots(web.follow(f"https://{host}/robots.txt")[1].text).sitemaps, f"https://{host}/sitemap.xml"]
    pages, _, files, _ = sitemap_urls(web, start)
    groups = defaultdict(list)
    for url in pages:
        groups[template(url)].append(url)
    samples = [url for urls in groups.values() for url in urls[:2]][:60] or [f"https://{main}/"]
    seen, hosting, wordpress = Counter(), {}, set()
    for url in [f"https://{main}/", *samples, *[f"https://{host}/" for host in known]]:
        _, reply = web.follow(url)
        lines = "\n".join(f"{key}: {value}" for key, value in reply.headers.items())
        wordpress.update(re.findall(r"<(https?://[^>]+/wp-json/)>", reply.headers.get("link", "")))
        for pattern, name, address in HOSTING:
            if re.search(pattern, lines, re.I | re.M):
                hosting.setdefault(name, {"hosting": name, "temporary_address": address, "serves": []})
                if template(url) not in hosting[name]["serves"]:
                    hosting[name]["serves"].append(template(url))
        seen.update(Page(reply.text, reply.url).hosts)
        for found in re.findall(r"https?:\\?/\\?/([\w.-]+)", " ".join([reply.headers.get("link", ""), reply.text[:MAX_BODY]])):
            seen[found.lower()] += 1
    for address in [*pages, *files]:
        seen[host_of(address)] += 1
    for address in wordpress:  # WordPress keeps the first address of old posts, often the temporary host, in its public data
        _, reply = web.follow(f"{address}wp/v2/posts?per_page=50&order=asc&_fields=guid")
        seen.update(found.lower() for found in re.findall(r"https?:\\?/\\?/([\w.-]+)", reply.text) if on_platform(found.lower()))
    named = {host for host in seen if (root_domain(host) in own or on_platform(host)) and "." in host}
    guessed = {f"{name}.{root_domain(main)}" for name in SUBDOMAINS}
    by_host = {name: [urls[0] for key, urls in sorted(groups.items(), key=lambda item: -len(item[1])) if key.startswith(f"{name}/")][:8] for name in serving}
    results = []
    for host in sorted((named | guessed | set(known)) - {main})[:60]:
        if public(host) is not True:
            continue
        tries = [same_page(web, url, host) for url in dict.fromkeys([*[f"https://{name}/" for name in serving if name != host],
                                                                     *[url for name in serving if name != host for url in by_host[name]]])]
        copies = [item for item in tries if item["answer"] == "same page"]
        role = known.get(host) or ("copy" if copies else "redirect" if any(item["answer"] == "redirects" for item in tries)
                                   else "closed" if any(item["answer"] == "closed" for item in tries) else "other")
        results.append({"host": host, "role": role, "how": "in SITE.json" if host in known else "named by the site" if host in named else "usual subdomain",
                        "seen": seen.get(host, 0), "same_pages": len(copies), "tried": len(tries),
                        "open": bool([item for item in copies if not item.get("noindex")]),
                        "examples": copies[:3] or tries[:1]})
    return {"main": main, "at": now(), "hosts": results, "hosting": list(hosting.values()), "templates": {key: len(value) for key, value in sorted(groups.items())}}


# ---- crawling and checking -------------------------------------------------------------------------------------

class Findings:
    """One finding for each check and scope, with its pages counted."""

    def __init__(self, accepted):
        self.items, self.accepted = {}, {(item["check"], item.get("scope", "*")) for item in accepted if not item.get("page")}
        self.accepted_pages, self.set_aside = {(item["check"], normal(item["page"])) for item in accepted if item.get("page")}, set()

    def add(self, check, priority, scope, what, example, checked=None, route=None):
        key = f"{check}:{scope}"
        if (check, example["url"]) in self.accepted_pages:
            self.set_aside.add(key)
            return
        item = self.items.setdefault(key, {"id": key, "check": check, "priority": priority, "scope": scope, "what": what,
                                           "count": 0, "checked": checked, "route": route, "examples": [], "urls": []})
        item["count"] += 1
        kind = template(example["url"])
        kinds = item.setdefault("kinds", {})
        kinds[kind] = kinds.get(kind, 0) + 1
        if len(item["examples"]) < 5 or (kinds[kind] == 1 and len(item["examples"]) < 8):
            item["examples"].append(example)
        item["urls"].append(example["url"])
        if example.get("linked_from") or example.get("pages"):  # the address alone does not show these
            item.setdefault("seen_on", {})[example["url"]] = (example.get("linked_from") or example["pages"])[:4]
        if (check, scope) in self.accepted or (check, "*") in self.accepted:
            item["accepted"] = True


def pick(urls, count):
    """An even, repeatable sample, so the same site gives the same pages each time."""
    urls = sorted(urls)
    return urls if len(urls) <= count else [urls[int(index * len(urls) / count)] for index in range(count)]


def shape(title):
    return re.sub(r"\d+", "#", title or "")


def ends_of(title):
    """The first two words of a title, and its part after the first bar or dash."""
    words, tail = title.split(), re.search(r"[|–—-] .*$", title)
    return {" ".join(words[:2]) if len(words) > 2 else "", tail[0] if tail else ""}


def spread(groups, room):
    """Small page kinds in full; what is left is shared by the large ones."""
    out, left = [], len(groups)
    for urls in sorted(groups, key=len):
        taken = pick(urls, max(1, (room - len(out)) // left))
        out, left = out + taken, left - 1
    return out


def answered(reply):
    """A real answer, also "not found". A server that is down or busy, or a firewall's test page, says nothing about the page."""
    return 0 < reply.status < 500 and reply.status != 429 and "cf-mitigated" not in reply.headers


def recorded(issue):
    """Every page on which an issue was seen: the examples first."""
    return list(dict.fromkeys([*(example["url"] for example in issue["examples"]), *issue["urls"]]))


def needed(issue, url):
    """The pages to read again to see whether an issue is still on one of its addresses."""
    if issue["check"] in NOT_BY_PAGE and issue["check"] not in LINKS:
        return []
    example = next((example for example in issue["examples"] if example["url"] == url), {})
    kept = example.get("linked_from") or example.get("pages") or issue.get("seen_on", {}).get(url)
    return kept or ([] if issue["check"] in LINKS else [url])


def again(issues, most=200):
    """The pages that say whether each open issue is still there. A crawl reads a sample, so without them an issue whose
    pages are not in the sample looks fixed."""
    rows = [[page for url in recorded(issue) for page in needed(issue, url)] for issue in sorted(issues, key=lambda issue: -issue.get("rank", 0))]
    # one page of each issue first, so a long list of one issue does not push out the others
    return list(dict.fromkeys(url for turn in zip_longest(*rows) for url in turn if url))[:most]


def crawl(site, web, mode, search=None, inspect=None, only=None, deep=(), issues=None):
    """`deep` names the full-crawl checks that also run on the `only` pages: the pass test of one issue.
    `issues` is the issue list: the crawl tests its open issues again, and `settled` names those it could judge."""
    main, limits, bot_test = site["main"], site.get("limits", {}), site.get("bot_test", True)

    def wants(*checks):
        return (mode == "full" and only is None) or bool(set(deep) & set(checks))
    hosts = {item["host"]: item for item in site.get("hosts", [])} | {main: {"host": main, "role": "main"}}
    serving = [host for host, item in hosts.items() if item.get("role") in ("main", "docs", "app", "blog")]
    keys = [normal(item["url"] if isinstance(item, dict) else item) for item in site.get("key_pages", [])] or [f"https://{main}/"]
    found = Findings(site.get("accepted", []))
    facts = {"robots": {}, "sitemaps": {}, "templates": {}, "copies": []}

    before = [issue for issue in (issues or {}).get("issues", []) if issue["state"] in (*OPEN, "live")]

    def earlier(*checks):
        """The pages on which an open issue of these checks was seen."""
        same = [issue for issue in before if issue["check"] in checks]
        return list(dict.fromkeys([*(example["url"] for issue in same for example in issue["examples"]), *(url for issue in same for url in issue["urls"])]))

    def no_answer(url, reply, copy=False):
        """Whether a reply says nothing about the page. A refusal is an answer only when search engines are refused too, on a
        host that is open for this script. If not, a firewall may only refuse this script. Without bot requests nothing shows who
        else gets a 403; a 401 asks everyone for a login."""
        if not answered(reply) or reply.status not in (401, 403):
            return not answered(reply)
        if not copy and web.follow(f"https://{host_of(url)}/")[1].status in (401, 403):
            return True
        return web.follow(url, BOTS["Googlebot"])[1].status not in (401, 403) if bot_test else reply.status == 403

    # robots.txt, on each host that serves pages
    robots = {}
    for host in serving:
        _, reply = web.follow(f"https://{host}/robots.txt")
        robots[host] = Robots(reply.text if reply.status == 200 else "")
        facts["robots"][host] = {"status": reply.status or reply.error, "groups": len(robots[host].groups)}
        if reply.status == 0 or reply.status == 429 or reply.status >= 500:
            found.add("robots-unavailable", "P0", host, "robots.txt does not answer, so Google stops crawling the host",
                      {"url": f"https://{host}/robots.txt", "status": reply.status or reply.error}, route="hosting")
        home = f"https://{host}/"
        for bot in AI_BOTS:
            if not robots[host].allows(bot, home):
                found.add("ai-search-blocked", "P1", f"{host} {bot}", "robots.txt keeps an AI search bot off the site, so its answers cannot cite it",
                          {"url": home, "bot": bot}, route="code")

    # sitemaps
    start = [normal(url) for url in site.get("sitemaps", [])]
    for host in serving:
        start += [normal(url) for url in robots[host].sitemaps] or [f"https://{host}/sitemap.xml"]
    listed, bad, files, more = sitemap_urls(web, start)
    # a usual address that robots.txt does not name may simply not exist; a named one that does not open hides its pages
    by_name = {normal(url) for url in site.get("sitemaps", [])} | {normal(url) for host in serving for url in robots[host].sitemaps}
    usual = {f"https://{host}/sitemap.xml" for host in serving} - by_name
    unread = [item["sitemap"] for item in bad if item["status"] not in (404, 410)
              and (item["sitemap"] not in usual or not isinstance(item["status"], int) or item["status"] == 429 or item["status"] >= 500)]
    opened = not unread and all(robots_answered(host, {"facts": facts}) for host in serving)
    whole = opened and not more
    facts["sitemaps"] = {"files": files, "urls": len(listed), "unread": sorted(unread)}
    for item in bad:
        if item["sitemap"] in {normal(url) for host in serving for url in robots[host].sitemaps}:
            found.add("sitemap-unreadable", "P1", host_of(item["sitemap"]), "robots.txt names a sitemap that cannot be read",
                      {"url": item["sitemap"], "status": item["status"]}, route="code")
    groups = defaultdict(list)
    for url in listed:
        groups[template(url)].append(url)
    facts["templates"] = {key: len(urls) for key, urls in sorted(groups.items())}

    # which pages to read
    visited = sorted((row for row in search or [] if host_of(row["page"]) in hosts and row.get("clicks", 0) > 0), key=lambda row: -row["clicks"])
    all_rows = {normal(row["page"]): row["clicks"] for row in reversed(visited)}
    visited = {normal(row["page"]): row["clicks"] for row in visited[:limits.get("search_pages", 60)]}
    # a page that left search has no visits any more, and that is no fix: it stays on the list with the visits it had
    had = {example["url"]: max(example.get("clicks") or 0, example.get("clicks_before") or 0) for issue in before if issue["check"] in VISITED for example in issue["examples"]}
    for url in earlier(*VISITED):
        visited.setdefault(url, all_rows.get(url, 0))
    known = [url for url in again(before, 200 if mode == "watch" else 600) if host_of(url) in serving or url in listed]
    if only is not None:
        chosen = list(dict.fromkeys(normal(url) for url in only))
    elif mode == "watch":
        chosen = list(dict.fromkeys([*keys, *list(visited)[:20], *[url for urls in groups.values() for url in pick(urls, 2)]]))[:limits.get("watch_urls", 80)]
        chosen = list(dict.fromkeys([*chosen, *known]))
    else:
        chosen = list(dict.fromkeys([*keys, *visited, *known, *spread(groups.values(), limits.get("max_urls", 600))]))
    first = web.many(chosen)
    ends = {}
    with ThreadPoolExecutor(web.workers) as pool:
        for url, (chain, reply) in zip(chosen, pool.map(web.follow, chosen)):
            ends[url] = (chain, reply)
    pages = {}
    for url, (chain, reply) in ends.items():
        if reply.status == 200 and "html" in reply.headers.get("content-type", "html") and chain[-1][0] not in pages:
            pages[chain[-1][0]] = (Page(reply.text, chain[-1][0]), reply)
    per_template = Counter(template(url) for url in pages)
    per_host = Counter(host_of(url) for url in pages)
    from_map = Counter(host_of(url) for url in chosen if url in listed)

    # key pages: P0
    for url in keys:
        if only is not None and url not in ends:
            continue
        chain, reply = ends.get(url) or web.follow(url)
        end = chain[-1][0]
        if reply.status != 200:
            found.add("key-page-down", "P0", url, "A page that brings customers does not open", {"url": url, "status": reply.status or reply.error}, route="code")
            continue
        page = pages.get(end, (Page(reply.text, end), reply))[0]
        for bot in SEARCH_BOTS:
            why = noindex(page, reply.headers, bot.lower())
            if why:
                found.add("key-page-noindex", "P0", url, "A page that brings customers tells search engines not to index it",
                          {"url": url, "bot": bot, "by": why}, route="code")
            rules = robots.get(host_of(end))
            if rules and not rules.allows(bot, end):
                found.add("key-page-blocked", "P0", url, "robots.txt keeps a search engine off a page that brings customers",
                          {"url": url, "bot": bot}, route="code")

    # canonicals
    home_form = {slashless(f"https://{host}/") for host in serving}
    targets = {page.canonical for page, _ in pages.values() if page.canonical}
    replies = web.many([url for url in targets if host_of(url) in hosts or host_of(url).endswith(root_domain(main))])
    to_home = [end for end, (page, _) in pages.items() if page.canonical and slashless(page.canonical) in home_form and slashless(end) not in home_form]
    if len(to_home) > 4 and len(to_home) > len(pages) / 4 or set(to_home) & set(earlier("canonical-all-home")):
        for end in to_home:
            found.add("canonical-all-home", "P0", host_of(end), "Pages name the home page as their main version, so search engines drop them",
                      {"url": end, "canonical": pages[end][0].canonical}, checked=len(pages), route="code")
    for end, (page, reply) in pages.items():
        scope, blocked = host_of(end), noindex(page, reply.headers)
        if not page.canonical:
            continue
        target = page.canonical
        if host_of(target) not in serving:
            found.add("canonical-other-host", "P0", scope, "Pages name another host as their main version",
                      {"url": end, "canonical": target}, checked=per_host[scope], route="code")
            continue
        answer = replies.get(target)
        if answer and answer.location:
            found.add("canonical-redirects", "P1", scope, "The canonical names an address that redirects, so the page and its redirect disagree on the main address",
                      {"url": end, "canonical": target, "redirects_to": answer.location, "status": answer.status}, checked=per_host[scope], route="cms-or-code")
        elif answer and answer.status != 200:
            found.add("canonical-broken", "P1", scope, "The canonical names an address that does not open",
                      {"url": end, "canonical": target, "status": answer.status or answer.error}, checked=per_host[scope], route="cms-or-code")
        if len(set(page.canonicals)) > 1:
            found.add("canonical-conflict", "P1", scope, "Two different canonicals on one page; search engines may ignore both",
                      {"url": end, "canonicals": page.canonicals[:3]}, checked=per_host[scope], route="cms-or-code")
        if blocked and slashless(target) != slashless(end):
            found.add("noindex-and-canonical", "P1", scope, "The page says both noindex and 'another page is the main one'",
                      {"url": end, "canonical": target}, checked=per_host[scope], route="cms-or-code")

    # sitemap addresses
    for url in chosen:
        if url not in listed:
            continue
        chain, reply = ends[url]
        scope = host_of(url)
        if host_of(url) not in serving:
            found.add("sitemap-other-host", "P1", f"{host_of(url)} in {host_of(listed[url])}", "The sitemap lists a host that is not the site's main address",
                      {"url": url, "sitemap": listed[url]}, route="cms-or-code")
        elif len(chain) > 1:
            found.add("sitemap-redirects", "P1", scope, "The sitemap lists addresses that redirect",
                      {"url": url, "sitemap": listed[url], "ends_at": chain[-1][0], "hops": len(chain) - 1, "status": chain[0][1]}, checked=from_map[scope], route="cms-or-code")
        elif reply.status != 200:
            found.add("sitemap-broken", "P1", scope, "The sitemap lists addresses that do not open",
                      {"url": url, "sitemap": listed[url], "status": reply.status or reply.error}, checked=from_map[scope], route="cms-or-code")
        else:
            page = pages.get(url, (None, None))[0]
            if page and noindex(page, reply.headers):
                # docs platforms keep a hidden old version in the sitemap, and nobody can take it out there
                if not OLD_VERSION.search(urlsplit(url).path):
                    found.add("sitemap-noindex", "P1", scope, "The sitemap lists pages that say noindex", {"url": url, "sitemap": listed[url]}, checked=from_map[scope], route="cms-or-code")
            elif page and page.canonical and slashless(page.canonical) != slashless(url):
                found.add("sitemap-not-canonical", "P1", scope, "The sitemap lists pages that name another page as the main one",
                          {"url": url, "sitemap": listed[url], "canonical": page.canonical}, checked=from_map[scope], route="cms-or-code")

    # pages that people reach from search now
    in_map, missing, hidden = {slashless(url) for url in listed}, Counter(), defaultdict(dict)
    key_ends = {*keys, *(ends[url][0][-1][0] for url in keys if url in ends)}
    all_clicks = sum(row.get("clicks", 0) for row in search or [] if host_of(row["page"]) in hosts) or 1

    def visits(url, clicks):
        return {"clicks": clicks, **({"clicks_before": had[url]} if had.get(url, 0) > clicks else {})}
    for url, clicks in visited.items():
        if url not in ends or host_of(url) not in serving:
            continue
        chain, reply = ends[url]
        end = chain[-1][0]
        if reply.status in (404, 410) or reply.status >= 500:
            found.add("visited-page-down", "P0", url, "A page that people reach from search does not open", {"url": url, "status": reply.status, **visits(url, clicks)}, route="cms-or-code")
            continue
        if end in pages and end not in key_ends and not urlsplit(url).query and meant_for_search(end):
            why = noindex(pages[end][0], pages[end][1].headers)
            if why:
                hidden[template(end)][end] = {"url": end, **visits(end, hidden[template(end)].get(end, {}).get("clicks", 0) + clicks), "by": why}
        if end in pages and listed and whole and slashless(end) not in in_map and slashless(url) not in in_map:
            page, answer = pages[end]
            if not noindex(page, answer.headers) and (not page.canonical or slashless(page.canonical) == slashless(end)):
                missing[end] += clicks  # Search Console can list one page under two addresses
    for end, clicks in missing.most_common():
        found.add("sitemap-missing", "P1", host_of(end), "Pages that people reach from search are in no sitemap",
                  {"url": end, **visits(end, clicks)}, checked=len(visited), route="cms-or-code")

    for scope, examples in hidden.items():
        urgent = sum(max(example["clicks"], example.get("clicks_before", 0)) for example in examples.values()) >= MANY_VISITS * all_clicks
        for example in examples.values():
            found.add("visited-page-noindex", "P0" if urgent else "P1", scope, "Pages that people reach from search tell search engines to drop them",
                      example, checked=len(visited), route="cms-or-code")

    # robots.txt against every page that should be found: the sitemap's pages, the visited pages and an issue's own pages
    blocked, blocked_for_ai, asked_of = defaultdict(list), defaultdict(list), Counter()
    planned = [*listed, *key_ends, *(url for url in visited if not urlsplit(url).query), *(only or [])]
    # a page that a rule blocked before stays in the test, also when a sitemap did not open; not when the page is gone
    in_plan = set(planned)
    left_over = [url for url in earlier(*ROBOTS) if url not in in_plan]
    web.many(left_over[:60])
    for url in left_over[:60]:
        chain, reply = web.follow(url)
        if reply.status in (404, 410) or slashless(chain[-1][0]) != slashless(url) or reply.status == 200 and noindex(Page(reply.text, url), reply.headers):
            left_over.remove(url)
    for url in dict.fromkeys([*planned, *left_over]):
        host = host_of(url)
        if host not in robots or not meant_for_search(url):
            continue
        asked_of[host] += 1
        rules = {bot: robots[host].blocking_rule(bot, url) for bot in BOTS}
        shut = [bot for bot in BOTS if rules[bot]]
        if set(shut) & set(SEARCH_BOTS):
            if url not in key_ends:  # that is `key-page-blocked`
                blocked[host].append({"url": url, "bots": shut, "rule": rules[shut[0]]})
        else:
            for bot in shut:
                if robots[host].allows(bot, f"https://{host}/"):  # a bot that may not open the home page is an issue already
                    blocked_for_ai[host, bot].append({"url": url, "bot": bot, "rule": rules[bot]})
    for host, examples in blocked.items():
        urgent = len(examples) > asked_of[host] / 4 or sum(visited.get(example["url"], 0) for example in examples) >= MANY_VISITS * all_clicks
        for example in examples:
            found.add("robots-blocks-pages", "P0" if urgent else "P1", host, "robots.txt keeps search engines off pages that should be found",
                      example, checked=asked_of[host], route="code")
    for (host, bot), examples in blocked_for_ai.items():
        for example in examples:
            found.add("ai-search-blocked", "P1", f"{host} {bot}", "robots.txt keeps an AI search bot off some pages, so its answers cannot cite them",
                      example, checked=asked_of[host], route="code")

    # an address that no site has: the answer must be "not found"
    if wants("soft-404"):
        # the same shape as the real addresses: the folder of the pages, and a number where the site uses numbers
        folders = Counter()
        for url in listed:
            folder, _, last = url.rstrip("/").rpartition("/")
            if host_of(url) in serving and urlsplit(folder).path:
                folders[f"{folder}/{'987654321' if last.isdigit() else NO_SUCH_PAGE}"] += 1
        made_up = list(only or []) or [*(f"https://{host}/{NO_SUCH_PAGE}" for host in serving), *(url for url, _ in folders.most_common(20))]
        made_up = list(dict.fromkeys([*earlier("soft-404"), *made_up]))
        made_up = [url for url in made_up if host_of(url) in robots and robots[host_of(url)].allows("Googlebot", url)]
        tried = Counter(host_of(url) for url in made_up)
        facts["made_up"] = {host: {"tried": size, "unanswered": 0} for host, size in tried.items()}
        for url in made_up:
            chain, reply = web.follow(url)
            end = chain[-1][0]
            facts["made_up"][host_of(url)]["unanswered"] += not answered(reply)
            if reply.status == 200 and "html" in reply.headers.get("content-type", "html") and not ACCOUNT.search(urlsplit(end).path) and not noindex(Page(reply.text, end), reply.headers):
                found.add("soft-404", "P1", host_of(url), "Addresses that do not exist answer as if they were real pages, so search engines keep reading them and broken links stay hidden",
                          {"url": url, "status": 200, **({"ends_at": end} if end != url else {})}, checked=tried[host_of(url)], route="code")

    # redirects, addresses that work twice, broken links
    for url, (chain, reply) in ends.items():
        if len(chain) > 2 and url not in listed:
            found.add("redirect-chain", "P1", template(url), "More than one redirect before the page opens", {"url": url, "hops": len(chain) - 1}, route="code")
    if wants("two-addresses"):
        twins = {}
        for scope in per_template:
            end = next((url for url in [*known, *pages] if url in pages and template(url) == scope and urlsplit(url).path != "/"), None)
            if end:
                twins[twin_of(end)] = end
        twins |= {twin_of(url): url for url in earlier("two-addresses") if url in pages}
        for twin, reply in web.many(twins).items():
            page = pages[twins[twin]][0]
            if reply.status == 200 and not page.canonical:
                found.add("two-addresses", "P1", template(twins[twin]), "The same page opens with and without the last slash, and no canonical says which one is the main one",
                          {"url": twins[twin], "also": twin}, route="cms-or-code")
    if wants("broken-link", "temporary-redirect"):
        links = defaultdict(list)
        for end, (page, _) in pages.items():
            for link in set(page.links):
                if host_of(link) in hosts and "/cdn-cgi/" not in link:
                    links[link].append(end)
        named, fresh, forms = set(earlier(*LINKS)), [], Counter()
        # a dead page that was read for another reason is a dead link too, when no other check speaks of it
        dead = {url for url, (chain, reply) in ends.items() if len(chain) == 1 and reply.status in (404, 410) and url not in listed and url not in visited and url not in keys}
        for url in sorted(url for url in links if url in dead or url not in ends and url not in pages):
            forms[url.split("?")[0]] += "?" in url and url not in named
            if url in named or forms[url.split("?")[0]] <= 5:  # one address with many queries is one page
                fresh.append(url)
        first = [url for url in fresh if url in named]
        tested = web.many([*first, *pick([url for url in fresh if url not in named], max(0, limits.get("max_links", 800) - len(first)))])
        facts["links"] = {"found": len(links), "to_test": len(fresh), "tested": len(tested)}
        for url, reply in tested.items():
            if reply.status in (404, 410):
                found.add("broken-link", "P1", host_of(url), "Pages link to addresses that do not open",
                          {"url": url, "status": reply.status, "linked_from": sorted(links[url])[:10], "links": len(links[url])}, route="cms-or-code")
            elif reply.status in (302, 303, 307) and reply.location and not re.search(r"log-?in|sign-?(in|up)|auth|account", reply.location + url, re.I):
                found.add("temporary-redirect", "digest", host_of(url), "A moved page uses a temporary redirect", {"url": url, "to": reply.location, "status": reply.status, "linked_from": sorted(links[url])[:10]}, route="code")

    # what a crawler gets in the raw HTML
    tested_before = [url for url in earlier(*BOT_TEST) if url in pages][:20 if mode == "watch" else None]
    sample = list(dict.fromkeys([url for url in ((ends.get(key) or web.follow(key))[0][-1][0] for key in keys) if url in pages]
                                + [url for scope in per_template for url in pick([u for u in pages if template(u) == scope], 1)]))[:40 if mode == "full" else 15]
    sample = list(dict.fromkeys([*tested_before, *sample]))
    # robots.txt and the sitemaps too: a page can come from a cache in front of the rule that refuses the bot
    plumbing = [normal(url) for url in [*(only or []), *earlier(*BOT_TEST)] if normal(url) not in pages]
    if only is None:
        plumbing = list(dict.fromkeys([*plumbing, *(f"https://{host}/robots.txt" for host in serving), *files[:15]]))
    asked_before = set(earlier(*BOT_TEST))
    plumbing = [url for url in plumbing if host_of(url) in serving and (url in asked_before or web.follow(url)[1].status == 200)]
    # what a visitor got before, for a page that this script cannot open now
    visitor_got = {example["url"]: example.get("visitor") or "canonical" in example.get("missing", []) for issue in before if issue["check"] in BOT_TEST[1:] for example in issue["examples"]}
    bot_got = {}
    for bot, agent in BOTS.items() if bot_test else ():
        for url, reply in web.many([*sample, *plumbing], agent).items():
            bot_got[bot, url] = reply.status
            if reply.status in (401, 403, 429, 503):
                found.add("bot-refused", "P1" if bot in AI_BOTS else "P0", f"{host_of(url)} {bot}",
                          "The server refuses a request with this bot's name. A firewall may also refuse it only because it did not come from the bot's own network: confirm in the firewall log",
                          {"url": url, "bot": bot, "status": reply.status}, route="hosting")
                continue
            if reply.status != 200 or url not in pages and url not in visitor_got:
                continue
            page, scope, visitor = Page(reply.text, url), template(url), pages[url][0].canonical if url in pages else visitor_got[url]
            missing = [name for name, value, in_head in (("title", page.title, page.title_in_head), ("canonical", page.canonical, page.canonical_in_head))
                       if (not value or not in_head) and (name == "title" or visitor)]
            if missing:
                found.add("metadata-not-in-head", "P1", f"{scope} {bot}", "This bot does not get the title or the canonical in the head of the raw HTML",
                          {"url": url, "bot": bot, "missing": missing}, route="code")
            if isinstance(visitor, str) and page.canonical and visitor != page.canonical:
                found.add("bot-gets-other-canonical", "P0", scope, "A bot gets a different canonical than a visitor",
                          {"url": url, "bot": bot, "visitor": visitor, "bot_gets": page.canonical}, route="code")

    # the main text of a page, for a reader that runs no scripts
    empty, empty_for, was_empty, unsure = defaultdict(list), {}, set(earlier("text-not-in-html")), set()
    for end, (page, reply) in pages.items():
        if page.empty and not noindex(page, reply.headers) and (end in key_ends or meant_for_search(end)):
            empty[template(end)].append(end)
    if bot_test:  # some sites send crawlers a finished page and visitors an empty one
        asked = {url: scope for scope, urls in list(empty.items())[:12] for url in pick(urls, 3)}
        asked |= {url: scope for scope, urls in empty.items() for url in urls if url in key_ends or url in was_empty}
        reads, silent_for = defaultdict(dict), set()
        for bot in AI_BOTS:
            for url, reply in web.many(asked, BOTS[bot]).items():
                if reply.status == 200:
                    reads[url][bot] = not Page(reply.text, url).empty
                elif not answered(reply):
                    silent_for.add(url)
        for scope in dict.fromkeys(asked.values()):
            tested_pages = [url for url in empty[scope] if url in asked]
            good = {url for url in tested_pages if reads[url] and all(reads[url].values())}
            if len(good) == len(tested_pages):  # each page that was asked for has its text, so the others of this kind have it too
                unsure |= set(empty[scope]) if silent_for & good else set()
                good = set(empty[scope])
            unsure |= silent_for & good
            empty[scope] = [url for url in empty[scope] if url not in good]
            empty_for |= {url: [bot for bot, text in reads[url].items() if not text] for url in tested_pages if url not in good and any(reads[url].values())}
    waiting = defaultdict(list)
    for scope, urls in empty.items():
        # one short page of a kind can simply be short; a key page, most pages of a kind or a page with not even a heading is a fault
        most = urls and only is not None or key_ends & set(urls) or (len(urls) > 1 and len(urls) * 2 >= per_template[scope])
        for end in urls:
            page = pages[end][0]
            if most or end in was_empty or not page.h1 and page.characters < 30 and slashless(end) in in_map:
                shut = next(((source, rule) for source in page.sources if host_of(source) in robots and (rule := robots[host_of(source)].blocking_rule("Googlebot", source))), None)
                waiting[host_of(end)].append({"url": end, "characters": page.characters, **({"empty_for": empty_for[end]} if end in empty_for else {}), **({"google_cannot_load": shut[0], "rule": shut[1]} if shut else {})})
    for host, examples in waiting.items():
        dark = [example for example in examples if "rule" in example]
        for example in [*dark, *(example for example in examples if "rule" not in example)]:
            found.add("text-not-in-html", "P0" if any(example["url"] in key_ends or example["url"] in visited for example in dark) else "P1", host,
                      "Pages have almost no text until a script runs, and robots.txt keeps Google off a script of theirs, so Google may see an empty page too" if dark else
                      "Pages have almost no text until a script runs, and most AI crawlers run no scripts, so they see an empty page",
                      example, checked=per_host[host], route="code")

    # pages that compete, large sets of near-identical pages, old docs versions
    if wants("old-version-indexable", "theme-part-indexable", "pages-compete", "templated-set", "schema-broken"):
        indexable = [end for end, (page, reply) in pages.items() if not noindex(page, reply.headers)
                     and (not page.canonical or slashless(page.canonical) == slashless(end))]
        old = [end for end in indexable if OLD_VERSION.search(urlsplit(end).path)]
        parts = [end for end in indexable if THEME_PART.search(urlsplit(end).path)]
        for end in old:
            found.add("old-version-indexable", "P1", template(end), "Pages of an old version can win in search over the current page",
                      {"url": end, "canonical": pages[end][0].canonical}, checked=per_template[template(end)], route="code")
        for end in parts:
            found.add("theme-part-indexable", "P1", host_of(end), "A piece of the theme (a header, a footer, a block) is a public page that search engines may index",
                      {"url": end}, route="cms")
        indexable = [end for end in indexable if end not in old and end not in parts]
        for field in ("h1", "title"):
            same = defaultdict(list)
            for end in indexable:
                page = pages[end][0]
                value = (page.h1[0] if page.h1 else "") if field == "h1" else page.title
                if value and len(value) > 12:
                    same[host_of(end), value.lower()].append(end)
            for (_, value), urls in same.items():
                if len(urls) > 1 and all(slashless(other) in pages[urls[0]][0].languages for other in urls[1:]):
                    continue  # the same page in other languages
                compete = set(earlier("pages-compete"))
                if len(urls) > 1 and (len(urls) <= 4 or compete & set(urls)) and not any(set(urls) <= set(item.get("pages", [])) for check in found.items.values() for item in check["examples"]):
                    # the first page names the issue. A page that named an open one still does, so that issue does not look fixed
                    for first in {template(url): url for url in urls if url in compete}.values() or urls[:1]:
                        found.add("pages-compete", "P1", template(first), "Two indexable pages have the same heading or title, so they compete for the same searches",
                                  {"url": first, "pages": [first, *(url for url in urls if url != first)][:10], "same": field, "text": value[:120]}, route="content")
        for scope, urls in groups.items():
            shapes = Counter(shape(pages[url][0].title) for url in (ends[u][0][-1][0] for u in urls if u in ends) if url in pages)
            # "Night menu | Presentation #12 | Brand" and "Plumber in Rome | Brand" are made from a pattern. The brand alone, which other pages have too, is no pattern
            elsewhere = {part for end, (page, _) in pages.items() if template(end) != scope for part in ends_of(shape(page.title))}
            patterns = Counter()
            for title, size in shapes.items():
                patterns.update(dict.fromkeys({title, *ends_of(title)} - elsewhere - {""}, size))
            if len(urls) >= 200 and len(urls) > len(listed) / 3 and max(patterns.values(), default=0) >= max(3, sum(shapes.values()) / 2):
                found.add("templated-set", "P1", scope, f"{len(urls)} near-identical pages are {round(100 * len(urls) / len(listed))}% of the sitemap",
                          {"url": urls[0], "sitemaps": sorted({listed[url] for url in urls})[:20], "titles": [title for title, _ in shapes.most_common(3)],
                           "pages_with_visits": sum(template(normal(row["page"])) == scope and row.get("clicks", 0) > 0 for row in search or [])}, checked=len(urls), route="decision")
        for end, (page, _) in pages.items():
            if page.bad_schema:
                found.add("schema-broken", "digest", template(end), "Structured data on the page is not valid JSON", {"url": end, "blocks": page.bad_schema}, route="cms-or-code")

    # copies of the site on other hosts
    copies, copy_silent = [item for item in hosts.values() if item.get("role") == "copy"], defaultdict(set)
    # a copy that was open stays in the test when SITE.json does not call it a copy any more. Only the site itself is no copy
    copies += [hosts.get(host, {"host": host}) for host in dict.fromkeys(issue["scope"] for issue in before if issue["check"] == "open-copy")
               if host != main and hosts.get(host, {}).get("role") != "copy"]
    by_group = [urls[0] for urls in sorted(groups.values(), key=len, reverse=True)]
    for item in copies:
        paths = [normal(url) for url in item.get("paths", [])] or by_group[:12]
        # the pages that were open before too, next to the same page of the real site. An older list names only the address on the copy
        shown_before = [example for issue in before if issue["check"] == "open-copy" and issue["scope"] == item["host"] for example in issue["examples"]]
        paths = list(dict.fromkeys([*paths, *(example["page"] for example in shown_before if "page" in example),
                                    *(urlunsplit(("https", host, *urlsplit(example["url"])[2:])) for example in shown_before if "page" not in example for host in serving if host != item["host"])]))
        paths = [url for url in paths if host_of(url) != item["host"]]
        tries = [{**entry, "page": url} for url, entry in ((url, same_page(web, url, item["host"])) for url in paths) if entry["answer"] != "nothing"]
        tries = list({entry.get("url") or entry["page"]: entry for entry in sorted(tries, key=lambda entry: entry["answer"] == "same page")}.values())
        for url in paths:
            on_copy = web.follow(urlunsplit(("https", item["host"], *urlsplit(url)[2:])))[1]
            if on_copy.error != "no such host" and no_answer(urlunsplit(("https", item["host"], *urlsplit(url)[2:])), on_copy, copy=True) or no_answer(url, web.follow(url)[1]):
                copy_silent[item["host"]].add(url)
        rules = Robots(web.follow(f"https://{item['host']}/robots.txt")[1].text)
        open_pages = [entry for entry in tries if entry["answer"] in ("same page", "other page") and not entry.get("noindex") and entry["status"] == 200]
        facts["copies"].append({"host": item["host"], "tried": len(tries), "open": len(open_pages),
                                "robots_blocks": [bot for bot in BOTS if not rules.allows(bot, f"https://{item['host']}/")]})
        shown = [entry for entry in open_pages if entry["answer"] == "same page"]
        named = [entry for entry in shown if entry["canonical"] and host_of(entry["canonical"]) in serving]
        urgent = len(named) < len(shown)
        for entry in shown:
            found.add("open-copy", "P0" if urgent else "P1", item["host"],
                      "Another host serves a copy of the site that search engines may index. A robots.txt rule is not enough: a blocked page can still be indexed, and the block hides a noindex" if urgent else
                      "Another host serves a copy of the site. Its pages name the real site as the main one, so Google usually follows that, but other crawlers still read the copy",
                      {"url": entry["url"], "page": entry["page"], "canonical": entry["canonical"], "blocked_by_robots_for": facts["copies"][-1]["robots_blocks"]}, checked=len(tries), route="hosting")

    # what Google says (rows from the URL Inspection tool)
    for row in inspect or []:
        url, declared, chosen_by_google = normal(row["url"]), row.get("userCanonical"), row.get("googleCanonical")
        # when the declared address only redirects to Google's choice, both mean the same page: that is `canonical-redirects`
        if chosen_by_google and declared and normal(chosen_by_google) not in (normal(declared), web.follow(normal(declared))[0][-1][0]):
            found.add("google-other-canonical", "P1", template(url), "Google chose another page as the main one than the page names",
                      {"url": url, "declared": declared, "google": chosen_by_google, "last_crawl": row.get("lastCrawlTime")}, route="cms-or-code")
        if url in keys and row.get("verdict") and row["verdict"] != "PASS":
            found.add("key-page-not-indexed", "P0", url, "Google has not indexed a page that brings customers",
                      {"url": url, "state": row.get("coverageState"), "last_crawl": row.get("lastCrawlTime")}, route="cause")

    inspected = defaultdict(dict)
    for row in inspect or []:
        url = normal(row["url"])
        if url not in keys and row.get("verdict") and meant_for_search(url):
            inspected[kind_of(url)][url] = row
    for scope, rows in inspected.items():
        out = {url: row for url, row in rows.items() if row["verdict"] != "PASS" and LEFT_OUT.search(row.get("coverageState") or "")}
        # Google leaves out single pages of every site; most pages of one kind is a sign
        if len(out) * 2 >= len(rows) and len(out) >= (3 if only is None else 1):
            for url, row in out.items():
                found.add("pages-not-indexed", "P1", scope, "Google leaves most of these pages out of its index, so nobody finds them there",
                          {"url": url, "state": row["coverageState"], "last_crawl": row.get("lastCrawlTime")}, checked=len(rows), route="cause")

    def unproven(issue):
        """The recorded pages of an open issue for which this crawl got no full answer. For these, "not found now" proves nothing."""
        check, scope, urls = issue["check"], issue["scope"], recorded(issue)
        examples = {example["url"]: example for example in issue["examples"]}

        def silent(url):
            return url not in ends or no_answer(ends[url][0][-1][0], ends[url][1])

        def robots_silent(url):
            return not robots_answered(host_of(url), {"facts": facts})
        all_named = len(issue["urls"]) >= issue.get("count", 0)
        if check in GOOGLE:  # only new rows from Google show that these are solved
            return [url for url in examples if url not in {normal(row["url"]) for row in inspect or []}]
        if check in FULL_ONLY and not wants(check):
            return urls
        if mode == "watch" and check not in NOT_BY_PAGE and not all_named:  # a watch reads few pages that the issue does not name
            return urls
        if check == "robots-unavailable":
            def robots_down(url):
                reply = web.follow(url)[1]
                google = web.follow(url, BOTS["Googlebot"])[1] if reply.status in (401, 403) and bot_test else reply
                return no_answer(url, google if google.status not in (401, 403) else reply)
            return [url for url in urls if robots_down(url)]
        if check == "sitemap-unreadable":
            return [] if all(robots_answered(host, {"facts": facts}) for host in serving) else urls
        if check == "key-page-blocked":
            return [url for url in urls if robots_silent(url) or silent(url)]
        if check in ROBOTS:
            return [url for url in urls if robots_silent(url) or not (opened or all_named)]
        if check in VISITED:
            return [url for url in urls if silent(url) or check == "sitemap-missing" and not whole and slashless(url) not in in_map]
        if check == "soft-404":
            return [url for url in urls if no_answer(url, web.follow(url)[1])]
        if check == "open-copy":  # the page of the site that it was compared with, or the same path
            paths = {urlsplit(url).path for url in copy_silent[scope]}
            return [url for url in urls if paths and (url not in examples or {urlsplit(url).path, urlsplit(examples[url].get("page", url)).path} & paths)]
        if check in BOT_TEST:
            def bot_silent(url):
                plain = web.get(url)
                if plain.status in (404, 410):
                    return False
                named = [example["bot"] for example in issue["examples"] if example["url"] == url and "bot" in example]
                for bot in named or ([scope.split(" ")[-1]] if " " in scope else BOTS):
                    status = bot_got.get((bot, url), 0)
                    if not 0 < status < 500 or check != "bot-refused" and (status in (401, 403, 429) or status == 200 and url not in pages and url not in visitor_got):
                        return True
                return False
            return [url for url in urls if bot_silent(url)]
        if check == "templated-set":  # the sitemaps show how large the set is now, and enough of its pages show how they are named
            its_sitemaps = {name for example in issue["examples"] for name in example.get("sitemaps", [])}
            size, read = len(groups.get(scope, [])), [silent(url) for url in groups.get(scope, []) if url in ends]
            large = size >= 200 and size > len(listed) / 3
            return urls if not opened or more and not its_sitemaps <= set(files) - {item["sitemap"] for item in bad} or large and sum(read) * 5 > len(read) else []
        if check.startswith("sitemap"):  # an address that is in no sitemap any more is solved, when all sitemaps opened
            return [url for url in urls if (silent(url) if url in listed else not opened or more and examples.get(url, {}).get("sitemap", files[0]) not in files)]
        if check in LINKS:
            def link_silent(url):
                pages_with_it = needed(issue, url)
                if not pages_with_it:  # an older list does not say which pages link: then the address itself must be good
                    return url in examples and web.get(url).status not in (200, 301, 308)
                return any(map(silent, pages_with_it)) or url in tested and no_answer(url, tested[url])
            return [url for url in urls if link_silent(url)]
        if check == "text-not-in-html":  # a watch reads too few pages of each kind, but it can see that the owner accepted each page
            return [url for url in urls if silent(url) or url in unsure or mode == "watch" and issue["id"] not in found.set_aside]
        if check == "two-addresses":
            return [url for url in urls if silent(url) or no_answer(twin_of(url), web.get(twin_of(url)))]
        if check == "canonical-redirects":
            def target_silent(url):
                end = ends[url][0][-1][0]
                target = pages[end][0].canonical if end in pages else None
                return target in replies and no_answer(target, replies[target])
            return [url for url in urls if silent(url) or target_silent(url)]
        return [url for url in urls if any(map(silent, needed(issue, url)))]
    no_proof = {issue["id"]: unproven(issue) for issue in before}

    # rank: priority x page value x how many pages
    by_kind, by_page = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for row in search or []:
        for entry in (by_kind[template(normal(row["page"]))], by_page[slashless(normal(row["page"]))]):
            entry[0] += row.get("clicks", 0)
            entry[1] += row.get("impressions", 0)
    clicks = sum(entry[0] for entry in by_kind.values()) or 1

    def worth(item):
        total = [0, 0]
        for kind, size in item["kinds"].items():
            own = {slashless(url) for url in item["urls"] if template(url) == kind}
            # these checks name every page they are about; the others read a sample, so the visits of the whole kind count
            named = item["check"] in (*VISITED, *ROBOTS)
            for entry in [by_kind[kind]] if size > 2 and not named or item["check"] == "templated-set" else [by_page[url] for url in own]:
                total = [total[0] + entry[0], total[1] + entry[1]]
        return total

    items = []
    for item in found.items.values():
        seen = worth(item)
        part = seen[0] / clicks if search else None
        size = item["checked"] if item["check"] == "templated-set" else item["count"]
        reach = max(min(1, math.log10(size + 1) / 2), min(1, 4 * (part or 0)))  # 1 page 0.15, 10 pages 0.5, 100 pages 1; or a quarter of the visits 1
        item["rank"] = round(PRIORITY[item["priority"]] * (0.5 + (part if part is not None else 0.5)) * (0.3 + 0.7 * reach), 2)
        if search:
            item["search_28d"] = {"clicks": seen[0], "impressions": seen[1]}
        items.append(item)
    items.sort(key=lambda item: (-item["rank"], item["id"]))
    return {"main": main, "mode": mode if only is None else "check", "at": now(), "requests": web.count, "pages_read": len(pages), "search_rows": len(search or []),
            "asked": len(chosen), "unanswered": sum(reply.status == 0 or reply.status >= 500 for _, reply in ends.values()),
            "scopes": sorted(per_template), "hosts_read": sorted(per_host), "facts": facts, "findings": items,
            "settled": None if issues is None else sorted(issue["id"] for issue in before if not no_proof[issue["id"]] and issue["check"] not in GOOGLE),
            "unproven": {name: urls for name, urls in no_proof.items() if urls},
            "set_aside": sorted(found.set_aside - set(found.items))}


def inspect_list(site, web, issues):
    """The pages to ask Google about: the key pages, the pages whose fix waits for Google, and a few of each kind of page."""
    keys = [normal(item["url"] if isinstance(item, dict) else item) for item in site.get("key_pages", [])]
    waiting = [url for issue in issues.get("issues", []) if issue["state"] == "live" or issue["state"] in OPEN and issue["check"] in (*GOOGLE, "visited-page-noindex")
               for url in [example["url"] for example in issue["examples"]][:8]]
    serving = [site["main"], *[item["host"] for item in site.get("hosts", []) if item.get("role") in ("docs", "app", "blog")]]
    start = [normal(url) for url in site.get("sitemaps", [])]
    for host in serving:
        start += Robots(web.follow(f"https://{host}/robots.txt")[1].text).sitemaps or [f"https://{host}/sitemap.xml"]
    kinds = defaultdict(list)
    for url in sitemap_urls(web, start)[0]:
        if host_of(url) in serving and url not in keys and meant_for_search(url):
            kinds[kind_of(url)].append(url)
    # small sections count as much as a large gallery: the pages that sell are often in a small one
    groups, room = sorted((urls for urls in kinds.values() if len(urls) >= 3), key=len, reverse=True), site.get("limits", {}).get("inspect_sample", 50)
    each = 5 if len(groups) * 5 <= room else 4
    sample = [url for urls in groups[:max(1, room // each)] for url in pick(urls, each)][:room]
    # a sitemap can list addresses that redirect: Google's answer about those says nothing about the page
    web.many(sample)
    ends = [(chain[-1][0], reply.status) for chain, reply in map(web.follow, sample)]
    return list(dict.fromkeys([*keys, *waiting, *(end for end, status in ends if status == 200 and host_of(end) in serving)]))


# ---- the issue list --------------------------------------------------------------------------------------------

FULL_ONLY = ("two-addresses", "broken-link", "temporary-redirect", "pages-compete", "templated-set", "old-version-indexable", "theme-part-indexable", "schema-broken", "soft-404")
# full-crawl checks that `check` can still test after a fix, and which pages it reads again for them
AGAIN = {"old-version-indexable": "pages", "theme-part-indexable": "pages", "schema-broken": "pages", "two-addresses": "pages", "soft-404": "pages",
         "pages-compete": "set", "broken-link": "linking"}
# Issues that a read of the pages alone never shows: the first ones need to know which pages people reach from search
# (the issue names them), the next ones are Google's own answer (URL Inspection rows).
VISITED = ("visited-page-down", "visited-page-noindex", "sitemap-missing")
GOOGLE = ("google-other-canonical", "key-page-not-indexed", "pages-not-indexed")
ROBOTS = ("robots-blocks-pages", "ai-search-blocked", "key-page-blocked")
BOT_TEST = ("bot-refused", "metadata-not-in-head", "bot-gets-other-canonical")
LINKS = ("broken-link", "temporary-redirect")
# Issues that a read of their addresses does not show
NOT_BY_PAGE = ("open-copy", "robots-unavailable", "sitemap-unreadable", "soft-404", "templated-set", *ROBOTS, *LINKS)
OPEN = ("found", "proposed", "applied")
PAGES_ACCEPTED = "Each page that shows it is accepted"


def load(path, default=None):
    try:
        with open(path, encoding="utf-8") as file:
            return json.load(file)
    except FileNotFoundError:
        if default is None:
            raise
        return default


def save(path, data):
    temporary = f"{path}.tmp"
    with open(temporary, "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=1)
        file.write("\n")
    os.replace(temporary, path)


def step(issue, state, note=""):
    issue["state"] = state
    issue["history"].append({"at": now(), "state": state, **({"note": note} if note else {})})


def robots_answered(host, snapshot):
    """robots.txt answered, also with "not found". Without an answer, or with a refusal, every page looks open."""
    status = snapshot["facts"]["robots"].get(host, {}).get("status")
    return isinstance(status, int) and 0 < status < 500 and status not in (401, 403, 429)


FIELDS = ("check", "priority", "scope", "what", "count", "checked", "kinds", "route", "examples", "rank", "search_28d", "urls", "seen_on")


def pages_of(issue, urls):
    """The part of an issue that is about these pages."""
    shown = [example for example in issue["examples"] if example["url"] in urls][:8]
    seen_on = {url: pages for url, pages in issue.get("seen_on", {}).items() if url in urls}
    if not shown:
        shown = [{"url": url, **({"linked_from" if issue["check"] in LINKS else "pages": seen_on[url]} if url in seen_on else {})} for url in urls[:5]]
    return {"urls": list(urls), "count": len(urls), "kinds": dict(Counter(map(template, urls))), "examples": shown, **({"seen_on": seen_on} if seen_on else {})}


def merge(snapshot, issues):
    """New, back, gone and still open. An issue is gone when the crawl tested it again (`settled`) and did not find it.
    A page without an answer (`unproven`) stays on its issue until a crawl has an answer about it."""
    no_proof = snapshot.get("unproven") or {}
    known = {issue["id"]: issue for issue in issues["issues"]}
    out = {"new": [], "back": [], "gone": [], "open": 0}
    for item in snapshot["findings"]:
        fields = {key: item[key] for key in FIELDS if key in item}
        issue = known.get(item["id"])
        if issue is None:
            issue = {"id": item["id"], **fields, "first_seen": snapshot["at"], "times_back": 0, "history": []}
            step(issue, "accepted" if item.get("accepted") else "found")
            issues["issues"].append(issue)
            if issue["state"] == "found":
                out["new"].append(item["id"])
        else:
            # the pages without an answer stay. A crawl that did not get the issue list tested none of them again
            left = [] if issue["state"] not in OPEN else recorded(issue) if snapshot.get("settled") is None else no_proof.get(item["id"], [])
            left = [url for url in left if url not in item["urls"]]
            smaller = snapshot["mode"] != "full" and item["count"] < issue.get("count", 0)
            if left:
                old = pages_of(issue, left)
                fields |= {"urls": [*item["urls"], *left], "count": item["count"] + len(left), "examples": [*item["examples"], *old["examples"]],
                           "kinds": dict(Counter(item.get("kinds", {})) + Counter(old["kinds"])), "seen_on": {**item.get("seen_on", {}), **old.get("seen_on", {})}}
                fields["checked"] = item.get("checked") and max(item["checked"], fields["count"])
            if smaller:  # a watch reads a sample, so its rank and priority say less than those of the full crawl
                fields = {key: fields[key] for key in ("count", "kinds", "examples", "urls", "seen_on") if key in fields}
            issue.pop("seen_on", None)
            issue.update(fields)
            if issue["state"] in ("live", "confirmed"):
                issue["times_back"] += 1
                step(issue, "found", "It came back")
                out["back"].append(item["id"])
            elif issue["state"] == "accepted" and issue["history"][-1].get("note") == PAGES_ACCEPTED:
                step(issue, "found", "Pages that are not accepted show it now")
                out["back"].append(item["id"])
        issue["last_seen"] = snapshot["at"]
    seen = {item["id"] for item in snapshot["findings"]}
    for issue in issues["issues"]:
        if issue["id"] in seen or issue["state"] not in OPEN:
            continue
        if issue["id"] not in (snapshot.get("settled") or []):
            left = no_proof.get(issue["id"], [])
            if left and issue["check"] not in GOOGLE and len(left) < len(recorded(issue)):  # the other pages are fixed
                issue.update(pages_of(issue, left))
            continue
        if issue["id"] in snapshot.get("set_aside", []):
            step(issue, "accepted", PAGES_ACCEPTED)
        elif issue["check"] not in GOOGLE:
            step(issue, "live", "The live site no longer shows it")
            out["gone"].append(issue["id"])
    out["open"] = sum(issue["state"] in OPEN for issue in issues["issues"])
    issues["updated_at"] = snapshot["at"]
    issues.setdefault("runs", []).append({"at": snapshot["at"], "mode": snapshot["mode"], "pages": snapshot["pages_read"],
                                          "requests": snapshot["requests"], "open": out["open"],
                                          **{key: len(out[key]) for key in ("new", "back", "gone")}})
    issues["runs"] = issues["runs"][-200:]
    return out


def counts(issues):
    states = Counter(issue["state"] for issue in issues["issues"] if issue["priority"] != "digest")
    reached = {state: sum(any(entry["state"] == state for entry in issue["history"]) for issue in issues["issues"] if issue["priority"] != "digest")
               for state in ("found", "proposed", "applied", "live", "confirmed")}
    return {"now": dict(states), "ever": reached,
            "p0_open": sum(issue["priority"] == "P0" and issue["state"] in OPEN for issue in issues["issues"])}


# The play's own numbers for the campaign dashboard, in this order. Low-priority ("digest") issues do not count.
NUMBERS = ("p0_open", "issues_open", "issues_live", "issues_confirmed")


def numbers(issues, account, day):
    """The issue list's counts on one day, as dashboard rows: one row for each number, for the whole day."""
    counted = [issue for issue in issues["issues"] if issue["priority"] != "digest"]
    values = {"p0_open": counts(issues)["p0_open"],
              "issues_open": sum(issue["state"] in OPEN for issue in counted),
              "issues_live": sum(issue["state"] in ("live", "confirmed") for issue in counted),
              "issues_confirmed": sum(issue["state"] == "confirmed" for issue in counted)}
    end = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
    return [{"source": "oma-play", "account": account, "metric": metric, "period_start": day, "period_end": end,
             "dimensions": {}, "value": values[metric], "unit": "count"} for metric in NUMBERS]


def check_one(site, web, issue, inspect=None):
    """The issue's pass test: read the issue's own pages again. It passes when none shows the issue and the site answered.
    `inspect`: new URL Inspection rows, for the issues that only Google's own answer shows."""
    kind, targets, search = issue["check"], set(), None
    urls = recorded(issue)
    if kind == "open-copy":
        site = {**site, "hosts": [item for item in site.get("hosts", []) if item["host"] == issue["scope"] or item.get("role") != "copy"]}
        urls = []
    elif AGAIN.get(kind) in ("set", "linking"):
        targets = set(recorded(issue)) if AGAIN[kind] == "linking" else set()
        urls = list(dict.fromkeys(page for url in urls for page in needed(issue, url)))
    elif kind in ROBOTS:
        urls = urls[:25]  # the crawl tests the rules against every recorded page, and reads only these
    elif kind in FULL_ONLY and kind not in AGAIN:
        raise SystemExit("This issue needs a full crawl: run crawl --mode full, then merge.")
    elif kind in VISITED:
        clicks = {example["url"]: example.get("clicks") for example in issue["examples"]}
        search = [{"page": url, "clicks": clicks.get(url) or 1} for url in urls]
    elif kind in GOOGLE:
        # the new rows must cover the pages that the issue shows
        inspect = [row for row in inspect or [] if normal(row["url"]) in issue["urls"]]
        asked = {normal(example["url"]) for example in issue["examples"]}
        if asked - {normal(row["url"]) for row in inspect}:
            return {"id": issue["id"], "pass": False, "at": now(), "pages": 0, "left": issue.get("count", len(asked)), "examples": issue["examples"][:3],
                    "note": "Only Google shows this issue, so reading the pages proves nothing. Inspect the pages in `examples` in Search Console again and pass the rows: check ... --inspect ROWS.json."}
    again = crawl(site, web, "check", search, inspect if kind in GOOGLE else None, only=urls or [f"https://{site['main']}/"], deep=(kind,) if kind in AGAIN else (), issues={"issues": [{**issue, "state": "found"}]})
    left = [item for item in again["findings"] if item["check"] == kind and (item["scope"] == issue["scope"] or kind.startswith(("canonical", "sitemap")))
            and (not targets or targets & set(item["urls"]))]
    silent = again["unanswered"] * 2 > again["asked"]
    no_robots = kind in ROBOTS and not all(robots_answered(host, again) for host in {host_of(url) for url in urls})
    proven = kind in GOOGLE or issue["id"] in again["settled"]
    result = {"id": issue["id"], "pass": not left and not silent and not no_robots and proven, "at": again["at"], "pages": len(urls), "left": sum(item["count"] for item in left),
              "examples": [example for item in left for example in item["examples"]][:3]}
    if silent:
        result["note"] = f"{again['unanswered']} of {again['asked']} pages did not answer, so this check proves nothing. Run it again later."
    elif no_robots:
        result["note"] = "robots.txt did not answer, so this check proves nothing. Run it again later."
    elif not left and not proven:
        result["note"] = "A page, a link, a sitemap or a bot's request of this issue got no answer, so this check proves nothing. Run it again later."
    return result


# ---- command line ----------------------------------------------------------------------------------------------

def site_record(path):
    site = load(path)
    if not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", str(site.get("main", ""))):
        raise SystemExit("SITE.json needs `main`: the host of the site, for example www.example.com.")
    for item in site.get("hosts", []):
        if item.get("role") not in ("main", "docs", "app", "blog", "redirect", "copy", "closed", "other"):
            raise SystemExit(f"Unknown role for {item.get('host')}: use main, docs, app, blog, redirect, copy, closed or other.")
    return site


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    one = sub.add_parser("discover"); one.add_argument("site"); one.add_argument("--out", required=True)
    one = sub.add_parser("crawl"); one.add_argument("site"); one.add_argument("--out", required=True)
    one.add_argument("--mode", choices=("watch", "full"), required=True); one.add_argument("--search"); one.add_argument("--inspect"); one.add_argument("--issues")
    one = sub.add_parser("inspect-list"); one.add_argument("site"); one.add_argument("--issues")
    one = sub.add_parser("merge"); one.add_argument("snapshot"); one.add_argument("issues")
    one = sub.add_parser("check"); one.add_argument("site"); one.add_argument("issues"); one.add_argument("id"); one.add_argument("--inspect")
    one = sub.add_parser("mark"); one.add_argument("issues"); one.add_argument("id")
    one.add_argument("state", choices=("proposed", "applied", "accepted", "confirmed")); one.add_argument("--note", required=True)
    one = sub.add_parser("report"); one.add_argument("issues"); one.add_argument("--json", action="store_true")
    one = sub.add_parser("numbers"); one.add_argument("issues"); one.add_argument("--account", required=True); one.add_argument("--day")
    one = sub.add_parser("show"); one.add_argument("file"); one.add_argument("id", nargs="?")
    args = parser.parse_args(argv)

    if args.command == "discover":
        result = discover(site_record(args.site), Fetcher())
        save(args.out, result)
        for item in result["hosting"]:
            print(f"{item['hosting']} serves {', '.join(item['serves'][:4])}: find this site's {item['temporary_address']} address and add it to hosts")
        for item in result["hosts"]:
            print(f"{item['host']}: {item['role']}" + (" (open to search engines)" if item["open"] else "") + f" · {item['how']} · same page {item['same_pages']}/{item['tried']}")
    elif args.command == "crawl":
        result = crawl(site_record(args.site), Fetcher(), args.mode, load(args.search) if args.search else None, load(args.inspect) if args.inspect else None,
                       issues=load(args.issues, {"issues": []}) if args.issues else None)
        save(args.out, result)
        print(f"{result['pages_read']} pages read, {result['requests']} requests, {len(result['findings'])} findings")
        for item in result["findings"]:
            print(f"  {item['priority']:6} {item['id']} · {item['count']} page(s)" + (" · accepted" if item.get("accepted") else ""))
    elif args.command == "inspect-list":
        print("\n".join(inspect_list(site_record(args.site), Fetcher(), load(args.issues, {"issues": []}) if args.issues else {})))
    elif args.command == "merge":
        issues = load(args.issues, {"issues": []})
        out = merge(load(args.snapshot), issues)
        save(args.issues, issues)
        by_id = {issue["id"]: issue for issue in issues["issues"]}
        if out["open"] and load(args.snapshot).get("settled") is None:
            out["note"] = "The crawl did not get --issues, so it closed no issue."
        out["alert"] = [name for name in (*out["new"], *out["back"]) if by_id[name]["priority"] == "P0"]
        print(json.dumps(out, ensure_ascii=False, indent=1))
    elif args.command == "check":
        issue = next((item for item in load(args.issues)["issues"] if item["id"] == args.id), None)
        if issue is None:
            raise SystemExit(f"No issue {args.id}")
        result = check_one(site_record(args.site), Fetcher(), issue, load(args.inspect) if args.inspect else None)
        if result["pass"] and issue["state"] == "applied":
            issues = load(args.issues)  # read again: a merge may have saved the list while the check ran
            issue = next(item for item in issues["issues"] if item["id"] == args.id)
            if issue["state"] == "applied":
                step(issue, "live", f"check read {result['pages']} of its pages again and none shows it")
                save(args.issues, issues)
                result["state"] = "live"
        print(json.dumps(result, ensure_ascii=False, indent=1))
        return 0 if result["pass"] else 1
    elif args.command == "show":
        data = load(args.file)
        items = data.get("issues", data.get("findings", []))
        if args.id:
            item = next((item for item in items if item["id"] == args.id), None)
            if item is None:
                raise SystemExit(f"No issue {args.id}. Here: " + ", ".join(item["id"] for item in items))
            item = {key: value for key, value in item.items() if key != "seen_on"}
            print(json.dumps({**item, "urls": item["urls"][:10], "more_urls": max(0, len(item["urls"]) - 10)}, ensure_ascii=False, indent=1))
        else:
            facts = data.get("facts", {})
            print(json.dumps({key: data[key] for key in ("main", "mode", "at", "pages_read", "requests", "search_rows", "updated_at") if key in data}))
            for host, item in facts.get("robots", {}).items():
                print(f"robots.txt {host}: {item['status']}")
            for item in facts.get("copies", []):
                print(f"copy {item['host']}: {item['open']} of {item['tried']} tried pages open to search engines; robots.txt blocks {', '.join(item['robots_blocks']) or 'nobody'}")
            for item in sorted(items, key=lambda item: -item.get("rank", 0)):
                visits = f" · {item['search_28d']['clicks']} visits in 28 days" if "search_28d" in item else ""
                print(f"{item['rank']:7} {item['priority']:6} {item.get('state', ''):9} {item['id']} · {item['count']} page(s){visits}")
    elif args.command == "numbers":
        print(json.dumps(numbers(load(args.issues), args.account, args.day or datetime.now(UTC).date().isoformat())))
    elif args.command == "mark":
        issues = load(args.issues)
        issue = next((item for item in issues["issues"] if item["id"] == args.id), None)
        if issue is None:
            raise SystemExit(f"No issue {args.id}")
        if args.state == "confirmed" and issue["state"] != "live":
            raise SystemExit("Only an issue that is live can be confirmed.")
        step(issue, args.state, args.note)
        save(args.issues, issues)
        print(f"{args.id}: {args.state}")
    else:
        issues = load(args.issues)
        ranked = sorted((item for item in issues["issues"] if item["state"] in OPEN), key=lambda item: (-item.get("rank", 0), item["id"]))
        if args.json:
            ranked = [{**{key: value for key, value in item.items() if key != "seen_on"}, "urls": item["urls"][:200]} for item in ranked]
            print(json.dumps({"counts": counts(issues), "open": ranked}, ensure_ascii=False, indent=1))
        else:
            print(json.dumps(counts(issues)))
            for item in ranked:
                print(f"{item['rank']:7} {item['priority']:6} {item['state']:9} {item['id']} · {item['count']} page(s) · {item['what']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

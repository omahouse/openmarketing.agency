"""site_health on a made-up site: the fetcher answers from a dictionary, so no request leaves the machine."""
import contextlib
import copy
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("site_health", Path(__file__).parents[2] / "oma-bundle/skills/functions/site-health/scripts/site_health.py")
sh = importlib.util.module_from_spec(spec)
sys.modules["site_health"] = sh
spec.loader.exec_module(sh)

MAIN, COPY = "www.rotafox.test", "rotafox-old.vercel.app"


def html(title, canonical=None, h1=None, extra="", links=()):
    tag = f'<link rel="canonical" href="{canonical}">' if canonical else ""
    return (f"<html><head><title>{title}</title>{tag}{extra}</head><body><h1>{h1 or title}</h1>"
            + "".join(f'<a href="{link}">x</a>' for link in links) + "</body></html>")


class Web(sh.Fetcher):
    def __init__(self, pages):
        super().__init__(workers=2, delay=0)
        self.pages = pages

    def get(self, url, agent=sh.PLAIN):
        self.count += 1
        value = self.pages.get((url, agent), self.pages.get(url, (404, {}, "")))
        status, headers, body = value if isinstance(value, tuple) else (200, {"content-type": "text/html"}, value)
        return sh.Response(url, status, headers, body.encode())


def healthy():
    base = f"https://{MAIN}"
    pages = {f"{base}/": html("Rotafox", f"{base}/", links=[f"{base}/pricing"]), f"{base}/pricing": html("Rotafox pricing", f"{base}/pricing")}
    for number in range(8):
        pages[f"{base}/blog/post-{number}"] = html(f"A long enough post title {number}", f"{base}/blog/post-{number}")
    maps = "".join(f"<url><loc>{url}</loc></url>" for url in pages)
    pages[f"{base}/robots.txt"] = (200, {}, f"User-agent: *\nDisallow: /app\nSitemap: {base}/sitemap.xml\n")
    pages[f"{base}/sitemap.xml"] = (200, {}, f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{maps}</urlset>')
    return pages


SITE = {"main": MAIN, "key_pages": [{"url": f"https://{MAIN}/"}, {"url": f"https://{MAIN}/pricing"}]}


def ids(pages, site=SITE, mode="full", **more):
    return {item["id"]: item for item in sh.crawl(site, Web(pages), mode, **more)["findings"]}


class Checks(unittest.TestCase):
    def test_a_healthy_site_has_no_findings(self):
        self.assertEqual(ids(healthy()), {})
        self.assertEqual(ids(healthy(), mode="watch"), {})

    def test_noindex_on_a_key_page_by_tag_by_header_and_for_one_bot(self):
        url = f"https://{MAIN}/pricing"
        pages = healthy() | {url: html("Rotafox pricing", url, extra='<meta name="robots" content="noindex, follow">')}
        self.assertEqual(ids(pages, mode="watch")[f"key-page-noindex:{url}"]["priority"], "P0")
        pages = healthy() | {url: (200, {"x-robots-tag": "noindex", "content-type": "text/html"}, html("Rotafox pricing", url))}
        self.assertIn(f"key-page-noindex:{url}", ids(pages))
        pages = healthy() | {url: (200, {"x-robots-tag": "bingbot: noindex", "content-type": "text/html"}, html("Rotafox pricing", url))}
        self.assertEqual([item["bot"] for item in ids(pages)[f"key-page-noindex:{url}"]["examples"]], ["Bingbot"])

    def test_slash_canonicals_that_redirect_are_one_issue_for_the_host(self):
        pages, base = healthy(), f"https://{MAIN}/blog/post-"
        for number in range(8):
            pages[f"{base}{number}"] = html(f"A long enough post title {number}", f"{base}{number}/")
            pages[f"{base}{number}/"] = (308, {"location": f"/blog/post-{number}"}, "")
        found = ids(pages)
        self.assertEqual(set(found), {f"canonical-redirects:{MAIN}"})
        self.assertEqual((found[f"canonical-redirects:{MAIN}"]["count"], found[f"canonical-redirects:{MAIN}"]["checked"]), (8, 10))

    def test_canonicals_to_another_host_or_all_to_the_home_page_are_urgent(self):
        pages = healthy()
        for number in range(8):
            pages[f"https://{MAIN}/blog/post-{number}"] = html(f"A long enough post title {number}", f"https://{MAIN}/")
        self.assertEqual(ids(pages)[f"canonical-all-home:{MAIN}"]["priority"], "P0")
        pages = healthy() | {f"https://{MAIN}/pricing": html("Rotafox pricing", f"https://{COPY}/pricing")}
        self.assertEqual(ids(pages)[f"canonical-other-host:{MAIN}"]["priority"], "P0")

    def test_an_open_copy_is_urgent_until_it_redirects_asks_for_a_password_or_says_noindex(self):
        site = SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        page, title = f"https://{COPY}/pricing", "Rotafox pricing"
        robots = {f"https://{COPY}/robots.txt": (200, {}, "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\n")}
        found = ids(healthy() | robots | {page: html(title, page)}, site)
        self.assertEqual(found[f"open-copy:{COPY}"]["examples"][0]["blocked_by_robots_for"], ["Googlebot"])
        self.assertEqual(found[f"open-copy:{COPY}"]["priority"], "P0")
        names_the_site = ids(healthy() | robots | {page: html(title, f"https://{MAIN}/pricing")}, site)
        self.assertEqual(names_the_site[f"open-copy:{COPY}"]["priority"], "P1")
        for closed in ((301, {"location": f"https://{MAIN}/pricing"}, ""), (401, {}, ""),
                       (200, {"x-robots-tag": "noindex", "content-type": "text/html"}, html(title, page))):
            self.assertEqual(ids(healthy() | robots | {page: closed}, site), {})

    def test_a_bot_that_gets_no_canonical_in_the_head_is_found(self):
        url = f"https://{MAIN}/pricing"
        late = f'<html><head></head><body><title>Rotafox pricing</title><link rel="canonical" href="{url}"></body></html>'
        found = ids(healthy() | {(url, sh.BOTS["PerplexityBot"]): late})
        self.assertEqual(found[f"metadata-not-in-head:{MAIN}/pricing PerplexityBot"]["examples"][0]["missing"], ["title", "canonical"])

    def test_pages_that_compete_go_to_content_and_an_accepted_choice_stays_accepted(self):
        a, b = f"https://{MAIN}/blog/rota-for-cafes", f"https://{MAIN}/blog/rota-for-cafes-2"
        pages = healthy() | {a: html("A", a, "How to plan a café rota"), b: html("B", b, "How to plan a café rota")}
        pages[f"https://{MAIN}/sitemap.xml"] = (200, {}, pages[f"https://{MAIN}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{a}</loc></url><url><loc>{b}</loc></url></urlset>"))
        found = ids(pages)
        self.assertEqual(found[f"pages-compete:{MAIN}/blog/*"]["route"], "content")
        found = ids(pages, SITE | {"accepted": [{"check": "pages-compete", "scope": f"{MAIN}/blog/*", "reason": "two audiences"}]})
        self.assertTrue(found[f"pages-compete:{MAIN}/blog/*"]["accepted"])

    def test_the_same_page_in_other_languages_does_not_compete(self):
        a, b = f"https://{MAIN}/plan", f"https://{MAIN}/pt/plan"
        other = f'<link rel="alternate" hreflang="en" href="{a}"><link rel="alternate" hreflang="pt" href="{b}">'
        pages = healthy() | {a: html("How to plan a café rota", a, extra=other), b: html("How to plan a café rota", b, extra=other)}
        pages[f"https://{MAIN}/sitemap.xml"] = (200, {}, pages[f"https://{MAIN}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{a}</loc></url><url><loc>{b}</loc></url></urlset>"))
        self.assertEqual(ids(pages), {})

    def test_a_hidden_old_version_may_stay_in_the_sitemap_and_a_hidden_normal_page_may_not(self):
        hidden, home = '<meta name="robots" content="noindex">', f"https://{MAIN}"
        def found(path, extra):
            url, pages = home + path, healthy()
            pages[url] = html("An older page about exports", url, extra=extra)
            pages[f"{home}/sitemap.xml"] = (200, {}, pages[f"{home}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{url}</loc></url></urlset>"))
            return [name.split(":")[0] for name in ids(pages)]
        self.assertEqual(found("/archive/v1.2/exports", ""), ["old-version-indexable"])
        self.assertEqual(found("/archive/v1.2/exports", hidden), [])
        self.assertEqual(found("/guides/exports", hidden), ["sitemap-noindex"])

    def test_search_rows_show_visited_pages_that_are_gone_or_in_no_sitemap(self):
        base, pages = f"https://{MAIN}", healthy()
        pages[f"{base}/guides/rota-ideas"] = html("Ideas for a fair rota", f"{base}/guides/rota-ideas")
        pages[f"{base}/guides/rota-ideas/"] = (308, {"location": "/guides/rota-ideas"}, "")
        rows = [{"page": f"{base}/guides/rota-ideas", "clicks": 290}, {"page": f"{base}/guides/rota-ideas/", "clicks": 10}, {"page": f"{base}/old-offer", "clicks": 40}, {"page": f"{base}/pricing", "clicks": 10}]
        found = {item["id"]: item for item in sh.crawl(SITE, Web(pages), "full", rows)["findings"]}
        self.assertEqual({name: item["search_28d"]["clicks"] for name, item in found.items()}, {f"visited-page-down:{base}/old-offer": 40, f"sitemap-missing:{MAIN}": 300})
        self.assertEqual([(item["url"], item["clicks"]) for item in found[f"sitemap-missing:{MAIN}"]["examples"]], [(f"{base}/guides/rota-ideas", 300)])

    def test_a_large_set_of_pages_carries_the_visits_of_the_whole_set(self):
        base, pages = f"https://{MAIN}", healthy()
        cards = [f"{base}/gallery/{number}" for number in range(220)]
        pages |= {url: html(f"Rota {url.rsplit('/', 1)[1]} | Gallery | Rotafox", url, h1=f"Shared rota number {url.rsplit('/', 1)[1]}") for url in cards}
        pages[f"{base}/sitemap.xml"] = (200, {}, "<urlset>" + "".join(f"<url><loc>{url}</loc></url>" for url in cards) + "</urlset>")
        rows = [{"page": url, "clicks": 4, "impressions": 90} for url in cards[:50]]
        found = {item["id"]: item for item in sh.crawl(SITE, Web(pages), "full", rows)["findings"]}[f"templated-set:{MAIN}/gallery/*"]
        self.assertEqual((found["route"], found["search_28d"]["clicks"], found["examples"][0]["pages_with_visits"]), ("decision", 200, 50))

    def test_a_large_set_needs_titles_from_a_pattern_and_the_brand_alone_is_none(self):
        base = f"https://{MAIN}"
        words = [f"{a}{b}" for a in "abcdefghijklmnopqrst" for b in ("alpha", "bravo", "cargo", "delta", "eager", "forge", "grape", "hotel", "index", "jolly", "karma")]
        def site(title):
            pages = healthy() | {f"{base}/": html("Plan shifts | Rotafox", f"{base}/")}
            pages |= {f"{base}/docs/{word}": html(title(word), f"{base}/docs/{word}") for word in words}
            pages[f"{base}/sitemap.xml"] = (200, {}, "<urlset>" + "".join(f"<url><loc>{base}/docs/{word}</loc></url>" for word in words) + "</urlset>")
            return pages
        self.assertEqual(ids(site(lambda word: f"{word} settings explained | Rotafox")), {})
        for title in (lambda word: f"Rota planner in {word} | Rotafox", lambda word: f"{word} rota | Free template | Rotafox"):
            self.assertEqual(set(ids(site(title))), {f"templated-set:{MAIN}/docs/*"})

    def test_the_issue_that_costs_the_most_visits_is_first_also_when_it_is_on_one_page(self):
        pages = robots(healthy() | {f"{BLOG}1": html("A long enough post title 1", f"{BLOG}1", extra=HIDDEN)}, "User-agent: *\nDisallow: /blog/post-7")
        for number in range(70, 79):
            pages[f"{BLOG}{number}"] = html(f"A long enough post title about {number}", f"{BLOG}{number}")
        rows = [{"page": f"https://{MAIN}/", "clicks": 700}, {"page": f"{BLOG}1", "clicks": 220}] + [{"page": f"{BLOG}{number}", "clicks": 8} for number in range(70, 79)]
        found = sh.crawl(SITE, Web(pages), "full", rows)["findings"]
        self.assertEqual([item["check"] for item in found][:2], ["visited-page-noindex", "robots-blocks-pages"])

    def test_search_rows_raise_the_issue_that_costs_the_most(self):
        pages, base = healthy(), f"https://{MAIN}"
        pages[f"{base}/robots.txt"] = (200, {}, f"User-agent: PerplexityBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n")
        pages[f"{base}/blog/post-1"] = html("A long enough post title 1", f"{base}/gone")
        rows = [{"page": f"{base}/blog/post-1", "clicks": 900, "impressions": 9000}, {"page": f"{base}/", "clicks": 100, "impressions": 900}]
        order = [item["check"] for item in sh.crawl(SITE, Web(pages), "full", rows)["findings"]]
        self.assertEqual(order, ["canonical-broken", "sitemap-not-canonical", "ai-search-blocked"])


BLOG, HIDDEN = f"https://{MAIN}/blog/post-", '<meta name="robots" content="noindex">'
ROWS = [{"page": f"{BLOG}1", "clicks": 60, "impressions": 900}, {"page": f"https://{MAIN}/", "clicks": 940, "impressions": 9000}]


def robots(pages, text):
    return pages | {f"https://{MAIN}/robots.txt": (200, {}, f"{text}\nSitemap: https://{MAIN}/sitemap.xml\n")}


def out_of_sitemap(pages, *urls):
    address = f"https://{MAIN}/sitemap.xml"
    text = pages[address][2]
    for url in urls:
        text = text.replace(f"<url><loc>{url}</loc></url>", "")
    return pages | {address: (200, {}, text)}


def shell(url, body='<nav><a href="/">Rotafox</a> Product Pricing Customers Docs</nav><div id="root"></div><noscript>Turn on JavaScript.</noscript><script src="/static/main.js"></script>'):
    return f'<html><head><title>Rotafox</title><link rel="canonical" href="{url}"></head><body>{body}</body></html>'


def listed(pages, mode="full", rows=None, inspect=None):
    issues = {"issues": []}
    sh.merge(sh.crawl(SITE, Web(pages), mode, rows, inspect), issues)
    return issues


class HiddenPages(unittest.TestCase):
    def test_a_visited_page_with_noindex_is_found_when_the_plugin_took_it_out_of_the_sitemap(self):
        url = f"{BLOG}1"
        pages = out_of_sitemap(healthy(), url) | {url: html("A long enough post title 1", url, extra=HIDDEN)}
        for mode in ("watch", "full"):
            found = ids(pages, mode=mode, search=ROWS)
            self.assertEqual({name: item["priority"] for name, item in found.items()}, {f"visited-page-noindex:{MAIN}/blog/*": "P0"})
        few = [ROWS[0] | {"clicks": 3}, ROWS[1]]
        self.assertEqual(ids(pages, search=few)[f"visited-page-noindex:{MAIN}/blog/*"]["priority"], "P1")

    def test_pages_that_sites_hide_on_purpose_are_no_issue(self):
        urls = [f"https://{MAIN}{path}" for path in ("/login", "/archive/v1.2/exports", "/elementor-hf/footer", "/blog/post-1?sort=new")]
        pages = healthy() | {url: html("A page nobody should find", url, extra=HIDDEN) for url in urls}
        self.assertEqual(ids(pages, search=[{"page": url, "clicks": 50} for url in urls]), {})

    def test_a_watch_does_not_close_an_issue_on_a_visited_page_that_it_did_not_read(self):
        busy = {f"https://{MAIN}/guides/{number}": html(f"Guide number {number}", f"https://{MAIN}/guides/{number}") for number in range(30)}
        gone, hidden = f"https://{MAIN}/old-offer", f"https://{MAIN}/tips/rota"
        pages = healthy() | busy | {hidden: html("Tips for a fair rota", hidden, extra=HIDDEN)}
        rows = [{"page": url, "clicks": 100} for url in busy] + [{"page": gone, "clicks": 2}, {"page": hidden, "clicks": 1}]
        issues = listed(pages, rows=rows)
        names = {f"visited-page-down:{gone}", f"visited-page-noindex:{MAIN}/tips/*"}
        self.assertLessEqual(names, {issue["id"] for issue in issues["issues"]})
        self.assertFalse(names & set(sh.merge(sh.crawl(SITE, Web(pages), "watch", rows), issues)["gone"]))
        fixed = pages | {gone: (301, {"location": "/pricing"}, ""), hidden: html("Tips for a fair rota", hidden)}
        self.assertLessEqual(names, set(sh.merge(sh.crawl(SITE, Web(fixed), "full", rows), issues)["gone"]))


class BlockedPages(unittest.TestCase):
    def test_a_robots_rule_on_a_section_is_one_issue_that_names_the_line(self):
        found = ids(robots(healthy(), "User-agent: *\nDisallow: /blog"), mode="watch")
        self.assertEqual(set(found), {f"robots-blocks-pages:{MAIN}"})
        issue = found[f"robots-blocks-pages:{MAIN}"]
        self.assertEqual((issue["priority"], issue["count"], issue["examples"][0]["rule"]), ("P0", 8, "Disallow: /blog"))

    def test_a_section_closed_to_one_ai_search_bot_names_that_bot_only(self):
        found = ids(robots(healthy(), "User-agent: OAI-SearchBot\nDisallow: /blog\n\nUser-agent: *\nAllow: /"))
        self.assertEqual({name: item["priority"] for name, item in found.items()}, {f"ai-search-blocked:{MAIN} OAI-SearchBot": "P1"})

    def test_a_blocked_section_is_fixed_only_when_robots_answers_and_every_page_is_open(self):
        issues = listed(robots(healthy(), "User-agent: *\nDisallow: /blog"))
        issue = issues["issues"][0]
        down = healthy() | {f"https://{MAIN}/robots.txt": (503, {}, "")}
        half = robots(healthy(), "User-agent: *\nDisallow: /blog/post-7")
        no_map = robots(healthy(), "User-agent: *") | {f"https://{MAIN}/sitemap.xml": (503, {}, "")}
        for broken in (down, half, no_map):
            self.assertEqual(sh.merge(sh.crawl(SITE, Web(broken), "watch"), copy.deepcopy(issues))["gone"], [])
        for broken in (down, half):
            self.assertFalse(sh.check_one(SITE, Web(broken), issue)["pass"])
        self.assertIn("robots.txt did not answer", sh.check_one(SITE, Web(down), issue)["note"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issue)["pass"])
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "watch"), issues)["gone"], [issue["id"]])


class TextForReadersWithoutScripts(unittest.TestCase):
    def test_a_key_page_that_only_a_script_fills_is_found(self):
        url = f"https://{MAIN}/pricing"
        found = ids(healthy() | {url: shell(url)}, mode="watch")
        self.assertEqual(set(found), {f"text-not-in-html:{MAIN}"})
        self.assertEqual(found[f"text-not-in-html:{MAIN}"]["examples"], [{"url": url, "characters": 0}])

    def test_pages_with_their_text_a_form_or_pictures_are_not_empty(self):
        url, script = f"https://{MAIN}/pricing", '<script src="/app.js"></script>'
        for body in (f"<p>{'Every plan has the same rota tools. ' * 10}</p>{script}", f"<form><input name=email></form>{script}",
                     f"<img src=a.png><img src=b.png><img src=c.png>{script}", "<p>Short, and it runs no script.</p>",
                     f"<nav>A menu that nobody closed<main><p>{'Every plan has the same rota tools. ' * 10}</p></main>{script}",
                     f"<div hidden>{'Text that the server sent late. ' * 10}</div>{script}"):
            self.assertEqual(ids(healthy() | {url: shell(url, body)}), {}, body[:60])

    def test_a_script_that_google_may_not_load_makes_an_empty_key_page_urgent(self):
        url = f"https://{MAIN}/pricing"
        page = healthy() | {url: shell(url).replace("/static/main.js", "/app.js")}  # robots.txt closes /app for the web app
        found = ids(page)[f"text-not-in-html:{MAIN}"]
        self.assertEqual((found["priority"], found["examples"]), ("P0", [{"url": url, "characters": 0, "google_cannot_load": f"https://{MAIN}/app.js", "rule": "Disallow: /app"}]))
        self.assertEqual(ids(healthy() | {url: shell(url)})[f"text-not-in-html:{MAIN}"]["priority"], "P1")

    def test_one_page_without_even_a_heading_is_an_issue_when_the_sitemap_lists_it(self):
        url = f"https://{MAIN}/features"
        pages = healthy() | {url: shell(url).replace("Rotafox</title>", "Features</title>")}
        self.assertEqual(ids(pages), {})  # in no sitemap and with no visits, so nobody reads it
        pages[f"https://{MAIN}/sitemap.xml"] = (200, {}, pages[f"https://{MAIN}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{url}</loc></url></urlset>"))
        self.assertEqual(ids(pages)[f"text-not-in-html:{MAIN}"]["urls"], [url])
        pages[url] = shell(url, "<main><h1>Status of the service</h1><p>All works.</p></main><script src=/static/main.js></script>").replace("Rotafox</title>", "Status</title>")
        self.assertEqual(ids(pages), {})

    def test_one_short_page_is_no_issue_and_most_pages_of_a_kind_are(self):
        self.assertEqual(ids(healthy() | {f"{BLOG}1": shell(f"{BLOG}1", "<h1>A short note</h1><script src=/static/main.js></script>")}), {})
        found = ids(healthy() | {f"{BLOG}{number}": shell(f"{BLOG}{number}").replace("Rotafox</title>", f"Post {number}</title>") for number in range(5)})
        self.assertEqual({name: item["count"] for name, item in found.items()}, {f"text-not-in-html:{MAIN}": 5})

    def test_short_finished_pages_are_not_empty_and_a_cookie_notice_is_no_text(self):
        def stories(body):
            return healthy() | {f"{BLOG}{number}": shell(f"{BLOG}{number}", f"<main><h1>Story {number}</h1>{body}</main><script src=/app.js></script>").replace("Rotafox</title>", f"Story {number}</title>") for number in range(8)}
        self.assertEqual(ids(stories("<p>Café Lind plans the shifts of nine people with Rotafox and closes the month in one hour instead of six.</p>")), {})
        for body in ("<p>Loading…</p>", "<div>We use cookies and similar tools to make this site better and to count the visits. Accept all or choose.</div>"):
            self.assertEqual(set(ids(stories(body))), {f"text-not-in-html:{MAIN}"}, body)

    def test_a_site_that_sends_crawlers_the_finished_page_is_fine(self):
        url = f"https://{MAIN}/pricing"
        ready = {(url, agent): html("Rotafox pricing", url, extra="") + "Every plan has the same rota tools. " * 10 for agent in sh.BOTS.values()}
        self.assertEqual(ids(healthy() | {url: shell(url)} | ready), {})

    def test_a_check_passes_when_the_text_is_in_the_html_and_a_watch_does_not_close_it(self):
        url = f"https://{MAIN}/pricing"
        issues = listed(healthy() | {url: shell(url)})
        self.assertFalse(sh.check_one(SITE, Web(healthy() | {url: shell(url)}), issues["issues"][0])["pass"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issues["issues"][0])["pass"])
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "watch"), issues)["gone"], [])
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "full"), issues)["gone"], [f"text-not-in-html:{MAIN}"])


class AcceptedPages(unittest.TestCase):
    def test_one_accepted_page_does_not_hide_the_same_fault_on_another_page(self):
        short, other = f"https://{MAIN}/pricing", f"https://{MAIN}/"
        site = SITE | {"accepted": [{"check": "text-not-in-html", "page": short, "reason": "Short in the browser too"}]}
        name, one = f"text-not-in-html:{MAIN}", healthy() | {short: shell(short)}
        issues = listed(one)
        out = sh.merge(sh.crawl(site, Web(one), "full"), issues)
        self.assertEqual((issues["issues"][0]["state"], out["gone"], out["open"]), ("accepted", [], 0))
        both = one | {other: shell(other)}
        out = sh.merge(sh.crawl(site, Web(both), "watch"), issues)
        self.assertEqual((issues["issues"][0]["state"], out["back"]), ("found", [name]))
        self.assertEqual([example["url"] for example in ids(both, site)[name]["examples"]], [other])


class AddressesThatDoNotExist(unittest.TestCase):
    ROOT, POST = f"https://{MAIN}/{sh.NO_SUCH_PAGE}", f"{BLOG.removesuffix('post-')}{sh.NO_SUCH_PAGE}"

    def test_a_page_or_the_home_page_for_a_made_up_address_is_found(self):
        for answer in (html("Rotafox"), (302, {"location": "/"}, "")):
            found = ids(healthy() | {self.POST: answer})
            self.assertEqual(set(found), {f"soft-404:{MAIN}"})
            self.assertEqual((found[f"soft-404:{MAIN}"]["count"], found[f"soft-404:{MAIN}"]["checked"]), (1, 2))

    def test_not_found_the_login_a_noindex_and_a_blocked_address_are_fine(self):
        for answer in ((404, {}, ""), (410, {}, ""), (302, {"location": "/login"}, ""), html("Not found", extra=HIDDEN)):
            self.assertEqual(ids(healthy() | {f"https://{MAIN}/login": html("Log in"), self.ROOT: answer}), {})
        self.assertEqual(ids(robots(healthy(), f"User-agent: *\nDisallow: /{sh.NO_SUCH_PAGE}") | {self.ROOT: html("Rotafox")}), {})

    def test_the_made_up_address_has_the_shape_of_the_real_ones(self):
        home, folder = f"https://{MAIN}", f"https://{MAIN}/gallery/decks"
        pages = healthy() | {f"{folder}/{number}": html(f"Deck number {number} of the gallery", f"{folder}/{number}") for number in range(1, 5)}
        pages[f"{home}/sitemap.xml"] = (200, {}, "<urlset>" + "".join(f"<url><loc>{folder}/{number}</loc></url>" for number in range(1, 5)) + "</urlset>")
        self.assertEqual(ids(pages), {})
        found = ids(pages | {f"{folder}/987654321": html("Gallery")})  # any number opens a page, a word does not
        self.assertEqual(found[f"soft-404:{MAIN}"]["urls"], [f"{folder}/987654321"])

    def test_it_is_fixed_when_the_address_says_not_found_and_not_when_the_server_is_down(self):
        issues = listed(healthy() | {self.ROOT: html("Rotafox")})
        down = healthy() | {self.ROOT: (503, {}, "")}
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(down), "full"), issues)["gone"], [])
        self.assertFalse(sh.check_one(SITE, Web(down), issues["issues"][0])["pass"])
        self.assertFalse(sh.check_one(SITE, Web(healthy() | {self.ROOT: html("Rotafox")}), issues["issues"][0])["pass"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issues["issues"][0])["pass"])


class PagesGoogleLeavesOut(unittest.TestCase):
    def rows(self, *left_out, state="Crawled - currently not indexed"):
        return [{"url": f"{BLOG}{number}", "verdict": "NEUTRAL" if number in left_out else "PASS",
                 "coverageState": state if number in left_out else "Submitted and indexed", "lastCrawlTime": "2026-12-20T08:00:00Z"} for number in range(5)]

    def test_most_pages_of_a_kind_are_an_issue_and_single_pages_are_not(self):
        found = ids(healthy(), inspect=self.rows(0, 1, 2))
        self.assertEqual({name: (item["count"], item["checked"]) for name, item in found.items()}, {f"pages-not-indexed:{MAIN}/blog/*": (3, 5)})
        self.assertEqual(ids(healthy(), inspect=self.rows(0, 1)), {})
        self.assertEqual(ids(healthy(), inspect=self.rows(0, 1, 2, state="Excluded by 'noindex' tag")), {})  # another check's issue

    def test_only_new_answers_from_google_close_it(self):
        issues = listed(healthy(), inspect=self.rows(0, 1, 2, 3))
        issue = issues["issues"][0]
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "full"), issues)["gone"], [])
        self.assertFalse(sh.check_one(SITE, Web(healthy()), issue)["pass"])
        self.assertFalse(sh.check_one(SITE, Web(healthy()), issue, self.rows(0, 1))["pass"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issue, self.rows(0))["pass"])

    def test_the_inspect_list_has_key_pages_waiting_pages_and_a_sample_of_each_kind(self):
        waiting = {"id": "x", "check": "canonical-redirects", "state": "live", "examples": [{"url": f"https://{MAIN}/guides/one"}]}
        done = {**waiting, "state": "confirmed", "examples": [{"url": f"https://{MAIN}/guides/two"}]}
        urls = sh.inspect_list(SITE, Web(healthy()), {"issues": [waiting, done]})
        self.assertEqual(urls[:3], [f"https://{MAIN}/", f"https://{MAIN}/pricing", f"https://{MAIN}/guides/one"])
        self.assertEqual((len(urls), len({url for url in urls if url.startswith(BLOG)})), (8, 5))
        small = SITE | {"limits": {"inspect_sample": 2}}
        self.assertEqual(len(sh.inspect_list(small, Web(healthy()), {})), 4)

    def test_the_inspect_list_gives_each_section_a_share_and_the_address_that_opens(self):
        home, pages = f"https://{MAIN}", healthy()
        sections = {"gallery": 400, "compare": 6, "guides": 12}
        urls = [f"{home}/{name}/{number}/" for name, size in sections.items() for number in range(size)]
        for url in urls:
            pages |= {url: (308, {"location": url[:-1]}, ""), url[:-1]: html(f"Page {url}", url[:-1])}
        pages[f"{home}/sitemap.xml"] = (200, {}, "<urlset>" + "".join(f"<url><loc>{url}</loc></url>" for url in urls) + "</urlset>")
        asked = sh.inspect_list(SITE, Web(pages), {})[2:]
        self.assertEqual({name: sum(f"/{name}/" in url for url in asked) for name in sections}, {"gallery": 5, "compare": 5, "guides": 5})
        self.assertFalse([url for url in asked if url.endswith("/")])

    def test_googles_choice_is_no_second_issue_when_the_canonical_only_redirects_to_it(self):
        url = f"{BLOG}1"
        pages = healthy() | {url: html("A long enough post title 1", f"{url}/"), f"{url}/": (308, {"location": url}, "")}
        row = {"url": url, "verdict": "PASS", "coverageState": "Submitted and indexed", "userCanonical": f"{url}/", "googleCanonical": url}
        self.assertEqual(set(ids(pages, inspect=[row])), {f"canonical-redirects:{MAIN}"})
        self.assertIn(f"google-other-canonical:{MAIN}/blog/*", ids(pages, inspect=[{**row, "googleCanonical": f"{BLOG}2"}]))


class Discover(unittest.TestCase):
    def test_copies_of_the_site_and_of_the_docs_are_found_and_hosting_is_named(self):
        docs, docs_copy = "docs.rotafox.test", "rotafox.mintlify.site"
        pages = healthy()
        pages[f"https://{MAIN}/"] = html("Rotafox", f"https://{MAIN}/")
        pages[f"https://{MAIN}/blog/post-1"] = (200, {"content-type": "text/html", "platform": "hostinger", "link": f'<https://{MAIN}/wp-json/>; rel="https://api.w.org/"'},
                                                html("A long enough post title 1", f"https://{MAIN}/blog/post-1"))
        pages[f"https://{MAIN}/wp-json/wp/v2/posts?per_page=50&order=asc&_fields=guid"] = (200, {}, json.dumps([{"guid": {"rendered": f"https://{COPY}/?p=7"}}]))
        pages[f"https://{COPY}/pricing"] = html("Rotafox pricing", f"https://{COPY}/pricing")
        pages[f"https://{docs}/"] = pages[f"https://{docs_copy}/"] = html("Rotafox docs start", f"https://{docs}/", links=[f"https://{docs_copy}/"])
        pages["https://www.google.test/"] = html("Elsewhere")
        was, sh.public = sh.public, lambda host: host in (MAIN, COPY, docs, docs_copy)
        try:
            found = sh.discover(SITE | {"hosts": [{"host": docs, "role": "docs"}]}, Web(pages))
        finally:
            sh.public = was
        hosts = {item["host"]: item for item in found["hosts"]}
        self.assertEqual({host: (item["role"], item["open"]) for host, item in hosts.items()},
                         {COPY: ("copy", True), docs: ("docs", False), docs_copy: ("copy", True)})
        self.assertEqual([(item["hosting"], item["serves"]) for item in found["hosting"]], [("Hostinger", [f"{MAIN}/blog/*"])])


class Rules(unittest.TestCase):
    def test_robots_uses_the_named_group_the_longest_rule_and_allow_on_a_tie(self):
        robots = sh.Robots("User-agent: a\nUser-agent: b\nDisallow: /x\nAllow: /x/open\n\nUser-agent: *\nDisallow: /*.pdf$\nDisallow: /same\nAllow: /same\n")
        site = f"https://{MAIN}"
        self.assertEqual([robots.allows("a", site + path) for path in ("/x", "/x/open/1", "/file.pdf")], [False, True, True])
        self.assertEqual([robots.allows("c", site + path) for path in ("/x", "/file.pdf", "/file.pdf?1", "/same")], [True, False, True, True])


class NothingLooksFixedThatIsNot(unittest.TestCase):
    """A crawl reads a sample. What it did not read stays open."""
    base = f"https://{MAIN}"

    def merged(self, before, after, mode="full", site=SITE, know=True):
        issues = {"issues": []}
        sh.merge(sh.crawl(site, Web(before), "full"), issues)
        opened = {issue["id"] for issue in issues["issues"]}
        out = sh.merge(sh.crawl(site, Web(after), mode, issues=issues if know else None), issues)
        return opened, out

    def refused(self, *urls):
        return {(url, sh.BOTS[bot]): (403, {}, "") for url in urls for bot in ("Googlebot", "Bingbot")}

    def test_a_bot_that_may_read_the_pages_but_not_the_sitemap_is_refused(self):
        sitemap = f"{self.base}/sitemap.xml"
        pages = healthy() | self.refused(sitemap)
        for mode in ("full", "watch"):
            found = ids(pages, mode=mode)
            self.assertEqual({key: item["priority"] for key, item in found.items()}, {f"bot-refused:{MAIN} Googlebot": "P0", f"bot-refused:{MAIN} Bingbot": "P0"})
            self.assertEqual(found[f"bot-refused:{MAIN} Googlebot"]["urls"], [sitemap])
        issue = {**found[f"bot-refused:{MAIN} Googlebot"], "state": "applied"}
        self.assertFalse(sh.check_one(SITE, Web(pages), issue)["pass"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issue)["pass"])
        self.assertEqual(ids(pages, SITE | {"bot_test": False}), {})

    def test_a_refused_bot_is_fixed_only_when_the_same_address_was_asked_again(self):
        sitemap = f"{self.base}/sitemap.xml"
        pages = healthy() | self.refused(sitemap)
        opened, out = self.merged(pages, healthy(), "watch")
        self.assertEqual(set(out["gone"]), opened)
        self.assertEqual(self.merged(pages, healthy() | {sitemap: (503, {}, "")}, "watch")[1]["gone"], [])
        self.assertEqual(self.merged(pages, healthy(), "watch", SITE | {"bot_test": False})[0], set())

    def linked(self, size=40, broken=True):
        pages = healthy()
        pages[f"{self.base}/blog/post-3"] = html("A long enough post title 3", f"{self.base}/blog/post-3", links=[f"{self.base}/old/{number}" for number in range(size)])
        pages |= {f"{self.base}/old/{number}": html(f"Old page {number}") for number in range(size)}
        return pages | ({f"{self.base}/old/7": (404, {}, "")} if broken else {})

    def test_a_known_broken_link_is_tested_first_when_the_crawl_has_no_room_for_all_links(self):
        small = SITE | {"limits": {"max_links": 5}}
        issues = {"issues": []}
        sh.merge(sh.crawl(SITE, Web(self.linked()), "full"), issues)
        self.assertEqual([issue["id"] for issue in issues["issues"]], [f"broken-link:{MAIN}"])
        self.assertEqual(ids(self.linked(), small), {})  # it is not among the five
        out = sh.merge(sh.crawl(small, Web(self.linked()), "full", issues=issues), issues)
        self.assertEqual((out["gone"], out["open"]), ([], 1))
        out = sh.merge(sh.crawl(small, Web(self.linked(broken=False)), "full", issues=issues), issues)
        self.assertEqual(out["gone"], [f"broken-link:{MAIN}"])

    def test_one_address_with_many_queries_does_not_fill_the_link_test(self):
        pages = healthy()
        pages[f"{self.base}/"] = html("Rotafox", f"{self.base}/", links=[*(f"{self.base}/make?design={number}" for number in range(90)), f"{self.base}/zebra"])
        pages |= {f"{self.base}/make?design={number}": html("Make") for number in range(90)}
        snapshot = sh.crawl(SITE | {"limits": {"max_links": 10}}, Web(pages), "full")
        self.assertEqual([item["id"] for item in snapshot["findings"]], [f"broken-link:{MAIN}"])
        self.assertEqual(snapshot["facts"]["links"], {"found": 91, "to_test": 6, "tested": 6})

    def test_an_issue_on_a_page_outside_the_sample_stays_open_until_the_page_is_read_again(self):
        def site(second):
            pages = healthy()
            urls = [f"{self.base}/gallery/{number}" for number in range(300)]
            pages |= {url: html(f"Gallery picture {number}", url) for number, url in enumerate(urls)}
            pages[urls[7]] = html(second, urls[7])
            pages[f"{self.base}/sitemap.xml"] = (200, {}, "<urlset>" + "".join(f"<url><loc>{url}</loc></url>" for url in urls) + "</urlset>")
            return pages
        issues, small = {"issues": []}, SITE | {"limits": {"max_urls": 20}}
        sh.merge(sh.crawl(SITE, Web(site("Gallery picture 9")), "full"), issues)
        compete = f"pages-compete:{MAIN}/gallery/*"
        self.assertIn(compete, [issue["id"] for issue in issues["issues"]])
        self.assertNotIn(compete, sh.merge(sh.crawl(small, Web(site("Gallery picture 9")), "full"), copy.deepcopy(issues))["gone"])
        self.assertNotIn(compete, sh.merge(sh.crawl(small, Web(site("Gallery picture 9")), "full", issues=issues), copy.deepcopy(issues))["gone"])
        self.assertIn(compete, sh.merge(sh.crawl(small, Web(site("Gallery picture 7")), "full", issues=issues), copy.deepcopy(issues))["gone"])

    def test_sitemap_issues_are_not_fixed_while_a_sitemap_does_not_open(self):
        old = f"{self.base}/blog/post-1"
        broken = healthy() | {old: (404, {}, "")}
        self.assertEqual(self.merged(broken, healthy() | {f"{self.base}/sitemap.xml": (500, {}, "")})[1]["gone"], [])
        self.assertEqual(self.merged(broken, healthy())[1]["gone"], [f"sitemap-broken:{MAIN}"])

    def test_the_crawl_reads_a_few_pages_of_every_open_issue(self):
        issue = lambda name, state, size: {"id": name, "check": "canonical-redirects", "state": state, "rank": size, "examples": [{"url": f"{self.base}/{name}/{number}"} for number in range(size)]}
        issues = {"issues": [issue("long", "found", 8), issue("short", "proposed", 1), issue("done", "confirmed", 3), issue("kept", "accepted", 3)]}
        self.assertEqual(sh.again(issues)[:3], [f"{self.base}/long/0", f"{self.base}/short/0", f"{self.base}/long/1"])
        self.assertEqual(len(sh.again(issues)), 9)


class IssueList(unittest.TestCase):
    def snapshot(self, pages, mode="full", site=SITE, issues=None):
        return sh.crawl(site, Web(pages), mode, issues=issues)

    def test_found_proposed_live_confirmed_and_back(self):
        url, issues = f"https://{MAIN}/pricing", {"issues": []}
        broken = healthy() | {url: html("Rotafox pricing", url, extra='<meta name="robots" content="noindex">')}
        name = f"key-page-noindex:{url}"
        self.assertIn(name, sh.merge(self.snapshot(broken, "watch"), issues)["new"])
        issue = next(item for item in issues["issues"] if item["id"] == name)
        sh.step(issue, "proposed", "pull request")
        self.assertFalse(sh.check_one(SITE, Web(broken), issue)["pass"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issue)["pass"])
        self.assertIn(name, sh.merge(self.snapshot(healthy(), "watch"), issues)["gone"])
        self.assertEqual(issue["state"], "live")
        sh.step(issue, "confirmed", "Google read it")
        self.assertIn(name, sh.merge(self.snapshot(broken, "watch"), issues)["back"])
        self.assertEqual((issue["state"], issue["times_back"]), ("found", 1))
        self.assertEqual(sh.counts(issues)["p0_open"], 1)

    def test_a_watch_does_not_close_what_only_a_full_crawl_reads(self):
        a, b, issues = f"https://{MAIN}/blog/rota-for-cafes", f"https://{MAIN}/blog/rota-for-cafes-2", {"issues": []}
        pages = healthy() | {a: html("A", a, "How to plan a café rota"), b: html("B", b, "How to plan a café rota")}
        pages[f"https://{MAIN}/sitemap.xml"] = (200, {}, pages[f"https://{MAIN}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{a}</loc></url><url><loc>{b}</loc></url></urlset>"))
        sh.merge(self.snapshot(pages), issues)
        self.assertEqual(sh.merge(self.snapshot(healthy(), "watch", issues=issues), issues)["gone"], [])
        self.assertEqual(len(sh.merge(self.snapshot(healthy(), issues=issues), issues)["gone"]), 1)

    def add_to_sitemap(self, pages, *urls):
        home = f"https://{MAIN}"
        pages[f"{home}/sitemap.xml"] = (200, {}, pages[f"{home}/sitemap.xml"][2].replace("</urlset>", "".join(f"<url><loc>{url}</loc></url>" for url in urls) + "</urlset>"))
        return pages

    def test_a_check_after_a_fix_reads_the_old_version_pages_again(self):
        old = [f"https://{MAIN}/archive/v1.2/exports", f"https://{MAIN}/archive/v1.2/imports"]
        broken = self.add_to_sitemap(healthy() | {url: html(f"An older page {url[-7:]}", url) for url in old}, *old)
        fixed = broken | {url: html(f"An older page {url[-7:]}", url, extra='<meta name="robots" content="noindex">') for url in old}
        issues = {"issues": []}
        sh.merge(self.snapshot(broken), issues)
        issue = next(item for item in issues["issues"] if item["check"] == "old-version-indexable")
        self.assertFalse(sh.check_one(SITE, Web(broken), issue)["pass"])
        result = sh.check_one(SITE, Web(fixed), issue)
        self.assertEqual((result["pass"], result["pages"]), (True, 2))

    def test_a_check_on_a_broken_link_reads_the_pages_that_link_and_only_that_link(self):
        home, gone, other = f"https://{MAIN}/", f"https://{MAIN}/old-pricing", f"https://{MAIN}/old-faq"
        broken = healthy() | {home: html("Rotafox", home, links=[f"https://{MAIN}/pricing", gone])}
        issues = {"issues": []}
        sh.merge(self.snapshot(broken), issues)
        issue = next(item for item in issues["issues"] if item["check"] == "broken-link")
        self.assertFalse(sh.check_one(SITE, Web(broken), issue)["pass"])
        fixed = healthy() | {home: html("Rotafox", home, links=[f"https://{MAIN}/pricing", other])}
        self.assertTrue(sh.check_one(SITE, Web(fixed), issue)["pass"])  # a new broken link is the next crawl's issue

    def test_a_check_on_pages_that_compete_reads_both_pages(self):
        a, b = f"https://{MAIN}/blog/rota-for-cafes", f"https://{MAIN}/blog/rota-for-cafes-2"
        pages = self.add_to_sitemap(healthy() | {a: html("A", a, "How to plan a café rota"), b: html("B", b, "How to plan a café rota")}, a, b)
        issues = {"issues": []}
        sh.merge(self.snapshot(pages), issues)
        issue = next(item for item in issues["issues"] if item["check"] == "pages-compete")
        self.assertFalse(sh.check_one(SITE, Web(pages), issue)["pass"])
        self.assertTrue(sh.check_one(SITE, Web(pages | {b: (301, {"location": a}, "")}), issue)["pass"])

    def test_a_check_on_a_page_people_visit_fails_while_it_is_down_or_in_no_sitemap(self):
        base, pages = f"https://{MAIN}", healthy()
        pages[f"{base}/guides/rota-ideas"] = html("Ideas for a fair rota", f"{base}/guides/rota-ideas")
        rows = [{"page": f"{base}/guides/rota-ideas", "clicks": 290}, {"page": f"{base}/old-offer", "clicks": 40}]
        found = {item["check"]: item for item in sh.crawl(SITE, Web(pages), "full", rows)["findings"]}
        fixed = pages | {f"{base}/old-offer": (301, {"location": f"{base}/pricing"}, "")}
        for kind, broken_page in (("visited-page-down", f"{base}/old-offer"), ("sitemap-missing", f"{base}/guides/rota-ideas")):
            result = sh.check_one(SITE, Web(pages), found[kind])
            self.assertEqual((result["pass"], result["left"], result["examples"][0]["url"]), (False, 1, broken_page))
        self.assertTrue(sh.check_one(SITE, Web(fixed), found["visited-page-down"])["pass"])
        listed = pages[f"{base}/sitemap.xml"][2].replace("</urlset>", f"<url><loc>{base}/guides/rota-ideas</loc></url></urlset>")
        self.assertTrue(sh.check_one(SITE, Web(pages | {f"{base}/sitemap.xml": (200, {}, listed)}), found["sitemap-missing"])["pass"])

    def test_a_check_on_googles_own_answer_needs_new_rows_from_google(self):
        base, pages = f"https://{MAIN}", healthy()
        old = [{"url": f"{base}/pricing", "verdict": "NEUTRAL", "coverageState": "Crawled - currently not indexed",
                "userCanonical": f"{base}/pricing", "googleCanonical": f"{base}/"}]
        new = [{"url": f"{base}/pricing", "verdict": "PASS", "userCanonical": f"{base}/pricing", "googleCanonical": f"{base}/pricing"}]
        other = [{**new[0], "url": f"{base}/"}]
        found = {item["check"]: item for item in sh.crawl(SITE, Web(pages), "full", None, old)["findings"]}
        for kind in ("google-other-canonical", "key-page-not-indexed"):
            for rows in (None, [], other):
                result = sh.check_one(SITE, Web(pages), found[kind], rows)
                self.assertFalse(result["pass"])
                self.assertIn("--inspect", result["note"])
            self.assertEqual(sh.check_one(SITE, Web(pages), found[kind], old)["left"], 1)
            self.assertTrue(sh.check_one(SITE, Web(pages), found[kind], new)["pass"])

    def test_a_check_proves_nothing_when_the_pages_do_not_answer(self):
        url = f"https://{MAIN}/pricing"
        issue = {"id": f"key-page-noindex:{url}", "check": "key-page-noindex", "scope": url, "urls": [url], "examples": [{"url": url}]}
        down = {key: (503, {}, "") for key in healthy()}
        result = sh.check_one(SITE, Web(down), issue)
        self.assertFalse(result["pass"])
        self.assertIn("proves nothing", result["note"])

    def test_check_makes_an_applied_issue_live_and_leaves_other_states(self):
        old = f"https://{MAIN}/archive/v1.2/exports"
        broken = self.add_to_sitemap(healthy() | {old: html("An older page", old)}, old)
        fixed = broken | {old: html("An older page", old, extra='<meta name="robots" content="noindex">')}
        issues = {"issues": []}
        sh.merge(self.snapshot(broken), issues)
        name = next(item["id"] for item in issues["issues"] if item["check"] == "old-version-indexable")
        real = sh.Fetcher
        sh.Fetcher = lambda: Web(fixed)
        try:
            with tempfile.TemporaryDirectory() as folder:
                site, path = f"{folder}/SITE.json", f"{folder}/ISSUES.json"
                sh.save(site, SITE)
                for state, expected in (("proposed", "proposed"), ("applied", "live")):
                    issue = next(item for item in issues["issues"] if item["id"] == name)
                    sh.step(issue, state, "test")
                    sh.save(path, issues)
                    with contextlib.redirect_stdout(io.StringIO()):
                        self.assertEqual(sh.main(["check", site, path, name]), 0)
                    self.assertEqual(next(item for item in sh.load(path)["issues"] if item["id"] == name)["state"], expected)
        finally:
            sh.Fetcher = real

    def test_what_only_a_full_crawl_can_read_still_waits_for_it(self):
        issue = {"id": f"templated-set:{MAIN}/gallery/*", "check": "templated-set", "scope": f"{MAIN}/gallery/*", "urls": [], "examples": []}
        with self.assertRaises(SystemExit):
            sh.check_one(SITE, Web(healthy()), issue)

    def test_a_watch_never_makes_an_issue_smaller_and_a_full_crawl_does(self):
        issues, name = {"issues": []}, f"canonical-redirects:{MAIN}"
        wide = {"id": name, "check": "canonical-redirects", "priority": "P1", "scope": MAIN, "what": "x", "count": 86, "checked": 700,
                "urls": [f"https://{MAIN}/p{n}" for n in range(86)], "examples": [], "rank": 0.9}
        narrow = {**wide, "count": 7, "checked": 37, "urls": wide["urls"][:7], "rank": 0.6}
        snapshot = lambda mode, item: {"mode": mode, "at": "2026-12-18T13:21:00+00:00", "pages_read": 1, "requests": 1, "findings": [item],
                                       "scopes": [], "hosts_read": [], "facts": {"copies": [], "robots": {}}, "search_rows": 0}
        sh.merge(snapshot("full", wide), issues)
        sh.merge(snapshot("watch", narrow), issues)
        issue = issues["issues"][0]
        self.assertEqual((issue["count"], issue["checked"], len(issue["urls"]), issue["rank"]), (86, 700, 86, 0.9))
        self.assertEqual(issue["last_seen"], "2026-12-18T13:21:00+00:00")
        sh.merge(snapshot("watch", {**wide, "count": 90, "urls": wide["urls"] + ["a", "b", "c", "d"]}), issues)
        self.assertEqual(issue["count"], 90, "a watch that sees more pages adds them")
        sh.merge(snapshot("full", narrow), issues)
        self.assertEqual((issue["count"], len(issue["urls"])), (7, 7), "a full crawl sets the real size")

    def test_merging_the_same_snapshot_twice_changes_nothing(self):
        url = f"https://{MAIN}/pricing"
        snapshot, issues = self.snapshot(healthy() | {url: (500, {}, "")}), {"issues": []}
        sh.merge(snapshot, issues)
        before = copy.deepcopy(issues["issues"])
        self.assertEqual(sh.merge(snapshot, issues)["new"], [])
        self.assertEqual(json.dumps(before), json.dumps(issues["issues"]))


class Show(unittest.TestCase):
    def test_show_gives_one_issue_or_the_crawl_in_short(self):
        url, site = f"https://{MAIN}/pricing", SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        pages = healthy() | {url: (500, {}, ""), f"https://{COPY}/blog/post-0": html("A long enough post title 0")}
        with tempfile.TemporaryDirectory() as folder:
            path = f"{folder}/snapshot.json"
            sh.save(path, sh.crawl(site, Web(pages), "full"))
            for arguments, expected in ((["show", path], f"copy {COPY}: 1 of 1"), (["show", path, f"key-page-down:{url}"], '"status": 500')):
                with contextlib.redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(sh.main(arguments), 0)
                self.assertIn(expected, out.getvalue())


class Numbers(unittest.TestCase):
    def issues(self):
        states = (("P0", "found"), ("P1", "proposed"), ("P1", "applied"), ("P2", "live"), ("P1", "confirmed"), ("P1", "accepted"), ("digest", "found"))
        return {"issues": [{"id": f"issue-{index}", "priority": priority, "state": state, "history": [{"state": state}]}
                           for index, (priority, state) in enumerate(states)]}

    def test_numbers_count_the_list_for_one_day_and_skip_low_priority_issues(self):
        rows = sh.numbers(self.issues(), "technical-seo", "2026-12-19")
        self.assertEqual([row["metric"] for row in rows], list(sh.NUMBERS))
        self.assertEqual({row["metric"]: row["value"] for row in rows},
                         {"p0_open": 1, "issues_open": 3, "issues_live": 2, "issues_confirmed": 1})
        self.assertEqual({(row["source"], row["account"], row["period_start"], row["period_end"], row["unit"], json.dumps(row["dimensions"])) for row in rows},
                         {("oma-play", "technical-seo", "2026-12-19", "2026-12-20", "count", "{}")})

    def test_the_numbers_command_prints_rows_for_the_save_command(self):
        with tempfile.TemporaryDirectory() as folder:
            path = f"{folder}/ISSUES.json"
            sh.save(path, self.issues())
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(sh.main(["numbers", path, "--account", "technical-seo", "--day", "2026-12-31"]), 0)
        rows = json.loads(out.getvalue())
        self.assertEqual({row["period_end"] for row in rows}, {"2027-01-01"})
        self.assertEqual(len(rows), 4)


if __name__ == "__main__":
    unittest.main()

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
        self.assertFalse(names & set(sh.merge(sh.crawl(SITE, Web(pages), "watch", rows, issues=issues), issues)["gone"]))
        fixed = pages | {gone: (301, {"location": "/pricing"}, ""), hidden: html("Tips for a fair rota", hidden)}
        self.assertLessEqual(names, set(sh.merge(sh.crawl(SITE, Web(fixed), "full", rows, issues=issues), issues)["gone"]))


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
        for broken in (down, half):
            self.assertEqual(sh.merge(sh.crawl(SITE, Web(broken), "watch", issues=issues), copy.deepcopy(issues))["gone"], [])
            self.assertFalse(sh.check_one(SITE, Web(broken), issue)["pass"])
        # the issue names its pages, so the rules alone show that they are open; a longer list than it can hold needs the sitemaps
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(no_map), "watch", issues=issues), copy.deepcopy(issues))["gone"], [issue["id"]])
        long = {"issues": [issue | {"count": 300}]}
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(no_map), "watch", issues=long), copy.deepcopy(long))["gone"], [])
        self.assertIn("robots.txt did not answer", sh.check_one(SITE, Web(down), issue)["note"])
        self.assertTrue(sh.check_one(SITE, Web(healthy()), issue)["pass"])
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "watch", issues=issues), issues)["gone"], [issue["id"]])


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
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "watch", issues=issues), issues)["gone"], [])
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "full", issues=issues), issues)["gone"], [f"text-not-in-html:{MAIN}"])


class AcceptedPages(unittest.TestCase):
    def test_one_accepted_page_does_not_hide_the_same_fault_on_another_page(self):
        short, other = f"https://{MAIN}/pricing", f"https://{MAIN}/"
        site = SITE | {"accepted": [{"check": "text-not-in-html", "page": short, "reason": "Short in the browser too"}]}
        name, one = f"text-not-in-html:{MAIN}", healthy() | {short: shell(short)}
        issues = listed(one)
        out = sh.merge(sh.crawl(site, Web(one), "full", issues=issues), issues)
        self.assertEqual((issues["issues"][0]["state"], out["gone"], out["open"]), ("accepted", [], 0))
        both = one | {other: shell(other)}
        out = sh.merge(sh.crawl(site, Web(both), "watch", issues=issues), issues)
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
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(down), "full", issues=issues), issues)["gone"], [])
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
        self.assertEqual(sh.merge(sh.crawl(SITE, Web(healthy()), "full", issues=issues), issues)["gone"], [])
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
        sh.merge(sh.crawl(site, Web(before), "full", issues=issues), issues)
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
        issue = lambda name, state, size: {"id": name, "check": "canonical-redirects", "scope": MAIN, "state": state, "rank": size, "urls": [f"{self.base}/{name}/{number}" for number in range(size)],
                                           "examples": [{"url": f"{self.base}/{name}/{number}"} for number in range(size)]}
        issues = [issue("long", "found", 8), issue("short", "proposed", 1), issue("done", "confirmed", 3), issue("kept", "accepted", 3)]
        self.assertEqual(sh.again(issues[:2])[:3], [f"{self.base}/long/0", f"{self.base}/short/0", f"{self.base}/long/1"])
        web = Web(healthy())
        asked, get = set(), web.get
        web.get = lambda url, agent=sh.PLAIN: (asked.add(url), get(url, agent))[1]
        sh.crawl(SITE, web, "watch", issues={"issues": issues})
        self.assertEqual({name: sum(f"/{name}/" in url for url in asked) for name in ("long", "short", "done", "kept")}, {"long": 8, "short": 1, "done": 0, "kept": 0})


def sitemap(*urls):
    return 200, {}, "<urlset>" + "".join(f"<url><loc>{url}</loc></url>" for url in urls) + "</urlset>"


def two_sitemaps(pages, first, second):
    home = f"https://{MAIN}"
    index = "".join(f"<sitemap><loc>{home}/{name}.xml</loc></sitemap>" for name in ("first", "second"))
    return pages | {f"{home}/sitemap.xml": (200, {}, f"<sitemapindex>{index}</sitemapindex>"), f"{home}/first.xml": sitemap(*first), f"{home}/second.xml": sitemap(*second)}


class AnOpenIssueNeedsProof(unittest.TestCase):
    """An issue closes only when the crawl tested it again and got an answer."""
    base = f"https://{MAIN}"

    def start(self, pages, rows=None, site=SITE):
        issues = {"issues": []}
        sh.merge(sh.crawl(site, Web(pages), "full", rows), issues)
        return issues

    def gone(self, pages, issues, mode="full", rows=None, site=SITE, keep=False):
        issues = issues if keep else copy.deepcopy(issues)
        return sh.merge(sh.crawl(site, Web(pages), mode, rows, issues=issues), issues)["gone"]

    def names(self, issues):
        return [issue["id"] for issue in issues["issues"]]

    def faults(self):
        """For each fault: the site with it, the site without it, the search rows and the site record."""
        home, post, price = self.base, f"{BLOG}1", f"{self.base}/pricing"
        good, title = healthy(), "A long enough post title 1"
        rows = [{"page": post, "clicks": 90}, {"page": f"{BLOG}2", "clicks": 50}]
        copies = SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        shown = {f"https://{COPY}/pricing": html("Rotafox pricing", f"https://{COPY}/pricing"), f"https://{COPY}/robots.txt": (200, {}, "")}
        slash = {f"{BLOG}{number}/": (308, {"location": f"{BLOG}{number}"}, "") for number in range(8)}
        yield "key-page-down", good | {price: (404, {}, "")}, good, None, SITE
        yield "key-page-noindex", good | {price: html("Rotafox pricing", price, extra=HIDDEN)}, good, None, SITE
        yield "key-page-blocked", robots(good, "User-agent: *\nDisallow: /pricing"), good, None, SITE
        yield "robots-blocks-pages", robots(good, "User-agent: *\nDisallow: /blog"), good, None, SITE
        yield "ai-search-blocked", robots(good, "User-agent: PerplexityBot\nDisallow: /pricing"), good, None, SITE
        yield "visited-page-noindex", good | {post: html(title, post, extra=HIDDEN)}, good, rows, SITE
        yield "visited-page-down", good | {post: (404, {}, "")}, good, rows, SITE
        yield "sitemap-missing", out_of_sitemap(good, post), good, rows, SITE
        yield "sitemap-broken", good | {post: (404, {}, "")}, good, None, SITE
        yield "sitemap-redirects", good | {post: (301, {"location": price}, "")}, good, None, SITE
        yield "sitemap-noindex", good | {post: html(title, post, extra=HIDDEN)}, good, None, SITE
        yield "canonical-redirects", good | slash | {f"{BLOG}{number}": html(f"A long enough post title {number}", f"{BLOG}{number}/") for number in range(8)}, good | slash, None, SITE
        yield "canonical-all-home", good | {f"{BLOG}{number}": html(f"A long enough post title {number}", f"{home}/") for number in range(8)}, good, None, SITE
        yield "broken-link", good | {post: html(title, post, links=[f"{home}/old"])}, good, None, SITE
        yield "soft-404", good | {f"{home}/blog/{sh.NO_SUCH_PAGE}": html("Rotafox")}, good, None, SITE
        yield "pages-compete", good | {post: html("A long enough post title 2", post)}, good, None, SITE
        yield "text-not-in-html", good | {price: shell(price)}, good, None, SITE
        yield "bot-refused", good | {(price, sh.BOTS["PerplexityBot"]): (403, {}, "")}, good, None, SITE
        yield "bot-refused", good | {(f"{home}/sitemap.xml", sh.BOTS["Googlebot"]): (403, {}, "")}, good, None, SITE
        yield "bot-gets-other-canonical", good | {(price, sh.BOTS["Bingbot"]): html("Rotafox pricing", f"{home}/")}, good, None, SITE
        yield "open-copy", good | shown, good | {f"https://{COPY}/pricing": (301, {"location": price}, "")}, None, copies
        yield "robots-unavailable", good | {f"{home}/robots.txt": (503, {}, "")}, good, None, SITE
        yield "sitemap-unreadable", good | {f"{home}/sitemap.xml": (404, {}, "")}, good, None, SITE
        yield "sitemap-other-host", good | {f"{home}/sitemap.xml": sitemap(*(url for url in good if "blog" in url), f"https://{COPY}/x")}, good, None, SITE
        yield "sitemap-not-canonical", good | {post: html(title, price)}, good, None, SITE
        yield "canonical-broken", good | {post: html(title, f"{home}/gone")}, good, None, SITE
        yield "canonical-conflict", good | {post: html(title, post, extra=f'<link rel="canonical" href="{price}">')}, good, None, SITE
        yield "canonical-other-host", good | {post: html(title, f"https://{COPY}/x")}, good, None, SITE
        yield "noindex-and-canonical", good | {post: html(title, price, extra=HIDDEN)}, good, None, SITE
        yield "metadata-not-in-head", good | {(price, sh.BOTS["Bingbot"]): "<html><head></head><body><h1>Rotafox pricing</h1></body></html>"}, good, None, SITE
        first, plain = f"{BLOG}0", html("A long enough post title 0")  # the check tests one page of each kind
        yield "two-addresses", good | {first: plain, f"{first}/": plain}, good | {f"{first}/": (308, {"location": first}, "")}, None, SITE
        yield "schema-broken", good | {post: html(title, post, extra='<script type="application/ld+json">{bad</script>')}, good, None, SITE
        for kind, part in (("old-version-indexable", f"{home}/docs/v1.2/setup"), ("theme-part-indexable", f"{home}/elementor-hf/footer")):
            listed = {f"{home}/sitemap.xml": sitemap(*(url for url in good if url.startswith((BLOG, price))), part)}
            yield kind, good | listed | {part: html("A part of the site", part)}, good | listed | {part: html("A part of the site", part, extra=HIDDEN)}, None, SITE

    def test_every_fault_stays_open_while_any_one_request_gets_no_answer_and_closes_when_it_is_fixed(self):
        for check, bad, good, rows, site in self.faults():
            issues = self.start(bad, rows, site)
            name = next((name for name in self.names(issues) if name.startswith(f"{check}:")), None)
            self.assertTrue(name, check)
            issue = next(item for item in issues["issues"] if item["id"] == name)
            changed = {key if isinstance(key, str) else key[0] for key in bad if bad[key] != good.get(key)}
            agents = [(url, agent) for url in changed for agent in sh.BOTS.values()]
            for mode in ("full", "watch"):
                for silent in [None, *(key for key in bad if isinstance(key, str)), *agents]:
                    for answer in ((0, {}, ""), (503, {}, "")) if isinstance(silent, str) else ((0, {}, ""),) if silent else (None,):
                        with self.subTest(check=check, mode=mode, silent=silent, answer=answer and answer[0]):
                            site_now = bad | {silent: answer} if silent else bad
                            self.assertNotIn(name, self.gone(site_now, issues, mode, rows, site))
                            if mode == "full":
                                self.assertFalse(sh.check_one(site, Web(site_now), issue)["pass"])
            for refused in changed:
                for wall in ({refused: (403, {}, "")} | {(refused, agent): bad.get((refused, agent), bad.get(refused, (404, {}, ""))) for agent in sh.BOTS.values()},
                             {refused: (403, {"cf-mitigated": "challenge"}, "")}, {url: (403, {}, "") for url in bad if isinstance(url, str) and sh.host_of(url) == MAIN}):
                    with self.subTest(check=check, refused=refused, answers=len(wall)):
                        self.assertNotIn(name, self.gone(bad | wall, issues, "full", rows, site))
                        self.assertFalse(sh.check_one(site, Web(bad | wall), issue)["pass"])
                        # a site that wants no requests with the names of bots: then nothing shows who else is refused
                        if check not in sh.BOT_TEST:
                            self.assertNotIn(name, self.gone(bad | wall, issues, "full", rows, site | {"bot_test": False}))
                            self.assertFalse(sh.check_one(site | {"bot_test": False}, Web(bad | wall), issue)["pass"])
            with self.subTest(check=check, fixed=True):
                self.assertIn(name, self.gone(good, issues, "full", rows, site))
                self.assertTrue(sh.check_one(site, Web(good), issue)["pass"])
                self.assertEqual(sh.merge(sh.crawl(site, Web(good), "full", rows), issues)["gone"], [])  # the crawl did not know the list

    def test_a_watch_that_sees_only_part_of_a_fix_keeps_the_issue(self):
        def site(size, wrong):
            urls = [f"{self.base}/team/{number}" for number in range(size)]
            old = {f"{url}/": (308, {"location": url}, "") for url in urls}
            return healthy() | old | {url: html(f"The page of worker {url[-7:]}", f"{url}/" if number in wrong else url) for number, url in enumerate(urls)} | {f"{self.base}/sitemap.xml": sitemap(*urls)}
        issues, name = self.start(site(30, range(30))), f"canonical-redirects:{MAIN}"
        shown = {int(example["url"].rsplit("/", 1)[1]) for example in issues["issues"][0]["examples"]}
        left = [number for number in range(30) if number not in shown][5:8]
        for mode in ("watch", "full"):
            self.assertEqual(self.gone(site(30, left), issues, mode), [])
            self.assertEqual(self.gone(site(30, []), issues, mode), [name])

    def test_a_copy_that_was_deleted_is_solved_and_a_link_list_without_its_pages_needs_a_good_address(self):
        copies = SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        shown = {f"https://{COPY}/pricing": html("Rotafox pricing", f"https://{COPY}/pricing")}
        issues = self.start(healthy() | shown, site=copies)
        web = Web(healthy())
        plain = web.get
        web.get = lambda url, agent=sh.PLAIN: sh.Response(url, 0, {}, b"", "no such host") if sh.host_of(url) == COPY else plain(url, agent)
        self.assertEqual(sh.merge(sh.crawl(copies, web, "watch", issues=issues), issues)["gone"], [f"open-copy:{COPY}"])

        post, old = f"{BLOG}3", f"{self.base}/old"
        issues = self.start(healthy() | {post: html("A long enough post title 3", post, links=[old])})
        issues["issues"][0]["examples"][0].pop("linked_from")
        issues["issues"][0].pop("seen_on")
        self.assertEqual(self.gone(healthy(), issues), [])
        self.assertEqual(self.gone(healthy() | {old: (301, {"location": post}, "")}, issues), [f"broken-link:{MAIN}"])

    def test_a_copy_whose_address_redirects_is_compared_with_the_same_page_as_before(self):
        copies = SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        price, moved = f"https://{COPY}/pricing", f"https://{COPY}/plans"
        pages = healthy() | {price: (302, {"location": moved}, ""), moved: html("Rotafox pricing", moved)}
        issues = self.start(pages, site=copies)
        self.assertEqual(issues["issues"][0]["examples"][0]["page"], f"{self.base}/pricing")
        for mode in ("watch", "full"):
            for silent in (price, moved, f"{self.base}/pricing"):
                self.assertEqual(self.gone(pages | {silent: (0, {}, "")}, issues, mode, site=copies), [])
            self.assertEqual(self.gone(healthy(), issues, mode, site=copies), [f"open-copy:{COPY}"])

    def test_a_page_that_a_bot_could_not_read_and_that_was_deleted_is_solved(self):
        page = f"{BLOG}2"
        issues = self.start(healthy() | {(page, sh.BOTS["PerplexityBot"]): (403, {}, "")} | {(f"{BLOG}{n}", sh.BOTS["PerplexityBot"]): (403, {}, "") for n in range(8)})
        name = f"bot-refused:{MAIN} PerplexityBot"
        self.assertEqual(self.names(issues), [name])
        url = issues["issues"][0]["examples"][0]["url"]
        self.assertEqual(self.gone(out_of_sitemap(healthy(), url) | {url: (404, {}, "")}, issues), [name])

    def test_a_page_without_an_answer_stays_on_the_list_while_another_page_still_shows_the_fault(self):
        a, b = f"{BLOG}1", f"{BLOG}2"
        hide = {url: html(f"A long enough post title {url[-1]}", url, extra=HIDDEN) for url in (a, b)}
        rows = [{"page": a, "clicks": 50}, {"page": b, "clicks": 40}]
        issues, name = self.start(healthy() | hide, rows), f"visited-page-noindex:{MAIN}/blog/*"
        shown_no_more = out_of_sitemap(healthy(), b)
        first = self.gone(shown_no_more | hide | {b: (0, {}, "")}, issues, rows=rows[:1], keep=True)
        self.assertEqual(first, [])
        self.assertNotIn(name, self.gone(shown_no_more | {b: hide[b]}, issues, rows=rows[:1], keep=True))  # only a is fixed
        issue = next(issue for issue in issues["issues"] if issue["id"] == name)
        self.assertEqual((issue["urls"], issue["count"]), ([b], 1))
        self.assertIn(name, self.gone(shown_no_more, issues, rows=rows[:1]))

    def test_a_copy_that_left_the_site_record_is_still_tested(self):
        copies = SITE | {"hosts": [{"host": COPY, "role": "copy"}]}
        shown = {f"https://{COPY}/pricing": html("Rotafox pricing", f"https://{COPY}/pricing")}
        issues = self.start(healthy() | shown, site=copies)
        for hosts in ([], *([{"host": COPY, "role": role}] for role in ("other", "redirect", "closed", "docs"))):
            site = SITE | {"hosts": hosts}
            with self.subTest(hosts=hosts):
                self.assertNotIn(f"open-copy:{COPY}", self.gone(healthy() | shown, issues, site=site))
                self.assertFalse(sh.check_one(site, Web(healthy() | shown), issues["issues"][0])["pass"])
                self.assertIn(f"open-copy:{COPY}", self.gone(healthy() | {f"https://{COPY}/pricing": (301, {"location": f"{self.base}/pricing"}, "")}, issues, site=site))

    def test_one_page_that_bots_can_read_says_nothing_about_the_other_empty_pages(self):
        a, b = f"{BLOG}1", f"{BLOG}2"
        empty = {url: shell(url, "<h1>Post</h1><script src=/static/main.js></script>") for url in [f"{BLOG}{number}" for number in range(8)]}
        issues, name = self.start(healthy() | empty), f"text-not-in-html:{MAIN}"
        self.assertIn(name, self.names(issues))
        issue = next(issue for issue in issues["issues"] if issue["id"] == name)
        text = "Every plan has the same rota tools. " * 10

        def ready(*urls):
            return {(url, sh.BOTS[bot]): html("Post", url) + text for url in urls for bot in sh.AI_BOTS}
        self.assertEqual(self.gone(healthy() | empty | ready(f"{BLOG}0"), issues), [])
        self.assertFalse(sh.check_one(SITE, Web(healthy() | empty | ready(f"{BLOG}0")), issue)["pass"])
        rest = [url for url in empty if url != b]
        self.assertEqual(self.gone(healthy() | empty | ready(*rest), issues), [])
        self.assertIn(name, self.gone(healthy() | empty | ready(*empty), issues))
        found = ids(healthy() | {a: empty[a], b: empty[b]} | ready(a), SITE | {"key_pages": [a, b]})[name]
        self.assertEqual([example["url"] for example in found["examples"]], [b])

    def test_a_site_with_as_many_sitemaps_as_the_limit_is_read_in_full(self):
        def site(children, wrong=()):
            index = "".join(f"<sitemap><loc>{self.base}/s{number}.xml</loc></sitemap>" for number in range(children))
            files = {f"{self.base}/s{number}.xml": sitemap(*wrong) if number == 0 else sitemap(f"{BLOG}{number % 8}") for number in range(children)}
            return healthy() | files | {f"{self.base}/sitemap.xml": (200, {}, f"<sitemapindex>{index}</sitemapindex>")}
        dead = f"{BLOG}99"
        issues = self.start(site(sh.MAX_SITEMAPS - 1, [dead]))
        self.assertEqual(self.names(issues), [f"sitemap-broken:{MAIN}"])
        self.assertEqual(self.gone(site(sh.MAX_SITEMAPS - 1), issues), [f"sitemap-broken:{MAIN}"])
        # more files than the limit: the file that named the page was read, and does not name it any more
        self.assertEqual(self.gone(site(sh.MAX_SITEMAPS + 5), self.start(site(sh.MAX_SITEMAPS + 5, [dead]))), [f"sitemap-broken:{MAIN}"])

    def test_a_dead_link_that_is_no_example_is_followed_from_the_page_that_has_it(self):
        def site(numbers):
            return healthy() | {f"{BLOG}{number % 8}": html(f"A long enough post title {number % 8}", f"{BLOG}{number % 8}", links=[f"{self.base}/dead/{item}" for item in numbers if item % 8 == number % 8]) for number in range(8)}
        issues = self.start(site(range(24)))
        shown = {int(example["url"].rsplit("/", 1)[1]) for example in issues["issues"][0]["examples"]}
        last = next(number for number in range(24) if number not in shown)
        page = f"{BLOG}{last % 8}"
        self.assertEqual(self.gone(site([]) | {page: (0, {}, "")}, issues), [])
        self.assertEqual(self.gone(site([]), issues), [f"broken-link:{MAIN}"])

    def test_long_lists_close_after_a_few_crawls(self):
        checks = ("canonical-conflict", "canonical-broken", "sitemap-broken", "schema-broken", "redirect-chain")
        urls = {check: [f"{self.base}/{check}/{number}" for number in range(200)] for check in checks}
        issues = {"issues": [{"id": f"{check}:{MAIN}", "check": check, "scope": MAIN, "priority": "P1", "state": "applied", "count": 200, "rank": 5, "times_back": 0,
                              "history": [], "examples": [{"url": url} for url in urls[check][:5]], "urls": urls[check]} for check in checks]}
        pages = healthy() | {url: html(f"The page {url[-30:]}", url) for group in urls.values() for url in group}
        for _ in range(3):
            sh.merge(sh.crawl(SITE, Web(pages), "full", issues=issues), issues)
        self.assertEqual({issue["state"] for issue in issues["issues"]}, {"live"})

    def test_a_check_reads_each_page_of_a_long_issue(self):
        urls = [f"{self.base}/p/{number:03}" for number in range(200)]

        def site(*wrong):
            two = f'<link rel="canonical" href="{self.base}/pricing">'
            return healthy() | {url: html(f"The page {url[-5:]}", url, extra=two if number in wrong else "") for number, url in enumerate(urls)} | {f"{self.base}/sitemap.xml": sitemap(*urls)}
        issue = next(issue for issue in self.start(site(*range(200)))["issues"] if issue["check"] == "canonical-conflict")
        self.assertEqual((issue["count"], len(issue["urls"])), (200, 200))
        for left in (9, 77, 198):
            self.assertFalse(sh.check_one(SITE, Web(site(left)), issue)["pass"])
        self.assertTrue(sh.check_one(SITE, Web(site()), issue)["pass"])

    def test_a_set_of_made_pages_needs_its_pages_and_its_sitemaps_to_close(self):
        urls = [f"{self.base}/gallery/{number}" for number in range(220)]
        name = f"templated-set:{MAIN}/gallery/*"

        def site(title="Night menu | Presentation #{}", extra=0, listed_urls=urls):
            children = [f"{self.base}/s{number}.xml" for number in range(extra)] + [f"{self.base}/gallery.xml"]
            index = "".join(f"<sitemap><loc>{url}</loc></sitemap>" for url in children)
            return healthy() | {url: html(title.format(number) if "{" in title else f"{url[-3:]} words {number * 7} of {number}", url) for number, url in enumerate(urls)} | {url: sitemap(f"{BLOG}1") for url in children} | {
                f"{self.base}/gallery.xml": sitemap(*listed_urls), f"{self.base}/sitemap.xml": (200, {}, f"<sitemapindex>{index}</sitemapindex>")}
        issues = self.start(site())
        self.assertIn(name, self.names(issues))
        self.assertNotIn(name, self.gone(site() | {url: (503, {}, "") for url in urls}, issues))
        self.assertNotIn(name, self.gone(site(extra=sh.MAX_SITEMAPS + 5), issues))  # its sitemap is behind the limit
        self.assertIn(name, self.gone(site(listed_urls=urls[:20]), issues))

    def test_a_long_list_forgets_no_page_that_still_fails(self):
        url = f"{self.base}/tips/{{:03}}".format
        name, recorded_pages = f"visited-page-noindex:{MAIN}/tips/*", [url(number) for number in range(200)]

        def site(hidden, silent=()):
            return healthy() | {url(number): html(f"Tip number {number}", url(number), extra=HIDDEN if number in hidden else "") for number in range(260)} | {url(number): (0, {}, "") for number in silent}
        big = SITE | {"limits": {"search_pages": 300}}
        issues = self.start(site(range(200)), [{"page": page, "clicks": 5} for page in recorded_pages], big)
        self.gone(site(range(260), range(199)), issues, rows=[{"page": url(number), "clicks": 90} for number in range(200, 260)], keep=True)
        issue = next(issue for issue in issues["issues"] if issue["id"] == name)
        self.assertLessEqual(set(recorded_pages), set(issue["urls"]))
        for _ in range(3):
            self.assertEqual(self.gone(site([199]), issues, keep=True), [])
        self.assertEqual(issue["urls"], [url(199)])
        self.assertEqual(self.gone(site([]), issues), [name])

    def test_a_watch_adds_the_new_pages_that_it_sees(self):
        def site(*hidden):
            return healthy() | {f"{BLOG}{number}": html(f"A long enough post title {number}", f"{BLOG}{number}", extra=HIDDEN) for number in hidden}
        rows = [{"page": f"{BLOG}{number}", "clicks": 9 - number} for number in range(8)]
        issues, name = self.start(site(1, 2, 3), rows), f"visited-page-noindex:{MAIN}/blog/*"
        self.gone(site(1, 6), issues, "watch", rows=[{"page": f"{BLOG}6", "clicks": 4}], keep=True)
        issue = next(issue for issue in issues["issues"] if issue["id"] == name)
        self.assertEqual((set(issue["urls"]), issue["count"]), ({f"{BLOG}1", f"{BLOG}6"}, 2))

    def test_a_bot_that_may_read_again_closes_its_issue_when_the_server_still_refuses_this_script(self):
        page, agents = f"{self.base}/pricing", sh.BOTS
        issues, name = self.start(healthy() | {(page, agents["PerplexityBot"]): (403, {}, "")}), f"bot-refused:{MAIN} PerplexityBot"
        self.assertEqual(self.names(issues), [name])
        refused = healthy() | {page: (403, {}, "")} | {(page, agent): healthy()[page] for agent in agents.values()}
        self.assertIn(name, self.gone(refused, issues))
        self.assertTrue(sh.check_one(SITE, Web(refused), issues["issues"][0])["pass"])
        self.assertNotIn(name, self.gone(refused | {(page, agents["PerplexityBot"]): (403, {}, "")}, issues))
        # the head that the bot gets is compared with what the visitor got before
        other = {(page, agents["Bingbot"]): html("Rotafox pricing", f"{self.base}/")}
        issues = self.start(healthy() | other)
        name = f"bot-gets-other-canonical:{MAIN}/pricing"
        self.assertEqual(self.names(issues), [name])
        self.assertNotIn(name, self.gone(refused | other, issues))
        self.assertIn(name, self.gone(refused, issues))

    def test_a_copy_behind_a_login_is_solved_also_without_bot_requests(self):
        site, price = SITE | {"hosts": [{"host": COPY, "role": "copy"}], "bot_test": False}, f"https://{COPY}/pricing"
        issues = self.start(healthy() | {price: html("Rotafox pricing", price)}, site=site)
        self.assertEqual(self.names(issues), [f"open-copy:{COPY}"])
        self.assertEqual(self.gone(healthy() | {price: (401, {}, "")}, issues, site=site), [f"open-copy:{COPY}"])
        self.assertEqual(self.gone(healthy() | {price: (403, {}, "")}, issues, site=site), [])

    def test_a_long_bot_issue_is_asked_about_on_each_page(self):
        urls, bot = [f"{self.base}/p{number:03}/a" for number in range(150)], sh.BOTS["Bingbot"]

        def site(*wrong):
            return healthy() | {url: html(f"The page {url[-6:]}", url) for url in urls} | {(url, bot): "<html><head></head><body></body></html>" for url in wrong}
        issue = {"id": f"metadata-not-in-head:{MAIN} Bingbot", "check": "metadata-not-in-head", "scope": f"{MAIN} Bingbot", "priority": "P1", "state": "applied", "count": 100, "rank": 5,
                 "times_back": 0, "history": [], "examples": [{"url": url, "bot": "Bingbot", "missing": ["title"]} for url in urls[:5]], "urls": urls[:100]}
        self.assertTrue(sh.check_one(SITE, Web(site()), issue)["pass"])
        self.assertIn(issue["id"], self.gone(site(), {"issues": [issue]}))
        # another long issue that is still open does not keep this one from its test
        other = issue | {"id": "another", "urls": urls[5:], "rank": 9, "examples": issue["examples"]}
        fixed = issue | {"urls": urls[90:100], "count": 10, "examples": [{"url": urls[90], "bot": "Bingbot", "missing": ["title"]}]}
        self.assertIn(fixed["id"], self.gone(site(*urls[:80]), {"issues": [other, fixed]}))

    def test_robots_txt_that_opens_for_google_is_solved_when_the_server_refuses_this_script(self):
        file, google = f"{self.base}/robots.txt", sh.BOTS["Googlebot"]
        issues, name = self.start(healthy() | {file: (503, {}, "")}), f"robots-unavailable:{MAIN}"
        issue = next(issue for issue in issues["issues"] if issue["id"] == name)
        for reply, solved in ((healthy()[file], True), ((404, {}, ""), True), ((403, {}, ""), True), ((503, {}, ""), False), ((0, {}, ""), False)):
            with self.subTest(google_gets=reply[0]):
                pages = healthy() | {file: (403, {}, ""), (file, google): reply}
                self.assertEqual(name in self.gone(pages, issues), solved)
                self.assertEqual(sh.check_one(SITE, Web(pages), issue)["pass"], solved)

    def test_pages_that_still_compete_keep_each_issue_that_names_them(self):
        def site(*same):
            return healthy() | {f"{self.base}/{path}": html("One guide for each rota" if path in same else f"The page about {path}", f"{self.base}/{path}") for path in ("guides/a", "guides/b", "tips/a", "tips/b")}
        key = SITE | {"key_pages": [f"{self.base}/{path}" for path in ("guides/a", "guides/b", "tips/a", "tips/b")]}
        issues = self.start(site("guides/a", "guides/b"), site=key)
        sh.merge(sh.crawl(key, Web(site("tips/a", "tips/b")), "full", issues={"issues": []}), other := {"issues": []})
        issues["issues"] += other["issues"]
        names = [f"pages-compete:{MAIN}/guides/*", f"pages-compete:{MAIN}/tips/*"]
        self.assertEqual(self.names(issues), names)
        self.assertEqual(self.gone(site("guides/a", "guides/b", "tips/a", "tips/b"), issues, site=key), [])
        self.assertEqual(self.gone(site(), issues, site=key), names)

    def test_a_known_broken_link_with_a_query_is_tested_before_the_limit_for_one_address(self):
        post = f"{BLOG}3"

        def site(*items):
            return healthy() | {post: html("A long enough post title 3", post, links=[f"{self.base}/item?id={item}" for item in items])} | {f"{self.base}/item?id={item}": html("Item") for item in items if item != 9}
        issues = self.start(site(9))
        self.assertEqual(self.names(issues), [f"broken-link:{MAIN}"])
        self.assertEqual(self.gone(site(0, 1, 2, 3, 4, 9), issues), [])
        self.assertFalse(sh.check_one(SITE, Web(site(0, 1, 2, 3, 4, 9)), issues["issues"][0])["pass"])

    def test_a_hidden_page_that_lost_its_visits_is_not_fixed(self):
        url, others = f"{BLOG}1", [{"page": f"{BLOG}{number}", "clicks": 50} for number in (2, 3, 4)]
        pages = healthy() | {url: html("A long enough post title 1", url, extra=HIDDEN)}
        issues = self.start(pages, [*others, {"page": url, "clicks": 90}])
        name = f"visited-page-noindex:{MAIN}/blog/*"
        for rows in ([*others, {"page": url, "clicks": 2}], others):  # below the limit of visited pages, and in no row at all
            now = copy.deepcopy(issues)
            snapshot = sh.crawl(SITE | {"limits": {"search_pages": 3}}, Web(pages), "full", rows, issues=now)
            self.assertEqual(sh.merge(snapshot, now)["gone"], [])
            issue = next(item for item in now["issues"] if item["id"] == name)
            self.assertEqual((issue["priority"], issue["examples"][0]["clicks_before"]), ("P0", 90))

    def test_a_sitemap_that_does_not_open_hides_no_blocked_page_and_makes_no_new_issue(self):
        a, b = f"{self.base}/blog/a-post", f"{self.base}/blog/b-post"
        pages = two_sitemaps(healthy() | {a: html("The first long post", a), b: html("The second long post", b)}, [a], [b])
        half = {f"{self.base}/second.xml": (503, {}, "")}
        blocked = robots(pages, "User-agent: *\nDisallow: /blog/b")
        self.assertEqual(self.gone(blocked | half, self.start(blocked)), [])
        self.assertEqual(ids(pages | half, search=[{"page": b, "clicks": 9}]), {})

    def test_a_blocked_page_that_was_deleted_is_no_issue_any_more(self):
        url = f"{BLOG}7"
        blocked = robots(healthy(), "User-agent: *\nDisallow: /blog/post-7")
        self.assertEqual(self.gone(out_of_sitemap(blocked, url) | {url: (404, {}, "")}, self.start(blocked)), [f"robots-blocks-pages:{MAIN}"])

    def test_a_made_up_address_that_failed_is_asked_again_when_the_site_grew(self):
        def site(folders):
            urls = [f"{self.base}/{folder}/{word}" for folder, size in folders.items() for word in ("alpha", "bravo")[:size]]
            return healthy() | {url: html(f"The page about {url[-12:]}", url) for url in urls} | {f"{self.base}/sitemap.xml": sitemap(*urls), f"{self.base}/odd/{sh.NO_SUCH_PAGE}": html("Rotafox")}
        self.assertEqual(self.gone(site({"odd": 1} | {f"folder-{number}": 2 for number in range(25)}), self.start(site({"odd": 1}))), [])

    def test_one_accepted_page_does_not_accept_a_page_that_did_not_answer(self):
        price, features = f"{self.base}/pricing", f"{self.base}/features"
        site = SITE | {"key_pages": [f"{self.base}/", price, features]}
        pages = healthy() | {price: shell(price), features: shell(features)}
        issues = self.start(pages, site=site)
        accepted = site | {"accepted": [{"check": "text-not-in-html", "page": price, "reason": "Short in the browser too"}]}
        for mode in ("watch", "full"):
            sh.merge(sh.crawl(accepted, Web(pages | {features: (503, {}, "")}), mode, issues=issues), issues)
            self.assertEqual(issues["issues"][0]["state"], "found")

    def test_empty_pages_are_an_issue_when_only_one_ai_bot_gets_the_text(self):
        url = f"{self.base}/pricing"
        ready = html("Rotafox pricing", url) + "Every plan has the same rota tools. " * 10
        found = ids(healthy() | {url: shell(url), (url, sh.BOTS["OAI-SearchBot"]): ready})[f"text-not-in-html:{MAIN}"]
        self.assertEqual(found["examples"][0]["empty_for"], ["Claude-SearchBot", "PerplexityBot"])
        # one bot gets the text and the others do not answer: nobody knows
        issues = self.start(healthy() | {url: shell(url)})
        silent = {(url, sh.BOTS[bot]): (0, {}, "") for bot in ("Claude-SearchBot", "PerplexityBot")}
        self.assertEqual(self.gone(healthy() | {url: shell(url), (url, sh.BOTS["OAI-SearchBot"]): ready} | silent, issues), [])

    def test_empty_pages_stay_an_issue_when_they_are_a_smaller_part_of_a_larger_sample(self):
        def site(size):
            urls = [f"{BLOG}{number}" for number in range(size)]
            pages = healthy() | {url: html(f"A long enough post title {url[-7:]}", url) for url in urls} | {f"{self.base}/sitemap.xml": sitemap(*urls)}
            return pages | {url: shell(url, "<h1>Post</h1><script src=/static/main.js></script>").replace("Rotafox</title>", f"Post {url[-7:]}</title>") for url in urls[:5]}
        self.assertEqual(self.gone(site(40), self.start(site(8))), [])

    def test_a_host_without_a_sitemap_does_not_keep_sitemap_issues_open(self):
        docs = "https://docs.rotafox.test"
        site = SITE | {"hosts": [{"host": "docs.rotafox.test", "role": "docs"}]}
        pages = healthy() | {f"{docs}/": html("Docs of the app", f"{docs}/"), f"{docs}/robots.txt": (200, {}, "User-agent: *\nAllow: /")}
        self.assertEqual(self.gone(pages, self.start(pages | {f"{BLOG}1": (404, {}, "")}, site=site), site=site), [f"sitemap-broken:{MAIN}"])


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
        self.assertIn(name, sh.merge(self.snapshot(healthy(), "watch", issues=issues), issues)["gone"])
        self.assertEqual(issue["state"], "live")
        sh.step(issue, "confirmed", "Google read it")
        self.assertIn(name, sh.merge(self.snapshot(broken, "watch", issues=issues), issues)["back"])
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
        self.assertEqual(issue["count"], 90, "a crawl that did not get the issue list tested none of the other pages again")
        sh.merge({**snapshot("full", narrow), "settled": [name], "unproven": {}}, issues)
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

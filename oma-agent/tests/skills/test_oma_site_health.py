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

    def test_search_rows_raise_the_issue_that_costs_the_most(self):
        pages, base = healthy(), f"https://{MAIN}"
        pages[f"{base}/robots.txt"] = (200, {}, f"User-agent: PerplexityBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n")
        pages[f"{base}/blog/post-1"] = html("A long enough post title 1", f"{base}/gone")
        rows = [{"page": f"{base}/blog/post-1", "clicks": 900, "impressions": 9000}, {"page": f"{base}/", "clicks": 100, "impressions": 900}]
        order = [item["check"] for item in sh.crawl(SITE, Web(pages), "full", rows)["findings"]]
        self.assertEqual(order, ["canonical-broken", "sitemap-not-canonical", "ai-search-blocked"])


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


class IssueList(unittest.TestCase):
    def snapshot(self, pages, mode="full", site=SITE):
        return sh.crawl(site, Web(pages), mode)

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
        self.assertEqual(sh.merge(self.snapshot(healthy(), "watch"), issues)["gone"], [])
        self.assertEqual(len(sh.merge(self.snapshot(healthy()), issues)["gone"]), 1)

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

import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("gates_fix", Path(__file__).parents[2] / "oma-bundle/skills/functions/site-fix/scripts/gates_fix.py")
gates = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gates)

HOST = "rotafox-old.example-host.com"
GIVEN = {"issues": [{"id": f"open-copy:{HOST}", "check": "open-copy", "scope": HOST}],
         "cause": {"what": "The hosting address stayed open", "proof": [{"where": f"https://{HOST}/", "shows": "200"}], "sure": True},
         "stack": {"uses_host": ["the app loads /blog from it"]}, "routes": {"repository": None, "cms": None}, "files": []}
GOOD = {"function": "site-fix@1", "status": "ok", "issues": [f"open-copy:{HOST}"], "pass": [f"open-copy:{HOST}"], "route": "owner-steps",
        "title": "Close the second copy of your blog", "why": "A full copy of your blog is open on the hosting address. Bing and AI search can show it in place of your own site.",
        "change": {"where": "Hosting panel, File manager", "steps": [f"Open .htaccess and paste at the top: RewriteCond %{{HTTP_HOST}} ^{HOST}$ and the 301 rule, except /wp-json.", "Save. The copy's address now opens your own blog."]},
        "touches": ["The hosting address"], "risk": "The blog stops loading if the rule also applies to your own address.", "undo": "Delete the four lines from .htaccess and save.",
        "tested": [{"what": "the rule", "source": "Apache mod_rewrite: HTTP_HOST is the requested host", "result": "301 for the copy, 200 for the site"}],
        "expect": "Bing sees it at its next visit. Google drops the copy in some weeks. Do not expect more traffic from this."}


class Gates(unittest.TestCase):
    def fails(self, given=None, **changes):
        return " | ".join(gates.check({**copy.deepcopy(GIVEN), **(given or {})}, {**copy.deepcopy(GOOD), **changes}))

    def test_the_good_fix_passes(self):
        self.assertEqual(self.fails(), "")

    def test_each_gate(self):
        steps = lambda *text: {"where": "x", "steps": list(text)}
        for expected, changes in (
            ("clears the page cache", {"change": steps("Paste: add_filter( 'rank_math/frontend/canonical', function ( $url ) { return is_string( $url ) ? untrailingslashit( $url ) : $url; } );", "Open the page and read its canonical.")}),
            ("host name condition out of the filter", {"change": steps("Paste: add_filter( 'rank_math/frontend/canonical', function ( $url ) { return 'www.rotafox.com' === wp_parse_url( $url, PHP_URL_HOST ) ? untrailingslashit( $url ) : $url; } );")}),
            ("address settings", {"change": steps(f"Open Settings, General for {HOST} except /wp-json", "Set the Site Address to https://www.rotafox.com and redirect")}),
            ("robots.txt alone", {"change": steps("Open robots.txt.", f"Add a block for {HOST} except /wp-json")}),
            ("only to requests for", {"change": steps("Add a 301 redirect for everything except /wp-json", "Save")}),
            ("stay open", {"change": steps(f"Add a 301 redirect for {HOST}", "Save")}),
            ("closes the whole host", {"change": steps(f"301 for {HOST} except /wp-json", "Paste:\nDisallow: /\n")}),
            ("promises traffic", {"expect": "You will get more traffic in a week."}),
            ("uses the check name", {"why": "open-copy on your host."}),
            ("exact way back", {"undo": "Revert the change."}),
            ("same issues", {"pass": []}),
            ("2 to 8", {"change": steps(f"301 for {HOST} except /wp-json")}),
        ):
            with self.subTest(expected):
                self.assertIn(expected, self.fails(**changes))
        shared = {"stack": {"uses_host": ["the docs run in the same project"]}}
        self.assertEqual(self.fails(shared, change=steps(f"Add a 301 redirect for {HOST}", "Save")), "")
        self.assertIn("six months", self.fails(shared, change=steps(f"301 for {HOST}", "Open the Removals tool and hide it")))
        self.assertIn("not proven", self.fails({"cause": {**GIVEN["cause"], "sure": False}}))

    def test_code_must_be_tested_and_fit_the_hook(self):
        steps = lambda code: {"where": "File manager", "steps": [f"301 for {HOST} except /wp-json", f"Paste in wp-content/mu-plugins/a.php: {code}"]}
        one_for_both = "add_filter( 'rank_math/sitemap/entry', 'strip_slash' );"
        by_loc = "add_filter( 'rank_math/sitemap/entry', function ( $e ) { $e['loc'] = untrailingslashit( $e['loc'] ); return $e; } ); Then clear the page cache and the sitemap cache."
        self.assertIn("fatal error", self.fails(change=steps(one_for_both)))
        self.assertEqual(self.fails(change=steps(by_loc)), "")
        self.assertIn("the change has code", self.fails(change=steps(by_loc), tested=[]))
        self.assertIn("mu-plugins", self.fails(change={"where": "Theme editor", "steps": [f"301 for {HOST} except /wp-json", f"Open functions.php and paste {by_loc}"]}))

    def test_pages_leave_search_only_with_their_visits_and_the_owners_choice(self):
        name = "templated-set:a.test/gallery/*"
        given = {"issues": [{"id": name, "check": "templated-set", "scope": "a.test/gallery/*", "route": "decision"}], "stack": {},
                 "routes": {"repository": {"name": "a/web"}}, "files": [{"path": "page.tsx", "text": "const robots = { index: true }\n"}]}
        fix = {"issues": [name], "pass": [name], "route": "pull-request", "tested": [{"what": "page", "source": "Next.js metadata", "result": "parses"}],
               "change": {"diff": "--- a/page.tsx\n+++ b/page.tsx\n@@ -1 +1 @@\n-const robots = { index: true }\n+const robots = { index: false }\n"}}
        self.assertIn("owner's choice", self.fails(given, **fix))
        self.assertIn("give `visits_at_stake`", self.fails(given, **fix))
        self.assertIn("ask the owner first", self.fails(given, **fix, visits_at_stake={"clicks": 1083, "impressions": 91210}))
        chosen = {**given, "owner_decision": "Take out the gallery pages nobody visits. 3 March 2026"}
        self.assertIn("say the number", self.fails(chosen, **fix, visits_at_stake={"clicks": 1083, "impressions": 91210}))
        self.assertEqual(self.fails(chosen, **fix, visits_at_stake={"clicks": 1083, "impressions": 91210}, risk="1,083 visits in 28 days can go."), "")

    def test_a_diff_must_match_the_file_and_stay_out_of_the_browser(self):
        given = {"issues": [{"id": "canonical-redirects:a.test", "check": "canonical-redirects", "scope": "a.test"}], "stack": {},
                 "routes": {"repository": {"name": "a/web"}}, "files": [{"path": "next.config.js", "text": "module.exports = {\n  trailingSlash: true,\n}\n"}]}
        names = {"issues": ["canonical-redirects:a.test"], "pass": ["canonical-redirects:a.test"], "route": "pull-request"}
        diff = "--- a/next.config.js\n+++ b/next.config.js\n@@ -1,3 +1,3 @@\n module.exports = {\n-  trailingSlash: true,\n+  trailingSlash: false,\n }\n"
        self.assertEqual(self.fails(given, **names, change={"diff": diff}), "")
        self.assertIn("does not have this line", self.fails(given, **names, change={"diff": diff.replace("trailingSlash: true", "slash: true")}))
        self.assertIn("read it first", self.fails(given, **names, change={"diff": diff.replace("next.config.js", "app/layout.tsx")}))
        self.assertIn("in the browser", self.fails(given, **names, change={"diff": diff.replace("+  trailingSlash: false,", "+  document.querySelector('link').href = x")}))


if __name__ == "__main__":
    unittest.main()

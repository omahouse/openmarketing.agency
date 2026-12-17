# Site fix: input and output

## Input
```json
{
  "issues": [ /* one or more issues with the same cause, as in ISSUES.json */ ],
  "cause": {"what": "WordPress adds a last slash to its addresses. The app in front of it removes the slash.",
            "proof": [{"where": "https://www.rotafox.com/blog/plan-a-rota/", "shows": "308 to the address with no slash"},
                      {"where": "<link rel=canonical> on that page", "shows": "the address with the slash"}],
            "sure": true},
  "stack": {"app": "Next.js on Vercel", "blog": "WordPress, loaded by the app from blog-origin.rotafox.com", "seo_plugin": "Yoast",
            "uses_host": ["the app loads /blog from blog-origin.rotafox.com", "OMA's WordPress tool"]},
  "routes": {"repository": {"name": "rotafox/web", "branch": "main"} , "cms": {"tool": "wordpress", "can_write": ["title", "description", "canonical"]}, "hosting": {"tool": "vercel", "can_write": ["redirects"]}},
  "files": [{"path": "next.config.js", "text": "…the file as it is now…"}]
}
```

## Output
```json
{
  "function": "site-fix@1",
  "status": "ok",
  "issues": ["canonical-redirects:www.rotafox.com", "sitemap-redirects:www.rotafox.com"],
  "route": "pull-request | tool | owner-steps",
  "title": "Make the blog's addresses match the ones that open",
  "why": "Plain words for the owner, 60 words at most: what is wrong, where, what it does.",
  "change": {"diff": "…"},
  "touches": ["Every blog address in the sitemap and the canonical tags"],
  "risk": "What could go wrong, and how you would see it.",
  "undo": "The exact way back.",
  "expect": "What search engines do next, and how long it takes.",
  "pass": ["canonical-redirects:www.rotafox.com", "sitemap-redirects:www.rotafox.com"],
  "tested": [{"what": "the sitemap hook", "source": "https://plugins.svn.wordpress.org/…/class-post-type.php: the entry is an array with loc", "result": "php 8.3: loc without the slash, the other fields unchanged"}]
}
```
- `visits_at_stake`: `{"clicks": 0, "impressions": 120}` of the last 28 days, for every change that takes pages out of search or out of a sitemap. Take it from the page rows, for all the pages that the change touches, not for the examples.
- `owner_decision` in the input: the owner's own words for an issue with the route `decision`. Without it, such an issue is `not_mine`.
- `tested`: for each piece of code or server rule in the change: what it is, the source that shows what it gets, and the result of running it once. Leave it out only when the change has no code.
- `change` by route: `pull-request` has `diff`. `tool` has `with` (the connected tool) and `fields`: `[{"page": "https://… or the setting's screen", "label": "Canonical", "value": "…", "current": "…"}]`. `owner-steps` has `where` (the product and the screen) and `steps`.
- `pass`: the issues whose `site_health.py check` must pass after the change. The gates compare it with `issues`.
- `needs_input`: `{"function": "site-fix@1", "status": "needs_input", "needs": [{"what": "…", "how": "the one test or file that gives it"}]}`.
- `not_mine`: `{"function": "site-fix@1", "status": "not_mine", "reason": "…", "send_to": "content | owner"}`.

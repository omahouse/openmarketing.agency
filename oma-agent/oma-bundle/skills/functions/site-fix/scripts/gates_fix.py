#!/usr/bin/env python3
"""Gates for site-fix: gates_fix.py INPUT.json OUTPUT.json   (standard library, no network)"""
import json
import re
import sys

ROUTES = {"pull-request": "diff", "tool": "fields", "owner-steps": "steps"}
PLAIN = ("title", "why", "risk", "undo", "expect")


def words(text):
    return len(re.findall(r"\S+", text or ""))


def text_of(value):
    if isinstance(value, dict):
        return " ".join(text_of(item) for item in value.values())
    return " ".join(text_of(item) for item in value) if isinstance(value, list) else str(value or "")


def check(given, out):
    fails = []

    def fail(gate, why):
        fails.append(f"FAIL {gate}: {why}")

    if out.get("function") != "site-fix@2":
        fail("shape", "`function` must be site-fix@2")
    status = out.get("status")
    if status == "needs_input":
        if not out.get("needs") or not all(item.get("what") and item.get("how") for item in out["needs"]):
            fail("needs", "each need says what is missing and how to get it")
        return fails
    if status == "not_mine":
        if not out.get("reason") or out.get("send_to") not in ("content", "owner"):
            fail("not-mine", "give the reason, and send_to content or owner")
        return fails
    if status != "ok":
        return [*fails, "FAIL shape: `status` is ok, needs_input or not_mine"]

    issues = {item["id"]: item for item in given["issues"]}
    for key in ("issues", "route", "title", "why", "change", "touches", "risk", "undo", "expect", "pass"):
        if not out.get(key):
            fail("shape", f"`{key}` is missing")
    unknown = [name for name in (*out.get("issues", []), *out.get("pass", [])) if name not in issues]
    if unknown:
        fail("issues", f"not in the input: {unknown}")
    if set(out.get("pass", [])) != set(out.get("issues", [])):
        fail("pass-test", "`pass` must list the same issues as `issues`: every issue of a fix is tested after it")
    if not (given.get("cause") or {}).get("sure"):
        fail("cause", "the cause is not proven; return needs_input with the test that proves it")
    if not (given.get("cause") or {}).get("proof"):
        fail("cause", "the cause has no proof")

    route, change = out.get("route"), out.get("change") or {}
    if route not in ROUTES or ROUTES[route] not in change:
        return [*fails, f"FAIL route: {route!r} needs `change.{ROUTES.get(route, '?')}`"]
    routes = given.get("routes") or {}
    if route == "pull-request" and not routes.get("repository"):
        fail("route", "no repository is connected")
    if route == "tool" and not (change.get("with") and change["with"] in [(routes.get(name) or {}).get("tool") for name in ("cms", "docs", "hosting", "cdn")]):
        fail("route", "`change.with` must name a connected tool from `routes`")
    everything = text_of(change)

    if route == "pull-request":
        diff, files = change["diff"], {item["path"]: item.get("text", "") for item in given.get("files", [])}
        paths = re.findall(r"^\+\+\+ (?:b/)?(\S+)", diff, re.M)
        if not paths or not re.search(r"^--- ", diff, re.M) or "@@" not in diff:
            fail("diff", "write a unified diff with ---, +++ and @@ lines")
        for path in paths:
            if path in files:
                lines = {line.strip() for line in files[path].splitlines()}
                block = re.split(r"^--- ", diff, flags=re.M)
                part = next((item for item in block if re.search(rf"^\+\+\+ (?:b/)?{re.escape(path)}", item, re.M)), "")
                lost = [line[1:].strip() for line in part.splitlines()[2:] if line[:1] in ("-", " ") and line[1:].strip() and line[1:].strip() not in lines]
                if lost:
                    fail("diff", f"{path} does not have this line: {lost[0][:80]!r}")
            elif not re.search(r"^--- /dev/null", diff, re.M):
                fail("diff", f"{path} is not in the files you were given; read it first")
        added = [line[1:] for line in diff.splitlines() if line.startswith("+") and not line.startswith("+++")]
        if len(added) + sum(line.startswith("-") and not line.startswith("---") for line in diff.splitlines()) > 150:
            fail("size", "more than 150 changed lines; split the fix")
        everything = "\n".join(added)
    elif route == "tool":
        for item in change["fields"]:
            if not all(item.get(key) for key in ("page", "label", "value")) or "current" not in item:
                fail("fields", "each field has page, label, value and current (its value now)")
            elif item["value"] == item["current"]:
                fail("fields", f"{item['label']} does not change")
    else:
        steps = change["steps"]
        if not 2 <= len(steps) <= 8:
            fail("steps", f"{len(steps)} steps; write 2 to 8")
        for number, step in enumerate(steps, 1):
            if words(re.sub(r"```.*?```", "", step, flags=re.S)) > 45:
                fail("steps", f"step {number} is longer than 45 words; one action in each step")
        if not change.get("where"):
            fail("steps", "`change.where` names the product and the screen")

    code = re.search(r"add_(filter|action)\(|<\?php|function\s*\w*\s*\(|=>\s*[{(]|Rewrite(Rule|Cond)|SetEnvIf|\bexport (default|const|async)\b", everything)
    if code:
        tested = out.get("tested") or []
        if not tested or not all(item.get("what") and item.get("source") and item.get("result") for item in tested):
            fail("tested", "the change has code: give `tested` with what, source (what the code gets from the software it hooks into) and the result of running it")
    if re.search(r"sitemap/entry|wpseo_sitemap_entry", everything) and not re.search(r"\[\s*['\"]loc['\"]\s*\]", everything):
        fail("sitemap-hook", "this hook passes a list with the address in `loc`; a function for texts stops the sitemap with a fatal error")
    if re.search(r"\b(siteurl|WP_HOME|WP_SITEURL)\b|WordPress Address|Site Address|permalink_structure", text_of(change), re.I):
        fail("site-address", "never change the address settings of a WordPress that another app loads: it can take the blog, its admin and OMA's connection down")
    if "add_filter" in text_of(change) and not re.search(r"\b(cache|purge)", text_of(change), re.I):
        fail("cache", "add the step that clears the page cache and the SEO plugin's sitemap copy before the checks, or the owner still sees the old page after a good fix")
    if "add_filter" in text_of(change) and re.search(r"PHP_URL_HOST|HTTP_HOST['\"]|SERVER_NAME", text_of(change)):
        fail("host-condition", "take the host name condition out of the filter: WordPress can pass another host than the live page shows, and then the code does nothing without an error")
    if re.search(r"functions\.php", everything):
        fail("theme", "put WordPress code in its own file in wp-content/mu-plugins, not in the theme's functions.php")
    if re.search(r"createElement\(|document\.(head|querySelector|title)|appendChild|tag ?manager|googletagmanager", everything, re.I):
        fail("in-the-source", "this changes the page with a script in the browser; change the source")
    if re.search(r"^\s*Disallow:\s*/\s*$", everything, re.M):
        fail("robots", "`Disallow: /` closes the whole host to crawlers")
    checks = {issues[name]["check"] for name in out.get("issues", []) if name in issues}
    decided = given.get("owner_decision")
    if any(issues[name].get("route") == "decision" for name in out.get("issues", []) if name in issues) and not decided:
        fail("decision", "this is the owner's choice, not a fix: return not_mine with send_to owner, the visits and the options")
    removed = "\n".join(line for line in text_of(change).splitlines() if line.startswith("-"))
    takes_out = re.search(r"noindex|index:\s*false", everything, re.I) or (re.search(r"^\+\+\+ .*sitemap", text_of(change), re.M) and re.search(r"url|loc|entries", removed, re.I))
    if takes_out and not checks & {"open-copy", "theme-part-indexable"}:
        lost = out.get("visits_at_stake") or {}
        if not isinstance(lost.get("clicks"), int) or not isinstance(lost.get("impressions"), int):
            fail("visits", "this takes pages out of search: give `visits_at_stake` with the clicks and impressions of those pages in the last 28 days")
        elif lost["clicks"] > 0 and not decided:
            fail("visits", f"people reach these pages from search ({lost['clicks']} visits in 28 days); ask the owner first")
        elif lost["clicks"] > 0 and str(lost["clicks"]) not in re.sub(r"[,. ](?=\d{3})", "", str(out.get("why", "")) + str(out.get("risk", ""))):
            fail("visits", "say the number of visits that can be lost in `why` or `risk`")
    if "open-copy" in checks:
        if not re.search(r"301|308|redirect|noindex|password|protection", everything, re.I):
            fail("copy", "a copy needs a redirect, a password or a noindex; robots.txt alone does not close it")
        uses = text_of((given.get("stack") or {}).get("uses_host"))
        if re.search(r"\b(load|loads|loaded|fetch|fetches|proxy|proxies|tool|login|sign-in|admin|api|webhook)\b", uses, re.I):
            host = next(issues[name]["scope"] for name in out["issues"] if name in issues and issues[name]["check"] == "open-copy")
            if host not in everything and re.escape(host) not in everything:
                fail("copy", f"other services use this host: the rule must apply only to requests for {host}")
            if not re.search(r"wp-json|except|/api|!\^|exclude|not for", everything, re.I):
                fail("copy", "say which addresses on the host stay open for the services that use it")
    if re.search(r"-----BEGIN|api[_-]?key\s*[=:]\s*\S{8}|ghp_|sk-[A-Za-z0-9]{16}", text_of(out)):
        fail("secret", "the output holds something that looks like a key")

    if re.search(r"\bremovals?\b", everything, re.I):
        fail("removals", "Google's Removals tool hides pages for about six months; it is not a fix")
    if words(out.get("why")) > 60:
        fail("why", f"{words(out['why'])} words; write 60 at most")
    if words(out.get("title")) > 12:
        fail("title", "12 words at most")
    for key in PLAIN:
        value = out.get(key) or ""
        code = next((check for check in {item["check"] for item in given["issues"]} if check in value), None)
        if code:
            fail("plain-words", f"`{key}` uses the check name {code!r}; say what it means")
        if re.search(r"\b(P0|P1|site_health|ISSUES\.json|rank \d)", value):
            fail("plain-words", f"`{key}` uses an internal word")
        if re.search(r"(more|increase\w*|boost\w*|grow\w*|double\w*|lift\w*)\s+(\w+\s+){0,2}(traffic|clicks|visitors|rankings?)|rank (higher|better)|guarantee", value, re.I) \
                and not re.search(r"\b(no|not|never|don't|do not|without)\b[^.]*(traffic|clicks|visitors|rank)", value, re.I):
            fail("promise", f"`{key}` promises traffic or rank; say what search engines do")
    if re.fullmatch(r"\W*(revert|undo)( the)?( change| pull request| commit)?\W*", out.get("undo") or "", re.I):
        fail("undo", "write the exact way back")
    return fails


def main():
    given, out = (json.load(open(path, encoding="utf-8")) for path in sys.argv[1:3])
    fails = check(given, out)
    print("\n".join(fails) if fails else "PASS")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())

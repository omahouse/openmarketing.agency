# Fix recipes

Each one is a start. The site's own files and headers decide.

Code for WordPress goes in its own small file in `wp-content/mu-plugins/`, never in the theme's `functions.php`: a theme update deletes it there, and an error in the theme editor can lock the owner out. The undo is to delete the file.

When the WordPress tool is connected, list its abilities before you choose the owner's steps. Some sites let it set the canonical and the robots value of one page, change the SEO plugin's sitemap settings, or save a code snippet that stays off until someone turns it on. Use an ability that writes exactly the setting you need. Never use one that writes more than that, such as the whole page for one field.

## One address form (`canonical-redirects`, `sitemap-redirects`, `two-addresses`)
The cause is two systems with different rules. Change the one that is wrong, not the one that serves the most pages.

**WordPress and the app in front of it disagree (the app removes the last slash, WordPress adds it).**
1. When visitors reach WordPress directly, with no app in front: Settings → Permalinks → Custom structure: take the last `/` off (`/blog/%postname%/` becomes `/blog/%postname%`). Canonicals, the sitemap and the links follow this setting, with Yoast and with Rank Math.
2. When another app loads the pages from WordPress: leave every WordPress address setting alone, and use a filter in the SEO plugin for the canonical and the sitemap only. The two hooks do not get the same thing: the canonical is a text, a Rank Math sitemap entry is a list with the address in `loc`. One function for both stops the sitemap with a fatal error. Rank Math:
```php
<?php
// wp-content/mu-plugins/addresses-without-slash.php
add_filter( 'rank_math/frontend/canonical', function ( $url ) {
	return is_string( $url ) ? untrailingslashit( $url ) : $url;
} );
add_filter( 'rank_math/sitemap/entry', function ( $entry ) {
	if ( is_array( $entry ) && ! empty( $entry['loc'] ) ) {
		$entry['loc'] = untrailingslashit( $entry['loc'] );
	}
	return $entry;
} );
```
Do not add a condition on the host name. WordPress can know the blog by another host than visitors do, and a second plugin may rename the host on the same hook, before or after your code: a condition on the public name can then never match, and the fix does nothing without an error. Test with the value that WordPress itself passes, not only with the address on the live page.

Clear the caches before the checks, and again after an undo. Without this step the owner sees the old page and thinks that the fix failed:
- The page cache, with the plugin that the site runs. LiteSpeed Cache: Toolbox → Purge → Purge All.
- The sitemap. Rank Math keeps its own copy and clears it only when a sitemap setting really changes: Sitemap Settings → change "Links Per Sitemap" by one and save.

Yoast: `wpseo_canonical` and `wpseo_xml_sitemap_post_url` both get a text. The home page of the site keeps its slash in both.
3. `trailingSlash: true` in `next.config.js` changes the address of every page of the app. Only when the app's own pages should have the slash too.

**Next.js alone.** `trailingSlash` decides the redirect. `alternates.canonical`, `metadataBase` and `sitemap.ts` must use the same form.

**Expect.** Google treats 308 and 301 as permanent and usually picks the address that opens, so pages stay in search. Google can need two weeks or more to agree on the new canonical. Say "cleaner signals". Do not say "more traffic".

## A copy on another host (`open-copy`)
robots.txt is never the fix: a blocked address can still be indexed, and the block hides a noindex from the crawler.

**First ask if it needs a fix.** When the copy is a platform's own address (a docs platform, a deploy host) and its pages already name the real site as the main one, search engines usually follow that. Fix it only when the platform has a switch for it. With no switch, return `not_mine` with `send_to: owner`: one line on why it can stay. Never send the owner to a support desk for it.

1. **Redirect each address of the copy to the same address on the real site (301).** The first choice, also when a tool still uses the host: the rule leaves the tool's addresses open, and nothing else has to change.
2. **A password on the copy.** For staging and preview hosts.
3. **`X-Robots-Tag: noindex` for that host name only.** When people must open the copy. It works only for crawlers that robots.txt lets in.

Look who answers for the copy's robots.txt before you ask anyone to change it: the same response headers as the pages mean a file in the site, and only the hosting company's headers mean a file that the owner cannot edit. Leave that one as it is, and use the redirect.

Google's Removals tool only hides pages for about six months. It is not a step of the fix.

**The trap: the real site can load its pages from that host.** The rule must apply only when the visitor asked for the temporary host name. Test with the `Host` header. Except what still needs the host: `/wp-json/`, `/wp-admin`, `/wp-login.php`, `/wp-cron.php`, `/wp-content/`, and the tool that OMA itself uses to write to the blog. After the change, open three pages of the real site before anything else.

**Never the WordPress Address or the Site Address** (`siteurl`, `home`, `WP_HOME`, `WP_SITEURL`). They do not close a host, and a wrong value takes the blog, its admin and OMA's tool down together.

Apache or LiteSpeed (`.htaccess`, above the WordPress lines):
```
RewriteEngine On
RewriteCond %{HTTP_HOST} ^old-name\.example-host\.com$ [NC]
RewriteCond %{REQUEST_URI} !^/(wp-json|wp-admin|wp-login\.php|wp-cron\.php|wp-content|wp-includes)
RewriteRule ^(.*)$ https://www.rotafox.com/$1 [R=301,L]
```
The noindex, when the copy must stay open:
```
SetEnvIfNoCase Host ^old-name\.example-host\.com$ COPY_HOST
Header always set X-Robots-Tag "noindex" env=COPY_HOST
```
Vercel: a redirect with `has: [{"type": "host", "value": "rotafox-web.vercel.app"}]`, or Deployment Protection. Netlify: a `_redirects` line that starts with the full temporary address, and `301!`.

**Expect.** Bing and AI crawlers see it at their next visit. Google's index drops the copy in some weeks.

## Noindex and robots.txt (`key-page-noindex`, `visited-page-noindex`, `key-page-blocked`, `robots-blocks-pages`, `robots-unavailable`)
Find the switch, not the tag: WordPress → Settings → Reading → "Discourage search engines"; the SEO plugin's page setting; `robots` in Next.js metadata that depends on an environment value; an `X-Robots-Tag` in the CDN. Fix the condition so that production can never get the staging value. **Expect.** Pages come back in days after Google reads them again.

One page or one page type (`visited-page-noindex`): the page's own setting in the SEO plugin, or the plugin's setting for that type. Turn it off there, and the plugin puts the page back in the sitemap by itself.

A line in robots.txt (`robots-blocks-pages`): `rule` in the issue is the line. Find out what it was for, then make it match only that: `Disallow: /blog` also blocks `/blog-ideas` and every post, `Disallow: /blog/drafts/` blocks the drafts. Give the list of addresses that open again. Never empty the file. WordPress with no file on the server: the SEO plugin or a filter writes it, so change it there.

## Wrong canonicals (`canonical-other-host`, `canonical-all-home`, `bot-gets-other-canonical`)
Next.js: a canonical in the root layout applies to every page with none of its own; set it per page and keep only `metadataBase` in the layout. A catch-all rewrite to `index.html` gives each address the home page's head. WordPress behind a proxy: the site address (`home`) decides the host.

## Metadata that bots do not get (`metadata-not-in-head`)
Next.js 15.2 and later can send metadata after the head when `generateMetadata` is slow. Make it static, or add the missing bots to `htmlLimitedBots`, with the default list kept. A page that sets its title in the browser needs server rendering.

## Text that only a script shows (`text-not-in-html`)
The page must arrive with its text in it. Change the pages in the issue, not the whole app.
- Next.js: move the loading of the text from `useEffect` in a client component to the server component, and pass it down. Take `ssr: false` off a part that holds the main text.
- An app with no server (Vite, Create React App): build the public pages to HTML at deploy time with the pre-render option of its router or framework.
- A page builder or a widget that fills the page: put the main text in the page itself, next to the widget.
- An example with `google_cannot_load`: text in the HTML solves it for the main text. When other pages need the same script, let robots.txt allow that one file too (`Allow: /app.js`), and keep the rule for the web app.

Never make a second page only for bots. **Test.** `curl -s` the page and find a sentence from the middle of it. **Expect.** AI crawlers can read the page at their next visit. Say "can be read". Do not say "will be cited".

## Addresses that do not exist (`soft-404`)
An address that does not exist must answer 404 and show a helpful page. `ends_at` in the issue says where it goes now.
- An app with a catch-all rewrite to `index.html`: list the app's real routes in the rewrite, and let the rest get the 404 page.
- Next.js: call `notFound()` before any part of the page is sent. With a `loading.tsx` above the page the answer has already started as 200, so look up the entry before that point.
- WordPress: turn off the plugin setting that sends missing pages to the home page.

List the routes that people use now and open each one after the change: a route that is missing from the list becomes a dead page. The next full crawl can show broken links that this fault was hiding.

## Pages that Google leaves out (`pages-not-indexed`)
There is no switch for this, so never send the owner to one, and never ask Google for the same pages again and again. The proven cause decides:
- Another issue on the same pages: fix that one.
- No or few links from the site's own pages: add links from pages that bring visits, in the template or the menu.
- Thin text, or pages that say the same: return `not_mine` with `send_to: content` and the list of pages.

**Expect.** Google can need some weeks, and it never takes every page.

## Visited pages that are gone or in no sitemap (`visited-page-down`, `sitemap-missing`)
A page that is gone and still gets visits: a 301 to the page that answers the same need, or bring it back. In no sitemap: find the page type or folder that the sitemap leaves out (a custom post type in the SEO plugin's sitemap settings, a route that `sitemap.ts` does not list) and add the type, not the single pages. **Expect.** Search engines find changes to those pages sooner. Pages that already get visits keep them.

## Sitemaps
One sitemap lists only addresses that open, can be indexed and are their own main address. Yoast and Rank Math: take page types and single pages out in the plugin's sitemap settings. Next.js: build `sitemap.ts` from the same source as the pages. Never edit a generated file by hand.

## Old docs versions (`old-version-indexable`)
Point the canonical of each old page to the same page in the current version, when it exists. That keeps the old page's links for the current one, so it is better than noindex.

Use noindex when the platform gives no way to set that canonical, or when the old page has no current version. Give the visits of the old pages first, and leave every current page as it is.
- Mintlify: `canonical` in the page's front matter. API pages that Mintlify makes from an OpenAPI file have no front matter, and Mintlify ignores a `canonical` in `seo.paths`. For those, one `seo.paths` entry for each old version with `"robots": "noindex"` in `metatags`. The pages stay in the sitemap; that is fine.
- Docusaurus: `noIndex` only for versions with no current page.

## Large sets of similar pages (`templated-set`)
This is a question for the owner, not a fault. Such pages can bring many visits, each a few. Return `not_mine` with `send_to: owner` and give the numbers: how many pages, their visits and impressions in 28 days, what share of all visits that is, and how many pages get any visit. Then the choices, with your advice first:
1. Keep them all. The right one when they bring visits.
2. Take out only the pages with no impression in the last 90 days, by a rule in the code that keeps every page people reach.
3. Make the pages differ more (title, first lines), which is work for the content campaign.

Never advise to take out the whole set because it is large.

## Theme parts (`theme-part-indexable`)
Set the plugin's page type to noindex and take it out of the sitemap (Yoast → Settings → Content types, Rank Math → Titles & Meta). One setting for all of them.

## AI search bots (`ai-search-blocked`, `bot-refused`)
A block can be the owner's choice. Ask before you change it, in one line: "Claude's search cannot read your site, so it cannot cite you. Open it?" When only a part is blocked, name the part: "Claude's search cannot read your blog." robots.txt in the repository, the "block AI bots" switch in Cloudflare, the firewall rules in Vercel. Blocking a training bot does not take the site out of that company's search.

## Moved and broken pages (`broken-link`, `redirect-chain`, `temporary-redirect`)
Change the link when the page moved. Add a 301 or 308 from an address that other sites link to. Never send every missing page to the home page.

## After each fix
Send the changed addresses to Bing with IndexNow or the URL submission tool when one is connected. Submit the sitemap again in Search Console when it changed. Google's Indexing API is not for these pages.

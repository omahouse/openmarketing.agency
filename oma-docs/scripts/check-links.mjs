/** Checks the built site in out/: every internal link goes to a page that exists, and every `#anchor` to an id on it. */
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../out', import.meta.url));
const site = 'https://docs.openmarketing.agency';
const files = globSync('**/*.html', { cwd: out });
if (!files.length) {
  console.error('No pages in out/. Run `bun run build` first.');
  process.exit(1);
}

const url = (file) => `/${file.replaceAll('\\', '/').replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '')}`;
const decode = (text) => text.replaceAll('&#38;', '&').replaceAll('&amp;', '&');
const pages = new Map(files.map((file) => [url(file), readFileSync(join(out, file), 'utf8')]));
const ids = new Map([...pages].map(([page, html]) => [page, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => decode(id)))]));

const problems = new Set();
let count = 0;
for (const [page, html] of pages) {
  for (const [, raw] of html.matchAll(/<(?:a|img|link|script)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) {
    const link = decode(raw);
    const target = new URL(link, `${site}${page}`);
    if (target.origin !== site || link.startsWith('data:')) continue;
    count++;
    const path = decodeURI(target.pathname).replace(/(.)\/$/, '$1');
    const file = join(out, path);
    if (!pages.has(path)) {
      if (!existsSync(file) || !statSync(file).isFile()) problems.add(`${page}: ${link} does not exist`);
    } else if (target.hash && !ids.get(path).has(decodeURIComponent(target.hash.slice(1)))) {
      problems.add(`${page}: ${link} has no such heading`);
    }
  }
}

if (problems.size) {
  console.error([...problems].sort().join('\n'));
  console.error(`\n${problems.size} broken links.`);
  process.exit(1);
}
console.log(`Checked ${count} internal links on ${pages.size} pages.`);

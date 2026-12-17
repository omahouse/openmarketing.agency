// Off-camera exploration. usage: node explore.mjs <url> [actions.json] [--out name]
// Runs optional actions (same DSL as plans), then prints the accessibility snapshot, test ids,
// visible inputs/buttons with their boxes, and saves a screenshot to scratch/<name>.png.
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { chromium } from 'playwright'; import fs from 'node:fs';
import { act } from './lib/act.mjs';
const argv = process.argv.slice(2); const oi = argv.indexOf('--out');
const name = oi >= 0 ? argv[oi + 1] : 'explore'; if (oi >= 0) argv.splice(oi, 2);
const [url, actsPath] = argv;
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
await page.goto(url); await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1500);
const each = process.argv.includes('--each'); let k = 0;
if (actsPath) for (const a of JSON.parse(fs.readFileSync(actsPath, 'utf8'))) { try { await act(page, a); if (each) { fs.mkdirSync('scratch', { recursive: true }); await page.screenshot({ path: `scratch/${name}-a${String(k++).padStart(2, '0')}.png` }); } } catch (e) { console.log('ACTION FAILED', JSON.stringify(a), String(e.message).slice(0, 200)); break; } }
await page.waitForTimeout(800);
fs.mkdirSync('scratch', { recursive: true });
await page.screenshot({ path: `scratch/${name}.png` });
console.log('URL', page.url(), '\nTITLE', await page.title());
console.log('--- ARIA ---\n' + (await page.locator('body').ariaSnapshot()).split('\n').slice(0, 250).join('\n'));
const els = await page.$$eval('button,a,input,textarea,select,[role=button],[data-testid],[contenteditable=true]', es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < 1080; }).slice(0, 150).map(e => { const r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()} testid=${e.getAttribute('data-testid') ?? ''} name="${(e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('placeholder') || e.textContent || '').trim().slice(0, 40)}" box=${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}`; }));
console.log('--- ELEMENTS ---\n' + els.join('\n'));
console.log('SCREENSHOT scratch/' + name + '.png');
await b.close();

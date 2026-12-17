// Off-camera exploration. usage: node explore.mjs <url> [actions.json] [--out name] [--each] [--view 600x850] [--full]
// Runs optional actions (same DSL as plans), then prints a short list of the controls in view, one line each, with the
// target to use in a plan. The whole accessibility tree and every element go to files (grep them for more); --full
// prints them too. Screenshots: scratch/<name>.png (and scratch/<name>-aNN.png after each action with --each).
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { chromium } from 'playwright'; import fs from 'node:fs';
import { act } from './lib/act.mjs'; import { viewArg } from './lib/view.mjs';
const argv = process.argv.slice(2);
const take = (flag, n = 1) => { const i = argv.indexOf(flag); if (i < 0) return null; const v = argv.slice(i + 1, i + 1 + n); argv.splice(i, 1 + n); return n ? v[0] : true; };
const name = take('--out') ?? 'explore';
const view = viewArg(argv, {}); take('--view'); // --view 600x850: a narrow page (lib/view.mjs)
const each = !!take('--each', 0), full = !!take('--full', 0);
const [url, actsPath] = argv;
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: view.w, height: view.h } });
const page = await ctx.newPage();
await page.goto(url); await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1500);
fs.mkdirSync('scratch', { recursive: true });
let k = 0;
if (actsPath) for (const a of JSON.parse(fs.readFileSync(actsPath, 'utf8'))) { try { await act(page, a); if (each) await page.screenshot({ path: `scratch/${name}-a${String(k++).padStart(2, '0')}.png` }); } catch (e) { console.log('ACTION FAILED', JSON.stringify(a), String(e.message).split('\n')[0].slice(0, 200)); break; } }
await page.waitForTimeout(800);
await page.screenshot({ path: `scratch/${name}.png` });
const aria = await page.locator('body').ariaSnapshot();
fs.writeFileSync(`scratch/${name}.aria.yml`, aria);
// every control in view, with the target a plan should use: testid, then role + name, label, placeholder, text
const els = await page.$$eval('button,a,input,textarea,select,[role],[data-testid],[contenteditable=true]', (es, vh) => es.filter(e => {
  const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && getComputedStyle(e).visibility !== 'hidden';
}).map(e => {
  const r = e.getBoundingClientRect(), tag = e.tagName.toLowerCase(), type = e.getAttribute('type');
  const role = e.getAttribute('role') || ({ a: e.hasAttribute('href') ? 'link' : '', button: 'button', select: 'combobox', textarea: 'textbox' })[tag]
    || (tag === 'input' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', file: 'file' })[type] ?? 'textbox' : '');
  const label = e.labels?.[0]?.innerText?.trim() || e.getAttribute('aria-label') || '';
  const text = (e.innerText || e.value || '').trim().replace(/\s+/g, ' ');
  return { role, testid: e.getAttribute('data-testid') || '', label, ph: e.getAttribute('placeholder') || '', title: e.getAttribute('title') || '',
    name: (label || text || e.getAttribute('title') || e.getAttribute('placeholder') || '').slice(0, 50), box: [r.x, r.y, r.width, r.height].map(Math.round) };
}), view.h);
const target = e => e.testid ? `{"testid": "${e.testid}"}` : e.role && e.name && e.role !== 'file' ? `{"role": "${e.role}", "name": "${e.name}"}`
  : e.label ? `{"label": "${e.label}"}` : e.ph ? `{"placeholder": "${e.ph}"}` : e.name ? `{"text": "${e.name}"}` : `{"x": ${e.box[0] + e.box[2] / 2}, "y": ${e.box[1] + e.box[3] / 2}}`;
const seen = new Map(); for (const e of els) { const key = target(e); seen.set(key, (seen.get(key) ?? 0) + 1); }
const lines = els.map(e => `${(e.role || '-').padEnd(9)} "${e.name}" -> ${target(e)}${seen.get(target(e)) > 1 ? ` (x${seen.get(target(e))}: add "nth" or "exact")` : ''} box=${e.box.join(',')}`);
fs.writeFileSync(`scratch/${name}.controls.txt`, lines.join('\n') + '\n');
const short = [...new Set(lines.filter(l => !l.startsWith('-')).map(l => l.replace(/ box=.*$/, '')))];
console.log('URL', page.url(), '\nTITLE', await page.title(), `\nVIEW ${view.w}x${view.h}`);
console.log(`--- CONTROLS (${short.length}, first 60) ---\n` + short.slice(0, 60).join('\n'));
if (full) console.log('--- ARIA ---\n' + aria + '\n--- ALL ---\n' + lines.join('\n'));
console.log(`FILES scratch/${name}.png  scratch/${name}.aria.yml  scratch/${name}.controls.txt (grep these; do not print them whole)`);
await b.close();

// node draw.mjs <jobs.json>   Draws each scene of a clip as numbered pictures in a browser without a window. No network, no packages.
// jobs.json: {fps, colours, fonts: {Display, Body}, more: [{for, file, letters}] (fonts for letters that these do not have), own: "file with more scenes" or null, scenes: [{dir, scene, args, w, h, dur, words: [[word, second]], clear}]}
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { pathToFileURL } from 'node:url';
const J = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), here = path.dirname(new URL(import.meta.url).pathname), t0 = Date.now();
if (!process.env.CHROMIUM) { console.error('MISSING Chromium: set CHROMIUM to its program file'); process.exit(1); }

// ---------- the browser, spoken to over two pipes ----------
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-scenes-'));
const chrome = spawn(process.env.CHROMIUM, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--remote-debugging-pipe', `--user-data-dir=${home}`, '--no-first-run', '--hide-scrollbars', '--mute-audio', '--disable-gpu', '--allow-file-access-from-files',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-extensions', '--disable-background-networking', '--disable-dev-shm-usage', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, ...(process.env.CHROMIUM_LIBS ? { LD_LIBRARY_PATH: process.env.CHROMIUM_LIBS } : {}) } });   // it opens only this kit's page and pictures that the kit saved again itself
for (const i of [3, 4]) chrome.stdio[i].on('error', () => {});
const open = new Map(); let id = 0, rest = Buffer.alloc(0), done = false;
chrome.on('exit', c => { if (!done) { console.error(`the browser stopped (${c})`); process.exit(1); } });
chrome.stdio[4].on('data', d => { rest = Buffer.concat([rest, d]); for (let i; (i = rest.indexOf(0)) >= 0;) { const m = JSON.parse(rest.subarray(0, i)); rest = rest.subarray(i + 1); const p = open.get(m.id); if (p) { open.delete(m.id); m.error ? p[1](Error(m.error.message)) : p[0](m.result); } } });
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const me = ++id, late = setTimeout(() => { open.delete(me); no(Error(`the browser did not answer ${method}`)); }, 60000); open.set(me, [v => { clearTimeout(late); ok(v); }, e => { clearTimeout(late); no(e); }]); chrome.stdio[3].write(JSON.stringify({ id: me, method, params, sessionId }) + '\0'); });
const run = async (s, code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text); return r.result.value; };

const lib = fs.readFileSync(path.join(here, 'scenes.js'), 'utf8').replace(/export const SCENES/, 'const SCENES'), own = J.own ? fs.readFileSync(J.own, 'utf8') : '';
const face = Object.entries(J.fonts).map(([n, f]) => `@font-face{font-family:${n};src:url(${pathToFileURL(path.resolve(f))});font-weight:100 900}`).join('')
  + (J.more || []).map(m => `@font-face{font-family:${m.for};src:url(${pathToFileURL(path.resolve(m.file))});font-weight:100 900;unicode-range:${[...m.letters].map(c => 'U+' + c.codePointAt(0).toString(16)).join()},U+200C-200D}`).join('');
const page = path.join(home, 'page.html'); fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}${face}</style><div id="w"></div>`);
const start = `(async () => { await Promise.all(${JSON.stringify(Object.keys(J.fonts))}.map(x => document.fonts.load('800 40px ' + x)).concat(${JSON.stringify((J.more || []).map(m => [m.for, m.letters]))}.map(([x, s]) => document.fonts.load('800 40px ' + x, s))));
  ${lib}\n${own}\n
  const P = ${JSON.stringify(J.colours)}, bare = s => s.toLowerCase().replace(/[^\\p{L}\\p{M}\\p{N}$']/gu, '');
  window.known = Object.keys(SCENES);
  window.show = async (j, t) => {
    const S = { W: j.w, H: j.h, dur: j.dur, P, at: (w, n = 1) => { const q = String(w).toLowerCase().split(' ').map(bare), W = j.words.map(x => bare(x[0])); for (let i = 0; i < W.length; i++) if (q.every((x, k) => W[i + k] === x) && !--n) return j.words[i][1]; throw Error('the words "' + w + '" are not said while the scene "' + j.scene + '" is on. Said then: ' + W.join(' ')); } };
    document.getElementById('w').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="' + j.w + '" height="' + j.h + '" viewBox="0 0 ' + j.w + ' ' + j.h + '">' + SCENES[j.scene](t, j.args || {}, S) + '</svg>';
    await Promise.all([...document.querySelectorAll('image')].map(x => x.decode()));
  }; })()`;
const tab = async () => {
  const { targetId } = await send('Target.createTarget', { url: pathToFileURL(page).href, newWindow: true }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false }, s); await send('Emulation.setFocusEmulationEnabled', { enabled: true }, s);
  for (let i = 0; i < 100 && await run(s, `document.readyState === 'complete' && !!document.getElementById('w')`).catch(() => false) !== true; i++) await new Promise(r => setTimeout(r, 50));
  await run(s, start); return s;
};
let failed = 0;
try {
  const tabs = await Promise.all(Array.from({ length: Math.max(2, Math.min(4, os.cpus().length - 1)) }, tab)), known = await run(tabs[0], 'window.known'), todo = [];
  for (const j of J.scenes) { if (!known.includes(j.scene)) throw Error(`no scene "${j.scene}". The scenes: ${known.join(', ')}`); fs.rmSync(j.dir, { recursive: true, force: true }); fs.mkdirSync(j.dir, { recursive: true }); }
  for (const clear of [false, true]) {
    for (const s of tabs) await send('Emulation.setDefaultBackgroundColorOverride', clear ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {}, s);
    for (const j of J.scenes) if (!!j.clear === clear) for (let i = 0; i < Math.round(j.dur * J.fps); i++) todo.push([j, i]);
    await Promise.all(tabs.map(async s => { for (let x; (x = todo.shift());) { const [j, i] = x; await run(s, `window.show(${JSON.stringify(j)}, ${i / J.fps})`);
      const r = await send('Page.captureScreenshot', { ...(clear ? { format: 'png' } : { format: 'jpeg', quality: 94 }), clip: { x: 0, y: 0, width: j.w, height: j.h, scale: 1 }, optimizeForSpeed: true }, s);
      fs.writeFileSync(path.join(j.dir, `${String(i).padStart(5, '0')}.${clear ? 'png' : 'jpg'}`), Buffer.from(r.data, 'base64')); } }));
  }
  for (const j of J.scenes) if (j.scene !== 'tag') for (const u of [.4, .75]) {          // a word that the edge cuts is the maker's mistake: say which one
    await run(tabs[0], `window.show(${JSON.stringify(j)}, ${j.dur * u})`);
    const cut = await run(tabs[0], `[...document.querySelectorAll('text')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 2 && (b.left < 6 || b.right > ${j.w - 6}) && +(e.getAttribute('opacity') || 1) > .3; }).map(e => e.textContent)`);
    if (cut.length) console.log(`WARN scene ${j.scene}: the edge cuts "${cut.join('", "')}". Use shorter words`);
  }
  console.log(`${J.scenes.length} scenes drawn in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} catch (e) { console.error('scene:', e.message); failed = 1; }
done = true; chrome.kill(); await new Promise(r => chrome.once('exit', r)); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); process.exit(failed);

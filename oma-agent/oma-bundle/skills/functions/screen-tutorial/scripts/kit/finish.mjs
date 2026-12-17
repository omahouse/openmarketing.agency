// Burn step chips + captions on top of the exported video (after zoom), via HTML-rendered PNGs.
// usage: node finish.mjs <demo>
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { chromium } from 'playwright';
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const demo = process.argv[2];
const vid = `videos/${demo}.mp4`, out = `videos/${demo}.final.mp4`;
const steps = JSON.parse(fs.readFileSync(`demos/${demo}.steps.json`, 'utf8'));
const caps = fs.existsSync(`demos/${demo}.captions.json`) ? JSON.parse(fs.readFileSync(`demos/${demo}.captions.json`, 'utf8')) : [];
const scenes = JSON.parse(fs.readFileSync(`demos/${demo}.scenes.json`, 'utf8'));
const ts = s => { const [h, m, r] = s.split(':'); const [sec, ms] = r.split(','); return +h * 3600 + +m * 60 + +sec + +ms / 1000; };
const cues = fs.readFileSync(`videos/${demo}.srt`, 'utf8').trim().split(/\n\n+/).map((b, i) => {
  const l = b.split('\n'); const [a, z] = l[1].split(' --> ');
  return { i, start: ts(a), end: ts(z), text: l.slice(2).join(' '), scene: scenes.filter(s => s.text)[i]?.scene };
}).map(c => { const w = caps.find(x => x.scene === c.scene); return w ? { ...c, text: w.text, at: w.at } : c;
});
const say = fs.existsSync(`demos/${demo}.say.json`) ? JSON.parse(fs.readFileSync(`demos/${demo}.say.json`, 'utf8')) : {};
const display = t => Object.entries(say).reduce((a, [k, v]) => a.split(k).join(v), t);
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// split long captions into ≤ 2 lines of ~42 chars, timed by share of characters
function chunks(c) {
  const sents = (caps.length ? c.text : display(c.text)).match(/[^.!?]+[.!?]+/g) || [display(c.text)]; const parts = []; let cur = '';
  for (const w of sents.map(x => x.trim())) { if ((cur + ' ' + w).trim().length > 90 && cur) { parts.push(cur.trim()); cur = w; } else cur += ' ' + w; }
  if (cur.trim()) parts.push(cur.trim());
  const total = parts.reduce((n, p) => n + p.length, 0); let t = c.start;
  return parts.map(p => { const d = (c.end - c.start) * p.length / total; const r = { start: t, end: t + d, text: p }; t += d; return r; });
}
const items = [];
for (const c of cues) {
  for (const k of chunks(c)) items.push({ ...k, chip: steps[c.scene] || '', at: c.at || 'bottom' });
}
fs.mkdirSync(`.argo/${demo}/burn`, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [n, it] of items.entries()) {
  await p.setContent(`<html><head><meta charset="utf-8"><style>
  body{margin:0;width:1920px;height:1080px;background:transparent;font-family:Inter,Helvetica,Arial,sans-serif}
  .chip{position:absolute;top:14px;left:76px;background:#fff;color:#4c1d95;font-weight:700;font-size:28px;padding:8px 20px;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.25)}
  .cap{position:absolute;bottom:110px;left:50%;transform:translateX(-50%);max-width:1500px;text-align:center;background:rgba(17,17,17,.82);color:#fff;font-size:40px;line-height:1.3;padding:16px 30px;border-radius:14px}
  </style></head><body>${it.chip ? `<div class="chip">${esc(it.chip)}</div>` : ''}<div class="cap" style="${it.at === 'top' ? 'top:96px;bottom:auto' : ''}">${esc(it.text)}</div></body></html>`);
  await p.screenshot({ path: `.argo/${demo}/burn/${n}.png`, omitBackground: true });
}
await b.close();
const args = ['-y', '-loglevel', 'error', '-i', vid];
items.forEach((_, n) => args.push('-i', `.argo/${demo}/burn/${n}.png`));
let chain = '', last = '0:v';
items.forEach((it, n) => { const o = n === items.length - 1 ? 'vout' : `v${n}`;
  chain += `[${last}][${n + 1}:v]overlay=0:0:enable='between(t,${it.start.toFixed(2)},${it.end.toFixed(2)})'[${o}];`; last = o; });
args.push('-filter_complex', chain.slice(0, -1), '-map', '[vout]', '-map', '0:a', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-c:a', 'copy', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
console.log('wrote', out, items.length, 'caption cards');

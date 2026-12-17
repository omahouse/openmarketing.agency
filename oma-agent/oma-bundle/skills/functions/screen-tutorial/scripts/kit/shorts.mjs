// 9:16 short from the same take: hook band on top, the zoomed screen in the middle, big captions below.
// usage: node shorts.mjs plans/<id>.json   -> videos/<id>.short.mp4
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { chromium } from 'playwright'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const id = plan.id;
const src = `videos/${id}.mp4`, out = `videos/${id}.short.mp4`, dir = `.argo/${id}/short`;
fs.mkdirSync(dir, { recursive: true });
const ts = s => { const [h, m, r] = s.split(':'); const [sec, ms] = r.split(','); return +h * 3600 + +m * 60 + +sec + +ms / 1000; };
const said = plan.scenes.filter(s => s.say);
const cues = fs.readFileSync(`videos/${id}.srt`, 'utf8').trim().split(/\n\n+/).map((b, i) => { const l = b.split('\n'); const [a, z] = l[1].split(' --> '); return { start: ts(a), end: ts(z), text: said[i]?.say ?? l.slice(2).join(' '), chip: said[i]?.chip ?? '' }; });
// skip the intro scene: the hook band replaces it
const off = cues.length > 1 ? cues[1].start - 0.2 : 0; cues.shift(); for (const c of cues) { c.start -= off; c.end -= off; }
// captions: 3–5 word groups, timed by share of characters (short-form style)
const items = [];
for (const c of cues) {
  const w = c.text.split(/\s+/); const groups = []; for (let i = 0; i < w.length; i += 4) groups.push(w.slice(i, i + 4).join(' '));
  const total = groups.reduce((n, g) => n + g.length, 0); let t = c.start;
  for (const g of groups) { const d = (c.end - c.start) * g.length / total; items.push({ start: t, end: t + d, text: g, chip: c.chip }); t += d; }
}
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
const css = `body{margin:0;width:1080px;height:1920px;font-family:Inter,Helvetica,Arial,sans-serif}`;
await p.setContent(`<html><head><meta charset="utf-8"><style>${css}
 body{background:linear-gradient(160deg,#1e1b4b,#4c1d95)}
 .k{position:absolute;top:250px;width:100%;text-align:center;color:#c4b5fd;font-weight:700;letter-spacing:5px;font-size:34px}
 .h{position:absolute;top:310px;left:70px;right:70px;text-align:center;color:#fff;font-weight:800;font-size:78px;line-height:1.08}
 </style></head><body><div class="k">${esc((plan.kicker ?? 'TUTORIAL').toUpperCase())}</div><div class="h">${esc(plan.hook ?? plan.title)}</div></body></html>`);
await p.screenshot({ path: `${dir}/bg.png` });
for (const [n, it] of items.entries()) {
  await p.setContent(`<html><head><meta charset="utf-8"><style>${css} body{background:transparent}
   .c{position:absolute;top:1400px;left:60px;right:60px;text-align:center;color:#fff;font-weight:800;font-size:72px;line-height:1.1;text-shadow:0 4px 18px rgba(0,0,0,.5)}
   .s{position:absolute;top:1640px;width:100%;text-align:center}.s span{background:#fff;color:#4c1d95;font-weight:700;font-size:36px;padding:10px 24px;border-radius:14px}
   </style></head><body><div class="c">${esc(it.text)}</div>${it.chip ? `<div class="s"><span>${esc(it.chip)}</span></div>` : ''}</body></html>`);
  await p.screenshot({ path: `${dir}/c${n}.png`, omitBackground: true });
}
await b.close();
// screen: crop the padded frame's inner area a bit tighter, scale to 1040 wide, rounded look via the bg
const args = ['-y', '-loglevel', 'error', '-loop', '1', '-i', `${dir}/bg.png`, '-ss', off.toFixed(2), '-i', src];
items.forEach((_, n) => args.push('-i', `${dir}/c${n}.png`));
let fc = `[1:v]crop=ih*0.92*4/3:ih*0.92,scale=1040:-2[scr];[0:v][scr]overlay=(W-w)/2:560:shortest=1[v0];`;
items.forEach((it, n) => { fc += `[v${n}][${n + 2}:v]overlay=0:0:enable='between(t,${it.start.toFixed(2)},${it.end.toFixed(2)})'[v${n + 1}];`; });
args.push('-filter_complex', fc.slice(0, -1), '-map', `[v${items.length}]`, '-map', '1:a', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
console.log('wrote', out);

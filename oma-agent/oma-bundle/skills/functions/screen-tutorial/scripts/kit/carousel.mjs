// V7 step carousel (9:16): one card per step with a big number, the action, and the step itself.
// Default: each card plays its step from the clean take, with a follow camera and the drawn cursor (nothing holds still).
// --stills: each card shows a still of the step's first control instead (slide exports). The voice is the tutorial's narration.
// usage: node carousel.mjs plans/<id>.json --look looks/<brand> [--stills]
import { bin } from './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
import { planCamera, frameInner } from './lib/camera.mjs';
import { captionGroups } from './lib/captions.mjs';
import { backdropColors, readable, alphaFor } from './lib/look.mjs';
import { needSpeedPass } from './lib/guard.mjs';
import { typeSet, installFonts } from './lib/type.mjs';
import { ctaAddress } from './lib/address.mjs';
import { takeView } from './lib/view.mjs';
const args = process.argv.slice(2); const flag = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const plan = JSON.parse(fs.readFileSync(args[0], 'utf8')); const id = plan.id; const lookDir = flag('look');
const look = JSON.parse(fs.readFileSync(path.join(lookDir, 'look.json'), 'utf8')); const P = look.palette; const hi = P.highlight ?? P.accent;
const ctaUrl = ctaAddress(plan, look); // never a local address (lib/address.mjs)
const A = `.argo/${id}`; const KIT = process.cwd(); const W = 1080, H = 1920;
const sh = (c, a, o = {}) => execFileSync(c, a, { stdio: 'pipe', ...o });
const r2 = v => Math.round(v * 100) / 100; const r3 = v => Math.round(v * 1000) / 1000; const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const timing = JSON.parse(fs.readFileSync(`${A}/.timing.json`, 'utf8'));
const report = JSON.parse(fs.readFileSync(`${A}/scene-report.json`, 'utf8'));
const log = JSON.parse(fs.readFileSync(`.argo/${id}.input.json`, 'utf8'));
needSpeedPass(plan, log, args); // a real wait of 4 s or more plays from the speed pass, never as a still
const off = (() => { const o = log.marks.filter(m => timing[m.scene] != null).map(m => timing[m.scene] - m.t).sort((a, b) => a - b); return o[o.length >> 1] ?? 0; })();
const narrEnd = report.totalDurationMs / 1000; const D = r2(narrEnd + 2.4);
const scenes = plan.scenes.map((s, i) => ({ ...s, t0: (timing[s.scene] ?? 0) / 1000, t1: (timing[plan.scenes[i + 1]?.scene] ?? narrEnd * 1000) / 1000 }));
const steps = scenes.filter(s => s.chip);

const out = `renders/${id}/step-carousel`; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.dirname(out), { recursive: true });
sh(bin('hyperframes', path.join(KIT, 'motion')), ['init', path.resolve(out), '--skip-skills', '--skill=hyperframes'], { cwd: path.join(KIT, 'motion') });
fs.mkdirSync(`${out}/assets/fonts`, { recursive: true });
fs.copyFileSync(`${A}/narration-aligned.wav`, `${out}/assets/narration.wav`);
const T = typeSet(look, lookDir); const fontCss = installFonts(T, `${out}/assets/fonts`); // the look's type set (lib/type.mjs)
const fd = T.title.stack, fb = T.ui.stack, fc = T.caption.stack, TW = T.title.weight, CW = T.caption.weight;

// per step: crop box = the scene's zoom box, else the box around its clicks, padded; still = the scene's last moment
const { w: VW, h: VH } = takeView(log, plan), DSF = 2; const ASPECT = 872 / 400; // the take's page (lib/view.mjs)
const takeDur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${A}/video.mp4`]).toString());
steps.forEach((s, i) => {
  const inScene = e => e.t + off >= s.t0 * 1000 && e.t + off < s.t1 * 1000;
  const z = log.zooms.find(inScene); const all = log.clicks.filter(inScene);
  // the card teaches the step's first control: crop around the first click and the clicks that follow it within 1.2 s (a drag, a quick pair)
  const cl = all.slice(0, 1); for (let k = 1; k < all.length && (all[k].release || all[k].t - all[k - 1].t <= 1200); k++) cl.push(all[k]);
  let box = z ? { ...z.box } : cl.length ? (() => { const xs = cl.map(c => c.x), ys = cl.map(c => c.y); return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }; })() : { x: 0, y: 0, width: VW, height: VH };
  // target aspect 16:10, at least 420 css px wide, padded
  let w = Math.max(box.width + 260, 560), h = Math.max(box.height + 160, w / ASPECT); w = Math.max(w, h * ASPECT);
  w = Math.min(w, VW); h = Math.min(h, VH);
  let x = box.x + box.width / 2 - w / 2, y = box.y + box.height / 2 - h / 2; x = Math.max(0, Math.min(VW - w, x)); y = Math.max(0, Math.min(VH - h, y));
  const t = Math.min(takeDur - 0.15, Math.max(s.t0 + 0.5, s.t1 - 0.35));
  const c0 = cl[0] ?? (z ? { x: z.box.x + z.box.width / 2, y: z.box.y + z.box.height / 2 } : null);
  s.mark = c0 ? { x: (c0.x - x) / w, y: (c0.y - y) / h } : null;
  s.img = `step${i}.png`; s.imgA = `step${i}a.png`;
  const crop = `crop=${Math.round(w * DSF)}:${Math.round(h * DSF)}:${Math.round(x * DSF)}:${Math.round(y * DSF)},scale=1840:-2:flags=lanczos`;
  sh('ffmpeg', ['-y', '-v', 'error', '-ss', String(t), '-i', `${A}/video.mp4`, '-frames:v', '1', '-vf', crop, `${out}/assets/${s.img}`]);
  // before -> after: the same crop at the step's start; kept only when the step visibly changes it (PSNR < 30)
  const tA = Math.min(takeDur - 0.15, s.t0 + 0.25);
  sh('ffmpeg', ['-y', '-v', 'error', '-ss', String(tA), '-i', `${A}/video.mp4`, '-frames:v', '1', '-vf', crop, `${out}/assets/${s.imgA}`]);
  const ps = spawnSync('ffmpeg', ['-v', 'info', '-i', `${out}/assets/${s.imgA}`, '-i', `${out}/assets/${s.img}`, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr ?? ''; // ffmpeg prints PSNR on stderr
  const m = (ps.match(/average:([\d.inf]+)/) ?? [])[1]; s.change = m && m !== 'inf' ? parseFloat(m) < 30 : false;
  if (!s.change) { fs.rmSync(`${out}/assets/${s.imgA}`); s.imgA = null; }
});
const last = steps[steps.length - 1];
sh('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.min(takeDur - 0.15, Math.max(last.t1 - 0.3, last.t0))), '-i', `${A}/video.mp4`, '-frames:v', '1', '-vf', 'scale=1840:-2', `${out}/assets/final.png`]);

// live cards: the take plays inside each card; one follow camera for the whole take, sliced per card
const LIVE = !args.includes('--stills'); const FPS = 30; const SW = 872, SH = 400;
const readFs = [...log.clicks.map(c => c.fs), ...log.typing.map(c => c.fs)].filter(Boolean).sort((x, y) => x - y);
const readFont = readFs.length ? readFs[Math.floor(0.25 * (readFs.length - 1))] : 15; const kShot = Math.max(872 / VW, 400 / VH);
const cam = LIVE ? planCamera(log, timing, { fps: FPS, durationMs: Math.round(D * 1000), vw: VW, vh: VH, minA: readFs.length ? 22 / (readFont * kShot) : undefined, autoZoom: 1, typeZoom: 1, follow: true, followZoom: 1.9, viewW: VW, maxGain: 1.5, autoGain: 1.1, typeGain: 1.25 }) : null;
if (LIVE) fs.copyFileSync(`${A}/video.mp4`, `${out}/assets/take.mp4`);
const win = (s, i) => ({ a: r2(Math.max(0, s.t0 - 0.2)), b: r2((steps[i + 1]?.t0 ?? D) + 0.25) });
// a Done card shows the finished work, not the last cursor spot: a fixed view over every action point of the steps, with a slow push
const workBox = (() => {
  const inner = log.marks.slice(1, -1).map(m => m.t), t0 = inner[0] ?? 0, t1 = log.marks[log.marks.length - 1]?.t ?? Infinity;
  // canvas apps (drags): the work is where things were drawn, so fit the drags. Form apps: the work changes the page, so show the page.
  const cs = log.clicks.filter(p => p.t >= t0 && p.t < t1), pts = cs.flatMap((c, k) => (c.release ? [cs[k - 1], c].filter(Boolean) : []));
  if (pts.length < 2) return { x: 0, y: 0, w: VW, h: VH };
  const x0 = Math.min(...pts.map(p => p.x)) - 160, x1 = Math.max(...pts.map(p => p.x)) + 160, y0 = Math.min(...pts.map(p => p.y)) - 120, y1 = Math.max(...pts.map(p => p.y)) + 120;
  return { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(VW, x1) - Math.max(0, x0), h: Math.min(VH, y1) - Math.max(0, y0) };
})();
function overview(a, b) {
  const k = frameInner({ a: 1, fx: VW / 2, fy: VH / 2 }, { x: 0, y: 0, w: SW, h: SH }, VW, VH, 'cover').s; // base cover scale
  const a0 = Math.max(1, Math.min(SW / (workBox.w * k), SH / (workBox.h * k), 1.8)), cx = workBox.x + workBox.w / 2, cy = workBox.y + workBox.h / 2;
  const res = []; for (let t = a; t < b; t += 1 / FPS) { const f = { a: a0 * (1 + 0.04 * (t - a) / Math.max(1, b - a)), fx: cx, fy: cy }; const tr = frameInner(f, { x: 0, y: 0, w: SW, h: SH }, VW, VH, 'cover'); res.push([r3(t), r2(tr.x), r2(tr.y), Math.round(tr.s * 10000) / 10000]); }
  return res;
}
function cardCam(i, a, b) {
  const res = [], cur = []; let lc = null, lu = null;
  for (let k = Math.max(0, Math.floor(a * FPS)); k < Math.min(cam.frames.length, Math.ceil(b * FPS)); k++) {
    const f = cam.frames[k], tr = frameInner(f, { x: 0, y: 0, w: SW, h: SH }, VW, VH, 'cover'), t = r3(k / FPS);
    const v = [t, r2(tr.x), r2(tr.y), Math.round(tr.s * 10000) / 10000];
    if (!lc || Math.abs(v[1] - lc[1]) > 0.04 || Math.abs(v[2] - lc[2]) > 0.04 || Math.abs(v[3] - lc[3]) > 0.00005) { res.push(v); lc = v; }
    const u = [t, f.cx, f.cy, f.rot, f.cs, f.op];
    if (!lu || u.slice(1).some((x, j) => Math.abs(x - lu[j + 1]) > 0.05)) { cur.push(u); lu = u; }
  }
  if (/^Done/i.test(steps[i].chip)) return { res: overview(a, b), cur: [[a, 0, 0, 0, 1, 0]], rips: [] };
  return { res, cur, rips: cam.ripples.filter(r => r.t >= a && r.t < b) };
}
const CC = LIVE ? steps.map((s, i) => { const w = win(s, i); return { ...w, ...cardCam(i, w.a, w.b) }; }) : [];
const CURSOR = '<svg viewBox="0 0 24 24"><path d="M5 3 L5 19 L9 15 L12 22 L15 20.5 L11.5 14 L18 14 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const shot = (s, i) => LIVE
  ? `<div class="shot"><div class="ct" id="ct${i}"><video id="v${i}" class="clip" src="assets/take.mp4" data-start="${CC[i].a}" data-duration="${r2(CC[i].b - CC[i].a)}" data-media-start="${CC[i].a}" data-track-index="${20 + i}" muted playsinline></video>${CC[i].rips.map((r, k) => `<div class="rp" id="rp${i}_${k}" style="left:${r.x}px;top:${r.y}px"></div>`).join('')}<div class="cu" id="cu${i}">${CURSOR}</div></div></div>`
  : `<div class="shot"><img id="im${i}" src="assets/${s.img}" alt="">${s.imgA ? `<img class="before" id="ia${i}" src="assets/${s.imgA}" alt="">` : ''}${s.mark ? `<div class="mk" id="mk${i}" style="left:${(s.mark.x * 100).toFixed(1)}%;top:${(s.mark.y * 100).toFixed(1)}%"></div>` : ''}</div>`;
// captions under the card: most feed viewers watch with the sound off
if (!fs.existsSync(`${A}/words.json`)) sh('.venv/bin/python', ['-I', 'words.py', `${A}/narration-aligned.wav`, `${A}/words.json`]);
const groups = captionGroups({ plan, look, words: JSON.parse(fs.readFileSync(`${A}/words.json`, 'utf8')), narrEnd, maxChars: 30, maxWords: 6 });
const capG = groups.map((g, i) => ({ words: g, s: Math.max(0.6, g[0].s - 0.06), e: Math.min(g[g.length - 1].e + 0.45, groups[i + 1] ? groups[i + 1][0].s - 0.07 : D) })).filter(g => g.e - g.s > 0.35);
const caps = capG.map((g, i) => `<div class="cg clip" id="cg${i}" data-start="${r2(g.s)}" data-duration="${r2(Math.max(0.2, g.e - g.s))}" data-track-index="7"><div class="cgi">${g.words.map((w, j) => `<span id="w${i}_${j}">${esc(w.w)}</span>`).join(' ')}</div></div>`).join('');
const num = s => /^Step\s*(\d+)/i.test(s.chip) ? s.chip.match(/^Step\s*(\d+)/i)[1] : /^Tip/i.test(s.chip) ? '★' : '✓';
const label = s => s.chip.replace(/^(Step\s*\d+|Tip|Done)\s*·\s*/i, '');
const bd = look.backdrop ?? { base: P.gradient };
// text on the backdrop reaches 3.5 (large bold text) on its brightest spot; words not said yet reach 3.0
const BDS = backdropColors(bd, P), hiT = readable(hi, BDS, 3.5), aNext = alphaFor('#ffffff', BDS, 3.0, 0.55);
const cards = steps.map((s, i) => `
  <div class="card clip" id="c${i}" data-start="${r2(s.t0 - 0.2)}" data-duration="${r2((steps[i + 1]?.t0 ?? D) - s.t0 + 0.45)}" data-track-index="${2 + (i % 2)}"><div class="ci" id="ci${i}">
    <div class="top"><div class="n">${num(s)}</div><div class="of">${/^Step/i.test(s.chip) ? `of ${steps.filter(x => /^Step/i.test(x.chip)).length}` : /^Tip/i.test(s.chip) ? 'Tip' : 'Done'}</div></div>
    <div class="l">${esc(label(s))}</div>
    ${shot(s, i)}
  </div></div>`).join('');
const dots = steps.map((s, i) => `<i id="d${i}"></i>`).join('');
const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>${fontCss}
*{margin:0;padding:0;box-sizing:border-box} html,body{width:${W}px;height:${H}px;overflow:hidden;background:${(bd.base ?? P.gradient)[0]}}
#root{position:absolute;inset:0;overflow:hidden}
#bd{position:absolute;inset:0;background:${bd.type === 'flat' ? (bd.base ?? P.gradient)[0] : `linear-gradient(160deg,${(bd.base ?? P.gradient)[0]},${(bd.base ?? P.gradient)[1]})`}}
#hd{position:absolute;left:65px;right:192px;top:300px;color:#fff}
#hd .k{font:800 26px ${fb};letter-spacing:.16em;text-transform:uppercase;color:${hiT};margin-bottom:14px}
#hd .t{font:${TW} 72px/1.04 ${fd};letter-spacing:-0.02em;max-width:823px}
.card{position:absolute;left:60px;top:540px;width:960px;height:720px}
.ci{position:absolute;inset:0;background:#fff;border-radius:40px;box-shadow:0 40px 90px -20px rgba(0,0,0,.5);padding:44px 44px 0;overflow:hidden}
.top{display:flex;align-items:baseline;gap:16px} .n{font:${TW} 120px/1 ${fd};color:${P.primary};letter-spacing:-0.04em} .of{font:700 30px ${fb};color:#8a8a96}
.l{font:${TW} 54px/1.08 ${fd};color:${P.ink};letter-spacing:-0.02em;margin:14px 0 28px;max-width:860px}
.shot{position:absolute;left:44px;right:44px;bottom:44px;height:400px;border-radius:24px;overflow:hidden;border:2px solid ${P.border ?? '#e6e6ee'};background:#f6f6f9}
.shot img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;transform-origin:50% 50%}
.ct{position:absolute;left:0;top:0;width:${VW}px;height:${VH}px;transform-origin:0 0} .ct video{position:absolute;left:0;top:0;width:${VW}px;height:${VH}px}
.cu{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0} .cu svg{position:absolute;left:-6px;top:-4px;width:30px;height:30px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
.rp{position:absolute;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:4px solid ${P.primary};background:${P.primary}26;opacity:0}
.mk{position:absolute;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;border:5px solid ${P.primary};background:${P.primary}33}
#pre{position:absolute;left:60px;top:540px;width:960px} #pre .pl{font:800 30px ${fb};letter-spacing:.14em;text-transform:uppercase;color:${hiT};margin-bottom:18px} #pre img{width:960px;border-radius:32px;box-shadow:0 40px 90px -20px rgba(0,0,0,.5);border:2px solid rgba(255,255,255,.2)}
#dots{position:absolute;left:0;right:0;top:1296px;display:flex;justify-content:center;gap:14px} #dots i{display:block;width:14px;height:14px;border-radius:7px;background:rgba(255,255,255,.35)}
#fin{position:absolute;left:60px;top:560px;width:960px;color:#fff;text-align:center}
#fin img{width:960px;border-radius:32px;box-shadow:0 40px 90px -20px rgba(0,0,0,.5)} #fin .c{font:${TW} 60px/1.08 ${fd};margin-top:46px} #fin .u{display:inline-block;margin-top:22px;font:700 32px ${fb};color:${hiT};padding:10px 26px;border:2px solid ${hiT}66;border-radius:40px}
#caps{position:absolute;left:60px;width:960px;top:1370px;height:330px} .cg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.cgi{font:${CW} 64px/1.12 ${fc};color:#fff;text-align:center;letter-spacing:-0.015em;max-width:900px} .cgi span{opacity:${aNext}} .cgi span.on,.cgi span.done{opacity:1} .cgi span.on{color:${hiT}}
#bar{position:absolute;left:0;bottom:0;height:8px;width:100%;background:${hi};transform-origin:0 50%}
</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
  <div id="bd"></div>
  <div id="hd"><div class="k">${esc(plan.kicker ?? look.brand)}</div><div class="t">${esc(plan.hook ?? plan.title)}</div></div>
  <div id="pre" class="clip" data-start="0.4" data-duration="${r2(steps[0].t0 - 0.2)}" data-track-index="6"><div class="pi"><div class="pl">What you will make</div><img src="assets/final.png" alt=""></div></div>
  ${cards}
  <div id="dots">${dots}</div>
  <div id="fin" class="clip" data-start="${r2(D - 2.6)}" data-duration="2.6" data-track-index="5"><div class="fi"><img src="assets/final.png" alt=""><div class="c">${esc(look.cta?.text ?? 'Try it today')}</div>${ctaUrl ? `<div class="u">${esc(ctaUrl)}</div>` : ''}</div></div>
  <div id="caps">${caps}</div>
  <div id="bar"></div>
  <audio id="vo" src="assets/narration.wav" data-start="0" data-duration="${r2(narrEnd)}" data-track-index="10" data-volume="1"></audio>
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true }); const D = ${D};
tl.from('#hd .k', { y: 20, opacity: 0, duration: .5, ease: 'expo.out' }, .1);
tl.from('#hd .t', { y: 50, opacity: 0, duration: .8, ease: 'expo.out' }, .2);
${capG.map((g, i) => `tl.from('#cg${i} .cgi', { y: 16, opacity: 0, duration: .22, ease: 'power3.out' }, ${r2(g.s)});` + g.words.map((w, j) => `tl.set('#w${i}_${j}', { className: 'on' }, ${r3(Math.max(g.s, w.s))}); tl.set('#w${i}_${j}', { className: 'done' }, ${r3(Math.min(g.e - 0.01, Math.max(w.e, (g.words[j + 1]?.s ?? w.e))))});`).join('')).join('\n')}
tl.fromTo('#bar', { scaleX: 0 }, { scaleX: 1, duration: D, ease: 'none' }, 0);
tl.from('#pre .pi', { y: 120, opacity: 0, rotationX: 20, transformPerspective: 1600, duration: .9, ease: 'expo.out' }, .5);
tl.fromTo('#pre img', { scale: 1 }, { scale: 1.06, duration: ${r2(steps[0].t0)}, ease: 'sine.inOut' }, .5);
tl.to('#pre .pi', { x: -1000, rotation: -4, duration: .4, ease: 'power3.in' }, ${r2(steps[0].t0 - 0.6)});
${steps.map((s, i) => {
  const tin = s.t0 - 0.2, tout = (steps[i + 1]?.t0 ?? (D - 2.6)) - 0.2, hold = tout - tin;
  return [
    `tl.fromTo('#ci${i}', { x: 1000, y: 0, rotation: 4 }, { x: 0, y: 0, rotation: 0, duration: .55, ease: 'expo.out' }, ${r2(tin)});`,
    LIVE ? [`tl.set('#ct${i}', { transformOrigin: '0 0' }, ${r2(tin)});`,
      `for (const f of ${JSON.stringify(CC[i].res)}) tl.set('#ct${i}', { x: f[1], y: f[2], scale: f[3] }, f[0]);`,
      `for (const c of ${JSON.stringify(CC[i].cur)}) tl.set('#cu${i}', { x: c[1], y: c[2], rotation: c[3], scale: c[4], opacity: c[5] }, c[0]);`,
      ...CC[i].rips.map((r, k) => `tl.fromTo('#rp${i}_${k}', { scale: .2, opacity: .9 }, { scale: 1.7, opacity: 0, duration: .6, ease: 'power3.out', immediateRender: false }, ${r2(r.t)});`)].join('\n')
    : `tl.fromTo('#im${i}', { scale: 1.0 }, { scale: 1.1, duration: ${r2(Math.max(1, hold))}, ease: 'sine.inOut' }, ${r2(tin)});`,
    !LIVE && s.imgA ? `tl.fromTo('#ia${i}', { scale: 1.0, opacity: 1 }, { scale: 1.05, duration: ${r2(Math.max(0.6, hold * 0.45))}, ease: 'sine.inOut' }, ${r2(tin)}); tl.to('#ia${i}', { opacity: 0, duration: .5, ease: 'power2.inOut' }, ${r2(tin + Math.max(0.6, hold * 0.45))});` : '',
    !LIVE && s.mark ? `tl.fromTo('#mk${i}', { scale: .4, opacity: 0 }, { scale: 1.25, opacity: 1, duration: .5, ease: 'expo.out' }, ${r2(tin + 0.7)}); tl.to('#mk${i}', { keyframes: [${Array.from({ length: Math.max(1, Math.floor((hold - 1.4) / 1.3)) }, () => '{ scale: 1, opacity: .55, duration: .65, ease: "sine.inOut" }, { scale: 1.25, opacity: 1, duration: .65, ease: "sine.inOut" }').join(', ')}] }, ${r2(tin + 1.2)});` : '',
    `tl.from('#ci${i} .l', { y: 24, opacity: 0, duration: .45, ease: 'expo.out' }, ${r2(tin + 0.15)});`,
    `tl.to('#ci${i}', { x: -1000, rotation: -4, duration: .4, ease: 'power3.in' }, ${r2(tout)});`,
    `tl.to('#d${i}', { width: 42, backgroundColor: '${hi}', duration: .3, ease: 'expo.out' }, ${r2(tin)});`,
    `tl.to('#d${i}', { width: 14, backgroundColor: 'rgba(255,255,255,.6)', duration: .3, ease: 'power2.out' }, ${r2(tout)});`,
  ].join('\n');
}).join('\n')}
tl.from('#fin .fi', { y: 80, opacity: 0, duration: .7, ease: 'expo.out' }, ${r2(D - 2.5)});
tl.to('#hd', { opacity: 0, duration: .3 }, ${r2(D - 2.7)}); tl.to('#dots', { opacity: 0, duration: .3 }, ${r2(D - 2.7)});
window.__timelines["main"] = tl; tl.seek(0);
</script></body></html>`;
fs.writeFileSync(`${out}/index.html`, html);
const mp4 = path.resolve(`videos/${id}.step-carousel.mp4`); const t0 = Date.now();
if (!args.includes('--no-render')) { execFileSync(bin('hyperframes', path.join(KIT, 'motion')), ['render', path.resolve(out), '-o', mp4, '--quiet'], { cwd: path.join(KIT, 'motion'), stdio: 'inherit', env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' } }); const tmp = mp4.replace(/\.mp4$/, '.raw.mp4'); fs.renameSync(mp4, tmp); execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', tmp, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]); fs.rmSync(tmp); console.log('rendered', mp4, Math.round((Date.now() - t0) / 1000) + 's'); }

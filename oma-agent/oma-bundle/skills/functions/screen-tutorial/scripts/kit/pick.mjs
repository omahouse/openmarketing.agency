// Format picker: measures the clean take and ranks the screen formats for the requested channels.
// Rules and thresholds: ../../references/format-fit.md. Every score comes with its reasons, so the agent can explain or overrule.
// usage: node pick.mjs plans/<id>.json --channels youtube,shorts [--intent teach|launch|release|reference|onboard]
//        [--look looks/<brand>] [--recent studio-card,vertical-stack] [--flaky] [--mobile] [--json]
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { FORMATS } from './formats.mjs';
import { takeView } from './lib/view.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const flag = k => args.includes(`--${k}`);
const plan = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const id = plan.id, A = `.argo/${id}`;
const channels = opt('channels', 'youtube,shorts').split(',').map(s => s.trim().toLowerCase());
const intent = opt('intent', plan.intent ?? 'teach');
const recent = (opt('recent', '') || '').split(',').filter(Boolean);
const lookDir = opt('look', null);
const read = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const log = read(`.argo/${id}.input.json`);
const { w: VW, h: VH } = takeView(log, plan); // the take's page, CSS px (lib/view.mjs)
const report = read(`${A}/scene-report.json`);
const take = fs.existsSync(`${A}/video.mp4`) ? `${A}/video.mp4` : null;
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
const r2 = v => (v == null ? null : Math.round(v * 100) / 100);

// ---------- signals ----------
const S = {};
S.steps = plan.scenes.filter(s => /^step/i.test(s.chip ?? '')).length;
const words = plan.scenes.map(s => s.say ?? '').join(' ').split(/\s+/).filter(Boolean).length;
S.duration = r2(report ? report.totalDurationMs / 1000 : words / 2.4);
const acts = plan.scenes.flatMap(s => s.actions ?? []);
// app waits: measured waitFor time from the take log (a fixed `wait` is pacing, not the app); plans without the log fall back to long explicit waits
S.waitsMs = log?.waits ? log.waits.filter(w => w.ms >= 1200).reduce((n, w) => n + w.ms, 0) : acts.filter(a => a.do === 'wait' && (a.ms ?? 0) >= 3000).reduce((n, a) => n + a.ms, 0);
S.typedChars = acts.filter(a => a.do === 'type').reduce((n, a) => n + (a.text?.length ?? 0), 0);
S.navigations = acts.filter(a => a.do === 'goto').length;

if (log) {
  const off = 0; // log times only; spreads do not need the take clock
  const marks = log.marks.map(m => m.t);
  const sceneOf = t => { let i = 0; while (i + 1 < marks.length && t >= marks[i + 1]) i++; return i; };
  const pts = [
    ...log.clicks.map(c => ({ t: c.t + off, x: c.x, y: c.y, rel: !!c.release })),
    ...log.typing.map(c => ({ t: c.t0, x: c.x, y: c.y })),
    ...log.zooms.map(z => ({ t: z.t, x: z.box.x + z.box.width / 2, y: z.box.y + z.box.height / 2 })),
  ].sort((a, b) => a.t - b.t);
  const jp = pts.filter(p => !p.rel);
  const jumps = jp.slice(1).map((p, i) => ({ dx: Math.abs(p.x - jp[i].x), dy: Math.abs(p.y - jp[i].y), same: sceneOf(p.t) === sceneOf(jp[i].t) }));
  S.jumpX_p90 = r2(q(jumps.filter(j => j.same).map(j => j.dx / VW), 0.9));
  S.jumpY_p90 = r2(q(jumps.filter(j => j.same).map(j => j.dy / VH), 0.9));
  const byScene = {}; pts.forEach(p => (byScene[sceneOf(p.t)] ??= []).push(p));
  // the view a step needs: the author's zoom box (+15%), or the span of the step's action points (+padding); intro and outro left out
  const inner = i => i > 0 && i < marks.length - 1;
  const needW = [], needH = [];
  // only what happens together must be seen together: a drag's press and release, and actions less than 1.2 s apart.
  // Actions further apart are a sequence; the camera moves between them.
  Object.entries(byScene).filter(([i]) => inner(+i)).forEach(([, a]) => {
    const groups = []; a.forEach((p, k) => { const g = groups[groups.length - 1]; if (g && (p.rel || p.t - a[k - 1].t <= 1200)) g.push(p); else groups.push([p]); });
    groups.filter(g => g.length > 1).forEach(g => { needW.push(Math.max(...g.map(p => p.x)) - Math.min(...g.map(p => p.x)) + 160); needH.push(Math.max(...g.map(p => p.y)) - Math.min(...g.map(p => p.y)) + 120); });
  });
  log.zooms.filter(z => inner(sceneOf(z.t))).forEach(z => { needW.push(z.box.width * 1.15); needH.push(z.box.height * 1.15); });
  S.needViewCss = needW.length ? Math.round(Math.max(...needW)) : null;
  S.needViewHCss = needH.length ? Math.round(Math.max(...needH)) : null;
  const sizes = [...log.clicks.filter(c => c.w).map(c => Math.min(c.w, c.h)), ...log.zooms.map(z => Math.min(z.box.width, z.box.height))];
  S.targetMinCss_p25 = sizes.length ? Math.round(q(sizes, 0.25)) : null;
  const content = (log.end ?? 1) - (marks[1] ?? 0);
  S.typingShare = r2(log.typing.reduce((n, c) => n + (c.t1 - c.t0), 0) / Math.max(1, content));
  const typeFs = log.typing.map(c => c.fs).filter(Boolean);
  S.typedFontCss = typeFs.length ? q(typeFs, 0.5) : null;
  // text the viewer must read: labels of clicked controls and typed text (icons have none)
  const readFs = [...log.clicks.map(c => c.fs), ...typeFs].filter(Boolean);
  S.readFontCss = readFs.length ? q(readFs, 0.25) : null;
  if (log.ui?.length) {
    S.textP10Css = q(log.ui.map(u => u.p10).filter(Boolean), 0.5);
    S.textMedCss = q(log.ui.map(u => u.med).filter(Boolean), 0.5);
    S.controls_med = q(log.ui.map(u => u.controls), 0.5);
    S.addresses = new Set(log.ui.map(u => (u.href || '').split('#')[0])).size;
  }
}
if (take) {
  const dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', take]).toString());
  const yavg = t => { const r = execFileSync('sh', ['-c', `ffmpeg -v info -ss ${t} -i "${take}" -frames:v 1 -vf scale=320:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG -f null - 2>&1 | grep -o 'YAVG=[0-9.]*' | head -1`]).toString(); return parseFloat(r.split('=')[1]); };
  const ys = [0.25, 0.5, 0.75].map(f => yavg(r2(dur * f))).filter(v => !Number.isNaN(v));
  S.uiLuma = ys.length ? Math.round(ys.reduce((a, b) => a + b, 0) / ys.length) : null;
  const ps = execFileSync('sh', ['-c', `ffmpeg -v info -ss 1 -i "${take}" -ss ${r2(dur - 0.4)} -i "${take}" -lavfi "[0:v]scale=320:180[a];[1:v]scale=320:180[b];[a][b]psnr" -frames:v 1 -f null - 2>&1 | grep -o 'average:[0-9.inf]*' | head -1`]).toString();
  S.startEndPsnr = r2(parseFloat(ps.split(':')[1]));
  S.visibleResult = S.startEndPsnr != null && S.startEndPsnr < 24;
}
S.flaky = flag('flaky'); S.mobile = flag('mobile');

// ---------- format geometry: output px per CSS px, and CSS width the viewer sees during a step ----------
const geo = {};
for (const [name, F] of Object.entries(FORMATS)) {
  const c = F.cam ?? {};
  let rest, step, type, frameW;
  if (F.mode === 'card') { rest = F.card.w / VW; step = rest * (c.autoZoom ?? 1.7); type = rest * (c.typeZoom ?? 2); frameW = F.W; }
  else {
    const bw = F.card.w, bh = F.card.h - (F.chrome ?? 0);
    const k = F.fit === 'cover' ? Math.max(bw / VW, bh / VH) : Math.min(bw / VW, bh / VH);
    if (c.follow) { rest = k * c.followZoom; step = rest * (c.autoGain ?? 1); type = rest * (c.typeGain ?? 1); }
    else { rest = k; step = k * (c.autoZoom ?? 1.6); type = k * (c.typeZoom ?? 1.9); }
    frameW = bw;
  }
  const frameH = F.mode === 'card' ? F.H : F.card.h - (F.chrome ?? 0);
  const maxView = c.follow ? Math.min(VW, frameW / rest) : VW, maxViewH = c.follow ? Math.min(VH, frameH / rest) : VH;
  geo[name] = { vertical: F.H > F.W, rest: r2(rest), step: r2(step), type: r2(type), stepViewCss: Math.round(Math.min(VW, frameW / step)), maxViewCss: Math.round(maxView), maxViewHCss: Math.round(maxViewH), frameW, frameH };
}
// legible: landscape seen in a ~1280 px player needs >= 15 output px; vertical seen on a phone needs >= 22 output px
const need = g => (g.vertical ? 22 : 15);

// ---------- rules ----------
const wantL = channels.some(c => ['youtube', 'x', 'linkedin', 'docs', 'help', 'email', 'site'].includes(c));
const wantV = channels.some(c => ['shorts', 'reels', 'tiktok', 'instagram', 'linkedin'].includes(c));
const slides = channels.some(c => ['tiktok', 'instagram', 'linkedin'].includes(c));
const docs = channels.some(c => ['docs', 'help', 'email'].includes(c));
const long = S.duration >= 300, short = S.duration <= 45;
const showcase = ['launch', 'release'].includes(intent), teach = ['teach', 'reference', 'onboard'].includes(intent);
const multiPage = (S.addresses ?? 1) >= 2 || S.navigations >= 2;

const out = [];
const rate = (name, base, rules, extra = {}) => {
  const g = geo[name] ?? null; let s = base; const why = [];
  for (const [ok, pts, text] of rules) if (ok) { s += pts; why.push(`${pts > 0 ? '+' : ''}${pts} ${text}`); }
  if (g) {
    const cutW = S.needViewCss && S.needViewCss > g.maxViewCss, cutH = S.needViewHCss && S.needViewHCss > g.maxViewHCss;
    if (cutW || cutH) { const k = g.vertical ? 3 : 2; s -= k; why.push(`-${k} a step needs ${S.needViewCss}×${S.needViewHCss}px of the app; this view shows at most ${g.maxViewCss}×${g.maxViewHCss}px: content is cut off`); }
    const scaleAtNeed = S.needViewCss ? Math.min(g.step, g.frameW / S.needViewCss, g.frameH / (S.needViewHCss ?? 1)) : g.step;
    const small = S.readFontCss ?? S.textMedCss ?? 99; // fall back to the median UI text, not the smallest hint text
    if (small < 99 && small * scaleAtNeed < need(g) * 0.9) { s -= 1; why.push(`-1 ${small}px read text shows at ${(small * scaleAtNeed).toFixed(1)}px in the widest step (needs ${need(g)}): zoom on text steps`); }
  }
  if (recent.includes(name)) { s -= 2; why.push('-2 used in a recent video'); }
  out.push({ format: name, fn: FORMATS[name]?.id ?? extra.fn, vertical: g ? g.vertical : extra.vertical, score: s, why, ...extra });
};

if (wantL) {
  rate('studio-card', 3, [[long, -1, 'long video: the frame costs pixels for many minutes'], [showcase && short, -1, 'launch clip: cinematic shows more energy']]);
  rate('browser-chrome', 2, [[multiPage, 2, 'the address changes during the task'], [docs, 1, 'help centre or docs'], [intent === 'onboard', 1, 'onboarding: shows where to go'], [showcase, -1, 'launch: the address adds little']]);
  rate('step-rail', 2, [[S.steps >= 3 && S.steps <= 9 && teach, 2, `${S.steps} clear steps to list`], [docs, 1, 'docs/email: matches the written steps'], [S.steps < 3 || S.steps > 9, -3, `${S.steps} steps: a rail needs 3–9`], [long, -1, 'long video: rail stays on screen too long'], [showcase, -2, 'launch: a step list reads as a manual']]);
  rate('full-bleed', 1, [[long, 3, `${Math.round(S.duration / 60)} min: largest UI for long viewing`], [(S.controls_med ?? 0) >= 60 || (S.textP10Css ?? 99) <= 11, 1, 'dense UI: every pixel helps'], [S.duration < 60, -1, 'short social clip: no frame looks plain']]);
  rate('cinematic', 0, [[showcase && short, 3, 'launch or release clip under 45 s'], [showcase && !short, 1, 'launch, but long: use the tilt for the intro only'], [channels.includes('x') || channels.includes('linkedin'), 1, 'X/LinkedIn feed: motion stops the scroll'], [teach && S.duration > 60, -3, 'how-to over 60 s: tilted text is hard to read']]);
}
if (wantV) {
  rate('vertical-stack', 3, [[(S.jumpX_p90 ?? 0) > 0.35, 1, 'actions far apart: the card keeps context']]);
  rate('vertical-follow', 2, [[S.jumpX_p90 != null && S.jumpX_p90 <= 0.3 && (S.needViewCss ?? 0) <= geo['vertical-follow'].maxViewCss * 0.8, 2, `work stays in one small area (needs ${S.needViewCss}px, jumps ${Math.round((S.jumpX_p90 ?? 0) * 100)}% of width)`], [(S.jumpX_p90 ?? 0) > 0.45, -3, `actions jump ${Math.round((S.jumpX_p90 ?? 0) * 100)}% of the width: whip pans, content cut off`], [(S.typingShare ?? 0) > 0.2, 1, 'typing-heavy: the view stays on the text']]);
  rate('vertical-card', 1, [[showcase, 2, 'teaser: shows the whole app first'], [S.duration > 45, -2, 'over 45 s: rest states are too small to read']]);
  if (slides || S.flaky) out.push({ format: 'step-carousel', fn: 'V7', vertical: true, shape: 'slides', score: 1 + (slides ? 2 : 0) + (S.flaky ? 3 : 0) + (S.visibleResult ? 1 : 0) + (S.steps < 3 ? -3 : 0) + (channels.every(c => c === 'shorts') ? -1 : 0) + (recent.includes('step-carousel') ? -2 : 0),
    why: [slides && '+2 TikTok/Instagram/LinkedIn: slides travel there', S.flaky && '+3 app is flaky on camera: stills are safe', S.visibleResult && '+1 the result is visible: open on it', S.steps < 3 && '-3 fewer than 3 steps', channels.every(c => c === 'shorts') && '-1 YouTube Shorts only: slideshow rule', recent.includes('step-carousel') && '-2 used in a recent video'].filter(Boolean) });
  if (S.waitsMs >= 3000) out.push({ format: 'speed-demo', fn: 'V11', vertical: true, score: S.typedChars > 0 ? 4 : 3, built: true, why: [`+${S.typedChars > 0 ? 4 : 3} ${Math.round(S.waitsMs / 1000)} s of real app waiting: speed-ramp it under an honest real-time badge`, `first: node speed.mjs plans/${plan.id}.json, then render plans/${plan.id}-fast.json`] });
  if (S.mobile) out.push({ format: 'phone-mockup', fn: 'V4', vertical: true, score: 3, built: false, why: ['+3 app has a real mobile layout', 'not built yet'] });
}
out.sort((a, b) => b.score - a.score);

// ---------- backdrop: keep the brand default unless the UI and the ground are too alike ----------
let backdrop = null;
if (lookDir && S.uiLuma != null) {
  const look = JSON.parse(fs.readFileSync(`${lookDir}/look.json`, 'utf8'));
  const lum = h => { const n = parseInt(h.slice(1), 16); return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
  const opts = Object.entries(look.backdrops ?? { default: look.backdrop }).map(([k, b]) => { const l = b.base.reduce((a, c) => a + lum(c), 0) / b.base.length; return { name: k, luma: Math.round(l), sep: r2(Math.abs(S.uiLuma - l) / 255) }; });
  const def = opts[0];
  const best = def.sep >= 0.3 ? def : [...opts].sort((a, b) => b.sep - a.sep)[0];
  backdrop = { pick: best.name, uiLuma: S.uiLuma, options: opts, why: best === def ? `brand default separates from the UI (${def.sep})` : `brand default is too close to the UI (${def.sep}); ${best.name} separates best (${best.sep})` };
}

// ---------- tuning hints ----------
const hints = [];
if (S.targetMinCss_p25 != null && S.targetMinCss_p25 < 32) hints.push(`small targets (${S.targetMinCss_p25}px): keep a zoom action on each icon click`);
if ((S.typingShare ?? 0) > 0.2) hints.push('typing-heavy: raise typeZoom (landscape 2.2, vertical typeGain 1.5)');
if (S.waitsMs >= 3000) hints.push(`${Math.round(S.waitsMs / 1000)} s of waiting: speed-ramp or cut it; never hold a spinner`);
if (S.duration > 90 && wantV) hints.push(`vertical over 90 s (${Math.round(S.duration)} s): cut a 30–45 s version with one task`);

const top = v => out.filter(o => o.vertical === v && !o.shape && o.built !== false)[0]?.format ?? null;
const car = out.find(o => o.shape === 'slides' && o.score >= 2)?.format ?? null;
const result = { id, channels, intent, signals: S, geometry: geo, ranked: out, pick: { landscape: wantL ? top(false) : null, vertical: wantV ? top(true) : null, slides: car }, backdrop, hints };
fs.writeFileSync(`videos/${id}.pick.json`, JSON.stringify(result, null, 2));
if (flag('json')) { console.log(JSON.stringify(result, null, 2)); process.exit(0); }
console.log(`signals ${JSON.stringify(S)}`);
for (const o of out) console.log(`${String(o.score).padStart(3)}  ${o.shape ?? (o.vertical ? '9:16' : '16:9')}  ${o.format}${o.built === false ? ' (not built)' : ''}\n       ${o.why.join('\n       ') || 'base'}`);
console.log(`pick  landscape=${result.pick.landscape}  vertical=${result.pick.vertical}  slides=${result.pick.slides}`);
if (backdrop) console.log(`backdrop ${backdrop.pick}: ${backdrop.why}`);
for (const h of hints) console.log(`hint  ${h}`);

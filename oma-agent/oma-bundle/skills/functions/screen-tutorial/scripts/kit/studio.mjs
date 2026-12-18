// Styled screen tutorial: clean take + brand look + format -> HyperFrames project -> MP4.
// usage: node studio.mjs plans/<id>.json --format <format> --look looks/<brand> [--backdrop <name>] [--style default] [--no-render]
// prints: the project, its length, zoom segments, caption groups and the style; then "rendered videos/<id>.<format>.mp4".
// The style (lib/style.mjs) comes from videos/<tutorial>.style.json, picked on the tutorial's first render and kept for
// its other formats; the plan may fix options ("style": {"caption": "box"}). --style default: the kit's base style.
// The take's page size comes from its log (lib/view.mjs).
import { bin } from './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { planCamera, frameCard, frameInner } from './lib/camera.mjs';
import { FORMATS } from './formats.mjs';
import { hostSpans, hostParts } from './lib/host.mjs';
import { captionGroups } from './lib/captions.mjs';
import { layoutOf } from './lib/layout.mjs';
import { rgb, over, worst, backdropColors, readable, alphaFor } from './lib/look.mjs';
import { needSpeedPass } from './lib/guard.mjs';
import { typeSet, installFonts } from './lib/type.mjs';
import { addressText, ctaAddress } from './lib/address.mjs';
import { takeView } from './lib/view.mjs';
import { styleFor, DEFAULT_STYLE } from './lib/style.mjs';

const args = process.argv.slice(2); const flag = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const planPath = args[0]; const plan = JSON.parse(fs.readFileSync(planPath, 'utf8')); const id = plan.id;
const fmtName = flag('format', 'studio-card'); const outName = fmtName + (flag('backdrop') ? '-' + flag('backdrop') : ''); const F = FORMATS[fmtName]; if (!F) throw new Error('unknown format ' + fmtName);
const lookDir = flag('look'); const look = JSON.parse(fs.readFileSync(path.join(lookDir, 'look.json'), 'utf8'));
// the tutorial's style (lib/style.mjs): picked once per tutorial, shared by its film and its Short; --style default = the base style
const ST = flag('style') === 'default' ? { key: 'default', ...DEFAULT_STYLE } : styleFor(plan).style;
const KIT = process.cwd(); const A = `.argo/${id}`; const FPS = 30;
const sh = (c, a, o = {}) => execFileSync(c, a, { stdio: o.quiet ? 'pipe' : 'inherit', ...o });
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- inputs
const timing = JSON.parse(fs.readFileSync(`${A}/.timing.json`, 'utf8'));
const report = JSON.parse(fs.readFileSync(`${A}/scene-report.json`, 'utf8'));
const log = JSON.parse(fs.readFileSync(`.argo/${id}.input.json`, 'utf8'));
const { w: VW, h: VH } = takeView(log, plan); // the take's page, CSS px (lib/view.mjs)
needSpeedPass(plan, log, args); // a real wait of 4 s or more plays from the speed pass, never as a still
const narrEnd = report.totalDurationMs / 1000;
const hostDir = flag('host'); if (F.host && !hostDir) throw new Error(fmtName + ' needs --host hf/<run>');
const OUTRO = 3.2; const D = r2(narrEnd + OUTRO);
const wordsPath = `${A}/words.json`;
if (!fs.existsSync(wordsPath)) sh('.venv/bin/python', ['-I', 'words.py', `${A}/narration-aligned.wav`, wordsPath]);
const words = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));

// ---------- camera
// follow formats may zoom out to fit an action, but never so far that the take's read text drops under 22 px (9:16) / 15 px (16:9)
const readFs = [...log.clicks.map(c => c.fs), ...log.typing.map(c => c.fs)].filter(Boolean).sort((x, y) => x - y);
const readFont = readFs.length ? readFs[Math.floor(0.25 * (readFs.length - 1))] : 15;
const kBase = F.mode === 'card' ? F.card.w / VW : ((F.fit ?? 'contain') === 'cover' ? Math.max(F.card.w / VW, F.card.h / VH) : Math.min(F.card.w / VW, F.card.h / VH));
// A format's follow numbers were set on a 1600x900 take. A take at another view (lib/view.mjs) keeps the same framing: the
// view width scales with the page that fits the card. A narrow take whose whole width already fits and reads well needs no
// automatic zoom-in (it would only cut the page's sides); the plan's own zoom actions still zoom.
const camOpts = { ...F.cam }; let holdWhole = false;
if (camOpts.follow && (VW !== 1600 || VH !== 900)) {
  const B = F.card, fitW = (vw, vh) => B.w / (F.mode === 'card' ? B.w / vw : ((F.fit ?? 'contain') === 'cover' ? Math.max(B.w / vw, B.h / vh) : Math.min(B.w / vw, B.h / vh)));
  camOpts.viewW = Math.round((camOpts.viewW ?? fitW(1600, 900)) * fitW(VW, VH) / fitW(1600, 900));
  const readsWhole = (F.H > F.W ? 22 : 15) <= readFont * kBase;
  // the whole narrow page fills the frame and reads well: hold it still, whole (no zoom, no creep, no slide to aim above
  // the captions), since any of these moves pushes a line of the page out of the frame; the cursor and the click marks
  // show each action
  if (fitW(VW, VH) >= VW * 0.98 && readsWhole) { Object.assign(camOpts, { followZoom: 1, autoGain: 1, typeGain: 1, maxGain: 1, creep: false }); holdWhole = true; }
}
const cam = planCamera(log, timing, { fps: FPS, durationMs: Math.round(D * 1000), vw: VW, vh: VH, minA: readFs.length ? (F.H > F.W ? 22 : 15) / (readFont * kBase) : undefined, ...camOpts });

// ---------- captions: written words timed by whisper words (lib/captions.mjs)
const big = ['big', 'big-low', 'band-top', 'host'].includes(F.captions);
const groups = captionGroups({ plan, look, words, narrEnd, big });
const INTRO_END = F.H > F.W ? 3.3 : 2.9; // the title or hook carries the first line; captions start when it leaves
const capG = groups.map((g, i) => ({ words: g, s: Math.max(INTRO_END, g[0].s - 0.06), e: Math.min(g[g.length - 1].e + 0.45, groups[i + 1] ? groups[i + 1][0].s - 0.07 : D) })).filter(g => g.e - g.s > 0.35 && g.words[0].scene !== plan.scenes[0].scene);

// ---------- steps (chips)
const steps = plan.scenes.filter(s => s.chip).map(s => ({ scene: s.scene, chip: s.chip, t: (timing[s.scene] ?? 0) / 1000 }));
const stepLabel = c => c.replace(/^(Step\s*\d+|Tip|Done)\s*·\s*/i, '');
const stepTag = c => (c.match(/^(Step\s*\d+|Tip|Done)/i) ?? [''])[0];

// ---------- project
const out = `renders/${id}/${outName}`; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.dirname(out), { recursive: true });
sh(bin('hyperframes', path.join(KIT, 'motion')), ['init', path.resolve(out), '--skip-skills', '--skill=hyperframes'], { cwd: path.join(KIT, 'motion'), quiet: true, env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' } , stdio: 'pipe' });
fs.mkdirSync(`${out}/assets/fonts`, { recursive: true });
// take: pad with the last frame to the film length; keyframe every 0.5 s for fast seeks
const takeSrc = `${A}/video.mp4`;
const takeDst = `${out}/assets/take.mp4`;
const takeCache = `${A}/take-padded.mp4`;
if (!fs.existsSync(takeCache)) sh('ffmpeg', ['-y', '-v', 'error', '-i', takeSrc, '-vf', `tpad=stop_mode=clone:stop_duration=${Math.ceil(D)},fps=${FPS}`, '-t', String(D + 0.5), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-g', '15', '-pix_fmt', 'yuv420p', '-an', takeCache]);
fs.copyFileSync(takeCache, takeDst);
fs.copyFileSync(`${A}/narration-aligned.wav`, `${out}/assets/narration.wav`);
for (const f of ['click.wav', 'whoosh.wav']) fs.copyFileSync(`sfx/${f}`, `${out}/assets/${f}`);
const music = hostDir && fs.existsSync(`${hostDir}/music.wav`);
if (hostDir) { fs.copyFileSync(`${hostDir}/host.mp4`, `${out}/assets/host.mp4`); if (music) fs.copyFileSync(`${hostDir}/music.wav`, `${out}/assets/bed.wav`); }
const T = typeSet(look, lookDir); const fontCss = installFonts(T, `${out}/assets/fonts`); // the look's type set (lib/type.mjs)
const logoFile = look.logo?.on_dark; if (logoFile) fs.copyFileSync(path.join(lookDir, logoFile), `${out}/assets/${logoFile}`);
const bdImg = look.backdrop?.image; if (bdImg) fs.copyFileSync(path.join(lookDir, bdImg), `${out}/assets/${bdImg}`);

// ---------- html parts
const P = look.palette; const hi = P.highlight ?? P.accent; const W = F.W, H = F.H; const C = F.card; const vert = H > W;
// hook-band: the title stays up while the card rises under it, so the title block lives in the band above the card
const BAND = F.intro === 'hook-band' && !hostDir ? { bottom: C.y - 40, top: vert ? 200 : 60 } : null;
// speed pass (speed.mjs): an honest badge while a real wait plays fast; the counter shows real seconds since the wait began
const SPD = fs.existsSync(`${A}/speed.json`) ? JSON.parse(fs.readFileSync(`${A}/speed.json`, 'utf8')).ramps : [];
if (F.speed && !SPD.length) throw new Error(fmtName + ' needs a sped-up take: node speed.mjs plans/<id>.json, then render plans/<id>-fast.json');
const realAt = (r, t) => (t < r.ma ? t - r.a : t < r.mb ? r.head + (t - r.ma) * r.mid / (r.mb - r.ma) : r.head + r.mid + (t - r.mb));
const FF = '<svg viewBox="0 0 24 24" width="1em" height="1em"><path d="M3 5l8 7-8 7zM12 5l8 7-8 7z" fill="currentColor"/></svg>';
const spdHtml = SPD.map((r, i) => `<div class="spd clip" id="spd${i}" data-start="${r2(r.a)}" data-duration="${r2(r.b - r.a + 0.5)}" data-track-index="8"><div class="si">${FF}<b id="spn${i}">0.0 s</b><span id="spx${i}">real speed</span></div></div>`).join('');
const fd = T.title.stack, fb = T.ui.stack, fc = T.caption.stack, fm = T.mono.stack, TW = T.title.weight, CW = T.caption.weight;
const bdName = flag('backdrop'); const bd = (bdName && look.backdrops?.[bdName]) ?? look.backdrop ?? { base: P.gradient, blobs: [P.primary, P.accent], grain: 0.06 };
// text on the backdrop follows its lightness (WCAG relative luminance)
const lum = h => { const n = parseInt(h.slice(1, 7), 16); const c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const light = lum((bd.base ?? P.gradient)[0]) > 0.45;
// every text colour reaches its contrast on the brightest (or darkest) spot of the backdrop, and on the white app for
// captions that sit over the card: large text 3.5, caption text 4.5 (the brand colour moves toward white or ink until it does)
const BDS = backdropColors(bd, P), INK = light ? '#101020' : '#ffffff';
const a2 = alphaFor(INK, BDS, 3.5, light ? 0.62 : 0.72), a3 = alphaFor(INK, BDS, 3.0, light ? 0.45 : 0.55);
const FG = light ? P.ink : '#fff', FG2 = light ? `rgba(16,16,32,${a2})` : `rgba(255,255,255,${a2})`, FG3 = light ? `rgba(16,16,32,${a3})` : `rgba(255,255,255,${a3})`, TINT = light ? 'rgba(16,16,32,.06)' : 'rgba(255,255,255,.12)';
const HL = readable(light ? P.primary : hi, BDS, 3.5);
const PILL = 0.9, BIG_PILL = 0.92; // caption pills stay dark over the white app too
const behind = a => [...BDS, [255, 255, 255]].map(b => over(rgb(a === PILL ? '#0c0c14' : '#0e0e18'), a, b));
const capHi = readable(hi, behind(PILL), 4.5), bigHi = readable(hi, behind(BIG_PILL), 4.5), CAP_NEXT = '#cfcfd8';
const aNext = alphaFor(FG, BDS, 3.0, 0.6); // band-top: words not said yet, on the backdrop
const WHITE = [[255, 255, 255]];
const capBox = readable(hi, WHITE, 4.5), bandBox = readable(light ? P.primary : hi, WHITE, 4.5); // style.caption = box: white on these
const CONTRAST = Object.fromEntries(Object.entries({
  title: worst(FG, BDS), kicker: worst(HL, BDS), subtitle: Math.min(...BDS.map(b => worst(over(rgb(INK), a2, b), [b]))),
  caption: worst('#ffffff', behind(PILL)), caption_highlight: worst(capHi, behind(PILL)), caption_next: worst(CAP_NEXT, behind(PILL)),
  big_highlight: worst(bigHi, behind(BIG_PILL)), band_next: Math.min(...BDS.map(b => worst(over(rgb(FG), aNext, b), [b]))),
  ...(ST.caption === 'box' ? { caption_box: worst('#ffffff', [rgb(F.captions === 'band-top' ? bandBox : capBox)]) } : {}),
}).map(([k, v]) => [k, Math.round(v * 100) / 100]));
// where the backdrop's light sits and how it drifts (style.backdrop); the colours stay the look's, so contrast is the same
const BDL = {
  dawn: { x: [-0.15, 0.55, 0.2], y: [-0.2, 0.35, 0.7], sz: [0.55, 0.67, 0.79], dx: [160, -200, 120], dy: [90, -60, -140], k: [1.15, 0.9, 1.1], angle: 135 },
  split: { x: [0.45, -0.45, 0.9], y: [-0.55, 0.35, 0.9], sz: [1.0, 0.95, 0.3], dx: [-120, 160, -60], dy: [80, -70, 40], k: [1.08, 1.06, 1], angle: 200 },
  orbit: { x: [0.05, 0.75, -0.3], y: [0.05, -0.35, 0.75], sz: [0.85, 0.4, 0.45], dx: [90, -140, 160], dy: [-60, 110, -90], k: [1.12, 0.94, 1.1], angle: 90 },
}[ST.backdrop] ?? null;
const blobs = (bd.type === 'flat' ? [] : bd.blobs ?? []).map((c, i) => {
  const sz = Math.round(Math.max(W, H) * BDL.sz[i % 3]); const x = BDL.x[i % 3] * W, y = BDL.y[i % 3] * H;
  return `<div class="blob" id="blob${i}" style="width:${sz}px;height:${sz}px;left:${Math.round(x)}px;top:${Math.round(y)}px;background:radial-gradient(circle at 50% 50%, ${c} 0%, transparent 62%)"></div>`;
}).join('');
const grain = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;
const host = addressText(plan, look); // never a local address (lib/address.mjs); '' leaves the bar empty
const ctaUrl = ctaAddress(plan, look);
const chrome = F.chrome ? `<div id="chrome"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i><div id="url"><svg viewBox="0 0 24 24" width="15" height="15"><path d="M7 10V8a5 5 0 0 1 10 0v2h1v11H6V10h1zm2 0h6V8a3 3 0 0 0-6 0v2z" fill="#6b6b76"/></svg><span>${esc(host)}</span></div></div>` : '';
const innerBox = F.chrome ? { w: C.w, h: C.h } : { w: C.w, h: C.h };
const cardH = C.h + (F.chrome ?? 0);
const rail = F.rail ? `<div id="rail">
  <div class="brand">${logoFile ? `<img src="assets/${logoFile}" alt="">` : `<b>${esc(look.logo?.text ?? look.brand)}</b>`}</div>
  <div class="rk">${esc(plan.kicker ?? '')}</div><div class="rt">${esc(plan.title)}</div>
  <div id="steps">${steps.map((s, i) => `<div class="st" id="st${i}"><span class="n">${/^Step/i.test(s.chip) ? stepTag(s.chip).replace(/Step\s*/i, '') : (/^Tip/i.test(s.chip) ? '★' : '✓')}</span><span class="l">${esc(stepLabel(s.chip))}</span></div>`).join('')}</div>
  <div id="prog"><div id="progf"></div></div></div>` : '';
const HP = hostDir ? hostParts({ F, spans: hostSpans(plan, timing, D), D, narrEnd, OUTRO, P, hi: bigHi, fd, fb, fc, TW, CW, esc, r2, music }) : null;
const FOOT = layoutOf(F).foot;
const foot = FOOT && steps.length ? `<div id="foot"><div class="fb">${logoFile ? `<img src="assets/${logoFile}" alt="">` : esc(look.logo?.text ?? look.brand)}</div>
  <div class="fd">${steps.map((s, i) => `<i id="fd${i}"></i>`).join('')}</div></div>` : '';
const chips = F.chip === 'none' ? '' : steps.map((s, i) => HP && !HP.chipOn(s.scene) ? '' : `<div class="chip clip" id="chip${i}" data-start="${r2(s.t)}" data-duration="${r2((steps[i + 1]?.t ?? narrEnd) - s.t)}" data-track-index="6"><div class="ci"><b>${esc(stepTag(s.chip))}</b><span>${esc(stepLabel(s.chip))}</span></div></div>`).join('');
const capDiv = (g, i) => `<div class="cg clip ${HP ? HP.capClass(g) : ''}" id="cg${i}" data-start="${r2(g.s)}" data-duration="${r2(Math.max(0.2, g.e - g.s))}" data-track-index="7"><div class="cgi"><span class="ln">${g.words.map((w, j) => `<span id="w${i}_${j}">${esc(w.w)}</span>`).join(' ')}</span></div></div>`;
const rip = cam.ripples.map((r, i) => `<div class="rip" id="rip${i}" style="left:${r.x}px;top:${r.y}px"></div>`).join('');
const sfx = [];
cam.clicks.forEach((t, i) => sfx.push(`<audio id="sfxc${i}" src="assets/click.wav" data-start="${r2(Math.max(0, t - 0.01))}" data-duration="0.12" data-track-index="${20 + (i % 2)}" data-volume="0.32"></audio>`));
const whooshT = []; cam.segs.forEach(s => { if (s.a >= 1.3) { whooshT.push(s.t0 / 1000); whooshT.push(s.t1 / 1000); } });
whooshT.sort((a, b) => a - b).filter((t, i, a) => i === 0 || t - a[i - 1] > 0.7).forEach((t, i) => sfx.push(`<audio id="sfxw${i}" src="assets/whoosh.wav" data-start="${r2(Math.max(0, t - 0.05))}" data-duration="0.6" data-track-index="${22 + (i % 2)}" data-volume="0.16"></audio>`));

const LAYOUT = layoutOf(F); const CB = LAYOUT.captions; // caption box (lib/layout.mjs); frames.py checks against the same box
// A step chip sits on the backdrop. When a zoom brings the app under it, it fades out until the app leaves again,
// so a chip never sits on the app's own text (a cut heading under a chip reads as a doubled heading).
const CHIP_OFF = (() => {
  const cp = LAYOUT.chip; if (!cp || F.chip === 'none' || HP || !steps.length) return [];
  const k = vert ? 1.22 : 1, spans = []; let on = null;
  cam.frames.forEach((f, i) => {
    const t = i / FPS, st = [...steps].reverse().find(x => x.t <= t); if (!st) return;
    const cw = (52 + 11.5 * stepTag(st.chip).length + 12.5 * stepLabel(st.chip).length) * k, cb = { x: cp.x ?? cp.right - cw, y: cp.y, w: cw, h: cp.h };
    let r; if (F.mode === 'card') { const tr = frameCard(f, { x: C.x, y: C.y, w: C.w, h: C.h }, W, H, VW, VH); r = { x: C.x + tr.x, y: C.y + tr.y, w: C.w * tr.s, h: cardH * tr.s }; }
    else r = { x: C.x, y: C.y + (F.chrome ?? 0), w: C.w, h: C.h };
    const ix = Math.min(cb.x + cb.w, r.x + r.w) - Math.max(cb.x, r.x), iy = Math.min(cb.y + cb.h, r.y + r.h) - Math.max(cb.y, r.y);
    const hit = ix > 0 && iy > 0 && ix * iy > 0.3 * cb.w * cb.h;
    if (hit && on == null) on = t; else if (!hit && on != null) { spans.push([on, t]); on = null; }
  });
  if (on != null) spans.push([on, D]);
  const merged = []; for (const sp of spans) { const l = merged[merged.length - 1]; if (l && sp[0] - l[1] < 0.6) l[1] = sp[1]; else merged.push([...sp]); }
  return merged.filter(([a, b]) => b - a >= 0.4).map(([a, b]) => [r2(Math.max(0, a - 0.1)), r2(b)]);
})();
// Big captions over a full-frame app (vertical-follow): when the control in use at a caption's time sits under the
// caption box, that caption shows in a second box higher up (under the step chip), so it never covers the control.
// frames.py reads each caption's box from camera.json, so it checks the place the caption really is.
const ALT = F.captions === 'big' && CB ? { x: CB.x, y: (LAYOUT.chip?.y ?? 300) + (LAYOUT.chip?.h ?? 60) + 24, w: CB.w, h: CB.h } : null;
function outAt(t, x, y) { // page px at video time t -> output px (the same transform as compactCam and frames.py)
  const f = cam.frames[Math.max(0, Math.min(cam.frames.length - 1, Math.round(t * FPS)))];
  if (F.mode === 'card') { const tr = frameCard(f, { x: C.x, y: C.y, w: C.w, h: C.h }, W, H, VW, VH), k = tr.s * C.w / VW; return [C.x + tr.x + k * x, C.y + tr.y + tr.s * (F.chrome ?? 0) + k * y]; }
  const tr = frameInner(f, innerBox, VW, VH, F.fit ?? 'contain', F.clear && !holdWhole ? 300 : 0, F.clear && !holdWhole ? { y: 768 } : null);
  return [C.x + tr.x + tr.s * x, C.y + (F.chrome ?? 0) + tr.y + tr.s * y];
}
const inBox = (p, b, m = 24) => p[0] >= b.x - m && p[0] <= b.x + b.w + m && p[1] >= b.y - m && p[1] <= b.y + b.h + m;
if (ALT) for (const g of capG) {
  const pts = [...cam.ripples.filter(r => r.t >= g.s - 0.3 && r.t <= g.e + 0.3).map(r => outAt(r.t, r.x, r.y)),
    ...(cam.typing ?? []).filter(ty => ty.t1 / 1000 >= g.s - 0.3 && ty.t0 / 1000 <= g.e + 0.3).map(ty => outAt(Math.max(g.s, ty.t0 / 1000), ty.x, ty.y))];
  if (pts.some(p => inBox(p, CB)) && !pts.some(p => inBox(p, ALT))) g.alt = true;
}
const capCss = CB ? `#caps,#caps2{position:absolute;left:${CB.x}px;width:${CB.w}px;top:${CB.y}px;height:${CB.h}px;display:flex;align-items:center;justify-content:center}${ALT ? ` #caps2{top:${ALT.y}px;height:${ALT.h}px}` : ''}` : '';
const caps = capG.map((g, i) => g.alt ? '' : capDiv(g, i)).join(''), caps2 = capG.map((g, i) => g.alt ? capDiv(g, i) : '').join('');
// the word being said (style.caption): lit = in the brand colour, box = white on a brand-colour box, underline = white with
// a brand-colour line under it. The box is drawn with a box-shadow, so no word moves when it lights up.
const onWord = (sel, lit, box, line) => ({ lit: `${sel}{color:${lit}}`,
  box: `${sel}{color:#fff;background:${box};border-radius:.22em;box-shadow:0 0 0 .1em ${box}}`,
  underline: `${sel}{color:#fff;text-decoration:underline;text-decoration-color:${line};text-decoration-thickness:.12em;text-underline-offset:.16em;text-decoration-skip-ink:none}` })[ST.caption] ?? `${sel}{color:${lit}}`;
const capStyle = F.captions === 'host' ? '' : big
  ? (F.captions === 'band-top'
    ? `.cgi{font-family:${fc};font-weight:${CW};font-size:80px;line-height:1.06;color:${FG};text-align:center;letter-spacing:-0.015em} .cgi span{opacity:${aNext}} .cgi span.on,.cgi span.done{opacity:1} ${ST.caption === 'underline' ? `.cgi span.on{text-decoration:underline;text-decoration-color:${HL};text-decoration-thickness:.1em;text-underline-offset:.14em;text-decoration-skip-ink:none}` : onWord('.cgi span.on', HL, bandBox, HL)}`
    : `.cgi{font-family:${fc};font-weight:${CW};font-size:66px;line-height:1.32;text-align:center;letter-spacing:-0.01em} .cgi .ln{display:inline;background:rgba(14,14,24,${BIG_PILL});color:#fff;padding:6px 20px 12px;border-radius:18px;-webkit-box-decoration-break:clone;box-decoration-break:clone} ${onWord('.cgi .ln span.on', bigHi, capBox, bigHi)}`)
  : `.cgi{font-family:${fb};font-weight:700;font-size:${F.captions === 'overlay' ? 40 : 38}px;line-height:1.25;color:#fff;background:rgba(12,12,20,${PILL});border:1px solid rgba(255,255,255,.10);padding:12px 26px 14px;border-radius:18px;max-width:${Math.min(1400, W - 160)}px;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.3)} .cgi span{color:${CAP_NEXT}} ${onWord('.cgi span.on', capHi, capBox, capHi)} .cgi span.done{color:#fff}`;
const chipCss = {
  'top-left': `.chip{position:absolute;left:${C.x + 18}px;top:${Math.max(6, C.y - 50)}px}`,
  'safe-top': `.chip{position:absolute;left:65px;top:300px}`,
  'card-corner': `.chip{position:absolute;left:${C.x + 16}px;top:${C.y - 58}px}`,
  'chrome-right': `.chip{position:absolute;right:${W - C.x - C.w + 14}px;top:${C.y + (F.chrome - 38) / 2}px} .chip .ci{height:38px;box-shadow:none;border:1px solid #E2E2E8;font-size:19px}`,
  'host-panel': `.chip{position:absolute;left:500px;top:196px}`,
  none: '',
}[F.chip];

const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${bd.base?.[0] ?? P.gradient[0]}}
#root{position:absolute;inset:0;overflow:hidden}
#bd{position:absolute;inset:0;overflow:hidden;background:${bd.type === 'flat' ? (bd.base ?? P.gradient)[0] : `linear-gradient(${BDL.angle}deg,${(bd.base ?? P.gradient)[0]},${(bd.base ?? P.gradient)[1]})`}}
.blob{position:absolute;opacity:.55}
#bdimg{position:absolute;inset:0;background:${bdImg ? `url('assets/${bdImg}') center/cover` : 'none'};opacity:${bd.imageOpacity ?? 0}}
#grain{position:absolute;inset:0;background-image:${grain};opacity:${bd.grain ?? 0.06};mix-blend-mode:overlay}
#vig{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,transparent 55%,rgba(0,0,0,${light ? 0.08 : 0.28}) 100%)}
#rig{position:absolute;left:0;top:0;width:${W}px;height:${H}px}
#card{position:absolute;left:${C.x}px;top:${C.y - (F.mode === 'inner' && F.chrome ? 0 : 0)}px;width:${C.w}px;height:${cardH}px;border-radius:${F.radius}px;overflow:hidden;background:${F.clear ? 'transparent' : '#fff'};
  box-shadow:${F.radius ? `0 0 0 1px rgba(255,255,255,.14),0 0 105px rgba(0,0,0,.31),0 44px 90px -24px rgba(0,0,0,.5)` : 'none'};transform-origin:0 0}
#chrome{position:absolute;left:0;top:0;width:100%;height:${F.chrome ?? 0}px;background:#F2F2F5;border-bottom:1px solid #E2E2E8;display:flex;align-items:center;padding-left:20px;gap:9px}
#chrome i{width:13px;height:13px;border-radius:50%;display:block}
#url{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:520px;height:30px;border-radius:15px;background:#fff;border:1px solid #E0E0E6;display:flex;align-items:center;justify-content:center;gap:7px;font:500 14px ${fm};color:#3b3b45}
#view{position:absolute;left:0;top:${F.chrome ?? 0}px;width:${C.w}px;height:${C.h}px;overflow:hidden}
#content{position:absolute;left:0;top:0;width:${VW}px;height:${VH}px;transform-origin:0 0${F.mode === 'card' ? `;transform:scale(${C.w / VW})` : ''}}
#take{position:absolute;left:0;top:0;width:${VW}px;height:${VH}px}
#cursor{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
#cursor svg{position:absolute;left:${-F.cursor * 5 / 24}px;top:${-F.cursor * 3 / 24}px;width:${F.cursor}px;height:${F.cursor}px;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))}
.rip{position:absolute;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;border:3px solid ${P.primary};background:${P.primary}40;opacity:0}
${{ dot: `.rip{width:40px;height:40px;margin:-20px 0 0 -20px;border:none;background:${P.primary}cc}`, double: `.rip{background:none;box-shadow:0 0 0 9px ${P.primary}33}` }[ST.click] ?? ''}
${capCss}
${capStyle}
.chip .ci{display:flex;align-items:center;gap:10px;height:${vert ? 60 : 44}px;padding:0 ${vert ? 24 : 18}px 0 ${vert ? 8 : 6}px;border-radius:${vert ? 30 : 22}px;background:rgba(255,255,255,.94);box-shadow:0 8px 24px rgba(0,0,0,.22);font:700 ${vert ? 28 : 23}px ${fb};color:${P.ink}}
.chip b{background:${P.primary};color:#fff;border-radius:${vert ? 22 : 15}px;padding:${vert ? '9px 15px' : '6px 12px'};font-weight:800;font-size:${vert ? 22 : 17}px;letter-spacing:.04em;text-transform:uppercase}
${chipCss}
${{ tab: `.chip .ci{border-radius:${vert ? 12 : 9}px;border-left:${vert ? 8 : 6}px solid ${P.primary}} .chip b{background:none;color:${readable(P.primary, WHITE, 4.5)};padding-left:${vert ? 6 : 4}px}`,
    ghost: `.chip .ci{background:rgba(12,12,20,.86);color:#fff;border:1px solid rgba(255,255,255,.16);box-shadow:0 8px 24px rgba(0,0,0,.28)}` }[ST.chip] ?? ''}
${HP ? HP.css : ''}
#rail{position:absolute;left:${F.rail?.x ?? 0}px;top:${C.y}px;width:${F.rail?.w ?? 0}px;height:${cardH}px;color:${FG};font-family:${fb}}
#rail .brand{height:44px;margin-bottom:34px;font:${TW} 30px ${fd}} #rail .brand img{height:40px}
#rail .rk{font:800 15px ${fb};letter-spacing:.18em;text-transform:uppercase;color:${HL};margin-bottom:12px}
#rail .rt{font:${TW} 48px/1.05 ${fd};letter-spacing:-0.02em;margin-bottom:40px}
.st{display:flex;align-items:center;gap:16px;height:68px;padding:0 18px;border-radius:16px;margin-bottom:8px;font-size:26px;font-weight:700;color:${FG3}}
.st .n{width:40px;height:40px;border-radius:50%;border:2px solid ${FG3};display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:800;flex:none}
.st.on{background:${TINT};color:${FG}} .st.on .n{background:${P.primary};border-color:${P.primary};color:#fff}
.st.done{color:${FG2}} .st.done .n{background:${FG};color:${light ? '#fff' : P.brand};border-color:${FG}}
#prog{position:absolute;left:18px;right:18px;bottom:0;height:6px;border-radius:3px;background:rgba(255,255,255,.18)} #progf{height:100%;width:100%;border-radius:3px;background:${hi};transform-origin:0 50%}
#intro{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:${vert ? 'flex-start' : 'center'};padding-top:${vert ? 330 : 0}px;text-align:center;color:${FG}}
${BAND ? `#intro{bottom:auto;height:${BAND.bottom}px;justify-content:flex-end;padding-top:0}` : ''}
#intro .k{font:800 ${vert ? 26 : 22}px ${fb};letter-spacing:.2em;text-transform:uppercase;color:${HL};margin-bottom:${vert ? 26 : 22}px}
#intro .t{font:${TW} ${vert ? 104 : 128}px/1.0 ${fd};letter-spacing:-0.03em;max-width:${vert ? 900 : 1500}px}
#intro .t span{display:inline-block;margin:0 .12em} #intro .t span i{display:inline-block;font-style:normal}${ST.title === 'mask' ? ' #intro .t span{overflow:hidden;vertical-align:top;padding-bottom:.16em;margin-bottom:-.16em}' : ''}
#intro .s{font:600 ${vert ? 34 : 30}px ${fb};color:${FG2};margin-top:${vert ? 30 : 26}px}
#foot{position:absolute;left:${FOOT?.x ?? 0}px;top:${FOOT?.y ?? 0}px;width:${FOOT?.w ?? 0}px;display:flex;flex-direction:column;align-items:center;gap:26px;color:${FG2}}
#foot .fb{font:${TW} 40px ${fd};letter-spacing:-0.01em;opacity:.9} #foot .fb img{height:52px}
#foot .fd{display:flex;gap:16px} #foot .fd i{width:16px;height:16px;border-radius:8px;background:${FG3};transition:none}
#foot .fd i.on{width:56px;background:${hi}} #foot .fd i.done{background:${FG2}}
#outro{position:absolute;left:0;right:0;top:${F.outro === 'cta-fade' ? (vert ? 760 : 380) : (vert ? 900 : 690)}px;display:flex;flex-direction:column;align-items:center;color:${FG};text-align:center}
#outro .lg{height:${vert ? 64 : 52}px;margin-bottom:22px;font:${TW} ${vert ? 56 : 46}px ${fd}} #outro .lg img{height:100%}
#outro .c{font:${TW} ${vert ? 54 : 50}px/1.1 ${fd};letter-spacing:-0.02em;max-width:${vert ? 900 : 1400}px}
#outro .u{margin-top:18px;font:700 ${vert ? 30 : 26}px ${fb};color:${HL};padding:10px 24px;border:2px solid ${HL}66;border-radius:40px}
#bd{z-index:0} #rail{z-index:1} #foot{z-index:1} #intro{z-index:${['title-over', 'hook-over'].includes(F.intro) ? 3 : 1}} #rig{z-index:2} .chip{z-index:4} #caps,#caps2{z-index:5} #outro{z-index:4} #prog2{z-index:6}
.spd{position:absolute;right:${W - (C.x + C.w - 24)}px;top:${C.y + 24}px;z-index:6}
.spd .si{display:flex;align-items:center;gap:12px;white-space:nowrap;background:rgba(12,12,20,.86);color:#fff;font:700 ${vert ? 32 : 24}px ${fb};padding:10px 20px;border-radius:40px;border:1px solid rgba(255,255,255,.14)}
.spd b{font-family:${fm};font-variant-numeric:tabular-nums;min-width:3.4em} .spd svg{color:${hi}}
#prog2{position:absolute;left:0;bottom:0;height:${vert ? 8 : 5}px;width:100%;background:${hi};transform-origin:0 50%;opacity:.9}
</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
  <div id="bd">${blobs}<div id="bdimg"></div><div id="grain"></div><div id="vig"></div></div>
  <div id="intro" class="clip" data-start="0" data-duration="${HP ? r2(HP.introEnd) : F.intro === 'hook-band' ? 3.4 : 3.2}" data-track-index="4"><div class="ii">
    <div class="k">${esc(plan.kicker ?? look.brand)}</div>
    <div class="t">${esc(vert ? (plan.hook ?? plan.title) : plan.title).split(' ').map(w => `<span><i>${w}</i></span>`).join('')}</div>
    ${plan.subtitle && !vert ? `<div class="s">${esc(plan.subtitle.replace(/·\s*under a minute/i, '').trim())}</div>` : ''}
  </div></div>
  ${rail}
  ${foot}
  <div id="rig"><div id="card">${chrome}<div id="view"><div id="content">
    <video id="take" class="clip" src="assets/take.mp4" data-start="0" data-duration="${D}" data-track-index="1" muted playsinline></video>
    ${rip}
    <div id="cursor"><svg viewBox="0 0 24 24"><path d="M5 3 L5 19 L9 15 L12 22 L15 20.5 L11.5 14 L18 14 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
  </div></div></div></div>
  ${chips}
  <div id="caps">${caps}</div>${caps2 ? `<div id="caps2">${caps2}</div>` : ''}
  ${spdHtml}
  <div id="outro" class="clip" data-start="${HP ? r2(HP.ctaAt) : r2(D - OUTRO + 0.6)}" data-duration="${HP ? r2(D - HP.ctaAt) : r2(OUTRO - 0.6)}" data-track-index="3"><div class="oi">
    <div class="lg">${logoFile ? `<img src="assets/${logoFile}" alt="">` : esc(look.logo?.text ?? look.brand)}</div>
    <div class="c">${esc(look.cta?.text ?? 'Try it today')}</div>
    ${ctaUrl ? `<div class="u">${esc(ctaUrl)}</div>` : ''}
  </div></div>
  ${HP ? HP.html : ''}
  <div id="prog2"></div>
  <audio id="vo" src="assets/narration.wav" data-start="0" data-duration="${r2(narrEnd)}" data-track-index="10" data-volume="1"></audio>
  ${sfx.join('\n  ')}
</div>
<script>
window.__timelines = window.__timelines || {};
${BAND ? `// a long hook gets smaller until its block fits the band above the card (again once the fonts load)
(() => { const ii = document.querySelector('#intro .ii'), t = document.querySelector('#intro .t');
  const fit = () => { let fs = ${vert ? 104 : 128}; t.style.fontSize = fs + 'px'; while (ii.offsetTop < ${BAND.top} && fs > 56) t.style.fontSize = (fs -= 4) + 'px'; };
  fit(); if (document.fonts) document.fonts.ready.then(fit); })();` : ''}
const tl = gsap.timeline({ paused: true });
const D = ${D}, FPS = ${FPS};
// backdrop drift: nothing fully still
${(bd.type === 'flat' ? [] : bd.blobs ?? []).map((_, i) => `tl.fromTo('#blob${i}', { x: 0, y: 0, scale: 1 }, { x: ${BDL.dx[i % 3]}, y: ${BDL.dy[i % 3]}, scale: ${BDL.k[i % 3]}, duration: D, ease: 'none' }, 0);`).join('\n')}
// camera: one set per frame (precomputed springs)
tl.set('${F.mode === 'card' ? '#card' : '#content'}', { transformOrigin: '0 0' }, 0);
const CAM = ${JSON.stringify(compactCam())};
for (const f of CAM) tl.set('${F.mode === 'card' ? '#card' : '#content'}', { x: f[1], y: f[2], scale: f[3] }, f[0]);
const CUR = ${JSON.stringify(compactCursor())};
for (const c of CUR) tl.set('#cursor', { x: c[1], y: c[2], rotation: c[3], scale: c[4], opacity: c[5] }, c[0]);
${cam.ripples.map((r, i) => ST.click === 'dot' ? `tl.fromTo('#rip${i}', { scale: .35, opacity: .95 }, { scale: 1.05, opacity: 0, duration: .45, ease: 'power2.out', immediateRender: false }, ${r2(r.t)});`
  : `tl.fromTo('#rip${i}', { scale: .2, opacity: .9 }, { scale: ${ST.click === 'double' ? 1.9 : 1.7}, opacity: 0, duration: ${ST.click === 'double' ? .7 : .6}, ease: 'power3.out', immediateRender: false }, ${r2(r.t)});`).join('\n')}
// captions: rise in; active word lit
${capG.map((g, i) => `tl.from('#cg${i} .cgi', { y: ${big ? 26 : 12}, opacity: 0, ${big ? 'scale: .92, ' : ''}duration: .22, ease: 'power3.out' }, ${r2(g.s)});` + g.words.map((w, j) => `tl.set('#w${i}_${j}', { className: 'on' }, ${r3(Math.max(g.s, w.s))}); tl.set('#w${i}_${j}', { className: 'done' }, ${r3(Math.min(g.e - 0.01, Math.max(w.e, (g.words[j + 1]?.s ?? w.e))))});`).join('')).join('\n')}
// speed badge: real seconds tick, the label says when the video runs fast
${SPD.map((r, i) => [`tl.from('#spd${i} .si', { y: -14, opacity: 0, duration: .25, ease: 'power3.out' }, ${r2(r.a)});`,
  `tl.set('#spx${i}', { textContent: '${r.f}× faster' }, ${r3(r.ma)}); tl.set('#spx${i}', { textContent: 'real speed' }, ${r3(r.mb)});`,
  Array.from({ length: Math.ceil((r.b - r.a) * 10) + 1 }, (_, k) => { const t = Math.min(r.b, r.a + k / 10); return `tl.set('#spn${i}', { textContent: '${realAt(r, t).toFixed(1)} s' }, ${r3(t)});`; }).join(''),
  `tl.to('#spd${i} .si', { opacity: 0, duration: .3 }, ${r2(r.b + 0.15)});`].join('\n')).join('\n')}
// step chips
${F.chip === 'none' ? '' : steps.filter(s => !HP || HP.chipOn(s.scene)).map(s => steps.indexOf(s)).map(i => [steps[i], i]).map(([s, i]) => `tl.from('#chip${i} .ci', ${{ tab: '{ y: -16, opacity: 0, duration: .35, ease: \'expo.out\' }', ghost: '{ scale: .86, opacity: 0, duration: .3, ease: \'back.out(1.6)\' }' }[ST.chip] ?? '{ x: -24, opacity: 0, duration: .35, ease: \'expo.out\' }'}, ${r2(s.t)});`).join('\n')}
${CHIP_OFF.map(([a, b]) => `tl.to('.chip', { opacity: 0, duration: .2, ease: 'power2.out' }, ${a}); tl.to('.chip', { opacity: 1, duration: .25, ease: 'power2.out' }, ${b});`).join('\n')}
${foot ? `// foot: the dot of the step on screen grows; it fades in after the intro and out before the end card
tl.from('#foot', { opacity: 0, y: 30, duration: .6, ease: 'expo.out' }, ${HP ? 0.5 : 2.6}); tl.to('#foot', { opacity: 0, duration: .4, ease: 'power2.in' }, ${r2(D - OUTRO)});
` + steps.map((s, i) => `tl.set('#fd${i}', { className: 'on' }, ${r2(s.t)}); ${steps[i + 1] ? `tl.set('#fd${i}', { className: 'done' }, ${r2(steps[i + 1].t)});` : ''}`).join('\n') : ''}
// rail: current step lit, done steps ticked, progress fills
${F.rail ? steps.map((s, i) => `tl.set('#st${i}', { className: 'st on' }, ${r2(s.t)}); ${steps[i + 1] ? `tl.set('#st${i}', { className: 'st done' }, ${r2(steps[i + 1].t)});` : ''} tl.fromTo('#st${i}', { x: 0 }, { x: 8, duration: .3, ease: 'expo.out' }, ${r2(s.t)}); tl.to('#st${i}', { x: 0, duration: .3, ease: 'power2.out' }, ${r2((steps[i + 1]?.t ?? D) - 0.01)});`).join('\n') + `\ntl.fromTo('#progf', { scaleX: 0 }, { scaleX: 1, duration: ${r2(narrEnd)}, ease: 'none' }, 0);` + `\ntl.from('#rail', { x: -60, opacity: 0, duration: .9, ease: 'expo.out' }, 2.45); tl.to('#rail', { x: -60, opacity: 0, duration: .6, ease: 'power2.in' }, ${r2(D - OUTRO)});` : ''}
tl.fromTo('#prog2', { scaleX: 0 }, { scaleX: 1, duration: D, ease: 'none' }, 0);
// intro
${HP ? HP.introJs : introJs()}
// outro
${HP ? HP.outroJs : outroJs()}
// host
${HP ? HP.js : ''}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body></html>`;
fs.writeFileSync(`${out}/index.html`, html);
fs.writeFileSync(`${out}/camera.json`, JSON.stringify({ format: fmtName, style: ST, view: { w: VW, h: VH }, D, segs: cam.segs, off: cam.off, layout: LAYOUT, contrast: CONTRAST, chipHidden: CHIP_OFF, groups: capG.map(g => ({ s: r2(g.s), e: r2(g.e), text: g.words.map(w => w.w).join(' '), ...(g.alt ? { box: ALT } : {}) })) }, null, 1));
console.log('project', out, 'duration', D, 'zoom segments', cam.segs.length, 'caption groups', capG.length, 'style', Object.entries(ST).filter(([k]) => k !== 'key').map(([k, v]) => `${k} ${v}`).join(', '));

function compactCam() {
  const res = []; let last = null;
  cam.frames.forEach((f, i) => {
    const t = r3(i / FPS);
    const tr = F.mode === 'card' ? frameCard(f, { x: C.x, y: C.y + 0, w: C.w, h: C.h }, W, H, VW, VH)
      : frameInner(f, innerBox, VW, VH, F.fit ?? 'contain', F.clear && !holdWhole ? 300 : 0, F.clear && !holdWhole ? { y: 768 } : null);
    const v = [t, r2(tr.x), r2(tr.y), Math.round(tr.s * 10000) / 10000];
    if (!last || Math.abs(v[1] - last[1]) > 0.04 || Math.abs(v[2] - last[2]) > 0.04 || Math.abs(v[3] - last[3]) > 0.00005) { res.push(v); last = v; }
  });
  // card mode: the card element is sized to the card, the content inside is scaled to fit it
  return res;
}
function compactCursor() {
  const res = []; let last = null;
  cam.frames.forEach((f, i) => {
    const v = [r3(i / FPS), f.cx, f.cy, f.rot, f.cs, f.op];
    if (!last || v.slice(1).some((x, k) => Math.abs(x - last[k + 1]) > 0.05)) { res.push(v); last = v; }
  });
  return res;
}
// the app card rising in: tilt (tipped back, then flat), flat (straight up), swing (turned to the side, then square)
function rise(y0, rx, k, persp, dur, at) {
  const from = { flat: `{ y: ${y0}, scale: ${Math.min(0.92, k + 0.06)}, transformOrigin: '50% 0%' }`,
    swing: `{ y: ${y0}, rotationY: -22, rotationX: ${Math.round(rx / 3)}, scale: ${k}, transformPerspective: ${persp}, transformOrigin: '50% 0%' }` }[ST.entrance]
    ?? `{ y: ${y0}, rotationX: ${rx}, scale: ${k}, transformPerspective: ${persp}, transformOrigin: '50% 0%' }`;
  return `tl.fromTo('#rig', ${from}, { y: 0, rotationX: 0, rotationY: 0, scale: 1, duration: ${dur}, ease: 'expo.out' }, ${at});`;
}
function introJs() {
  const lines = [];
  lines.push(`tl.from('#intro .k', { y: 18, opacity: 0, duration: .5, ease: 'expo.out' }, .15);`);
  lines.push({ // style.title: how the title words come in (all done by about 1.2 s, before the title leaves)
    mask: `tl.from('#intro .t span i', { yPercent: 112, duration: .75, stagger: .06, ease: 'expo.out' }, .25);`,
    pop: `tl.from('#intro .t span', { scale: .5, opacity: 0, duration: .6, stagger: .06, ease: 'back.out(1.9)', transformOrigin: '50% 70%' }, .25);`,
    slide: `tl.from('#intro .t span', { x: -40, opacity: 0, duration: .55, stagger: .08, ease: 'power3.out' }, .25);`,
  }[ST.title] ?? `tl.from('#intro .t span', { y: 70, opacity: 0, rotationX: -40, transformOrigin: '50% 100%', duration: .8, stagger: .07, ease: 'expo.out' }, .25);`);
  lines.push(`tl.from('#intro .s', { y: 16, opacity: 0, duration: .5, ease: 'expo.out' }, .7);`);
  if (F.intro === 'title-over' || F.intro === 'hook-over') {
    lines.push(`tl.fromTo('#intro', { backgroundColor: 'rgba(10,10,24,.9)' }, { backgroundColor: 'rgba(10,10,24,.9)', duration: .01 }, 0);`);
    lines.push(`tl.to('#intro .ii', { y: -40, opacity: 0, duration: .55, ease: 'power2.in' }, 2.45);`);
    lines.push(`tl.to('#intro', { backgroundColor: 'rgba(10,10,24,0)', duration: .6, ease: 'power2.inOut' }, 2.5);`);
    lines.push(`tl.fromTo('#rig', { scale: 1.08, transformOrigin: '50% 50%' }, { scale: 1, duration: 3.0, ease: 'expo.out' }, 0);`);
  } else if (F.intro === 'hook-band') {
    lines.push(`tl.to('#intro .ii', { y: -30, opacity: 0, duration: .45, ease: 'power2.in' }, 2.9);`);
    lines.push(rise(H * 0.55, 38, .86, 2200, 1.4, .55));
  } else { // tilt-rise: title first, then the card rises in 3D and lands as the title leaves
    // the title has left (opacity 0 at 2.0 s) before the rising card reaches it (the card is still below 70 % of the height at 2.0 s)
    lines.push(`tl.to('#intro .ii', { y: -120, opacity: 0, duration: .45, ease: 'power2.in' }, 1.55);`);
    lines.push(rise(Math.round(H * 0.92), 34, .84, 2400, 1.6, 1.95)); // waits under the frame, so it never covers the subtitle
    if (F.tilt) lines.push(`tl.fromTo('#rig', { rotationY: -14, rotationX: 10, transformPerspective: 2400 }, { rotationY: 6, rotationX: 4, duration: ${r2(narrEnd - 3.4)}, ease: 'sine.inOut', immediateRender: false }, 3.45);`);
  }
  return lines.join('\n');
}
function outroJs() {
  const t = r2(D - OUTRO + 0.1); const lines = [];
  if (F.outro === 'cta-fade') {
    lines.push(`tl.to('#rig', { scale: .92, opacity: .07, duration: 1.0, ease: 'power2.inOut', transformOrigin: '50% 40%' }, ${t});`);
  } else {
    lines.push(`tl.to('#rig', { y: ${vert ? -160 : 37}, scale: ${vert ? 0.86 : 0.62}, rotationX: ${vert ? 0 : 8}, transformPerspective: 2400, transformOrigin: '50% 0%', duration: 1.1, ease: 'expo.inOut' }, ${t});`);
  }
  // style.outro: how the end card comes in (rise, pop, wipe); the same three parts at the same times
  const part = (sel, y, at) => ({
    pop: `tl.from('${sel}', { scale: .6, opacity: 0, duration: .55, ease: 'back.out(1.8)' }, ${r2(at)});`,
    wipe: `tl.fromTo('${sel}', { clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: .7, ease: 'power3.out' }, ${r2(at)});`,
  })[ST.outro] ?? `tl.from('${sel}', { y: ${y}, opacity: 0, duration: .6, ease: 'expo.out' }, ${r2(at)});`;
  lines.push(part('#outro .lg', 30, t + 0.6), part('#outro .c', 30, t + 0.75), part('#outro .u', 20, t + 0.95));
  return lines.join('\n');
}

// ---------- render
if (!args.includes('--no-render')) {
  const mp4 = path.resolve(`videos/${id}.${outName}.mp4`);
  const env = { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' };
  const t0 = Date.now();
  sh(bin('hyperframes', path.join(KIT, 'motion')), ['render', path.resolve(out), '-o', mp4, '--video-frame-format=jpg', '--quiet'], { cwd: path.join(KIT, 'motion'), env });
  // master: voice-led mix to -16 LUFS, true peak -1.5 dBTP (HyperFrames mixes with headroom)
  const tmp = mp4.replace(/\.mp4$/, '.raw.mp4'); fs.renameSync(mp4, tmp);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', tmp, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]); fs.rmSync(tmp);
  console.log('rendered', mp4, Math.round((Date.now() - t0) / 1000) + 's');
}

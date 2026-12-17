// Host layer for studio.mjs (Higgsfield tier): one host window that changes shape per scene.
// Scene field `host`: full (host fills the frame / portrait card), split (card above the screen / bubble), off (hidden).
// The host track (hf/<run>/host.mp4, 1080x1920) is on the film timeline, so one <video> plays for the whole film.

const SRC_W = 1080, SRC_H = 1920;

// window rects and face placement per shape; face = where the face sits in the source (fractions), at = where it should land in the window
export function hostGeometry(F) {
  const v = F.H > F.W;
  const G = v ? {
    full: { win: { x: 0, y: 0, w: 1080, h: 1920, r: 0 }, z: 1, at: [0.5, 0.3] },
    split: { win: { x: 40, y: 190, w: 420, h: 500, r: 28 }, z: 1.25, at: [0.5, 0.42] },
  } : {
    full: { win: { x: 150, y: 90, w: 540, h: 900, r: 28 }, z: 1, at: [0.5, 0.34] },
    split: { win: { x: 1596, y: 704, w: 272, h: 272, r: 136 }, z: 1.6, at: [0.5, 0.54] },
  };
  G.off = { ...G.split, hidden: true };
  return G;
}
function vidRect(g, face) {
  const { w, h } = g.win; const s = Math.max(w / SRC_W, h / SRC_H) * g.z; const vw = SRC_W * s, vh = SRC_H * s;
  const cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  return { x: cl(w * g.at[0] - vw * face[0], w - vw, 0), y: cl(h * g.at[1] - vh * face[1], h - vh, 0), w: vw, h: vh };
}

export function hostSpans(plan, timing, D) {
  const sc = plan.scenes.map((s, i) => ({ mode: s.host ?? 'off', scene: s.scene, chip: s.chip, t0: (timing[s.scene] ?? 0) / 1000, t1: plan.scenes[i + 1] ? (timing[plan.scenes[i + 1].scene] ?? 0) / 1000 : D }));
  const out = []; for (const s of sc) { const p = out[out.length - 1]; if (p && p.mode === s.mode) { p.t1 = s.t1; p.scenes.push(s.scene); } else out.push({ ...s, scenes: [s.scene] }); }
  return out;
}

export function hostParts({ F, spans, D, narrEnd, OUTRO, P, hi, fd, fb, fc = fd, TW = 800, CW = 800, esc, r2, face = [0.5, 0.27], music }) {
  const v = F.H > F.W; const G = hostGeometry(F);
  const geo = m => { const g = G[m]; const vr = vidRect(g, face); return { win: { left: g.win.x, top: g.win.y, width: g.win.w, height: g.win.h, borderRadius: g.win.r, opacity: g.hidden ? 0 : 1, scale: g.hidden ? (v ? 0.94 : 0.5) : 1 }, vid: { left: r2(vr.x), top: r2(vr.y), width: r2(vr.w), height: r2(vr.h) } }; };
  const first = geo(spans[0].mode);
  const modeAt = t => (spans.find(s => t >= s.t0 && t < s.t1) ?? spans[spans.length - 1]).mode;
  const introEnd = spans[0].mode === 'full' ? spans[0].t1 : 3.2;
  const outroSpan = spans[spans.length - 1].mode === 'full' ? spans[spans.length - 1] : null;

  const css = `
#hwin{position:absolute;left:${first.win.left}px;top:${first.win.top}px;width:${first.win.width}px;height:${first.win.height}px;border-radius:${first.win.borderRadius}px;overflow:hidden;z-index:3;background:#111;transform-origin:50% 50%;
  box-shadow:0 0 0 ${v ? 0 : 3}px ${v ? 'transparent' : hi},0 30px 80px -20px rgba(0,0,0,.55)}
#hvid{position:absolute;left:${first.vid.left}px;top:${first.vid.top}px;width:${first.vid.width}px;height:${first.vid.height}px}
#hscrim{position:absolute;inset:0;z-index:3;pointer-events:none;background:${v ? 'linear-gradient(180deg,rgba(0,0,0,0) 45%,rgba(8,8,20,.72) 82%,rgba(8,8,20,.86) 100%)' : 'none'}}
#ailabel{position:absolute;z-index:8;${v ? 'left:56px;top:206px' : 'right:62px;bottom:40px'};display:flex;align-items:center;gap:8px;height:${v ? 46 : 34}px;padding:0 ${v ? 18 : 14}px;border-radius:${v ? 23 : 17}px;
  background:rgba(10,10,20,.62);border:1px solid rgba(255,255,255,.22);color:#fff;font:700 ${v ? 22 : 16}px ${fb};letter-spacing:.02em;backdrop-filter:blur(6px)}
#ailabel svg{width:${v ? 20 : 15}px;height:${v ? 20 : 15}px}
${v ? `#intro{justify-content:flex-end!important;padding-top:0!important;padding-bottom:690px;z-index:4!important}
#intro .t{font-size:96px!important;color:#fff} #intro .k{color:${hi}!important}
#outro{top:1000px!important;z-index:5!important} #outro .c,#outro .lg{color:#fff}
#caps{position:absolute;inset:0;display:block!important}
.cg{position:absolute;left:65px;width:823px;display:flex;align-items:center;justify-content:center}
.cg.pfull{top:1010px;height:230px} .cg.psplit,.cg.poff{left:500px;width:540px;top:268px;height:420px;justify-content:flex-start}
.cg.psplit .cgi,.cg.poff .cgi{text-align:left;font-size:54px}
.ht{position:absolute;left:40px;top:190px;width:420px;height:500px;border-radius:28px;z-index:3;overflow:hidden;background:linear-gradient(150deg,${P.primary},${P.accent ?? P.primary});box-shadow:0 30px 80px -20px rgba(0,0,0,.55);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff}
.ht b{font:${TW} 250px/0.9 ${fd};letter-spacing:-0.04em} .ht span{font:800 30px ${fb};letter-spacing:.22em;text-transform:uppercase;opacity:.85;margin-bottom:14px}
.cgi{font-family:${fc};font-weight:${CW};font-size:58px;line-height:1.34;text-align:center;letter-spacing:-0.01em}
.cgi .ln{display:inline;background:rgba(14,14,24,.88);color:#fff;padding:6px 18px 11px;border-radius:16px;-webkit-box-decoration-break:clone;box-decoration-break:clone} .cgi .ln span.on{color:${hi}}`
    : `#intro{left:780px!important;right:110px!important;align-items:flex-start!important;text-align:left!important;justify-content:center!important;padding-top:0!important;z-index:4!important}
#intro .t{font-size:104px!important;max-width:1030px!important} #intro .t span{margin:0 .22em 0 0!important}
#outro{left:780px!important;right:110px!important;top:300px!important;align-items:flex-start!important;text-align:left!important;z-index:5!important}
#caps{position:absolute;inset:0;display:block!important}
.cg{position:absolute;left:0;right:0;top:950px;height:96px;display:flex;align-items:center;justify-content:center}
.cg.pfull{left:780px;right:110px;top:790px;height:130px;justify-content:flex-start}`}
`;
  const tag = c => { const m = (c ?? '').match(/^Step\s*(\d+)/i); return m ? [m[1], 'Step'] : /^Tip/i.test(c ?? '') ? ['★', 'Tip'] : /^Done/i.test(c ?? '') ? ['✓', 'Done'] : null; };
  const tiles = v ? spans.filter(s => s.mode === 'off' && tag(s.chip)).map((s, i) => ({ ...s, i, tg: tag(s.chip) })) : [];
  const html = `
  ${tiles.map(t => `<div class="ht clip" id="ht${t.i}" data-start="${r2(Math.max(0, t.t0 - 0.35))}" data-duration="${r2(t.t1 - t.t0 + 0.1)}" data-track-index="12"><span>${t.tg[1]}</span><b>${t.tg[0]}</b></div>`).join('')}
  <div id="hwin"><video id="hvid" class="clip" src="assets/host.mp4" data-start="0" data-duration="${D}" data-track-index="2" muted playsinline></video></div>
  <div id="hscrim"></div>
  <div id="ailabel"><svg viewBox="0 0 24 24"><path d="M12 2l2.2 6.3L20 10l-5.8 1.7L12 18l-2.2-6.3L4 10l5.8-1.7z" fill="${hi}"/></svg>AI presenter</div>
  ${music ? `<audio id="bed" src="assets/bed.wav" data-start="0" data-duration="${D}" data-track-index="11" data-volume="1"></audio>` : ''}`;

  const js = [];
  // shape changes at span starts (0.7 s, starts a little before the cut so the new shape lands on the line)
  js.push(`tl.set('#hscrim', { opacity: ${spans[0].mode === 'full' ? 1 : 0} }, 0);`);
  js.push(`tl.set('#rig', { opacity: ${spans[0].mode === 'full' ? 0 : 1} }, 0);`);
  let shownRig = spans[0].mode !== 'full';
  spans.slice(1).forEach(s => {
    const g = geo(s.mode); const t = r2(Math.max(0, s.t0 - 0.35));
    js.push(`tl.to('#hwin', { ...${JSON.stringify(g.win)}, duration: .7, ease: 'expo.inOut' }, ${t});`);
    js.push(`tl.to('#hvid', { ...${JSON.stringify(g.vid)}, duration: .7, ease: 'expo.inOut' }, ${t});`);
    js.push(`tl.to('#hscrim', { opacity: ${s.mode === 'full' ? 1 : 0}, duration: .5, ease: 'power2.inOut' }, ${t});`);
    if (s.mode === 'full') { js.push(`tl.to('#rig', { opacity: 0, duration: .5, ease: 'power2.in' }, ${t});`); shownRig = false; }
    else if (!shownRig) { js.push(`tl.fromTo('#rig', { y: ${v ? 520 : 640}, opacity: 0, rotationX: 28, transformPerspective: 2400, transformOrigin: '50% 0%' }, { y: 0, opacity: 1, rotationX: 0, duration: 1.2, ease: 'expo.out', immediateRender: false }, ${r2(t + 0.1)});`); shownRig = true; }
  });
  tiles.forEach(t => { js.push(`tl.from('#ht${t.i}', { scale: .9, opacity: 0, duration: .5, ease: 'expo.out' }, ${r2(Math.max(0, t.t0 - 0.3))});`); js.push(`tl.from('#ht${t.i} b', { y: 40, opacity: 0, duration: .6, ease: 'expo.out' }, ${r2(Math.max(0, t.t0 - 0.15))});`); });
  // the label never leaves; a soft pop at the start
  js.push(`tl.from('#ailabel', { opacity: 0, y: -10, duration: .4, ease: 'expo.out' }, .1);`);
  const introJs = [
    `tl.from('#intro .k', { y: 18, opacity: 0, duration: .5, ease: 'expo.out' }, .2);`,
    `tl.from('#intro .t span', { y: 60, opacity: 0, rotationX: -40, transformOrigin: '50% 100%', duration: .8, stagger: .07, ease: 'expo.out' }, .3);`,
    `tl.from('#intro .s', { y: 16, opacity: 0, duration: .5, ease: 'expo.out' }, .75);`,
    `tl.to('#intro .ii', { y: ${v ? 40 : -40}, opacity: 0, duration: .45, ease: 'power2.in' }, ${r2(introEnd - (v ? 0.5 : 0.85))});`,
  ].join('\n');
  const ctaAt = outroSpan && !v ? r2(outroSpan.t0 + 0.9) : r2(narrEnd + 0.25);
  const outroJs = [
    `tl.from('#outro .lg', { y: 30, opacity: 0, duration: .6, ease: 'expo.out' }, ${ctaAt});`,
    `tl.from('#outro .c', { y: 30, opacity: 0, duration: .6, ease: 'expo.out' }, ${r2(ctaAt + 0.15)});`,
    `tl.from('#outro .u', { y: 20, opacity: 0, duration: .6, ease: 'expo.out' }, ${r2(ctaAt + 0.35)});`,
  ].join('\n');
  const capClass = g => 'p' + modeAt((g.s + g.e) / 2);
  const chipOn = scene => spans.find(x => x.scenes.includes(scene))?.mode !== 'full';
  return { css, html, js: js.join('\n'), introJs, outroJs, introEnd, ctaAt, capClass, chipOn };
}

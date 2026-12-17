// Camera + cursor precompute for styled screen formats.
// Input: the runner's input log (moves, clicks, zooms, typing, marks) + Argo's .timing.json.
// Output: per-frame { a, fx, fy, cx, cy, cs, rot, op } + ripples, all in content (CSS) pixels.
// Springs measured from open-source screen recorders (zoom 286/42.2/1.5, cursor 470/70/3, click 530/40/1).

export const SPRINGS = {
  zoom: { k: 286, c: 42.2, m: 1.5 },
  zoomCalm: { k: 200, c: 40, m: 2.25 },
  cursor: { k: 470, c: 70, m: 3 },
  click: { k: 530, c: 40, m: 1 },
};

function spring(p) { return { x: null, v: 0, ...p }; }
function step(s, target, dt, p = s) {
  if (s.x === null) { s.x = target; return s.x; }
  const a = (-p.k * (s.x - target) - p.c * s.v) / p.m;
  s.v += a * dt; s.x += s.v * dt; return s.x;
}

// piecewise-constant lookup of the raw cursor at time t (ms, log clock)
function rawCursor(moves, t, start) {
  let lo = 0, hi = moves.length - 1, best = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (moves[mid].t <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; }
  return best < 0 ? start : moves[best];
}

/**
 * @param log   runner input log ({end, moves, clicks, zooms, typing, marks})
 * @param timing Argo .timing.json ({scene: ms})
 * @param o     { fps, durationMs, vw, vh, autoZoom (amount|0), follow (bool), followZoom, typeZoom, calm }
 */
export function planCamera(log, timing, o) {
  const fps = o.fps ?? 30, vw = o.vw ?? 1600, vh = o.vh ?? 900;
  // align the log clock to the video clock (median of per-mark offsets)
  const offs = log.marks.filter(m => timing[m.scene] != null).map(m => timing[m.scene] - m.t).sort((a, b) => a - b);
  const off = offs.length ? offs[offs.length >> 1] : 0;
  const sh = e => ({ ...e, t: e.t + off });
  const moves = log.moves.map(sh), clicks = log.clicks.map(sh);
  const zooms = log.zooms.map(sh), typing = log.typing.map(e => ({ ...e, t0: e.t0 + off, t1: e.t1 + off }));
  const D = o.durationMs;

  // ---- scene bounds: every step opens on the full view (~0.8 s) before the camera punches in
  const sm = log.marks.map(m => ({ scene: m.scene, t: m.t + off })).sort((x, y) => x.t - y.t);
  const sceneIdx = t => { let k = 0; for (let i = 0; i < sm.length; i++) if (sm[i].t <= t) k = i; return k; };
  const sStart = i => sm[i]?.t ?? 0, sEnd = i => sm[i + 1]?.t ?? D;
  // no automatic zoom in the intro (the title is on screen; a click logged there is setup) or in the last scene (the result)
  const noAuto = new Set(o.noAutoScenes ?? [sm[0]?.scene, sm[sm.length - 1]?.scene]);
  const fitScene = seg => { const i = sceneIdx(seg.tc ?? seg.t0); return { ...seg, t0: Math.max(seg.t0, sStart(i) + (i ? 700 : 0)), t1: Math.min(seg.t1, sEnd(i) - 120) }; };
  // ---- zoom segments: manual (from plan zoom actions) win over auto (from clicks)
  const manual = zooms.map(z => fitScene({
    a: z.scale, t0: Math.max(0, z.t - 150), t1: z.t + z.holdMs, manual: true, tc: z.t,
    fx: z.box.x + z.box.width / 2, fy: z.box.y + z.box.height / 2, bw: z.box.width,
  })).filter(z => z.t1 - z.t0 > 700);
  let auto = [];
  if (o.autoZoom) {
    const r = clicks.filter(c => !c.release && c.t < D - 1000 && !noAuto.has(sm[sceneIdx(c.t)]?.scene))
      .map(c => fitScene({ t0: Math.max(1, c.t - 300), t1: Math.min(c.t + 2500, D - 800), tc: c.t, pts: [c], sc: sceneIdx(c.t) }));
    for (const s of r) {
      const last = auto[auto.length - 1];
      if (last && last.sc === s.sc && s.t0 - last.t1 <= 2500) { last.t1 = Math.max(last.t1, s.t1); last.pts.push(...s.pts); }
      else auto.push({ ...s, pts: [...s.pts] });
    }
    auto = auto.filter(s => s.t1 - s.t0 > 900);
    // cut auto ranges where a manual one runs
    const cut = [];
    for (const s of auto) {
      let parts = [[s.t0, s.t1]];
      for (const m of manual) parts = parts.flatMap(([a, b]) => (m.t1 <= a || m.t0 >= b) ? [[a, b]] : [[a, m.t0], [m.t1, b]].filter(([x, y]) => y - x > 900));
      for (const [a, b] of parts) cut.push({ a: o.autoZoom, t0: a, t1: b, pts: s.pts });
    }
    auto = cut;
  }
  // typing: zoom in on the text-entry point
  const typeSegs = o.typeZoom ? typing.map(ty => ({ a: o.typeZoom, t0: ty.t0 - 250, t1: ty.t1 + 900, fx: ty.x, fy: ty.y, typing: true })) : [];
  const segs = [...manual, ...auto, ...typeSegs.filter(ts => !manual.some(m => ts.t0 < m.t1 && ts.t1 > m.t0))].sort((x, y) => x.t0 - y.t0);
  const segAt = t => segs.filter(s => t >= s.t0 && t < s.t1).sort((x, y) => (y.manual ? 1 : 0) - (x.manual ? 1 : 0))[0];

  const zp = o.calm ? SPRINGS.zoomCalm : SPRINGS.zoom;
  const za = spring(zp), zx = spring(zp), zy = spring(zp);
  const cxS = spring(SPRINGS.cursor), cyS = spring(SPRINGS.cursor);
  const start = moves[0] ?? { x: vw / 2, y: vh / 2 };
  const LOOK = 149; // ms look-ahead cancels the cursor spring lag
  const frames = []; const dt = 0.001;
  let lastMove = 0, prevRaw = start, focus = { x: vw / 2, y: vh / 2 }, fitFocus = null;
  const pressAt = clicks.filter(c => !c.release);
  const dragSpans = []; for (let i = 0; i < clicks.length; i++) if (clicks[i].drag && clicks[i + 1]?.release) dragSpans.push([clicks[i].t, clicks[i + 1].t]);
  let frameIdx = 0; const histX = [];
  // follow mode: what the viewer must see together. The plan's zoom box, the clicks of the action happening now (+-1.2 s),
  // and on canvas apps (drags) the drawing so far. The camera zooms out to fit it, down to minA (the zoom where the
  // take's read text is still big enough); when it fits, the camera holds on its centre instead of chasing the cursor.
  const minA = o.minA ?? (o.followZoom ?? 1) * 0.7;
  const drags = []; for (let i = 1; i < clicks.length; i++) if (clicks[i].release && sceneIdx(clicks[i - 1].t) > 0) drags.push(clicks[i - 1], clicks[i]);
  const ctxBox = (t, s) => {
    const pts = [...clicks.filter(c => Math.abs(c.t - t) <= 1200), ...typing.filter(ty => t >= ty.t0 - 1200 && t <= ty.t1 + 1200)];
    if (s && s.manual && s.bw) pts.push({ x: s.fx - s.bw / 2, y: s.fy }, { x: s.fx + s.bw / 2, y: s.fy });
    const drawn = drags.filter(c => c.t <= t + 1200); if (drawn.length && pts.length) pts.push(...drawn);
    if (pts.length < 2) return null;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  for (let t = 0; t <= D; t += 1) {
    // ---- cursor target (look-ahead, pinned to the press point in the last 500 ms before a press)
    let tgt = rawCursor(moves, t + LOOK, start);
    const nextPress = pressAt.find(c => c.t >= t && c.t - t <= 500);
    if (nextPress) tgt = nextPress;
    const near = pressAt.some(c => Math.abs(c.t - t) <= 175);
    const cx = step(cxS, tgt.x, dt, near ? SPRINGS.click : SPRINGS.cursor);
    const cy = step(cyS, tgt.y, dt, near ? SPRINGS.click : SPRINGS.cursor);
    const raw = rawCursor(moves, t, start);
    if (raw.x !== prevRaw.x || raw.y !== prevRaw.y) lastMove = t; prevRaw = raw;

    // ---- zoom + focus
    const s = segAt(t);
    let aT = s ? s.a : 1;
    if (o.follow) {
      const fz = o.followZoom ?? 1, vw1 = o.viewW ?? vw; // visible content width at a = 1
      if (s && s.manual && s.bw) aT = Math.min(fz * (o.maxGain ?? 1.6), Math.max(minA, vw1 / (s.bw * 1.15)));
      else if (s) aT = fz * (s.typing ? (o.typeGain ?? 1.35) : (o.autoGain ?? 1.2));
      else aT = fz;
      const C = ctxBox(t, s); fitFocus = null;
      if (C) { const need = C.x1 - C.x0 + 220; aT = Math.max(minA, Math.min(aT, vw1 / need)); if (vw1 / aT >= need - 2) fitFocus = { x: (C.x0 + C.x1) / 2, y: (C.y0 + C.y1) / 2 }; }
    }
    if (fitFocus) focus = fitFocus;
    else if (s) {
      if (s.fx != null) focus = { x: s.fx, y: s.fy };
      else { // auto: follow clicks inside the segment, re-aim only when the cursor leaves the middle of the view
        const view = { w: (o.viewW ?? vw) / Math.max(0.3, za.x ?? 1), h: vh / Math.max(0.3, za.x ?? 1) };
        if (Math.abs(cx - focus.x) > view.w * 0.3 || Math.abs(cy - focus.y) > view.h * 0.3) focus = { x: cx, y: cy };
        const p = s.pts.filter(c => c.t <= t + 300).pop(); if (p && t - p.t < 50) focus = { x: p.x, y: p.y };
      }
    } else if (o.follow) {
      const vwv = (o.viewW ?? vw) / Math.max(0.3, za.x ?? 1);
      if (Math.abs(cx - focus.x) > vwv * 0.28 || Math.abs(cy - focus.y) > vh * 0.3) focus = { x: cx, y: cy };
    }
    // slow life: the camera creeps in up to 2.5% through each scene (0.3%/s), so holds never read as a still; the spring hides the reset
    if (o.creep !== false) aT *= 1 + Math.min(0.025, 0.003 * Math.max(0, t - sStart(sceneIdx(t))) / 1000);
    const a = step(za, aT, dt), fx = step(zx, focus.x, dt), fy = step(zy, focus.y, dt);

    if (t >= frameIdx * 1000 / fps) {
      // tilt from horizontal travel over the last 400 ms (Cap: dx * 0.03 * 0.15 deg), doubled, clamp 12
      histX.push({ t, x: cx }); while (histX.length && t - histX[0].t > 400) histX.shift();
      const dx = cx - histX[0].x; const rot = Math.max(-12, Math.min(12, dx * 0.009));
      // press scale: 0.82 in the 130 ms around a press; held down through a drag
      let cs = 1;
      for (const c of pressAt) { const d = t - c.t; if (d > -130 && d < 0) cs = Math.min(cs, 1 - 0.18 * (1 + d / 130)); else if (d >= 0 && d < 130) cs = Math.min(cs, 0.82 + 0.18 * (d / 130)); }
      if (dragSpans.some(([a0, b0]) => t >= a0 && t <= b0)) cs = 0.86;
      // opacity: hide while typing; fade after 3 s idle
      let op = 1;
      if (typing.some(ty => t > ty.t0 + 250 && t < ty.t1 + 200)) op = 0;
      const idle = t - lastMove; if (idle > 3000) op = Math.max(0, 1 - (idle - 3000) / 400);
      if (pressAt.some(c => Math.abs(c.t - t) < 600)) op = 1;
      frames.push({ a: +a.toFixed(4), fx: +fx.toFixed(1), fy: +fy.toFixed(1), cx: +cx.toFixed(1), cy: +cy.toFixed(1), cs: +cs.toFixed(3), rot: +rot.toFixed(2), op: +op.toFixed(2) });
      frameIdx++;
    }
  }
  const ripples = pressAt.map(c => ({ t: c.t / 1000, x: c.x, y: c.y }));
  return { fps, off, segs: segs.map(s => ({ a: s.a, t0: s.t0, t1: s.t1, kind: s.manual ? 'manual' : s.typing ? 'typing' : 'auto' })), frames, ripples, clicks: pressAt.map(c => c.t / 1000), typing };
}

// Framing: content focus -> transform. Two modes.
//  card : the whole card moves and scales in the canvas (Screen Studio look); backdrop shows at a ~ 1.
//  inner: the card stays; the content scales inside it (browser chrome, step rail, vertical).
export function frameCard(f, card, W, H, vw, vh) {
  const k = card.w / vw; const P = { x: card.x + f.fx * k, y: card.y + f.fy * k };
  const cl = (p, lo, hi, cen) => (lo > hi ? cen : Math.min(hi, Math.max(lo, p)));
  const cx = W / f.a <= card.w ? cl(P.x, card.x + W / (2 * f.a), card.x + card.w - W / (2 * f.a), card.x + card.w / 2) : card.x + card.w / 2;
  const cy = H / f.a <= card.h ? cl(P.y, card.y + H / (2 * f.a), card.y + card.h - H / (2 * f.a), card.y + card.h / 2) : card.y + card.h / 2;
  const aimY = H > W ? H / 2 + (768 - H / 2) * Math.min(1, Math.max(0, (f.a - 1) / 0.6)) : H / 2; // 9:16: aim at the safe-box centre once zoomed
  return { x: (card.x - cx) * f.a + W / 2 - card.x, y: (card.y - cy) * f.a + aimY - card.y, s: f.a };
}
export function frameInner(f, box, vw, vh, fit = 'contain', over = 0, aim = null) {
  // content (vw x vh) placed in box (w x h) at base scale k, then zoomed by a around the focus, clamped to the content
  const k = fit === 'cover' ? Math.max(box.w / vw, box.h / vh) : Math.min(box.w / vw, box.h / vh);
  const s = k * f.a; const cw = vw * s, ch = vh * s;
  const cl = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const ay = aim?.y ?? box.h / 2;
  const x = cl(box.w / 2 - f.fx * s, box.w - cw, 0), y = cl(ay - f.fy * s, box.h - ch - over, over);
  return { x, y, s };
}

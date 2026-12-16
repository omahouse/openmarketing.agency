// Caption groups: the plan's written words, timed by whisper words (respellings map spoken -> written).
// Shared by studio.mjs and carousel.mjs. big = short punchy groups (9:16 big captions); else subtitle-length lines.
export function captionGroups({ plan, look, words, narrEnd, big = false, maxChars = big ? 16 : 44, maxWords = big ? 3 : 8 }) {
  const say = plan.say ?? look.say ?? {};
  const norm = w => w.toLowerCase().replace(/[^a-z0-9']/g, '');
  const disp = []; // {w, scene, spoken:[norm tokens]}
  for (const s of plan.scenes) if (s.say) for (const w of s.say.split(/\s+/)) {
    const bare = w.replace(/[^\p{L}\p{N}'-]/gu, ''); const sp = (say[bare] ?? say[bare.toLowerCase()] ?? bare);
    disp.push({ w, scene: s.scene, spoken: sp.split(/[\s-]+/).map(norm).filter(Boolean) });
  }
  const flat = []; disp.forEach((d, i) => d.spoken.forEach(t => flat.push({ t, i })));
  { // LCS-style greedy align with look-ahead
    let j = 0; const W = words.map(w => norm(w.w));
    for (const f of flat) { for (let k = j; k < Math.min(W.length, j + 6); k++) if (W[k] === f.t) { f.s = words[k].s; f.e = words[k].e; j = k + 1; break; } }
    for (let i = 0; i < flat.length; i++) if (f_missing(flat[i])) { // interpolate between known neighbours
      let a = i - 1; while (a >= 0 && f_missing(flat[a])) a--; let b = i + 1; while (b < flat.length && f_missing(flat[b])) b++;
      const t0 = a >= 0 ? flat[a].e : 0, t1 = b < flat.length ? flat[b].s : narrEnd; const n = b - a;
      flat[i].s = t0 + (t1 - t0) * (i - a) / n - 0.02; flat[i].e = t0 + (t1 - t0) * (i - a + 1) / n - 0.04;
    }
  }
  function f_missing(f) { return f.s == null; }
  disp.forEach((d, i) => { const ts = flat.filter(f => f.i === i); d.s = Math.min(...ts.map(f => f.s)); d.e = Math.max(...ts.map(f => f.e)); });
  const groups = []; let cur = [];
  for (let i = 0; i < disp.length; i++) {
    const d = disp[i]; cur.push(d); const chars = cur.map(x => x.w).join(' ').length;
    const small = /^(the|a|an|to|in|on|of|and|or|for|with|your|you|it|is|then|from|at|by)$/i.test(d.w.replace(/[^\p{L}]/gu, ''));
    const hard = /[.!?]$/.test(d.w) || disp[i + 1]?.scene !== d.scene || (big && /[,;:]$/.test(d.w));
    const end = hard || ((chars >= maxChars || cur.length >= maxWords) && !(small && cur.length < maxWords + 2));
    const soft = /[,;:]$/.test(d.w) && chars > maxChars * 0.55;
    if (end || soft) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  // no orphan word: a one-word group that ends a sentence joins the group before it
  for (let i = groups.length - 1; i > 0; i--) {
    const g = groups[i], p = groups[i - 1];
    if (g.length === 1 && p[0].scene === g[0].scene && !/[.!?]$/.test(p[p.length - 1].w) && (p.map(x => x.w).join(' ') + ' ' + g[0].w).length <= maxChars + 12) { p.push(g[0]); groups.splice(i, 1); }
  }
  return groups;
}

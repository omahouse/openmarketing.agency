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
  return big ? phraseGroups(disp, maxChars, maxWords) : lineGroups(disp, maxChars, maxWords);
}

const SMALL = /^(the|a|an|to|in|on|of|and|or|for|with|your|you|it|its|is|then|from|at|by|as|so|that|this|into|onto)$/i;
const bare = w => w.replace(/[^\p{L}\p{N}']/gu, '');

// Subtitle lines (16:9): fill a line up to maxChars, end at a sentence or a comma, never end on a small word.
function lineGroups(disp, maxChars, maxWords) {
  const groups = []; let cur = [];
  for (let i = 0; i < disp.length; i++) {
    const d = disp[i]; cur.push(d); const chars = cur.map(x => x.w).join(' ').length;
    const small = SMALL.test(bare(d.w));
    const hard = /[.!?]$/.test(d.w) || disp[i + 1]?.scene !== d.scene;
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

// Big 9:16 captions: each sentence is cut into whole phrases of about the same size, chosen together (not word by
// word), so a sentence never ends on a lone fragment ("offers.", "you chose."). A cut after a comma is cheap, a cut
// after a small word ("the", "to", "your") is dear, a one-word phrase is dear unless the sentence is one word.
export function phraseGroups(disp, maxChars = 16, maxWords = 3) {
  const out = []; let start = 0;
  for (let i = 0; i < disp.length; i++) {
    if (/[.!?]$/.test(disp[i].w) || disp[i + 1]?.scene !== disp[i].scene || i === disp.length - 1) { out.push(...splitSentence(disp.slice(start, i + 1), maxChars, maxWords)); start = i + 1; }
  }
  return out;
}
function splitSentence(ws, maxChars, maxWords) {
  const n = ws.length; if (n <= 1) return n ? [ws] : [];
  const cost = (a, b) => { // the phrase ws[a..b-1]
    const k = b - a, chars = ws.slice(a, b).map(x => x.w).join(' ').length, last = ws[b - 1].w;
    // a big caption holds up to two lines (about 1.6 x maxChars); under that, size matters little
    const over = Math.max(0, chars - maxChars * 1.6), under = Math.max(0, maxChars * 0.75 - chars);
    let c = (over / maxChars) ** 2 * 30 + (under / maxChars) ** 2 * 6 + Math.abs(chars - maxChars) / maxChars * 0.8;
    if (over > maxChars * 0.15) c += 40;                  // a third line
    if (k > maxWords + 2) c += 4 * (k - maxWords - 2);
    if (k === 1 && n > 1) c += chars <= 7 ? 12 : 5;        // a lone short word reads as a fragment
    else if (chars < maxChars * 0.6) c += 3;              // so does a short tail ("you chose.")
    if (b < n && SMALL.test(bare(last))) c += 9;          // never end a phrase on "the", "to", "your"
    if (b < n && /[,;:]$/.test(last)) c -= 2.5;           // a comma is a natural cut
    return c;
  };
  const best = Array(n + 1).fill(Infinity), from = Array(n + 1).fill(0); best[0] = 0;
  for (let b = 1; b <= n; b++) for (let a = Math.max(0, b - maxWords - 3); a < b; a++) {
    const v = best[a] + cost(a, b) + 2.5; // per phrase: fewer, fuller phrases win a near tie
    if (v < best[b]) { best[b] = v; from[b] = a; }
  }
  const cuts = []; for (let b = n; b > 0; b = from[b]) cuts.unshift([from[b], b]);
  return cuts.map(([a, b]) => ws.slice(a, b));
}

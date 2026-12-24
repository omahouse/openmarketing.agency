// Scenes for podcast clips: each one draws what the speaker talks about, as a pure function of time.
// scene(t, A, S) -> SVG text.  t: seconds since the scene started.  A: the beat's arguments.  S: {W, H, dur, P (colours), at(word, n)}.
// S.at("email") is the second at which that word is said, so a thing appears exactly when it is named.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const out3 = x => 1 - (1 - clamp(x)) ** 3, io = x => (x = clamp(x), x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const pop = x => { x = clamp(x); return x === 0 ? 0 : 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2; };            // comes in a little too large, then settles
const on = (t, a, d = .35, f = out3) => f((t - a) / d);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const g = (x, y, s, inner, r = 0, o = 1) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" opacity="${o}">${inner}</g>`;
const text = (x, y, s, size, fill, o = {}) => `<text x="${x}" y="${y}" font-family="${o.font || 'Body'}" font-weight="${o.w || 800}" font-size="${size}" fill="${fill}" text-anchor="${o.a || 'middle'}" letter-spacing="${o.ls || 0}" opacity="${o.o ?? 1}">${esc(s)}</text>`;
const rr = (x, y, w, h, r, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const widths = new Map(), ctx = document.createElement('canvas').getContext('2d');
const wide = (s, size, w = 800, font = 'Body') => { const k = s + size + w + font; if (!widths.has(k)) { ctx.font = `${w} ${size}px ${font}`; widths.set(k, ctx.measureText(s).width); } return widths.get(k); };
const lines = (s, size, max, w = 700) => { const L = ['']; for (const x of s.split(' ')) { const n = (L.at(-1) + ' ' + x).trim(); if (wide(n, size, w) > max && L.at(-1)) L.push(x); else L[L.length - 1] = n; } return L; };

const ground = (S, a, b, glow) => `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><radialGradient id="gl"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient><filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="16" stdDeviation="20" flood-color="#000" flood-opacity=".32"/></filter></defs>${rr(0, 0, S.W, S.H, 0, 'url(#bg)')}`;

// ---------- people and things ----------
function bot(P, t, mood = 'happy') {                            // an AI with a headset, about 300 x 300, centred
  const blink = (t % 2.7) < .11 ? .12 : 1, eye = x => mood === 'proud' ? `<path d="M${x - 24} 4 q24 -34 48 0" fill="none" stroke="${P.accent}" stroke-width="15" stroke-linecap="round"/>` : `<ellipse cx="${x}" cy="-8" rx="19" ry="${25 * blink}" fill="${P.accent}"/>`;
  const talk = mood === 'talk' ? 10 + 16 * Math.abs(Math.sin(t * 11)) : 0;
  return `<path d="M-150 -10 a150 150 0 0 1 300 0" fill="none" stroke="${P.ink}" stroke-width="22"/>${rr(-130, -118, 260, 236, 78, P.paper, `stroke="${P.ink}" stroke-width="10"`)}${rr(-98, -82, 196, 152, 50, P.ink)}${eye(-42)}${eye(42)}${mood === 'talk' ? `<ellipse cx="0" cy="44" rx="${24}" ry="${talk / 1.6}" fill="${P.accent}"/>` : `<path d="M-26 36 q26 26 52 0" fill="none" stroke="${P.accent}" stroke-width="11" stroke-linecap="round"/>`}${rr(-176, -46, 50, 100, 22, P.accent, `stroke="${P.ink}" stroke-width="10"`)}${rr(126, -46, 50, 100, 22, P.accent, `stroke="${P.ink}" stroke-width="10"`)}<path d="M-150 54 q6 90 96 92" fill="none" stroke="${P.ink}" stroke-width="12" stroke-linecap="round"/><circle cx="-50" cy="146" r="17" fill="${P.ink}"/>`;
}
const person = (c, s = 1) => `<g transform="scale(${s})"><circle cy="-34" r="44" fill="${c}"/><path d="M-84 86 q0 -112 84 -112 q84 0 84 112z" fill="${c}"/></g>`;
const phone = (P, w, h, inner) => `<g filter="url(#sh)">${rr(-w / 2, -h / 2, w, h, 74, '#05070b')}${rr(-w / 2 + 14, -h / 2 + 14, w - 28, h - 28, 62, P.screen || '#141a26')}</g>${rr(-64, -h / 2 + 32, 128, 32, 16, '#05070b')}${inner}`;
const wave = (t, n, w, h, c, loud = 1) => Array.from({ length: n }, (_, i) => { const k = .18 + .82 * Math.abs(Math.sin(t * 7.3 + i * 1.7) * Math.sin(t * 3.1 + i * .55)) * loud; return rr(-w / 2 + i * w / n + w / n * .2, -h * k / 2, w / n * .6, h * k, w / n * .3, c); }).join('');
const doc = (P, t, title, sum, sign) => `<g filter="url(#sh)">${rr(-170, -220, 340, 440, 22, '#fff')}</g>${text(-134, -150, title, 36, '#14181f', { a: 'start' })}${sum ? text(-134, -92, sum, Math.min(46, 46 * 268 / wide(sum, 46, 800, 'Display')), '#0c8f5a', { a: 'start', font: 'Display' }) : ''}${[0, 1, 2, 3].map(i => rr(-134, -56 + i * 38, [268, 250, 262, 180][i], 14, 7, '#d8dce3')).join('')}${rr(-134, 150, 268, 5, 2, '#9aa3b2')}${sign ? text(-134, 196, 'Sign here', 26, '#9aa3b2', { a: 'start', w: 700 }) : ''}`;
const ICON = {
  phone: c => `<path d="M-26 -34 q-14 6 -12 24 q10 44 48 58 q18 2 24 -12 l-20 -18 q-8 -2 -14 6 q-18 -8 -24 -26 q8 -6 6 -14z" fill="${c}"/>`,
  mail: c => `${rr(-40, -28, 80, 56, 10, c)}<path d="M-34 -20 L0 8 L34 -20" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  linkedin: () => `${rr(-34, -34, 68, 68, 12, '#0A66C2')}${text(0, 21, 'in', 54, '#fff')}`,
  check: c => `<path d="M-26 2 L-8 22 L30 -22" stroke="${c}" stroke-width="13" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
};

// ---------- real pictures ----------
const keeps = (A, w, h) => { const r = (A.w / A.h) / (w / h); return Math.min(r, 1 / r); };                         // the part of the picture that is left when it fills w x h
function fill(A, x, y, w, h, [fx, fy, z]) {                       // the picture fills the box, with the point fx, fy in the middle where the edges allow it
  const s = Math.max(w / A.w, h / A.h) * z, W = A.w * s, H = A.h * s;
  return `<image href="${A.url}" x="${x - clamp(fx * W - w / 2, 0, W - w)}" y="${y - clamp(fy * H - h / 2, 0, H - h)}" width="${W}" height="${H}" preserveAspectRatio="none"/>`;
}
let cut = 0;
const card = (A, w, h, z = 1) => { const id = `cut${cut++}`; return `<clipPath id="${id}">${rr(-w / 2, -h / 2, w, h, 34, '#000')}</clipPath>${rr(-w / 2 - 10, -h / 2 - 10, w + 20, h + 20, 42, '#fff')}<g clip-path="url(#${id})">${fill(A, -w / 2, -h / 2, w, h, [...A.focus, z])}</g>`; };
const label = (S, s, y, k) => { const size = Math.min(60, 60 * 880 / wide(s, 60)), w = wide(s, size) + 76; return g(540, y, k, `${rr(-w / 2, -60, w, 104, 26, S.P.accent)}${text(0, 14, s, size, S.P.ink)}`, 0, clamp(k)); };
const credit = (S, s) => s ? `<g opacity=".85">${rr(24, (S.H > 1200 ? 1352 : 846), wide('Picture: ' + s, 22, 600) + 28, 36, 10, '#000000aa')}${text(38, S.H > 1200 ? 1377 : 871, 'Picture: ' + s, 22, '#fff', { a: 'start', w: 600 })}</g>` : '';

// ---------- scenes ----------
export const SCENES = {
  // A number that counts up. A: {to, prefix, label: what it counts ("months", "raised"), on: the word that starts it, icon: "bot" only when an AI did it}
  // Without the bot the number is the picture: large, in the middle. Bills fall only for money ($, €, £, ₹, ¥ as prefix) next to the robot.
  counter(t, A, S) {
    const P = S.P, a = A.on ? S.at(A.on) : .1, k = io((t - a + .25) / (A.sec || 1)), dec = (String(A.to).split('.')[1] || '').length, num = v => v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (A.suffix || ''), n = Math.round(A.to * k * 10 ** dec) / 10 ** dec, done = clamp((t - a - (A.sec || 1) + .35) / .3), robot = A.icon === 'bot', cy = robot ? S.H * .37 : S.H * .3;
    const money = robot && /^[$€£₹¥]/.test(A.prefix || '');      // bills fall beside the robot only: without it they cross the number
    const bills = !money ? '' : Array.from({ length: 26 }, (_, i) => { const s = (i * 37 % 100) / 100, x = (i % 2 ? 0 : 860) + (i * 83) % 220, k2 = t - a - .35 - s * .5; if (k2 < 0) return ''; return g(x, -60 + k2 * (620 + s * 420), .8 + s * .5, `${rr(-46, -25, 92, 50, 8, '#39c17e')}<circle r="14" fill="#1f8f58"/>`, Math.sin(k2 * 4 + i) * 40); }).join('');
    const big = robot ? 190 : 260, s = (A.prefix || '') + num(n), size = Math.min(big, big * 960 / wide((A.prefix || '') + num(+A.to), big, 800, 'Display'));
    const ny = robot ? cy + 370 : cy + 230;
    return ground(S, P.ink2, P.ink, P.accent) + `<circle cx="540" cy="${cy}" r="620" fill="url(#gl)"/>` + bills + (robot ? g(540, cy - 60 + Math.sin(t * 5) * 8, 1.35 * pop((t + .12) / .4), bot(P, t, done > .5 ? 'proud' : 'happy')) : '') +
      g(540, ny, (1 + .06 * Math.sin(done * Math.PI)) * (robot ? 1 : pop((t - a + .3) / .35)), text(0, 0, s, size, P.accent, { font: 'Display' })) + (A.label ? text(540, ny + size * .5 + 40, A.label, robot ? 56 : 66, '#fff', { o: done, w: 700 }) : '');
  },
  // A phone call with the AI. A: {name, sub}
  call(t, A, S) {
    const P = S.P, full = S.H > 1200, cy = full ? 790 : 480, h = full ? 1060 : 800, sec = Math.floor(t + 12), her = Math.sin(t * 1.6) > -.1;
    const side = (x, yes, c, y) => g(x, y, .9 + .1 * yes, `${rr(-96, -70, 192, 140, 56, c)}${wave(t + x, 7, 130, 76, '#fff', yes ? 1 : .1)}`, 0, .35 + .65 * yes);
    return ground(S, P.warm1, P.warm2, '#fff') + `<circle cx="540" cy="${cy}" r="640" fill="url(#gl)"/>` + [0, 1, 2].map(i => { const k = (t * .6 + i / 3) % 1; return `<circle cx="540" cy="${cy - h * .16}" r="${230 + k * 420}" fill="none" stroke="#fff" stroke-width="7" opacity="${(1 - k) * .5}"/>`; }).join('') +
      g(540, cy + (1 - on(t, -.1, .45)) * 500, 1, phone(P, 540, h, `${g(0, -h * .17, full ? 1.05 : .8, bot(P, t, her ? 'talk' : 'happy'))}${text(0, h * .1, A.name, 70, '#fff', { font: 'Display' })}${text(0, h * .1 + 56, A.sub || '', 34, '#aab4c8', { w: 700 })}${text(0, h * .1 + 110, `00:${String(sec).padStart(2, '0')}`, 40, P.accent, { w: 700 })}${g(0, h * .1 + 190, 1, wave(t, 17, 380, 90, P.accent, 1))}${full ? `<circle cx="0" cy="${h / 2 - 92}" r="50" fill="#E5484D"/>${g(0, h / 2 - 92, .62, ICON.phone('#fff'), 135)}` : ''}`)) +
      side(148, her ? 1 : 0, P.accent2, cy - 150) + side(932, her ? 0 : 1, '#2a6df4', cy + 60);
  },
  // Two to four things, one under the other, each when it is said. No robot: for people and their stories. A: {title, items: [{text, on}]}
  list(t, A, S) {
    const P = S.P, L = A.items.length, full = S.H > 1200, h = full ? 150 : 118, gap = full ? 34 : 22, rows = L * (h + gap) - gap, y0 = Math.max(A.title ? 200 : 60, S.H * (full ? .4 : A.title ? .52 : .45) - rows / 2), top = y0 - (full ? 90 : 40);
    const size = Math.min(full ? 68 : 56, ...A.items.map(i => (full ? 68 : 56) * 700 / Math.max(700, wide(i.text, full ? 68 : 56))));
    return ground(S, P.ink2, P.ink, P.accent) + `<circle cx="540" cy="${top}" r="620" fill="url(#gl)"/>` + (A.title ? text(540, top - (full ? 40 : 30), A.title, Math.min(full ? 84 : 66, (full ? 84 : 66) * 940 / wide(A.title, full ? 84 : 66, 800, 'Display')), P.accent, { font: 'Display', o: on(t, .05) }) : '') +
      A.items.map((it, i) => { const a = S.at(it.on), k = pop((t - a + .05) / .4), y = y0 + i * (h + gap) + h / 2; return k <= 0 ? '' : g(540, y, k, `<g filter="url(#sh)">${rr(-450, -h / 2, 900, h, 34, '#fff')}</g><circle cx="${-450 + h / 2 + 6}" cy="0" r="${h * .3}" fill="${P.accent2}"/>${text(-450 + h / 2 + 6, h * .13, String(i + 1), h * .36, '#fff')}${text(-450 + h + 22, size * .34, it.text, size, '#14181f', { a: 'start' })}`); }).join('');
  },
  // Things that the AI (or a product) keeps or collects. Each card lands when its word is said. A: {title, items: [{icon, text, on}], done}
  collect(t, A, S) {
    const P = S.P, cy = S.H * (S.H > 1200 ? .36 : .34), hits = A.items.map(i => S.at(i.on)), n = hits.filter(h => t >= h).length, pulse = Math.max(0, ...hits.map(h => t >= h ? 1 - clamp((t - h) / .5) : 0)), L = A.items.length;
    const pos = i => [540 + (L === 1 ? 0 : (i / (L - 1) - .5)) * 716, S.H * (S.H > 1200 ? .64 : .78)];
    return ground(S, P.ink2, P.ink, P.accent) + `<circle cx="540" cy="${cy}" r="520" fill="url(#gl)" opacity="${.55 + pulse * .45}"/>` +
      A.items.map((it, i) => { const k = on(t, hits[i], .35), [x, y] = pos(i); return k <= 0 ? '' : `<path d="M${x} ${y - 70} Q${x} ${cy + 60} ${540 + (x - 540) * .25 * (1 - k * .3)} ${cy + 110}" stroke="${P.accent}" stroke-width="8" stroke-dasharray="4 22" stroke-linecap="round" stroke-dashoffset="${-t * 90}" fill="none" opacity="${k}"/>`; }).join('') +
      g(540, cy - 30, (S.H > 1200 ? 1.5 : 1) * (1 + pulse * .09), bot(P, t, n === L ? 'proud' : 'happy')) +
      A.items.map((it, i) => { const k = pop((t - hits[i] + .05) / .4), [x, y] = pos(i), w = 320; return k <= 0 ? '' : g(x, y, k, `<g filter="url(#sh)">${rr(-w / 2, -64, w, 128, 34, '#fff')}</g>${g(-w / 2 + 66, 0, .95, ICON[it.icon](P.accent2))}${text(-w / 2 + 122, 14, it.text, 38, '#14181f', { a: 'start' })}`); }).join('') +
      (A.title ? text(540, S.H * .12, A.title, 60, '#fff', { font: 'Display', o: on(t, .05) }) : '');
  },
  // The AI gets a yes from one person after the other, and a sum grows. Somebody stands aside and is not asked.
  // A: {to, prefix, aside: {text, on}, paper: {title, on}}
  pitch(t, A, S) {
    const P = S.P, k = io((t - .2) / (A.sec || 2.2)), p = A.paper ? pop((t - S.at(A.paper.on) + .12) / .4) : 0, o = A.aside ? on(t, S.at(A.aside.on) - .1, .35) : 0;
    const spots = [[150, 360], [930, 360], [130, 690], [950, 690]], sum = (A.prefix || '') + (Math.round(A.to * k / 1e5) / 10).toLocaleString('en-US') + ' million';
    return ground(S, P.ink2, P.ink, P.accent) + `<circle cx="540" cy="560" r="600" fill="url(#gl)"/>` +
      spots.map(([x, y], i) => { const a = .1 + i * .42, v = pop((t - a) / .35), yes = pop((t - a - .55) / .3), l = x < 540; return v <= 0 ? '' : `<path d="M${l ? x + 95 : x - 95} ${y} Q540 ${y} ${l ? 400 : 680} 540" stroke="${P.accent}" stroke-width="8" stroke-dasharray="3 22" stroke-linecap="round" stroke-dashoffset="${-t * 120}" fill="none" opacity=".8"/>` + g(x, y, v, `<circle r="92" fill="#fff"/>${person('#8b93a8', .68)}${yes > 0 ? g(66, 62, yes, `<circle r="44" fill="#1fa66a"/>${g(0, 1, .75, ICON.check('#fff'))}`) : ''}`); }).join('') +
      g(540, 530 + Math.sin(t * 6) * 6, 1.18, bot(P, t, 'talk')) + text(540, 900, sum, Math.min(128, 128 * 900 / wide((A.prefix || '') + '8.8 million', 128, 800, 'Display')), P.accent, { font: 'Display' }) +
      (o > 0 ? g(540, 1180 + (1 - o) * 80, 1, `${rr(-330, -100, 660, 200, 60, '#ffffff14', 'stroke="#ffffff40" stroke-width="4" stroke-dasharray="14 14"')}${g(-232, 0, .8, person('#9aa3b8'))}${text(-130, 18, A.aside.text, 52, '#fff', { a: 'start', w: 700 })}`, 0, o) : '') +
      (p > 0 ? `<rect width="1080" height="1920" fill="#060912" opacity="${.66 * clamp(p)}"/>` + g(540, 780, 1.8 * p, doc(P, t, A.paper.title, '', true), -4) : '');
  },
  // A chat that writes the words itself (set "captions": false). Each message lands when its word is said.
  // A: {name, sub, messages: [{text, on, me} or {on, doc: {title, sum, sign: the word that shows the button}}]}
  chat(t, A, S) {
    const P = S.P; let y = 470, body = '';
    for (const m of A.messages) {
      const a = S.at(m.on) - .1, k = pop((t - a) / .32);
      if (m.doc) { const q = S.at(m.doc.sign || m.on) - .05; if (k > 0) body += g(540, y + 370, k * 1.55, doc(P, t, m.doc.title, m.doc.sum, false), -3) + (t > q ? g(540, y + 620, pop((t - q) / .3) * (1 + .05 * Math.sin(t * 9)), `<g filter="url(#sh)">${rr(-190, -62, 380, 124, 62, P.accent)}</g>${text(0, 20, 'Sign here', 60, P.ink)}`, -3) : ''); y += 760; continue; }
      const L = lines(m.text, 74, 780), w = Math.max(...L.map(x => wide(x, 74, 700))) + 110, h = L.length * 92 + 66;
      if (t > a - .7 && t < a) body += g(150, y + 60, 1.2, `${rr(-70, -44, 170, 88, 44, '#fff')}${[0, 1, 2].map(i => `<circle cx="${-28 + i * 42}" cy="${-6 * Math.max(0, Math.sin(t * 12 - i))}" r="11" fill="#9aa3b2"/>`).join('')}`);
      if (k > 0) body += g(m.me ? 1010 - w * k / 2 : 70 + w * k / 2, y + h / 2, k, `<g filter="url(#sh)">${rr(-w / 2, -h / 2, w, h, 54, m.me ? '#2a6df4' : '#fff')}</g>${L.map((x, i) => text(-w / 2 + 55, -h / 2 + 98 + i * 92, x, 74, m.me ? '#fff' : '#14181f', { a: 'start', w: 700 })).join('')}`);
      y += h + 40;
    }
    return ground(S, P.warm1, P.warm2, '#fff') + body + `<g filter="url(#sh)">${rr(0, 0, 1080, 400, 0, P.ink)}</g>` + g(168, 286, .5, bot(P, t, 'talk')) + text(282, 280, A.name, 68, '#fff', { a: 'start', font: 'Display' }) + text(282, 340, A.sub || '', 40, P.accent, { a: 'start', w: 700 });
  },
  // A true headline as proof: the outlet, the date and the exact words, with one part marked. A: {source, title, mark}
  article(t, A, S) {
    const P = S.P, size = 74, L = lines(A.title, size, 800, 800), h = L.length * 94 + 190, cy = S.H * (S.H > 1200 ? .4 : .48), k = pop((t + .1) / .4), x0 = -420, y0 = -h / 2 + 172;
    const mark = L.map((x, i) => { const j = x.indexOf(A.mark || '\u0000'); if (j < 0) return ''; const w0 = wide(x.slice(0, j), size, 800), w = wide(A.mark, size, 800), m = io((t - (A.on ? S.at(A.on) : .6)) / .45); return rr(x0 + w0 - 8, y0 + i * 94 - 64, (w + 16) * m, 84, 12, '#FFE27A'); }).join('');
    return ground(S, P.warm1, P.warm2, '#fff') + `<circle cx="540" cy="${cy}" r="640" fill="url(#gl)" opacity=".5"/>` + g(540, cy, k * (1 + .03 * t / S.dur), `<g filter="url(#sh)">${rr(-480, -h / 2, 960, h, 40, '#fff')}</g>${text(x0, -h / 2 + 82, A.source, 38, '#6b7385', { a: 'start', w: 700 })}${mark}${L.map((x, i) => text(x0, y0 + i * 94, x, size, '#14181f', { a: 'start', w: 800 })).join('')}`, -1.5);
  },
  // A real picture. It fills the frame when little is lost; else it stays whole, on a card over its own soft copy.
  // A: {file, label, from: [x, y, zoom], to: [x, y, zoom]}   x and y: 0 to 1, the place in the picture to look at; zoom 1 fills the frame
  photo(t, A, S) {
    const k = io(t / Math.max(1.5, S.dur)), show = A.from || A.to || keeps(A, S.W, S.H) >= .6, x1 = S.W - 80, tall = S.H > 1200;
    const top = tall ? 270 : 160, h1 = Math.min(S.H * .72, x1 * A.h / A.w, A.label ? (tall ? 1440 : S.H - 130) - top : 1e9), w1 = h1 * A.w / A.h, cy = Math.max(S.H * (tall ? .4 : .46), A.label ? top + h1 / 2 : 0);      // the label stands over the card, inside the picture
    const f = A.from || [...A.focus, 1], e = A.to || [...A.focus, 1.07], at = f.map((v, i) => v + (e[i] - v) * k);
    return (show ? fill(A, 0, 0, S.W, S.H, at) : fill({ ...A, url: A.soft }, 0, 0, S.W, S.H, [.5, .5, 1.1]) + `<rect width="${S.W}" height="${S.H}" fill="#000" opacity=".3"/><defs><filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="16" stdDeviation="20" flood-color="#000" flood-opacity=".45"/></filter></defs>` + g(540, cy, pop((t + .2) / .4) * (1 + .03 * k), `<g filter="url(#sh)">${card(A, w1, h1)}</g>`)) +
      (A.label ? label(S, A.label, show ? S.H * (S.H > 1200 ? .17 : .13) : cy - h1 / 2 - 60, on(t, .12)) : '') + credit(S, A.credit);
  },
  // Up to three real pictures. Each card lands when its word is said. A: {items: [{file, label, on}]}
  photos(t, A, S) {
    const P = S.P, n = A.items.length, full = S.H > 1200, spots = full ? (n === 1 ? [[540, 760]] : n === 2 ? [[540, 440], [540, 1020]] : [[540, 340], [540, 790], [540, 1240]]) : n === 1 ? [[540, 450]] : n === 2 ? [[290, 450], [790, 450]] : [[200, 450], [540, 450], [880, 450]];
    const w = full ? (n === 3 ? 660 : 820) : n === 1 ? 860 : n === 2 ? 470 : 320, h = full ? (n === 3 ? 390 : 500) : n === 1 ? 640 : 560;
    return ground(S, P.warm1, P.warm2, '#fff') + A.items.map((it, i) => { const k = pop((t - (it.on ? S.at(it.on) - .12 : i * .5 - .1)) / .38), [x, y] = spots[i]; return k <= 0 ? '' : g(x, y, k, `<g filter="url(#sh)">${card(it, w, h, 1.02 + t * .01)}</g>${it.label ? `${rr(-wide(it.label, 42) / 2 - 28, h / 2 - 44, wide(it.label, 42) + 56, 74, 20, P.ink)}${text(0, h / 2 + 8, it.label, 42, '#fff')}` : ''}`, (i % 2 ? 1 : -1) * (n > 1 ? 1.5 : 1)); }).join('') + credit(S, A.items.map(x => x.credit).filter(Boolean).join(' / '));
  },
  // A name tag over the speaker (clear ground). A: {name, sub, icon: "bot" | "play" | "person", sec: how long it stays, y}
  tag(t, A, S) {
    const P = S.P, end = Math.min(S.dur, A.sec || 99), k = Math.min(on(t, 0, .35), A.sec && A.sec < S.dur ? 1 - on(t, end - .3, .3) : 1), size = Math.min(70, 70 * 720 / wide(A.name, 70, 800, 'Display')), w = Math.max(wide(A.name, size, 800, 'Display'), wide(A.sub, 38, 700)) + 250;
    const pic = { bot: g(104, -4, .42, bot(P, t, 'talk')), play: `<circle cx="104" r="56" fill="${P.accent}"/><path d="M88 -26 L132 0 L88 26z" fill="${P.ink}" stroke="${P.ink}" stroke-width="10" stroke-linejoin="round"/>`, person: g(104, 4, .68, person(P.accent)) }[A.icon || 'person'];
    return k <= 0 ? '' : `<defs><filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity=".45"/></filter></defs>` + g(-w + k * (w + 60), A.y || 300, 1, `<g filter="url(#sh)">${rr(0, -86, w, 172, 46, P.ink)}</g>${pic}${text(206, 0, A.name, size, P.accent, { a: 'start', font: 'Display' })}${text(206, 50, A.sub, 38, '#fff', { a: 'start', w: 700 })}`);
  },
  // A few against a crowd. The crowd fills the picture one after the other. A: {few, fewLabel, many, manyLabel, on: the word that starts the crowd}
  versus(t, A, S) {
    const P = S.P, full = S.H > 1200, alone = !A.many, a = A.on ? S.at(A.on) - .1 : 1.2, n = A.many, top = full ? 620 : 410, room = (full ? 1330 : 860) - top, cols = Math.max(1, Math.ceil(Math.sqrt(n * 1000 / room / 1.08))), rows = Math.ceil(n / cols), dx = 1000 / cols, dy = Math.min(dx * 1.12, room / rows);
    const crowd = t < a || !n ? '' : Array.from({ length: n }, (_, i) => { const r = Math.floor(i / cols), c = i % cols, k = pop((t - a - i / n * 1.2) / .25); return k <= 0 ? '' : g(40 + dx * (c + .5), top + dy * (r + .5), k * Math.min(dx / 205, dy / 190), person(i * 7 % 5 ? '#c3cae2' : '#eef1fb')); }).join('');
    const gap = alone ? 330 : full ? 230 : 190, size = alone ? 1.9 : full ? 1.15 : .85, y = alone ? S.H * .42 : full ? 330 : 190;
    return ground(S, P.ink2, P.ink, P.accent) + `<circle cx="540" cy="${y}" r="420" fill="url(#gl)"/>` + Array.from({ length: A.few }, (_, i) => g(540 + (i - (A.few - 1) / 2) * gap, y + Math.sin(t * 3 + i * 1.5) * 6, size * pop((t + .15 - i * .18) / .35), person(P.accent))).join('') +
      text(540, y + (alone ? 290 : full ? 170 : 130), A.fewLabel, alone ? 64 : full ? 60 : 46, '#fff', { w: 800 }) + crowd + (A.manyLabel ? text(540, top - (full ? 34 : 22), A.manyLabel, full ? 48 : 38, '#fff', { w: 700, o: on(t, a, .3) }) : '');
  },
  // Short words in speech bubbles, one after the other: many people, languages, opinions. A: {title, items: [up to 8 short words]}
  hello(t, A, S) {
    const P = S.P, full = S.H > 1200, col = ['#fff', P.accent, '#FFE27A'], at = [[230, .26], [800, .22], [520, .42], [180, .56], [880, .5], [420, .72], [760, .76], [150, .84]], step = Math.min(.32, (S.dur - .8) / A.items.length);
    return ground(S, P.warm1, P.warm2, '#fff') + A.items.map((w, i) => { const k = pop((t + .15 - i * step) / .35), [x0, y] = at[i], size = full ? 76 : 60, W = wide(w, size, 800) + 90, h = size * 1.75, x = clamp(x0, W / 2 + 40, 1040 - W / 2); return k <= 0 ? '' : g(x, S.H * (full ? .1 + y * .62 : .1 + y * .92) + Math.sin(t * 2.2 + i) * 8, k, `<g filter="url(#sh)">${rr(-W / 2, -h / 2, W, h, h / 2, col[i % 3])}<path d="M${-20} ${h / 2 - 6} l0 34 l38 -34z" fill="${col[i % 3]}"/></g>${text(0, size * .34, w, size, '#14181f')}`); }).join('') + (A.title ? text(540, full ? 190 : 84, A.title, full ? 60 : 52, '#fff', { w: 800, o: on(t, .05) }) : '');
  },
  // Two bars, the second one grows. A: {from: {value, label}, to: {value, label, on}, unit}
  bars(t, A, S) {
    const P = S.P, full = S.H > 1200, base = full ? 1230 : 790, high = full ? 760 : 470, b = S.at(A.to.on) - .25, k1 = io(t / .6), k2 = io((t - b) / .9), h1 = high * A.from.value / A.to.value;
    const bar = (x, h, v, l, c, o) => `<g opacity="${o}">${rr(x - 150, base - h, 300, h, 34, c)}${text(x, base - h - 36, v, full ? 112 : 84, '#fff', { font: 'Display' })}${text(x, base + 66, l, full ? 54 : 44, '#fff', { w: 700, o: .85 })}</g>`;
    const num = v => (Math.round(v * 10) / 10).toLocaleString('en-US') + (A.unit || '');
    return ground(S, P.warm1, P.warm2, '#fff') + (A.title ? text(540, full ? 250 : 110, A.title, full ? 64 : 50, '#fff', { w: 800, o: on(t, .05) }) : '') + rr(120, base, 840, 8, 4, '#ffffff66') + bar(330, h1 * k1, num(A.from.value * k1), A.from.label, '#ffffff88', 1) + (t > b ? bar(750, Math.max(8, high * k2), num(A.to.value * k2), A.to.label, P.accent, 1) : '');
  },
  // A line that goes up or down with no numbers. A: {label: what it counts, shape: even | faster | slower | down, said: the
  // speaker's words for faster or slower, from: "2015", to: "today"}. Without "said" it rises evenly: a steep end is a claim.
  trend(t, A, S) {
    const P = S.P, full = S.H > 1200, x0 = 170, x1 = 910, y0 = full ? 1180 : 720, y1 = full ? 560 : 260, k = io((t - .2) / 1.5);
    const f = { even: x => .12 + .76 * x, faster: x => .08 + .84 * x * x, slower: x => .08 + .84 * (1 - (1 - x) ** 2), down: x => .88 - .72 * x }[A.shape || 'even'];
    const pts = Array.from({ length: 41 }, (_, i) => i / 40).filter(x => x <= k + 1e-9), X = x => x0 + (x1 - x0) * x, Y = y => y0 - (y0 - y1) * y;
    const line = pts.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(f(x)).toFixed(1)}`).join(' '), end = pts.at(-1) ?? 0;
    return ground(S, P.warm1, P.warm2, '#fff') + text(540, y1 - (full ? 150 : 110), A.label, full ? 72 : 56, '#fff', { font: 'Display', o: on(t, .05) }) +
      rr(x0 - 4, y1 - 40, 8, y0 - y1 + 44, 4, '#ffffff66') + rr(x0 - 4, y0, x1 - x0 + 8, 8, 4, '#ffffff66') +
      (pts.length > 1 ? `<path d="${line}" fill="none" stroke="${P.accent}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>` : '') +
      `<circle cx="${X(end)}" cy="${Y(f(end))}" r="${22 * pop((t - .2) / .4)}" fill="${P.accent}"/>` +
      (A.from ? text(x0, y0 + 74, A.from, full ? 48 : 40, '#fff', { a: 'start', w: 700, o: on(t, .1) * .85 }) : '') +
      (A.to ? text(x1, y0 + 74, A.to, full ? 48 : 40, '#fff', { a: 'end', w: 700, o: on(t, .1) * .85 }) : '');
  },
};

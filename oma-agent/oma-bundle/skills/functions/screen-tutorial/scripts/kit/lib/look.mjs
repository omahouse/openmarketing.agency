// Brand look loader: look.json -> CSS (font faces + variables) usable in any HTML layer (title cards, captions, HyperFrames).
import fs from 'node:fs'; import path from 'node:path';
export function loadLook(dir) {
  const look = JSON.parse(fs.readFileSync(path.join(dir, 'look.json'), 'utf8'));
  const url = f => 'data:' + (f.endsWith('.woff2') ? 'font/woff2' : f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream') + ';base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
  const p = look.palette;
  const css = `
@font-face{font-family:'${look.fonts.display.family}';src:url(${url(look.fonts.display.file)}) format('woff2');font-weight:100 900}
@font-face{font-family:'${look.fonts.body.family}';src:url(${url(look.fonts.body.file)}) format('woff2');font-weight:100 900}
:root{--ground:${p.ground};--surface:${p.surface};--ink:${p.ink};--primary:${p.primary};--brand:${p.brand};--accent:${p.accent};
--g1:${p.gradient[0]};--g2:${p.gradient[1]};--dark:${p.dark_ground};--border:${p.border};
--font-display:'${look.fonts.display.family}',sans-serif;--font-body:'${look.fonts.body.family}',sans-serif}`;
  return { look, css, asset: f => url(f) };
}

// ---- colour: text colours that stay readable on every colour behind them (WCAG 2 contrast)
export const rgb = h => { let x = String(h).replace('#', ''); if (x.length < 6) x = [...x.slice(0, 3)].map(d => d + d).join(''); const n = parseInt(x.slice(0, 6), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
export const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a)); // fg at opacity a, on bg
const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const worst = (c, bgs) => Math.min(...bgs.map(b => contrast(typeof c === 'string' ? rgb(c) : c, b)));
// every colour a backdrop shows: its base colours, and its blobs (opacity .55) on each of them
export const backdropColors = (bd, P) => {
  const base = (bd.base ?? P.gradient).map(rgb), blobs = (bd.type === 'flat' ? [] : bd.blobs ?? []).map(rgb);
  return [...base, ...blobs.flatMap(b => base.map(c => over(b, 0.55, c)))];
};
// the colour, moved toward white (on dark backgrounds) or toward ink (on light ones) until it reaches `min` on all of them
export function readable(color, bgs, min = 4.5) {
  let c = rgb(color); const to = bgs.reduce((n, b) => n + luminance(b), 0) / bgs.length < 0.3 ? [255, 255, 255] : [12, 12, 20];
  for (let k = 0; k < 30 && worst(c, bgs) < min; k++) c = c.map((v, i) => v + (to[i] - v) * 0.12);
  return hex(c);
}
// the lowest opacity, from `from` up, at which text of `color` reaches `min` on every background
export function alphaFor(color, bgs, min, from = 0.5) {
  const c = rgb(color); let a = from;
  while (a < 1 && Math.min(...bgs.map(b => contrast(over(c, a, b), b))) < min) a = Math.round((a + 0.02) * 100) / 100;
  return Math.min(1, a);
}

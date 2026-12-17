// Style: what changes from one tutorial to the next inside one brand look, so a channel never looks made by a machine.
// The look (colours, type set, logo, voice) never changes. A style picks how things move and how the word being said
// is lit. Every option keeps the format's boxes (app view, caption box, chip spot), so frames.py checks every style the
// same way, and studio.mjs records the style and its contrast in camera.json.
// usage: node lib/style.mjs <plan.json> [--recent 5]   -> prints and writes videos/<key>.style.json (key: the tutorial)
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

export const OPTIONS = {
  // the app card's entrance on 16:9 formats that rise in ("tilt-rise"); vertical and full-bleed formats keep theirs
  entrance: ['tilt', 'flat', 'swing'],
  // how the title (or the hook) comes in
  title: ['rise', 'mask', 'pop', 'slide'],
  // how the word being said is lit in the captions
  caption: ['lit', 'box', 'underline'],
  // the step chip
  chip: ['pill', 'tab', 'ghost'],
  // the mark on each click
  click: ['ring', 'dot', 'double'],
  // where the backdrop's light sits and how it drifts
  backdrop: ['dawn', 'split', 'orbit'],
  // how the end card comes in
  outro: ['rise', 'pop', 'wipe'],
};
export const DEFAULT_STYLE = { entrance: 'tilt', title: 'rise', caption: 'lit', chip: 'pill', click: 'ring', backdrop: 'dawn', outro: 'rise' };

/** The tutorial a plan belongs to: its id without the take suffixes, so a film and its Short share one style. */
export function styleKey(plan) {
  if (plan.style?.key) return plan.style.key;
  let k = plan.id; for (let i = 0; i < 3; i++) k = k.replace(/-(fast|short|narrow|vertical|wide|tall)$/, '');
  return k;
}

// a small seeded random (mulberry32), so the same tutorial always gets the same style
function rng(seed) {
  let a = [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 1779033703);
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/**
 * Pick a style for a tutorial: seeded by its key; no option the same as in the last video, and no style that shares
 * more than 3 options with any of the recent ones. `recent` is a list of styles, newest first.
 */
export function pickStyle(key, recent = [], fixed = {}) {
  const r = rng(key), last = recent[0];
  for (let tries = 0; tries < 400; tries++) {
    const s = { ...Object.fromEntries(Object.entries(OPTIONS).map(([d, opts]) => {
      const free = opts.filter(o => !last || o !== last[d] || tries > 200);
      return [d, free[Math.floor(r() * free.length)]];
    })), ...fixed };
    if (recent.every(p => Object.keys(OPTIONS).filter(d => p[d] === s[d]).length <= 3) || tries > 300) return { key, ...s };
  }
  return { key, ...DEFAULT_STYLE, ...fixed };
}

/** The styles of the last n tutorials made in this work folder (videos/*.style.json), newest first, without `key`. */
export function recentStyles(dir = 'videos', n = 5, except = null) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.style.json')).map(f => path.join(dir, f))
    .map(f => ({ f, t: fs.statSync(f).mtimeMs, s: JSON.parse(fs.readFileSync(f, 'utf8')) }))
    .filter(x => x.s.key !== except).sort((a, b) => b.t - a.t).slice(0, n).map(x => x.s);
}

/**
 * The style of a plan: videos/<key>.style.json when it exists (the film and its Short share it), else a new pick that
 * is written there. The plan may fix options in `style` ({"caption": "box"}); unknown values are an error.
 */
export function styleFor(plan, dir = 'videos') {
  const key = styleKey(plan), file = path.join(dir, `${key}.style.json`);
  const fixed = Object.fromEntries(Object.entries(plan.style ?? {}).filter(([d]) => d !== 'key'));
  for (const [d, v] of Object.entries(fixed)) if (!OPTIONS[d]?.includes(v)) throw new Error(`plan style ${d}: "${v}" is not one of ${(OPTIONS[d] ?? []).join(', ') || '(no such option)'}`);
  if (fs.existsSync(file)) {
    const s = { ...DEFAULT_STYLE, ...JSON.parse(fs.readFileSync(file, 'utf8')), ...fixed };
    return { style: s, file, fresh: false };
  }
  const s = pickStyle(key, recentStyles(dir, 5, key), fixed);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(s, null, 1) + '\n');
  return { style: s, file, fresh: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const { style, file, fresh } = styleFor(plan);
  console.log(`style ${fresh ? 'picked' : 'kept'} ${file}: ${Object.keys(OPTIONS).map(d => `${d} ${style[d]}`).join(', ')}`);
}

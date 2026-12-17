// Layout boxes of a styled format, in output px: the app view, the caption box and the vertical safe box.
// studio.mjs draws the captions from these boxes and writes them to camera.json; frames.py checks frames against them.
// usage (for older renders without a layout in camera.json): node lib/layout.mjs <format>  -> JSON
import { pathToFileURL } from 'node:url';
import { FORMATS } from '../formats.mjs';

export const SAFE_V = { x: 65, y: 288, w: 823, h: 960 }; // 9:16 platform safe box (x 65-888, y 288-1248)

export function layoutOf(F) {
  const C = F.card, ch = F.chrome ?? 0, cardH = C.h + ch, W = F.W, H = F.H;
  const captions = {
    band: { x: 0, y: C.y + cardH + 24, w: W, h: H - C.y - cardH - 40 },
    'under-card': { x: C.x, y: C.y + cardH + 26, w: C.w, h: H - C.y - cardH - 50 },
    overlay: { x: 0, y: H - 56 - 120, w: W, h: 120 },
    big: { x: 65, y: 1010, w: 823, h: 230 },
    'big-low': { x: 65, y: C.y + C.h + 40, w: 823, h: 1248 - C.y - C.h - 40 },
    'band-top': { x: 65, y: 290, w: 823, h: 240 },
  }[F.captions] ?? null;
  // caption text size and padding (studio.mjs capStyle), so a check can estimate the caption pill
  const capFont = { 'band-top': { fs: 80, lh: 1.06, pad: 0 }, big: { fs: 66, lh: 1.32, pad: 40 }, 'big-low': { fs: 66, lh: 1.32, pad: 40 },
    overlay: { fs: 40, lh: 1.25, pad: 52 }, band: { fs: 38, lh: 1.25, pad: 52 }, 'under-card': { fs: 38, lh: 1.25, pad: 52 } }[F.captions] ?? null;
  // step chip: its left (or right, for chrome-right) anchor and height (studio.mjs chipCss); its width follows its text
  const vert = H > W, chH = vert ? 60 : 44;
  const chip = {
    'top-left': { x: C.x + 18, y: Math.max(6, C.y - 50), h: chH }, 'safe-top': { x: 65, y: 300, h: chH }, 'card-corner': { x: C.x + 16, y: C.y - 58, h: chH },
    'chrome-right': { right: C.x + C.w - 14, y: C.y + (ch - 38) / 2, h: 38 }, 'host-panel': { x: 500, y: 196, h: chH },
  }[F.chip] ?? null;
  // foot (stack formats): the brand and the step dots under the card, so the frame under the app is not bare backdrop
  const foot = F.foot ? { x: 65, y: C.y + cardH + 70, w: 823, h: 130 } : null;
  return { id: F.id, W, H, mode: F.mode, fit: F.fit ?? 'contain', card: { ...C }, chrome: ch,
    view: { x: C.x, y: C.y + ch, w: C.w, h: C.h }, captions, capFont, capStyle: F.captions, chip, foot, intro: F.intro, safe: H > W ? SAFE_V : null, tilt: !!F.tilt, host: !!F.host };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const F = FORMATS[process.argv[2]]; if (!F) { console.error('unknown format ' + process.argv[2]); process.exit(2); }
  console.log(JSON.stringify(layoutOf(F)));
}

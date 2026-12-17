// Screen-tutorial formats. Each format = one layout + one camera rule set; the brand look fills it.
// Sizes, paddings and springs were measured from open-source screen recorders. Content is the clean take: 1600x900 CSS px at 2x.
export const FORMATS = {
  // ---------- landscape 16:9 ----------
  'studio-card': { // L1 floating window on the brand backdrop; the whole card springs in on each action
    id: 'L1', W: 1920, H: 1080, mode: 'card', card: { x: 192, y: 54, w: 1536, h: 864 }, radius: 26,
    cam: { autoZoom: 1.7, typeZoom: 2.0 }, cursor: 34, captions: 'band', chip: 'top-left', intro: 'tilt-rise', outro: 'cta-shrink',
  },
  'browser-chrome': { // L3 browser window with the product URL; content zooms inside the window
    id: 'L3', W: 1920, H: 1080, mode: 'inner', card: { x: 216, y: 36, w: 1488, h: 837 }, chrome: 46, radius: 18,
    cam: { autoZoom: 1.6, typeZoom: 1.9 }, cursor: 32, captions: 'band', chip: 'chrome-right', intro: 'tilt-rise', outro: 'cta-shrink',
  },
  'step-rail': { // L8 step list on the left, the live screen on the right
    id: 'L8', W: 1920, H: 1080, mode: 'inner', card: { x: 560, y: 120, w: 1296, h: 729 }, radius: 22, rail: { x: 64, w: 448 },
    cam: { autoZoom: 1.6, typeZoom: 1.9 }, cursor: 32, captions: 'under-card', chip: 'none', intro: 'tilt-rise', outro: 'cta-shrink',
  },
  'full-bleed': { // L2 no frame; the UI fills the screen and the camera glides
    id: 'L2', W: 1920, H: 1080, mode: 'card', card: { x: 0, y: 0, w: 1920, h: 1080 }, radius: 0,
    cam: { autoZoom: 1.5, typeZoom: 1.8, calm: true }, cursor: 30, captions: 'overlay', chip: 'top-left', intro: 'title-over', outro: 'cta-fade',
  },
  'cinematic': { // L4 3D-tilted card with a slow dolly; for launch and release clips
    id: 'L4', W: 1920, H: 1080, mode: 'card', card: { x: 288, y: 108, w: 1344, h: 756 }, radius: 24, tilt: true,
    cam: { autoZoom: 1.5, typeZoom: 1.7, calm: true }, cursor: 34, captions: 'band', chip: 'none', intro: 'tilt-rise', outro: 'cta-shrink',
  },
  // ---------- vertical 9:16 (safe box x 65-888, y 288-1248; aim focus at 476,768) ----------
  'vertical-follow': { // V1 a 9:16 window of the take glides with the work
    id: 'V1', W: 1080, H: 1920, mode: 'inner', fit: 'cover', card: { x: 0, y: 0, w: 1080, h: 1920 }, radius: 0, clear: true,
    cam: { follow: true, followZoom: 0.68, typeZoom: 1, autoZoom: 1, viewW: 506, maxGain: 1.6, autoGain: 1.15, typeGain: 1.3 }, cursor: 34, captions: 'big', chip: 'safe-top', intro: 'hook-over', outro: 'cta-fade',
  },
  'vertical-stack': { // V2 hook band on top, zoomed screen card in the middle, captions in the band
    id: 'V2', W: 1080, H: 1920, mode: 'inner', fit: 'cover', card: { x: 40, y: 600, w: 1000, h: 720 }, radius: 30,
    cam: { autoZoom: 1, typeZoom: 1, follow: true, followZoom: 1.25, viewW: 1250, maxGain: 1.7, autoGain: 1.25, typeGain: 1.4 }, cursor: 30, captions: 'band-top', chip: 'card-corner', foot: true, intro: 'hook-band', outro: 'cta-shrink',
  },
  'speed-demo': { // V11 vertical-stack over a sped-up take (speed.mjs): a real wait plays fast under an honest real-time badge
    id: 'V11', W: 1080, H: 1920, mode: 'inner', fit: 'cover', card: { x: 40, y: 600, w: 1000, h: 720 }, radius: 30, speed: true,
    cam: { autoZoom: 1, typeZoom: 1, follow: true, followZoom: 1.25, viewW: 1250, maxGain: 1.7, autoGain: 1.25, typeGain: 1.4 }, cursor: 30, captions: 'band-top', chip: 'card-corner', foot: true, intro: 'hook-band', outro: 'cta-shrink',
  },
  'vertical-card': { // V3 the 16:9 card sits mid-frame and springs to fill the width on each action
    id: 'V3', W: 1080, H: 1920, mode: 'card', card: { x: 40, y: 560, w: 1000, h: 563 }, radius: 26,
    cam: { autoZoom: 2.2, typeZoom: 2.4 }, cursor: 34, captions: 'big-low', chip: 'safe-top', intro: 'hook-band', outro: 'cta-shrink',
  },
  // ---------- Higgsfield tier: a generated host on top of the screen formats (need --host hf/<run>) ----------
  'host-split': { // H1 9:16: host full frame for hook and CTA; steps alternate host card above the screen card, or the screen alone
    id: 'H1', W: 1080, H: 1920, mode: 'inner', fit: 'cover', card: { x: 40, y: 730, w: 1000, h: 740 }, radius: 30, host: true,
    cam: { autoZoom: 1, typeZoom: 1, follow: true, followZoom: 1.15, viewW: 1400, maxGain: 1.6, autoGain: 1.2, typeGain: 1.35 }, cursor: 30, captions: 'host', chip: 'host-panel', intro: 'host', outro: 'host',
  },
  'host-studio': { // H2 16:9: host portrait card beside the title, a talking bubble on some steps, host card and CTA at the end
    id: 'H2', W: 1920, H: 1080, mode: 'card', card: { x: 192, y: 54, w: 1536, h: 864 }, radius: 26, host: true,
    cam: { autoZoom: 1.35, typeZoom: 1.6 }, cursor: 34, captions: 'band', chip: 'top-left', intro: 'host', outro: 'host',
  },
};

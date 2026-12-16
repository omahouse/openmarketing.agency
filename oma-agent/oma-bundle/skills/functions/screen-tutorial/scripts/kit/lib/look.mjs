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

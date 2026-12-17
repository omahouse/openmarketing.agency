// The look's type set (lib/type.mjs), for work outside studio.mjs and carousel.mjs.
//   node fonts.mjs show looks/<brand>                      -> which set, and the font of each role
//   node fonts.mjs install looks/<brand> <project>/assets  -> copies the font files to <dir>/fonts and writes <dir>/fonts.css
//                                                             (a motion film links assets/fonts.css and uses its four --font-* names)
//   node fonts.mjs specimen [looks/<brand>] [out.html]     -> one page that shows every set (or the look's set) at video sizes
import fs from 'node:fs'; import path from 'node:path';
import { TYPE_SETS, typeSet, installFonts, inlineFonts, setName } from './lib/type.mjs';

const [mode, a, b] = process.argv.slice(2);
const readLook = dir => JSON.parse(fs.readFileSync(path.join(dir, 'look.json'), 'utf8'));
const vars = T => `:root{--font-title:${T.title.stack};--font-caption:${T.caption.stack};--font-ui:${T.ui.stack};--font-mono:${T.mono.stack};--weight-title:${T.title.weight};--weight-caption:${T.caption.weight}}`;

if (mode === 'show' && a) {
  const look = readLook(a); const T = typeSet(look, a);
  console.log(`set ${T.name}${look.type?.why ? ` (${look.type.why})` : ''}`);
  for (const k of ['title', 'caption', 'ui', 'mono']) console.log(`${k.padEnd(8)} ${T[k].family} ${T[k].weight}`);
} else if (mode === 'install' && a && b) {
  const T = typeSet(readLook(a), a);
  fs.writeFileSync(path.join(b, 'fonts.css'), installFonts(T, path.join(b, 'fonts'), 'fonts') + '\n' + vars(T) + '\n');
  console.log(`set ${T.name}: ${path.join(b, 'fonts.css')}`);
} else if (mode === 'specimen') {
  const out = (a?.endsWith('.html') ? a : b) ?? 'scratch/type-specimen.html';
  const lookDir = a && !a.endsWith('.html') ? a : null; const look = lookDir ? readLook(lookDir) : null;
  const names = look ? [setName(look)] : Object.keys(TYPE_SETS);
  const blocks = names.map(n => {
    const T = typeSet(look ?? { type: { set: n } }, lookDir ?? '.');
    const f = k => `font-family:${T[k].stack}`;
    return { css: inlineFonts(T), html: `<section>
<div class="tag">${n}${TYPE_SETS[n] ? ' — ' + TYPE_SETS[n].when : ''}</div>
<div class="frame"><div class="k" style="${f('ui')};font-weight:800">PRESENTON TUTORIAL</div>
<div class="t" style="${f('title')};font-weight:${T.title.weight}">Turn a PPTX into a template</div>
<div class="row"><span class="chip" style="${f('ui')}"><b>Step 2</b> Upload your deck</span><span class="url" style="${f('mono')}">app.presenton.ai/custom-template</span><span class="spd" style="${f('mono')}">12.4 s</span></div>
<div class="cap" style="${f('caption')};font-weight:${T.caption.weight}">Click <span>Analyze PowerPoint</span> and wait for the layouts</div>
<div class="pill" style="${f('ui')}">Choose the model in the list, then click Save Configuration.</div>
<div class="steps" style="${f('ui')}"><div>1 Set the Ollama URL</div><div class="on">2 Check your models</div><div>3 Pick your model 0123456789 Il1 O0</div></div></div>
<div class="who">title ${T.title.family} ${T.title.weight} · captions ${T.caption.family} ${T.caption.weight} · UI ${T.ui.family} · mono ${T.mono.family}</div></section>` };
  });
  const page = `<!doctype html><meta charset="utf-8"><style>${blocks.map(x => x.css).join('\n')}
body{margin:0;background:#e9e9ef;font-family:system-ui;padding:30px}
section{margin:0 0 36px} .tag{font:600 15px system-ui;color:#333;margin:0 0 8px} .who{font:13px system-ui;color:#555;margin-top:6px}
.frame{width:1600px;height:560px;box-sizing:border-box;padding:56px 70px;border-radius:22px;background:linear-gradient(135deg,#1b1250,#5b2dbd);color:#fff;position:relative;overflow:hidden}
.k{font-size:22px;letter-spacing:.2em;color:#c9b8ff} .t{font-size:104px;line-height:1;letter-spacing:-0.03em;margin:14px 0 30px}
.row{display:flex;gap:22px;align-items:center} .chip{display:inline-flex;gap:10px;align-items:center;background:#fff;color:#222;border-radius:22px;padding:6px 18px 6px 6px;font-size:20px;font-weight:700}
.chip b{background:#7a5af8;color:#fff;border-radius:15px;padding:6px 12px;font-size:16px;letter-spacing:.04em;text-transform:uppercase}
.url{background:#fff;color:#3b3b45;border-radius:15px;padding:5px 16px;font-size:14px;font-weight:500} .spd{background:rgba(12,12,20,.86);border-radius:30px;padding:6px 16px;font-size:22px;font-weight:700}
.cap{font-size:62px;line-height:1.1;letter-spacing:-0.01em;margin-top:34px;max-width:1050px} .cap span{color:#d6c8ff}
.pill{position:absolute;left:70px;bottom:44px;background:rgba(12,12,20,.82);border-radius:16px;padding:10px 22px;font-size:34px;font-weight:700}
.steps{position:absolute;right:70px;top:190px;width:330px;font-size:22px;font-weight:700;color:#cbbff5} .steps div{padding:12px 14px;border-radius:14px} .steps .on{background:rgba(255,255,255,.16);color:#fff}
</style>${blocks.map(x => x.html).join('\n')}`;
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, page); console.log(out);
} else {
  console.error('usage: node fonts.mjs show <look dir> | install <look dir> <assets dir> | specimen [look dir] [out.html]'); process.exit(2);
}

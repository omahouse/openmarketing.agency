// Type sets: the fonts every tutorial uses. A brand's own fonts often look poor at video sizes (wide display faces,
// thin strokes, odd numbers), so the look names one of these sets instead, and uses the brand's fonts only when the
// owner asked for them in so many words (look.type.set = "brand"). Rules for picking: the brand-look skill, references/type-sets.md.
// All fonts are OFL and come with the kit's npm packages (@fontsource-variable/*), so a render needs no download.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// family -> its npm package
export const FAMILIES = {
  'Inter': '@fontsource-variable/inter',
  'Inter Tight': '@fontsource-variable/inter-tight',
  'Plus Jakarta Sans': '@fontsource-variable/plus-jakarta-sans',
  'Geist': '@fontsource-variable/geist',
  'Geist Mono': '@fontsource-variable/geist-mono',
  'Source Serif 4': '@fontsource-variable/source-serif-4',
  'JetBrains Mono': '@fontsource-variable/jetbrains-mono',
};

// Roles: title (intro title, step-rail title, end card, carousel heading, logo text), caption (captions and kinetic
// text), ui (step chip, step list, kicker, badges, links), mono (URL bar, keys, code, typed values, the speed counter).
export const TYPE_SETS = {
  clean: {
    when: 'The default. B2B SaaS, productivity, docs and help-centre films, settings and admin walkthroughs, and any brand you are not sure about.',
    title: ['Inter Tight', 800], caption: ['Inter Tight', 800], ui: ['Inter', 600], mono: ['JetBrains Mono', 600],
  },
  friendly: {
    when: 'Consumer, creator, education and health apps; onboarding for people who are not technical; a casual, warm brand voice; Shorts-first channels.',
    title: ['Plus Jakarta Sans', 800], caption: ['Plus Jakarta Sans', 800], ui: ['Plus Jakarta Sans', 600], mono: ['JetBrains Mono', 600],
  },
  technical: {
    when: 'Developer tools, APIs, CLIs, infrastructure, data and AI-model tools; screens that show code, terminals, config or keys.',
    title: ['Geist', 800], caption: ['Geist', 800], ui: ['Geist', 600], mono: ['Geist Mono', 600],
  },
  editorial: {
    when: 'Finance, legal, research, publishing and premium brands, and story-led launch films. The serif is for titles only: captions and UI stay sans.',
    title: ['Source Serif 4', 700], caption: ['Inter Tight', 800], ui: ['Inter', 600], mono: ['JetBrains Mono', 600],
  },
};
export const DEFAULT_SET = 'clean';

const GENERIC = { mono: 'ui-monospace,monospace', title: 'sans-serif', caption: 'sans-serif', ui: 'sans-serif' };
const stack = (family, role) => `'${family}',${family === 'Source Serif 4' && role === 'title' ? 'Georgia,serif' : GENERIC[role]}`;

/** The set name a look asks for: its `type.set`, or the default. An unknown name falls back to the default. */
export function setName(look) {
  const name = look?.type?.set;
  return name === 'brand' || TYPE_SETS[name] ? name : DEFAULT_SET;
}

/**
 * The four roles for a look: { name, title, caption, ui, mono }, each { family, weight, stack, files } where files are
 * @font-face entries { family, file (absolute path), range }. With set "brand" the look's own fonts.display/body fill
 * title and ui (and caption, in the body font), and mono comes from the default set.
 */
export function typeSet(look, lookDir) {
  const name = setName(look);
  const base = TYPE_SETS[name === 'brand' ? DEFAULT_SET : name];
  const role = (key, [family, weight]) => ({ family, weight, stack: stack(family, key), files: faces(family) });
  const out = { name };
  for (const key of ['title', 'caption', 'ui', 'mono']) out[key] = role(key, base[key]);
  if (name === 'brand') {
    const own = (f, key, weight) => f?.family ? { family: f.family, weight: f.weight ?? weight, stack: `'${f.family}',${GENERIC[key]}`,
      files: f.file ? [{ family: f.family, file: path.resolve(lookDir, f.file), range: null }] : [] } : out[key];
    out.title = own(look.fonts?.display, 'title', 800);
    out.ui = own(look.fonts?.body, 'ui', 600);
    out.caption = { ...own(look.fonts?.body, 'caption', 800), weight: 800 };
  }
  return out;
}

const cache = new Map();
/** The family's @font-face entries from its package's own CSS: one per script subset, each with its unicode-range. */
export function faces(family) {
  if (cache.has(family)) return cache.get(family);
  const pkg = FAMILIES[family]; if (!pkg) throw new Error(`no package for font ${family}`);
  let css;
  try { css = require.resolve(`${pkg}/index.css`); }
  catch { throw new Error(`MISSING font package ${pkg}: run scripts/setup.sh again`); }
  const dir = path.dirname(css); const out = [];
  for (const block of fs.readFileSync(css, 'utf8').split('@font-face').slice(1)) {
    const file = block.match(/url\(\.\/(files\/[^)]+\.woff2)\)/)?.[1]; if (!file) continue;
    out.push({ family, file: path.join(dir, file), range: block.match(/unicode-range:\s*([^;]+);/)?.[1].trim() ?? null });
  }
  if (!out.length) throw new Error(`no font files in ${pkg}`);
  cache.set(family, out); return out;
}

/** Copy every file the set needs into `dest` and return the @font-face CSS that points at them (relative to `rel`). */
export function installFonts(T, dest, rel = 'assets/fonts') {
  fs.mkdirSync(dest, { recursive: true });
  const seen = new Set(); const css = [];
  for (const key of ['title', 'caption', 'ui', 'mono']) {
    for (const f of T[key].files) {
      if (seen.has(f.file)) continue; seen.add(f.file);
      const name = path.basename(f.file); fs.copyFileSync(f.file, path.join(dest, name));
      css.push(`@font-face{font-family:'${f.family}';font-style:normal;font-display:block;font-weight:100 900;src:url('${rel}/${name}') format('woff2')${f.range ? `;unicode-range:${f.range}` : ''}}`);
    }
  }
  return css.join('\n');
}

/** The same CSS with each file inlined as a data URL, for one-file HTML (title cards, specimens). */
export function inlineFonts(T) {
  const seen = new Set(); const css = [];
  for (const key of ['title', 'caption', 'ui', 'mono']) {
    for (const f of T[key].files) {
      if (seen.has(f.file)) continue; seen.add(f.file);
      const data = fs.readFileSync(f.file).toString('base64');
      css.push(`@font-face{font-family:'${f.family}';font-style:normal;font-display:block;font-weight:100 900;src:url(data:font/woff2;base64,${data}) format('woff2')${f.range ? `;unicode-range:${f.range}` : ''}}`);
    }
  }
  return css.join('\n');
}

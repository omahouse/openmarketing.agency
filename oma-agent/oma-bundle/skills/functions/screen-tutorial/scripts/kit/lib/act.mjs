// Same action DSL as lib/runner.ts, without recording (zoom is a no-op). Used by explore and rehearse.
import fs from 'node:fs'; import path from 'node:path';
export function loc(page, t, exact = t.exact ?? false) {
  let l;
  if (t.testid) l = page.getByTestId(t.testid);
  else if (t.role) l = page.getByRole(t.role, t.name ? { name: t.name, exact } : {});
  else if (t.label) l = page.getByLabel(t.label, { exact });
  else if (t.placeholder) l = page.getByPlaceholder(t.placeholder, { exact });
  else if (t.text) l = page.getByText(t.text, { exact });
  else if (t.css) l = page.locator(t.css);
  else throw new Error('target has no locator: ' + JSON.stringify(t));
  return l;
}
// The element a person would hit: exact name matches first, then the first match that is on top at its centre
// (a dialog over a page: the page's own "E-mail or name" search box must not win over the dialog's "E-mail").
const ON_TOP = `(e => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (e === h || e.contains(h) || [...(e.labels ?? [])].some(lb => lb.contains(h))); })`;
export async function pick(page, t) {
  if (t.nth !== undefined) return loc(page, t).nth(t.nth);
  const first = loc(page, t).first(); await first.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const groups = t.exact === undefined && (t.name || t.label || t.placeholder || t.text) ? [loc(page, t, true), loc(page, t, false)] : [loc(page, t)];
  for (const g of groups) for (const el of await g.all()) { if (await el.isVisible().catch(() => false) && await el.evaluate(new Function('return ' + ON_TOP)()).catch(() => false)) return el; }
  return first;
}
async function point(page, t) {
  if (t.x !== undefined && !t.testid && !t.role && !t.text && !t.css && !t.label && !t.placeholder) return { x: t.x, y: t.y };
  const l = await pick(page, t); await l.waitFor({ state: 'visible', timeout: 10000 });
  const b = await l.boundingBox();
  if (b.width > 360) { const tx = await l.evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(); return q.width > 4 && q.height > 4 ? q.left + Math.min(q.width, 320) / 2 : null; }).catch(() => null);
    if (tx != null && tx > b.x + 4 && tx < b.x + b.width - 4) return { x: tx, y: b.y + b.height / 2 }; }
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
// upload: the file must be a file inside the kit folder (a plan never sends other files to an app)
function uploadPath(f) {
  const kit = fs.realpathSync(process.cwd()); let fp;
  try { fp = fs.realpathSync(path.resolve(f)); } catch { throw new Error('upload: no file ' + f); }
  if (!fp.startsWith(kit + path.sep) || !fs.statSync(fp).isFile()) throw new Error('upload: the file must be a file inside the kit folder: ' + f);
  return fp;
}
async function setFile(page, a, p) {
  const fp = uploadPath(a.file); const inp = page.locator(a.input ?? 'input[type=file]');
  if (await inp.count()) return inp.first().setInputFiles(fp);
  if (!p) throw new Error('upload: no file input on the page; give "input" (css) or a "target" that opens the file picker');
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.mouse.click(p.x, p.y)]);
  await fc.setFiles(fp);
}
export async function act(page, a) {
  switch (a.do) {
    case 'goto': await page.goto(a.url); await page.waitForLoadState('networkidle').catch(() => {}); return;
    case 'click': { const p = await point(page, a.target); await page.mouse.click(p.x, p.y); await page.waitForTimeout(300); return; }
    case 'dblclick': { const p = await point(page, a.target); await page.mouse.dblclick(p.x, p.y); await page.waitForTimeout(300); return; }
    case 'hover': { const p = await point(page, a.target); await page.mouse.move(p.x, p.y); return; }
    case 'type': { if (a.target) { const p = await point(page, a.target); await page.mouse.click(p.x, p.y); } await page.keyboard.type(a.text, { delay: 10 }); return; }
    case 'fill': { const v = a.secret ? process.env[a.secret] : a.text; if (v === undefined) throw new Error('secret env not set: ' + a.secret); await (await pick(page, a.target)).fill(v); return; }
    case 'press': await page.keyboard.press(a.key); await page.waitForTimeout(200); return;
    case 'drag': { const f = await point(page, a.from), t = await point(page, a.to); await page.mouse.move(f.x, f.y); await page.mouse.down(); await page.mouse.move(t.x, t.y, { steps: 15 }); await page.mouse.up(); return; }
    case 'scroll': await page.mouse.wheel(0, a.dy); await page.waitForTimeout(500); return;
    case 'select': await (await pick(page, a.target)).selectOption({ label: a.option }); await page.waitForTimeout(300); return;
    case 'zoom': if (a.target) await loc(page, a.target).first().waitFor({ state: 'visible', timeout: 10000 }); return;
    case 'wait': await page.waitForTimeout(Math.min(a.ms, 1500)); return;
    case 'waitFor': await loc(page, a.target).first().waitFor({ state: 'visible', timeout: a.timeoutMs ?? 15000 }); return;
    case 'upload': { const p = a.target ? await point(page, a.target) : null; if (p) await page.mouse.move(p.x, p.y); await setFile(page, a, p); await page.waitForTimeout(400); return; }
    default: throw new Error('unknown action ' + a.do);
  }
}

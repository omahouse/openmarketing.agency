// Generic tutorial runner: plays a plan (scenes with actions) inside an Argo demo.
import { zoomTo, resetCamera } from '@argo-video/cli';
import type { Page, Locator } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';

type Target = { testid?: string; role?: string; name?: string; text?: string; label?: string; placeholder?: string; css?: string; x?: number; y?: number; nth?: number; exact?: boolean };
type Area = { x: number; y: number; w: number; h: number };
type Action =
  | { do: 'goto'; url: string }
  | { do: 'click'; target: Target }
  | { do: 'dblclick'; target: Target }
  | { do: 'hover'; target: Target }
  | { do: 'type'; target?: Target; text: string; delay?: number }
  | { do: 'fill'; target: Target; text?: string; secret?: string }
  | { do: 'select'; target: Target; option: string }
  | { do: 'press'; key: string }
  | { do: 'drag'; from: Target; to: Target }
  | { do: 'scroll'; dy: number }
  | { do: 'zoom'; target?: Target; area?: Area; scale?: number; holdMs?: number }
  | { do: 'wait'; ms: number }
  | { do: 'waitFor'; target: Target; timeoutMs?: number }
  | { do: 'upload'; target?: Target; input?: string; file: string };
export type Scene = { scene: string; say?: string; chip?: string; actions?: Action[] };
export type Plan = { id: string; title: string; subtitle?: string; kicker?: string; url: string; view?: unknown; setup?: Action[]; scenes: Scene[] };

function loc(page: Page, t: Target, exact: boolean = (t as any).exact ?? false): Locator {
  let l: Locator;
  if (t.testid) l = page.getByTestId(t.testid);
  else if (t.role) l = page.getByRole(t.role as any, t.name ? { name: t.name, exact } : {});
  else if (t.label) l = page.getByLabel(t.label, { exact });
  else if (t.placeholder) l = page.getByPlaceholder(t.placeholder, { exact });
  else if (t.text) l = page.getByText(t.text, { exact });
  else if (t.css) l = page.locator(t.css);
  else throw new Error('target has no locator: ' + JSON.stringify(t));
  return l;
}
// The element a person would hit: exact name matches first, then the first match that is on top at its centre (see lib/act.mjs).
const onTop = (e: Element) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (e === h || e.contains(h) || [...((e as HTMLInputElement).labels ?? [])].some(lb => lb.contains(h))); };
async function pick(page: Page, t: Target): Promise<Locator> {
  if (t.nth !== undefined) return loc(page, t).nth(t.nth);
  const first = loc(page, t).first(); await first.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const groups = (t as any).exact === undefined && (t.name || t.label || t.placeholder || t.text) ? [loc(page, t, true), loc(page, t, false)] : [loc(page, t)];
  for (const g of groups) for (const el of await g.all()) { if (await el.isVisible().catch(() => false) && await el.evaluate(onTop).catch(() => false)) return el; }
  return first;
}
async function point(page: Page, t: Target) {
  if (t.x !== undefined && t.y !== undefined && !t.testid && !t.role && !t.text && !t.css && !t.label && !t.placeholder) return { x: t.x, y: t.y };
  const l = await pick(page, t); await l.waitFor({ state: 'visible', timeout: 10000 });
  const b = (await l.boundingBox())!; BOX = { x: b.x, y: b.y, w: b.width, h: b.height };
  // a wide target (a list row, a full-width option): aim at its label, where a person clicks and where the camera must look
  if (b.width > 360) { const tx = await l.evaluate((e: Element) => { const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(); return q.width > 4 && q.height > 4 ? q.left + Math.min(q.width, 320) / 2 : null; }).catch(() => null);
    if (tx != null && tx > b.x + 4 && tx < b.x + b.width - 4) return { x: tx, y: b.y + b.height / 2, w: Math.min(Math.round(b.width), 320), h: Math.round(b.height) }; }
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: Math.round(b.width), h: Math.round(b.height) };
}
// upload: the file must be a file inside the kit folder (a plan never sends other files to an app)
function uploadPath(f: string) {
  const kit = fs.realpathSync(process.cwd()); let fp: string;
  try { fp = fs.realpathSync(path.resolve(f)); } catch { throw new Error('upload: no file ' + f); }
  if (!fp.startsWith(kit + path.sep) || !fs.statSync(fp).isFile()) throw new Error('upload: the file must be a file inside the kit folder: ' + f);
  return fp;
}
// the page's file input (the plan's "input" css, else the only one), or the file picker that the target opens
async function setFile(page: Page, a: { input?: string; file: string }, p: { x: number; y: number } | null) {
  const fp = uploadPath(a.file); const inp = page.locator(a.input ?? 'input[type=file]');
  if (await inp.count()) return inp.first().setInputFiles(fp);
  if (!p) throw new Error('upload: no file input on the page; give "input" (css) or a "target" that opens the file picker');
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.mouse.click(p.x, p.y)]);
  await fc.setFiles(fp);
}
const CLEAN = process.env.TUT_CLEAN === '1';
const LOG: any = { moves: [], clicks: [], zooms: [], typing: [], marks: [], ui: [], waits: [], acts: [], seen: [], vw: 0 };
let BOX: { x: number; y: number; w: number; h: number } | null = null; // the target box of the action that runs now (for LOG.acts)
// what the viewer must read: visible text sizes, control count, address (for the format picker)
const UI_PROBE = `(() => { const vw = innerWidth, vh = innerHeight, sz = []; const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n, k = 0;
  while ((n = tw.nextNode()) && k < 5000) { k++; if ((n.textContent || '').trim().length < 2) continue; const el = n.parentElement; if (!el) continue; const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue; sz.push(parseFloat(cs.fontSize)); }
  sz.sort((a, b) => a - b); const q = p => (sz.length ? sz[Math.floor(p * (sz.length - 1))] : null);
  const ctl = [...document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=tab],[role=menuitem]')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < vh && r.bottom > 0 && r.left < vw && r.right > 0; }).length;
  return { texts: sz.length, p10: q(0.1), med: q(0.5), controls: ctl, href: location.href }; })()`;
let T0 = 0; let CUR = { x: 960, y: 600 };
const now = () => (T0 ? Date.now() - T0 : 0);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
async function glide(page: Page, x: number, y: number) {
  // eased move, duration by distance (350–900 ms), ~60 Hz samples, every sample logged
  const fx = CUR.x, fy = CUR.y, d = Math.hypot(x - fx, y - fy);
  const ms = Math.min(900, Math.max(350, d * 0.9)); const n = Math.max(2, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) {
    const k = ease(i / n); const px = fx + (x - fx) * k, py = fy + (y - fy) * k;
    await page.mouse.move(px, py); LOG.moves.push({ t: now(), x: px, y: py });
    await page.waitForTimeout(ms / n);
  }
  CUR = { x, y };
}

async function act(page: Page, a: Action, narration?: any) {
  switch (a.do) {
    case 'goto': await page.goto(a.url); await page.waitForLoadState('networkidle').catch(() => {}); return;
    case 'click': case 'dblclick': case 'hover': {
      const p = await point(page, a.target); await glide(page, p.x, p.y); await page.waitForTimeout(250);
      if (a.do === 'click') { const tfs = CLEAN ? await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y) as HTMLElement | null; return e && (e.innerText || '').trim().length > 1 ? parseFloat(getComputedStyle(e).fontSize) : null; }, [p.x, p.y]).catch(() => null) : null; LOG.clicks.push({ t: now(), x: p.x, y: p.y, w: (p as any).w, h: (p as any).h, fs: tfs }); await page.mouse.click(p.x, p.y); }
      if (a.do === 'dblclick') { LOG.clicks.push({ t: now(), x: p.x, y: p.y, double: true }); await page.mouse.dblclick(p.x, p.y); }
      await page.waitForTimeout(250); return;
    }
    case 'type': {
      if (a.target) { const p = await point(page, a.target); await glide(page, p.x, p.y); LOG.clicks.push({ t: now(), x: p.x, y: p.y }); await page.mouse.click(p.x, p.y); }
      const fsz = CLEAN ? await page.evaluate(([x, y]) => { const e = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.elementFromPoint(x, y); return e ? parseFloat(getComputedStyle(e).fontSize) : null; }, [CUR.x, CUR.y]).catch(() => null) : null;
      const t1 = now(); await page.keyboard.type(a.text, { delay: a.delay ?? 70 }); LOG.typing.push({ t0: t1, t1: now(), x: CUR.x, y: CUR.y, chars: a.text.length, fs: fsz }); return;
    }
    case 'fill': {
      const v = a.secret ? process.env[a.secret] : a.text;
      if (v === undefined) throw new Error('missing value for fill (secret env not set: ' + a.secret + ')');
      await (await pick(page, a.target)).fill(v); return;
    }
    case 'press': await page.keyboard.press(a.key); await page.waitForTimeout(200); return;
    case 'drag': {
      const f = await point(page, a.from), t = await point(page, a.to);
      await glide(page, f.x, f.y); LOG.clicks.push({ t: now(), x: f.x, y: f.y, drag: true }); await page.mouse.down();
      await glide(page, t.x, t.y); await page.mouse.up(); LOG.clicks.push({ t: now(), x: t.x, y: t.y, release: true }); return;
    }
    case 'scroll': await page.mouse.wheel(0, a.dy); await page.waitForTimeout(600); return;
    case 'zoom': {
      const box = a.area ? { boundingBox: async () => ({ x: a.area!.x, y: a.area!.y, width: a.area!.w, height: a.area!.h }) } : await pick(page, a.target!);
      if (CLEAN) { const b = await (box as any).boundingBox(); if (b) BOX = { x: b.x, y: b.y, w: b.width, h: b.height }; LOG.zooms.push({ t: now(), box: b, scale: a.scale ?? 1.8, holdMs: a.holdMs ?? 3000 }); return; }
      await zoomTo(page, box as any, { scale: a.scale ?? 1.6, duration: 700, holdMs: a.holdMs ?? 3000, narration }); return;
    }
    case 'wait': await page.waitForTimeout(a.ms); return;
    case 'select': await (await pick(page, a.target)).selectOption({ label: (a as any).option }); await page.waitForTimeout(300); return;
    case 'waitFor': { const w0 = now(); await loc(page, a.target).first().waitFor({ state: 'visible', timeout: a.timeoutMs ?? 15000 }); LOG.waits.push({ t: w0, ms: now() - w0 }); return; }
    case 'upload': { // the cursor goes to the drop zone, a click mark, then the file goes in (no system file dialog on screen)
      const p = a.target ? await point(page, a.target) : null;
      if (p) { await glide(page, p.x, p.y); await page.waitForTimeout(250); LOG.clicks.push({ t: now(), x: p.x, y: p.y, upload: true }); }
      await setFile(page, a, p); await page.waitForTimeout(400); return;
    }
  }
}

async function titleCard(page: Page, plan: Plan, on: boolean) {
  await page.evaluate(([on, kicker, title, sub]) => {
    const id = '__tut_title'; document.getElementById(id)?.remove(); if (!on) return;
    const d = document.createElement('div'); d.id = id;
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fafafa;display:flex;align-items:center;justify-content:center;font-family:Inter,Helvetica,Arial,sans-serif;text-align:center';
    d.innerHTML = `<div><div style="font-size:30px;letter-spacing:4px;color:#6965db;font-weight:700">${kicker}</div><div style="font-size:92px;font-weight:800;color:#1e1e1e;margin-top:18px">${title}</div><div style="font-size:34px;color:#666;margin-top:18px">${sub}</div></div>`;
    document.body.appendChild(d);
  }, [on, (plan.kicker ?? 'TUTORIAL').toUpperCase(), plan.title, plan.subtitle ?? ''] as const);
}

// DOM evidence for the frame check (frames.py): is each target of this step on screen and on top (no dialog or overlay over it)?
// Sampled at the step start, after each action and while the line plays, so a check can tell when a target was covered.
const hasLocator = (t: Target) => !!(t.testid || t.role || t.text || t.label || t.placeholder || t.css);
async function seenNow(page: Page, scene: string, targets: [number, Target][]) {
  if (!CLEAN || !targets.length) return;
  const on: Record<string, boolean> = {};
  for (const [k, t] of targets) {
    let v = false;
    try { const all = t.nth !== undefined ? [loc(page, t).nth(t.nth)] : (await loc(page, t).all()).slice(0, 6);
      for (const el of all) if (await el.isVisible().catch(() => false) && await el.evaluate(onTop, undefined, { timeout: 300 } as any).catch(() => false)) { v = true; break; } } catch { /* a target that is gone counts as not seen */ }
    on[k] = v;
  }
  LOG.seen.push({ t: now(), scene, on });
}

export async function runPlan(page: Page, narration: any, plan: Plan) {
  const log: any[] = [];
  // the clean take lays the page out at the plan's view, 1600x900 CSS by default (captured at 2x = 3200x1800); every log
  // coordinate and the studio camera use that space. make.mjs sets TUT_VW/TUT_VH from the plan (lib/view.mjs), so the
  // page and Argo's capture always have the same size; the log keeps it for studio.mjs, pick.mjs and frames.py.
  const VIEW = { w: Number(process.env.TUT_VW || 1600), h: Number(process.env.TUT_VH || 900) };
  await page.setViewportSize(CLEAN ? { width: VIEW.w, height: VIEW.h } : { width: 1920, height: 1080 }).catch(() => {});
  if (CLEAN) LOG.view = VIEW;
  await act(page, { do: 'goto', url: plan.url });
  for (const a of plan.setup ?? []) await act(page, a);
  await page.mouse.move(960, 600);
  if (!CLEAN) await titleCard(page, plan, true);
  await narration.startRecording(page);
  T0 = Date.now(); { const vp = page.viewportSize() ?? { width: 1600, height: 900 }; CUR = { x: vp.width / 2, y: vp.height / 2 }; LOG.vw = await page.evaluate(() => innerWidth).catch(() => vp.width); }
  for (const [i, s] of plan.scenes.entries()) {
    narration.mark(s.scene); LOG.marks.push({ scene: s.scene, t: now() });
    if (CLEAN) { try { LOG.ui.push({ scene: s.scene, t: now(), ...(await page.evaluate(UI_PROBE)) }); } catch { /* probe is optional */ } }
    const t0 = Date.now();
    if (i === 0) await page.waitForTimeout(Math.max(0, narration.durationFor(s.scene) - 300));
    const targets = (s.actions ?? []).flatMap((a: any, k) => { const t = a.target ?? a.from; return t && hasLocator(t) ? [[k, t] as [number, Target]] : []; });
    await seenNow(page, s.scene, targets);
    try {
      for (const [k, a] of (s.actions ?? []).entries()) {
        const a0 = now(); BOX = null; await act(page, a, narration);
        LOG.acts.push({ scene: s.scene, k, do: a.do, t0: a0, t1: now(), box: BOX }); await seenNow(page, s.scene, targets);
      }
      log.push({ scene: s.scene, ok: true });
    }
    catch (e: any) { log.push({ scene: s.scene, ok: false, error: String(e.message ?? e).slice(0, 300) }); fs.writeFileSync(`.argo/${plan.id}.actions.json`, JSON.stringify(log, null, 2)); throw e; }
    if (i === 0 && !CLEAN) await titleCard(page, plan, false);
    const used = Date.now() - t0;
    // durationFor() already returns the time LEFT until this line ends (Argo), so do not subtract `used` again
    const until = Date.now() + (s.say ? Math.max(300, narration.durationFor(s.scene) + 250) : Math.max(300, 1200 - used));
    while (Date.now() < until) { await page.waitForTimeout(Math.min(700, until - Date.now())); if (until - Date.now() > 150) await seenNow(page, s.scene, targets); }
  }
  await resetCamera(page);
  fs.mkdirSync('.argo', { recursive: true });
  fs.writeFileSync(`.argo/${plan.id}.actions.json`, JSON.stringify(log, null, 2));
  fs.writeFileSync(`.argo/${plan.id}.input.json`, JSON.stringify({ end: now(), ...LOG }));
}

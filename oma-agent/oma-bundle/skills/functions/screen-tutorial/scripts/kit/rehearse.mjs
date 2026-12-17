// Fast dry run of a plan (no voice, no video), at the plan's view (lib/view.mjs). usage: node rehearse.mjs plans/<id>.json
// Prints each scene OK/FAIL and saves scratch/rehearse-<id>-<n>.png after each scene.
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { chromium } from 'playwright'; import fs from 'node:fs'; import { act } from './lib/act.mjs'; import { planView } from './lib/view.mjs';
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const errs = [];
for (const [i, s] of plan.scenes.entries()) if (s.say && s.say.split(/\s+/).length > 32) errs.push(`scene ${s.scene}: say has more than 32 words`);
const view = planView(plan); // the plan's page size (lib/view.mjs), as the clean take will use
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: view.w, height: view.h } })).newPage();
let ok = true;
await act(page, { do: 'goto', url: plan.url });
for (const a of plan.setup ?? []) await act(page, a);
fs.mkdirSync('scratch', { recursive: true });
for (const [i, s] of plan.scenes.entries()) {
  try { for (const a of s.actions ?? []) await act(page, a); console.log('OK  ', s.scene); }
  catch (e) { ok = false; console.log('FAIL', s.scene, String(e.message).split('\n')[0].slice(0, 200)); }
  await page.screenshot({ path: `scratch/rehearse-${plan.id}-${String(i).padStart(2, '0')}.png` });
  if (!ok) break;
}
errs.forEach(e => console.log('PLAN', e));
await b.close(); process.exit(ok && !errs.length ? 0 : 1);

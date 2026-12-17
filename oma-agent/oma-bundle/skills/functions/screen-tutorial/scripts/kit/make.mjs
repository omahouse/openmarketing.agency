// One command: plan.json -> Argo files -> record+voice+export -> captions -> checks.
// usage: [TUT_CLEAN=1] node make.mjs plans/<id>.json
// The plan's "view" sets the page size of the take ({"w": 600, "h": 850} for a narrow take; 1600x900 by default).
// prints: Argo's progress, then "clean take ready: .argo/<id>/video.mp4" (TUT_CLEAN=1) or the checks; RECORD_FAILED on an error.
import { bin } from './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { planView } from './lib/view.mjs';
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const id = plan.id; if (!/^[a-z0-9-]+$/.test(id)) throw new Error('bad id');
const view = planView(plan); // the page size of the take (lib/view.mjs); the runner and Argo's capture both read it
process.env.TUT_VW = String(view.w); process.env.TUT_VH = String(view.h);
const say = plan.say ?? {};   // { "written": "spoken" } respellings
const spoken = t => Object.entries(say).reduce((a, [w, s]) => a.split(w).join(s), t);
fs.mkdirSync('demos', { recursive: true });
fs.writeFileSync(`demos/${id}.scenes.json`, JSON.stringify(plan.scenes.map(s => s.say ? { scene: s.scene, text: spoken(s.say) } : { scene: s.scene }), null, 2));
fs.writeFileSync(`demos/${id}.steps.json`, JSON.stringify(Object.fromEntries(plan.scenes.filter(s => s.chip).map(s => [s.scene, s.chip])), null, 2));
fs.writeFileSync(`demos/${id}.captions.json`, JSON.stringify(plan.scenes.filter(s => s.say).map(s => ({ scene: s.scene, text: s.say, at: s.captionAt ?? 'bottom' })), null, 2));
fs.writeFileSync(`demos/${id}.say.json`, JSON.stringify(Object.fromEntries(Object.entries(say).map(([w, s]) => [s, w])), null, 2));
fs.writeFileSync(`demos/${id}.demo.ts`, `import { test } from '@argo-video/cli';\nimport { runPlan } from '../lib/runner';\nimport plan from '../${process.argv[2]}';\ntest.setTimeout(600000);\ntest('${id}', async ({ page, narration }) => { await runPlan(page, narration, plan as any); });\n`);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const t0 = Date.now();
try { run(bin('argo'), ['pipeline', id]); }
catch { console.error('RECORD_FAILED: see .argo/' + id + '.actions.json'); process.exit(2); }
if (process.env.TUT_CLEAN === '1') { console.log('clean take ready: .argo/' + id + '/video.mp4 + narration-aligned.wav; next: node studio.mjs'); process.exit(0); }
run('node', ['finish.mjs', id]);
run('.venv/bin/python', ['-I', 'check.py', id, process.argv[2]]);
console.log('total seconds', Math.round((Date.now() - t0) / 1000));

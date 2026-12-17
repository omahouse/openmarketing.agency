// A real app wait of 4 s or more plays as a still in a styled format (qa.py fails a still over 4 s), so every format
// renders from the speed pass when the take has one (node speed.mjs). --allow-waits renders the slow take anyway: use it
// only when speed.mjs found no wait it could speed up.
import fs from 'node:fs';
export function needSpeedPass(plan, log, args) {
  if (plan.speedOf || args.includes('--allow-waits')) return;
  const long = (log.waits ?? []).filter(w => w.ms >= 4000);
  if (!long.length) return;
  const fast = `plans/${plan.id}-fast.json`;
  console.error(`STOP: the take waits ${long.map(w => (w.ms / 1000).toFixed(1) + ' s').join(', ')} for the app; that plays as a still (qa.py fails a still over 4 s).\n`
    + (fs.existsSync(fast) ? `Render the sped-up take instead: ${fast}` : `Run: node speed.mjs plans/${plan.id}.json, then render plans/${plan.id}-fast.json`)
    + `\nIf speed.mjs found no wait it could speed up, add --allow-waits.`);
  process.exit(2);
}

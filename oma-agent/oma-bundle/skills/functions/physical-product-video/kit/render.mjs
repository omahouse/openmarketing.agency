// render.mjs: the film from its plan. Called by social_video.py, from the tool folder that holds the packages.
//   node render.mjs bundle <src/index.tsx> <out folder>          build the scenes once
//   node render.mjs sounds <plan.json>                           when something is heard, as JSON
//   node render.mjs stills <bundle> <plan.json> <out> <frame,frame,...>
//   node render.mjs film <bundle> <plan.json> <out.mp4> <crf>
// SOCIAL_VIDEO_WORKERS sets how many pages draw at once (2 by default: under 3 GB together). SOCIAL_VIDEO_GL=swangle draws on
// the CPU. The engine is Cinetic's: film.py puts its engine.mjs and src/engine beside this file.
import fs from 'node:fs';
import path from 'node:path';

const [command, ...args] = process.argv.slice(2);
const plan = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** One page with this plan's film open. */
const withFilm = async (engine, folder, props, options, work) => {
  const page = await engine.openFilm(folder, options);
  try {
    return await work(page, await page.open('film', props));
  } finally {
    await page.close();
  }
};

async function main() {
  if (command === 'sounds') {
    const { soundsOf } = await import('./src/timing.mjs');
    return console.log(JSON.stringify(soundsOf(plan(args[0]))));
  }
  const engine = await import('./engine.mjs');
  if (command === 'bundle') return engine.build(args[0], path.resolve(args[1]));
  const [folder, file, out, last] = args;
  const own = process.env.CHROME_PATH || process.env.CINETIC_BROWSER;
  const options = {
    gl: process.env.SOCIAL_VIDEO_GL || undefined, browser: own && fs.existsSync(own) && /headless/i.test(own) ? own : undefined,
    timeout: 120000, workers: Number(process.env.SOCIAL_VIDEO_WORKERS) || 2,
  };
  const props = { film: plan(file) };
  if (command === 'stills') {
    return withFilm(engine, folder, props, options, async (page) => {
      for (const frame of last.split(',').map(Number)) await page.picture(frame, path.join(out, `${String(frame).padStart(5, '0')}.jpg`), 90);
    });
  }
  if (command === 'film') {
    const config = await withFilm(engine, folder, props, options, async (_, size) => size);
    let tenths = -1;
    const told = (share) => {
      if (Math.floor(share * 10) > tenths) console.log(`  ${(tenths = Math.floor(share * 10)) * 10} %`);
    };
    return engine.drawVideo(folder, { id: 'film', props, config, out, crf: Number(last), told }, options);
  }
  console.error('usage: node render.mjs bundle|sounds|stills|film ...');
  process.exitCode = 64;
}

main().catch((e) => {
  console.error(e.constructor.name === 'FilmError' ? e.message : e);
  process.exitCode = 1;
});

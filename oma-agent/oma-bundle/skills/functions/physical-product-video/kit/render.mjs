// render.mjs: the film from its plan. Called by social_video.py, from the tool folder that holds the packages.
//   node render.mjs bundle <src/index.tsx> <out folder>          build the scenes once
//   node render.mjs sounds <plan.json>                           when something is heard, as JSON
//   node render.mjs stills <bundle> <plan.json> <out> <frame,frame,...>
//   node render.mjs film <bundle> <plan.json> <out.mp4> <crf>
// SOCIAL_VIDEO_WORKERS sets how many pages draw at once (2 by default: under 3 GB together).
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';

const [command, ...args] = process.argv.slice(2);
const plan = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const workers = Number(process.env.SOCIAL_VIDEO_WORKERS) || 2;

if (command === 'bundle') {
  const [entry, out] = args;
  await bundle({ entryPoint: path.resolve(entry), outDir: path.resolve(out), enableCaching: false, publicDir: null, webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: [path.resolve('node_modules'), 'node_modules'] } }) });
} else if (command === 'sounds') {
  const { soundsOf } = await import('./src/timing.mjs');
  console.log(JSON.stringify(soundsOf(plan(args[0]))));
} else {
  const [serveUrl, file, out, last] = args;
  const inputProps = { film: plan(file) };
  const own = process.env.CHROME_PATH || process.env.CINETIC_BROWSER;
  const browserExecutable = own && fs.existsSync(own) && /headless/i.test(own) ? own : null;
  if (!browserExecutable) await ensureBrowser({ logLevel: 'error' });
  const shared = { serveUrl, inputProps, browserExecutable, timeoutInMilliseconds: 120000, logLevel: 'error', chromiumOptions: { gl: process.env.SOCIAL_VIDEO_GL || null } };
  const composition = await selectComposition({ ...shared, id: 'film' });
  if (command === 'stills') {
    const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions: shared.chromiumOptions, logLevel: 'error' });
    for (const frame of last.split(',').map(Number)) {
      await renderStill({ ...shared, composition, frame, puppeteerInstance: browser, imageFormat: 'jpeg', jpegQuality: 90, output: path.join(out, `${String(frame).padStart(5, '0')}.jpg`) });
    }
    await browser.close({ silent: true });
  } else if (command === 'film') {
    let told = -1;
    await renderMedia({
      ...shared, composition, codec: 'h264', outputLocation: out, muted: true, crf: Number(last), pixelFormat: 'yuv420p', colorSpace: 'bt709',
      imageFormat: 'jpeg', jpegQuality: 92, concurrency: workers, x264Preset: 'medium', offthreadVideoCacheSizeInBytes: 64 * 1024 * 1024,
      onProgress: ({ progress }) => {
        const tenth = Math.floor(progress * 10);
        if (tenth > told) { told = tenth; console.log(`  ${tenth * 10} %`); }
      },
    });
  } else {
    console.error('usage: node render.mjs bundle|sounds|stills|film ...');
    process.exit(64);
  }
}

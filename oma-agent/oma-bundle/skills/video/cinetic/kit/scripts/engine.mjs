// engine.mjs: how a film becomes files. It bundles the scenes, opens them in one headless browser for stills, sheets and
// the sound, and has HyperFrames (Apache-2.0) draw and encode the video. frames.mjs is the command line over it.
//
//   build(entry, folder, publicDir)      the scenes as a page: index.html, film.js, film.css and the files they import
//   openFilm(folder, options)            that page in a browser: open(id, props), picture(frame, file), sounds(), close()
//   drawVideo(folder, video, options)    the picture of a film, or of a range of its frames, without sound
//   watchFilm(folder, entry, video)      the film in HyperFrames' studio, built again after every change
//   mixSound(folder, heard, fps, out)    the sound of those frames as one WAV file
//
// options: { gl, browser, timeout, workers }, from CINETIC_GL, CINETIC_BROWSER, CINETIC_TIMEOUT and CINETIC_CONCURRENCY.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Something the film's author can put right. Printed as it is, without a stack. */
export class FilmError extends Error {}

const near = [createRequire(import.meta.url), createRequire(path.join(process.cwd(), 'package.json'))];
const find = (name) => {
  for (const r of near) {
    try {
      return r.resolve(name);
    } catch { /* not installed there */ }
  }
  throw new FilmError(`${name.split('/')[0]} is not installed here: run npm install in the film project first.`);
};
// nothing is reported anywhere, nothing installs itself, and the notes HyperFrames keeps go with the work folder
const quiet = (folder) => ({
  ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1', HYPERFRAMES_NO_AUTO_INSTALL: '1', HYPERFRAMES_SKIP_SKILLS: '1',
  ...(folder ? { HYPERFRAMES_HISTORY_ROOT: path.join(folder, '.history') } : {}),
});
const hyperframes = () => path.join(path.dirname(find('hyperframes/package.json')), 'bin', 'hyperframes.mjs');

// ------------------------------------------------------------------------------------------------ the page

const FILES = ['.woff2', '.woff', '.ttf', '.otf', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.mp3', '.wav', '.m4a', '.glb', '.gltf', '.hdr', '.wasm'];

const html = ({ width = 1920, height = 1080, scale = 1, job, wait }) => {
  const even = (v) => 2 * Math.round((v * scale) / 2);
  const w = scale === 1 ? width : even(width);
  const h = scale === 1 ? height : even(height);
  const root = job ? ` data-composition-id="main" data-no-timeline data-start="0" data-duration="${job.count / job.fps}" data-fps="${job.fps}" data-width="${w}" data-height="${h}"` : '';
  const say = (name, v) => (v ? `window.${name} = ${JSON.stringify(v).replace(/</g, '\\u003c')};` : '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="film.css">
<style>
* { box-sizing: border-box; }
body { margin: 0; }
#stage { position: relative; width: ${w}px; height: ${h}px; overflow: hidden; }
#film { position: absolute; left: 0; top: 0; width: ${width}px; height: ${height}px;${scale === 1 ? '' : ` transform: scale(${w / width}, ${h / height}); transform-origin: 0 0;`} }
</style>
</head>
<body>
<div id="stage"${root}><div id="film"></div>${job?.sound ? `<audio id="sound" src="${job.sound}" data-start="0" data-duration="${job.count / job.fps}" data-track-index="1" data-volume="1"></audio>` : ''}</div>
<script>${say('FILM_WAIT', wait)}${say('FILM_JOB', job && { id: job.id, props: job.props ?? {}, from: job.from, count: job.count })}</script>
<script src="film.js"></script>
</body>
</html>
`;
};

/** An import of the engine this kit used before: say in one line what to write instead. */
const oldImports = {
  name: 'old-imports',
  setup(b) {
    b.onResolve({ filter: /^(remotion|@remotion\/.+)$/ }, ({ path: name }) => ({
      errors: [{ text: name === 'remotion' || name === '@remotion/noise' ? `this kit no longer uses '${name}': import the same names from '#engine' instead` : `this kit no longer uses '${name}', and '#engine' has nothing in its place: draw it with React, SVG or three` }],
    }));
  },
};

/** Bundles `entry` (src/index.ts, with the engine in src/engine beside it) into `folder`. */
export async function build(entry, folder, publicDir, { watch = false } = {}) {
  const esbuild = near[1](find('esbuild'));
  const src = path.dirname(path.resolve(entry));
  fs.mkdirSync(folder, { recursive: true });
  const options = {
    stdin: { contents: `import ${JSON.stringify(path.resolve(entry))};\nimport ${JSON.stringify(path.join(src, 'engine', 'host.tsx'))};`, resolveDir: src, loader: 'ts' },
    bundle: true, format: 'iife', target: 'esnext', jsx: 'automatic', keepNames: true, minifyWhitespace: true, charset: 'utf8', legalComments: 'none',
    outfile: path.join(folder, 'film.js'), assetNames: 'files/[name]-[hash]',
    loader: Object.fromEntries(FILES.map((ext) => [ext, 'file'])),
    alias: { '#engine': path.join(src, 'engine', 'index.ts') }, plugins: [oldImports],
    nodePaths: [path.resolve('node_modules')], define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  };
  try {
    if (watch) await (await esbuild.context({ ...options, logLevel: 'error' })).watch();
    await esbuild.build(options);
  } catch (e) {
    if (!e.errors?.length) throw e;
    const lines = e.errors.map(({ text, location: at }) => `${at ? `${at.file}:${at.line}: ` : ''}${text}`);
    throw new FilmError([...new Set(lines)].slice(0, 12).join('\n') + (lines.length > 12 ? `\n... and ${lines.length - 12} more` : ''));
  }
  if (!fs.existsSync(path.join(folder, 'film.css'))) fs.writeFileSync(path.join(folder, 'film.css'), '');
  fs.writeFileSync(path.join(folder, 'index.html'), html({}));
  if (publicDir && fs.existsSync(publicDir)) linkFiles(path.resolve(publicDir), path.join(folder, 'public'));
}

/** public/ as hard links: HyperFrames serves only what is really inside the folder, and footage is too big to copy. */
function linkFiles(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const [a, b] = [path.join(from, name), path.join(to, name)];
    const file = fs.statSync(a, { throwIfNoEntry: false });
    if (file?.isDirectory()) linkFiles(a, b);
    else if (file) {
      try {
        fs.linkSync(fs.realpathSync(a), b);
      } catch {
        fs.copyFileSync(a, b); // another disk, or a file system without links
      }
    }
  }
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

/** The folder on this machine's own address: fonts, fetch() and canvases need a real one, not file://. */
const serve = (folder, page) =>
  new Promise((ready) => {
    const server = http.createServer((req, res) => {
      const name = decodeURIComponent(new URL(req.url, 'http://film').pathname);
      if (name === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
      const file = path.join(folder, path.normalize(name));
      if (!file.startsWith(folder + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => ready(server));
  });

// ------------------------------------------------------------------------------------------------ the browser

/** GL on the CPU: what CINETIC_GL=swangle (or swiftshader, software) asks for. */
const onCpu = (gl) => /^(swangle|swiftshader|software)$/i.test(gl ?? '');

const glFlags = (gl) => {
  const system = { darwin: 'metal', win32: 'd3d11' }[process.platform];
  const angle = onCpu(gl) || (!gl && !system) ? 'swiftshader' : gl === 'vulkan' ? 'vulkan' : system ?? 'gl-egl';
  return ['--use-gl=angle', `--use-angle=${angle}`, ...(angle === 'swiftshader' ? ['--enable-unsafe-swiftshader', '--disable-gpu-compositing', '--disable-gpu'] : ['--enable-gpu-rasterization'])];
};

/** The browser HyperFrames uses, fetched once per machine when it has none. */
const browserPath = (own) => {
  if (own) return own;
  const ask = (what) => spawnSync(process.execPath, [hyperframes(), 'browser', what], { encoding: 'utf8', env: quiet() });
  const found = () => (ask('path').stdout ?? '').trim().split('\n').pop();
  let file = found();
  if (!file || !fs.existsSync(file)) {
    const got = ask('ensure');
    file = found();
    if (!file || !fs.existsSync(file)) throw new FilmError(`no browser to draw with:\n${`${got.stdout}${got.stderr}`.trim()}`);
  }
  return file;
};

/** Opens the built page in one browser that stays open for as many frames as asked. */
export async function openFilm(folder, { gl, browser: own, timeout } = {}) {
  const { default: puppeteer } = await import(pathToFileURL(find('puppeteer-core')).href);
  const server = await serve(path.resolve(folder), html({ wait: timeout }));
  let browser;
  try {
    // the memory flag: a sheet has 36 films on one page, and Chrome leaves layers out of the picture when its budget is full
    browser = await puppeteer.launch({
      executablePath: browserPath(own), headless: true, protocolTimeout: 0,
      args: [
        ...glFlags(gl), '--enable-webgl', '--ignore-gpu-blocklist', '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--disable-dev-shm-usage', '--force-gpu-mem-available-mb=4096', '--disable-partial-raster', '--hide-scrollbars',
        '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ],
    });
  } catch (e) {
    server.close();
    throw new FilmError(`the browser that draws the film does not start: ${e.message}`);
  }
  const page = await browser.newPage();
  let config = null;
  const ask = async (work) => {
    try {
      return await work();
    } catch (e) {
      throw e instanceof FilmError ? e : new FilmError(String(e.message).replace(/^(Uncaught )?Error: /, '').replace(/\n[^\n]*\(http:\/\/127\.[\s\S]*/, ''));
    }
  };
  // a page error before the film can be asked anything (a module that throws as it loads)
  const early = [];
  page.on('pageerror', (e) => early.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load', timeout: 0 });
  const close = async () => {
    await browser.close();
    server.close();
  };
  // its element has the id `film`, which a browser also puts there: only the film itself can be opened
  if (!(await page.evaluate(() => typeof window.film?.open === 'function'))) {
    await close();
    return ask(async () => {
      throw new Error(early[0] ?? 'the film did not start');
    });
  }
  return {
    close,
    /** Choose the film; `scale` is the size of its pictures. Resolves to { width, height, fps, durationInFrames }. */
    open: (id, props = {}, scale = 1) =>
      ask(async () => {
        config = await page.evaluate((i, p) => window.film.open(i, p), id, props);
        await page.setViewport({ width: config.width, height: config.height, deviceScaleFactor: scale });
        await page.addStyleTag({ content: `#stage, #film { width: ${config.width}px !important; height: ${config.height}px !important; }` });
        return config;
      }),
    /** One frame as a .png or .jpg file. */
    picture: (frame, file, quality = 92) =>
      ask(async () => {
        await page.evaluate((f) => window.film.show(f), frame);
        await page.waitForNetworkIdle({ idleTime: 30, timeout: 0 }); // a background picture has no element to wait for
        fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
        const type = /\.jpe?g$/i.test(file) ? { type: 'jpeg', quality } : { type: 'png' };
        await page.screenshot({ path: file, ...type, captureBeyondViewport: false });
      }),
    /** What is heard on every frame from `from` to `to`. It steps through the film, so it also finds a frame that fails. */
    sounds: (from = 0, to = config.durationInFrames - 1) => ask(() => page.evaluate((a, b) => window.film.sounds(a, b), from, to)),
  };
}

// ------------------------------------------------------------------------------------------------ the video

/** The page's folder as one video of a film, for HyperFrames: `count` frames from frame `from`. */
export const writeJob = (folder, { id, props, config, from = 0, count = config.durationInFrames - from, scale = 1, sound, timeout }) =>
  fs.writeFileSync(path.join(folder, 'index.html'), html({ width: config.width, height: config.height, scale, wait: timeout, job: { id, props, from, count, fps: config.fps, sound } }));

/** Draws and encodes the picture: H.264, yuv420p, BT.709. `told(share)` hears how far it is. */
export async function drawVideo(folder, { out, crf = 16, told = () => {}, ...video }, { gl, browser, timeout, workers = 2 } = {}) {
  writeJob(folder, { ...video, timeout });
  const file = path.resolve(out);
  const args = [
    'render', path.resolve(folder), '-o', file, '--fps', String(video.config.fps), '--crf', String(crf), '--workers', String(workers),
    ...(onCpu(gl) ? ['--no-browser-gpu'] : gl ? ['--browser-gpu'] : []), ...(timeout ? ['--player-ready-timeout', String(Math.max(45000, timeout))] : []),
  ];
  fs.rmSync(file, { force: true });
  const env = quiet(path.resolve(folder));
  if (browser) env.HYPERFRAMES_BROWSER_PATH = path.resolve(browser);
  const said = [];
  const code = await new Promise((done, fail) => {
    const run = spawn(process.execPath, [hyperframes(), ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const hear = (chunk) => {
      for (const line of String(chunk).split('\n')) {
        const at = /^@hf-progress .*"pct":(\d+)/.exec(line);
        if (at) told(Number(at[1]) / 100);
        else if (line.trim() && !/^\s*[█░]/.test(line)) said.push(line.trimEnd());
      }
    };
    run.stdout.on('data', hear);
    run.stderr.on('data', hear);
    const stop = () => run.kill();
    process.once('exit', stop);
    run.on('error', fail);
    run.on('close', (c) => {
      process.off('exit', stop);
      done(c);
    });
  });
  if (code !== 0 || !fs.existsSync(file)) {
    const at = said.findIndex((l) => l.includes('Render failed'));
    throw new FilmError(`HyperFrames did not finish the video (exit ${code}):\n${(at < 0 ? said.slice(-25) : said.slice(at + 1, at + 12).filter((l) => !l.includes('--docker'))).join('\n')}`);
  }
}

/** Plays the film in HyperFrames' studio until it is stopped, and builds it again after every saved change. */
export async function watchFilm(folder, entry, video) {
  await build(entry, folder, null, { watch: true });
  writeJob(folder, video);
  const run = spawn(process.execPath, [hyperframes(), 'preview', path.resolve(folder), '--foreground'], { env: quiet(path.resolve(folder)), stdio: 'inherit' });
  return new Promise((done) => run.on('close', (code) => done(code ?? 0)));
}

// ------------------------------------------------------------------------------------------------ the sound

const RATE = 48000;

/** The runs of one sound over the frames: { src, rate, at (s in the file), first (frame), volume: [one a frame] }. */
export function soundRuns(heard, fps, from = 0) {
  const runs = [];
  let live = new Map();
  heard.forEach((sounds, frame) => {
    const now = new Map();
    for (const s of sounds) {
      let key = `${s.src}|${s.start}|${s.trim}|${s.rate}`;
      while (now.has(key)) key += '+'; // the same sound twice at once
      let run = live.get(key);
      if (!run) runs.push((run = { src: s.src, rate: s.rate, first: frame, at: (s.trim + (from + frame - s.start) * s.rate) / fps, volume: [] }));
      run.volume.push(s.volume);
      now.set(key, run);
    }
    live = now;
  });
  return runs;
}

const tempo = (rate) => {
  const steps = [];
  for (; rate < 0.5; rate /= 0.5) steps.push(0.5);
  for (; rate > 2; rate /= 2) steps.push(2);
  return [...steps, rate].filter((r) => r !== 1).map((r) => `atempo=${r}`);
};

/** Mixes what `sounds()` heard from film frame `from` on into a 48 kHz stereo WAV as long as those frames. */
export function mixSound(folder, heard, fps, out, from = 0) {
  const mix = new Float32Array(Math.round((heard.length / fps) * RATE) * 2);
  const runs = soundRuns(heard, fps, from);
  for (const { src, rate, at, first, volume } of runs) {
    if (volume.every((v) => !(v > 0))) continue;
    const file = /^https?:/.test(src) ? src : path.join(folder, decodeURIComponent(src));
    const seconds = volume.length / fps;
    const filter = [`atrim=start=${Math.max(0, at)}:duration=${seconds * rate + 0.2}`, 'asetpts=PTS-STARTPTS', ...tempo(rate)].join(',');
    const got = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-af', filter, '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
    if (got.status !== 0) throw new FilmError(`the sound ${src} cannot be read: ${String(got.stderr || got.error?.message).trim().split('\n')[0]}`);
    const pcm = new Float32Array(got.stdout.buffer.slice(got.stdout.byteOffset, got.stdout.byteOffset + (got.stdout.length >> 3) * 8));
    const start = Math.round((first / fps) * RATE);
    const n = Math.min(pcm.length / 2, Math.round(seconds * RATE), mix.length / 2 - start);
    for (let i = 0; i < n; i++) {
      const f = (i / RATE) * fps;
      const k = Math.floor(f);
      const a = volume[Math.min(k, volume.length - 1)];
      const gain = Math.max(0, a + (volume[Math.min(k + 1, volume.length - 1)] - a) * (f - k)); // no steps from frame to frame
      mix[2 * (start + i)] += pcm[2 * i] * gain;
      mix[2 * (start + i) + 1] += pcm[2 * i + 1] * gain;
    }
  }
  let peak = 1;
  for (const v of mix) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (let i = 0; i < mix.length; i++) mix[i] /= peak; // too many at once: all of it quieter, never clipped
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const put = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-c:a', 'pcm_s16le', out], { input: Buffer.from(mix.buffer), maxBuffer: 1 << 26 });
  if (put.status !== 0) throw new FilmError(`the sound cannot be written: ${put.stderr}`);
  return runs.length;
}

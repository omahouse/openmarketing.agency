// Imported first by every kit command. It sets up the environment of the tools the kit starts (Argo, Playwright,
// HyperFrames, ffmpeg), so a small agent machine does not crash them:
// - the tool paths that scripts/setup.sh found (kit.env.json): OMA's own node and ffmpeg first, the Chromium it installed,
//   and the folder of the NSS libraries when the system has none (Chromium does not start without them);
// - kit/bin first on PATH: kit/bin/ffmpeg caps ffmpeg's threads (TUT_FFMPEG_THREADS, default 2). An x264 encode of the
//   3200x1800 take takes about 130 MB per thread, and ffmpeg starts 1.5 threads per CPU;
// - a short temp folder: Chromium puts its singleton socket under TMPDIR, and a socket path over 107 bytes fails
//   (an OMA agent's TMPDIR is a long path under .oma/agent/...).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --help on any kit command: its header comment (usage, what it prints, the files it writes), then exit. The kit's
// interface is SKILL.md plus --help; an agent never needs to read the kit's source.
if (process.argv.includes('--help') && process.argv[1]) {
  const head = []; for (const l of fs.readFileSync(process.argv[1], 'utf8').split('\n')) { if (!l.startsWith('//')) { if (head.length) break; continue; } head.push(l.replace(/^\/\/ ?/, '')); }
  console.log(head.join('\n') || 'no help for this command: see SKILL.md'); process.exit(0);
}
const E = process.env, SEP = path.delimiter;
// put these folders first on PATH (once: a kit command that starts another one does not add them twice)
const first = dirs => { dirs = dirs.filter(Boolean); E.PATH = [...dirs, ...(E.PATH ?? '').split(SEP).filter(d => d && !dirs.includes(d))].join(SEP); };

let K = {};
try { K = JSON.parse(fs.readFileSync(path.join(KIT, 'kit.env.json'), 'utf8')); } catch { /* setup.sh writes it; without it PATH stays as it is */ }
if (Array.isArray(K.path)) first(K.path.filter(d => fs.existsSync(d))); // an OMA upgrade moves its tools: run setup.sh again
if (K.ldLibraryPath && !(E.LD_LIBRARY_PATH ?? '').split(':').includes(K.ldLibraryPath)) E.LD_LIBRARY_PATH = [K.ldLibraryPath, E.LD_LIBRARY_PATH].filter(Boolean).join(':');
if (K.browsers) E.PLAYWRIGHT_BROWSERS_PATH = K.browsers; // the Chromium setup.sh installed and started (not OMA's own folder)
first([path.join(KIT, 'bin')]);

if (process.platform !== 'win32' && os.tmpdir().length > 40) {
  const t = fs.mkdtempSync('/tmp/oma-tut-'); E.TMPDIR = t;
  process.on('exit', () => { try { fs.rmSync(t, { recursive: true, force: true }); } catch { /* left for the system to clean */ } });
}

// A package's command from its local install (not npx: npx needs a matching npm, and an agent's PATH can mix versions).
export function bin(name, dir = KIT) {
  const p = path.join(dir, 'node_modules', '.bin', name);
  if (!fs.existsSync(p)) throw new Error(`${name} is not installed in ${dir}: run scripts/setup.sh${path.basename(dir) === 'motion' ? ' with --motion' : ''}`);
  return p;
}

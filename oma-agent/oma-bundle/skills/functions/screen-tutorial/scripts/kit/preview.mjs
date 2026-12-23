// Fit a finished video under a campaign preview's size limit (100 MB). A video that already fits needs no copy: publish it as it is.
// usage: node preview.mjs <video.mp4> [maxMB=95]  -> <video>.preview.mp4 (two-pass H.264, AAC 96k), or "ok … no copy needed"
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [src, capArg] = process.argv.slice(2); const cap = Number(capArg ?? 95);
const size = fs.statSync(src).size / 1048576;
if (size <= cap) { console.log(`ok ${src} ${size.toFixed(2)} MB, no copy needed`); process.exit(0); }
const sh = a => execFileSync('ffmpeg', a, { stdio: 'pipe' });
const probe = k => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', k, '-of', 'csv=p=0', src]).toString().trim();
const dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]).toString());
const [w, h] = probe('stream=width,height').split(',').map(Number);
const vk = Math.floor((cap * 8 * 1024 * 0.96) / dur - 96); // kbit/s for video, 4 % container margin
if (vk < 300) throw new Error(`too long for a ${cap} MB copy at a watchable bitrate (${vk} kbit/s)`);
// Screen text stays sharp at the full size from about 1500 kbit/s; below that, 720p reads better.
const scale = vk >= 1500 || Math.min(w, h) <= 720 ? [] : [w >= h ? 'scale=-2:720' : 'scale=720:-2'];
const out = src.replace(/\.mp4$/, '.preview.mp4'); const log = path.join(os.tmpdir(), 'pv-' + process.pid);
const v = ['-vf', [...scale, 'fps=30'].join(','), '-c:v', 'libx264', '-preset', 'medium', '-b:v', vk + 'k', '-maxrate', Math.round(vk * 1.5) + 'k', '-bufsize', vk * 2 + 'k', '-passlogfile', log];
sh(['-y', '-v', 'error', '-i', src, ...v, '-pass', '1', '-an', '-f', 'mp4', os.devNull]);
sh(['-y', '-v', 'error', '-i', src, ...v, '-pass', '2', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out]);
for (const f of fs.readdirSync(os.tmpdir())) if (f.startsWith('pv-' + process.pid)) fs.rmSync(path.join(os.tmpdir(), f));
const mb = fs.statSync(out).size / 1048576; console.log(`${mb <= cap ? 'ok' : 'OVER'} ${out} ${mb.toFixed(2)} MB at ${vk} kbit/s`);
if (mb > cap) process.exit(1);

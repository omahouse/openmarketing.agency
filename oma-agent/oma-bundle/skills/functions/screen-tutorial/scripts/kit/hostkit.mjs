// Host kit (Argo reads clips as float32 WAV with a plain 44-byte header: no LIST chunk). Turns generated presenter takes into (1) the voice clips that time the screen take and (2) one host track on the film timeline.
// usage:
//   node hostkit.mjs prep  plans/<id>.json hf/<run>   reads hf/<run>/takes.json [{scene, url}] -> takes/, clips/, audio-map.json, prep.json
//   node hostkit.mjs track plans/<id>.json hf/<run>   after `TUT_CLEAN=1 TUT_VOICE=hf TUT_AUDIO_MAP=… node make.mjs` -> hf/<run>/host.mp4
//   node hostkit.mjs music hf/<run> <src.mp3>         -> hf/<run>/music.wav (bed at -30 LUFS, fades)
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [mode, a1, a2, a3] = process.argv.slice(2);
const sh = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const dur = f => parseFloat(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));
const norm = w => w.toLowerCase().replace(/[^a-z0-9]/g, '');

if (mode === 'music') {
  const run = a1, src = a2; const d = dur(src);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', src, '-af', `afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, d - 2)}:d=2,loudnorm=I=-30:TP=-6:LRA=7`, '-ar', '48000', '-ac', '2', `${run}/music.wav`]);
  console.log('music', `${run}/music.wav`, d.toFixed(1) + 's'); process.exit(0);
}

const plan = JSON.parse(fs.readFileSync(a1, 'utf8')); const run = a2; const id = plan.id;
const say = plan.say ?? {}; const spoken = t => Object.entries(say).reduce((a, [w, s]) => a.split(w).join(s), t); // same as make.mjs

if (mode === 'prep') {
  const takes = JSON.parse(fs.readFileSync(`${run}/takes.json`, 'utf8'));
  fs.mkdirSync(`${run}/takes`, { recursive: true }); fs.mkdirSync(`${run}/clips`, { recursive: true });
  const map = {}, rep = [];
  for (const t of takes) {
    const s = plan.scenes.find(x => x.scene === t.scene); if (!s?.say) throw new Error('no line for ' + t.scene);
    const mp4 = `${run}/takes/${t.scene}.mp4`;
    if (!fs.existsSync(mp4)) sh('curl', ['-sSfL', '-o', mp4, t.url]);
    const wj = `${run}/takes/${t.scene}.words.json`;
    if (!fs.existsSync(wj)) sh('.venv/bin/python', ['-I', 'words.py', mp4, wj]);
    const words = JSON.parse(fs.readFileSync(wj, 'utf8'));
    // word match: written line vs what was said (a respelt name counts when its letters match)
    const want = s.say.split(/\s+/).map(norm).filter(Boolean); const got = words.map(w => norm(w.w)).filter(Boolean);
    const gotJ = got.join(''); let hit = 0, j = 0; for (const w of want) { const k = gotJ.indexOf(w, j); if (k >= 0) { hit++; j = k + w.length; } }
    const match = hit / want.length; const end = words.length ? words[words.length - 1].e : dur(mp4); const start = words[0]?.s ?? 0;
    const clipEnd = Math.min(dur(mp4), end + 0.3);
    const wav = path.resolve(`${run}/clips/${t.scene}.wav`);
    sh('ffmpeg', ['-y', '-v', 'error', '-i', mp4, '-t', clipEnd.toFixed(3), '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_f32le', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-af', 'afade=t=out:st=' + Math.max(0, clipEnd - 0.12).toFixed(3) + ':d=0.12', wav]);
    map[spoken(s.say)] = wav;
    const r = { scene: t.scene, take_s: +dur(mp4).toFixed(2), speech: [+start.toFixed(2), +end.toFixed(2)], clip_s: +clipEnd.toFixed(2), wpm: Math.round(want.length / Math.max(0.5, end - start) * 60), match: +match.toFixed(2), heard: words.map(w => w.w).join(' ') };
    rep.push(r); console.log(`${r.match >= 0.9 ? 'ok  ' : 'FAIL'} ${t.scene.padEnd(12)} match ${r.match} wpm ${r.wpm} clip ${r.clip_s}s | ${r.heard}`);
  }
  fs.writeFileSync(`${run}/audio-map.json`, JSON.stringify(map, null, 2));
  fs.writeFileSync(`${run}/prep.json`, JSON.stringify(rep, null, 2));
  console.log(`next: TUT_CLEAN=1 TUT_VOICE=hf-${path.basename(run)} TUT_AUDIO_MAP=${path.resolve(run)}/audio-map.json node make.mjs ${a1}`);
}

if (mode === 'track') {
  const A = `.argo/${id}`; const report = JSON.parse(fs.readFileSync(`${A}/scene-report.json`, 'utf8'));
  const D = report.totalDurationMs / 1000 + 3.2; // same film length as studio.mjs
  const sc = report.scenes; const parts = [];
  fs.mkdirSync(`${run}/track`, { recursive: true });
  const head = sc[0].startMs / 1000;
  const prep = JSON.parse(fs.readFileSync(`${run}/prep.json`, 'utf8'));
  const enc = ['-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p'];
  const V = 'scale=1080:1920:flags=lanczos,fps=30';
  sc.forEach((s, i) => {
    const t0 = s.startMs / 1000, t1 = i + 1 < sc.length ? sc[i + 1].startMs / 1000 : D + 0.5;
    const seg = t1 - t0; const src = `${run}/takes/${s.scene}.mp4`; const td = dur(src); const outp = `${run}/track/${String(i).padStart(2, '0')}.mp4`;
    if (seg <= td) { sh('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', V, '-t', seg.toFixed(3), ...enc, outp]); }
    else {
      // past the take: the silent tail (after the last word) plays back and forth at 0.6x, so the host stays alive and the lips stay still
      const speechEnd = prep.find(p => p.scene === s.scene)?.speech?.[1] ?? td - 0.6;
      const L = Math.max(0.35, Math.min(1.2, td - speechEnd - 0.08)); const tailAt = td - L;
      const body = `${run}/track/b${i}.mp4`, fw = `${run}/track/f${i}.mp4`, rv = `${run}/track/r${i}.mp4`;
      sh('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', V, ...enc, body]);
      sh('ffmpeg', ['-y', '-v', 'error', '-ss', tailAt.toFixed(3), '-i', src, '-t', L.toFixed(3), '-vf', `${V},setpts=PTS/0.6`, ...enc, fw]);
      sh('ffmpeg', ['-y', '-v', 'error', '-i', fw, '-vf', 'reverse', ...enc, rv]);
      const n = Math.ceil((seg - td) / (L / 0.6)) + 1; const list = [body]; for (let k = 0; k < n; k++) list.push(k % 2 ? fw : rv);
      fs.writeFileSync(`${run}/track/l${i}.txt`, list.map(p => `file '${path.resolve(p)}'`).join('\n'));
      sh('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${run}/track/l${i}.txt`, '-t', seg.toFixed(3), ...enc, outp]);
    }
    parts.push(outp); console.log(`${s.scene.padEnd(12)} ${t0.toFixed(2)}–${t1.toFixed(2)} s (take ${td.toFixed(1)} s${seg > td ? ', idle loop ' + (seg - td).toFixed(1) + ' s' : ''})`);
  });
  if (head > 0.01) throw new Error('first scene does not start at 0');
  fs.writeFileSync(`${run}/track/list.txt`, parts.map(p => `file '${path.resolve(p)}'`).join('\n'));
  sh('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${run}/track/list.txt`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-g', '15', '-pix_fmt', 'yuv420p', `${run}/host.mp4`]);
  console.log('host track', `${run}/host.mp4`, dur(`${run}/host.mp4`).toFixed(2) + 's', 'film', D.toFixed(2) + 's');
}

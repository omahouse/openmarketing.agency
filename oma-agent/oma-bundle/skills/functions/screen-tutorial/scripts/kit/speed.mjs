// V11 speed pass: a copy of a clean take where each real app wait plays fast, with everything re-timed to match.
// A wait is a measured waitFor in the take log (>= 1.5 s), never a fixed `wait` (that is pacing, not the app).
// Each wait keeps its first 0.4 s and last 0.3 s at normal speed (the viewer sees it start and finish);
// the middle plays fast. Video, log, scene times and the voice (cut per scene, placed at the new scene start) all move together.
// It never cuts into a scene's voice: the saving is capped so the next scene still starts 0.3 s after this voice ends.
// usage: node speed.mjs plans/<id>.json [--target 1.2]   ->  plans/<id>-fast.json + .argo/<id>-fast/ (+ speed.json for the badge)
// then:  node studio.mjs plans/<id>-fast.json --format speed-demo --look looks/<brand>
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2); const flag = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const plan = JSON.parse(fs.readFileSync(args[0], 'utf8')); const id = plan.id, fid = `${id}-fast`;
const A = `.argo/${id}`, B = `.argo/${fid}`;
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const log = read(`.argo/${id}.input.json`), timing = read(`${A}/.timing.json`), report = read(`${A}/scene-report.json`);
const TARGET = parseFloat(flag('target', '1.2')) * 1000, HEAD = 400, TAIL = 300, MIN_WAIT = 1500, MAX_F = 16;

const offs = log.marks.filter(m => timing[m.scene] != null).map(m => timing[m.scene] - m.t).sort((a, b) => a - b);
const off = offs.length ? offs[offs.length >> 1] : 0;
const sc = report.scenes; const sceneAt = t => { let k = 0; sc.forEach((s, i) => { if (s.startMs <= t) k = i; }); return k; };

// ---- ramps (video ms)
const ramps = [];
for (const w of (log.waits ?? []).filter(w => w.ms >= MIN_WAIT)) {
  const a = w.t + off, b = a + w.ms, ma = a + HEAD, mb = b - TAIL, L = mb - ma; if (L <= TARGET * 1.5) continue;
  const k = sceneAt(a), next = sc[k + 1]?.startMs ?? report.totalDurationMs;
  const used = ramps.filter(r => r.k === k).reduce((n, r) => n + r.S, 0);
  const room = next - (sc[k].startMs + sc[k].durationMs) - 300 - used; // silence after this scene's voice
  const S = Math.max(0, Math.min(L - TARGET, L - L / MAX_F, room)); if (S < 500) continue;
  ramps.push({ k, a, b, ma, mb, L, T: L - S, S, f: Math.round((L / (L - S)) * 10) / 10, waitMs: w.ms });
}
if (!ramps.length) { console.log('no wait to speed up (needs a measured waitFor >= 1.5 s with silence after the voice)'); process.exit(0); }

// ---- time map, video ms -> new video ms
const M = t => { let d = 0; for (const r of ramps) { if (t <= r.ma) break; if (t < r.mb) return t - d - (t - r.ma) * (1 - r.T / r.L); d += r.S; } return t - d; };
const total0 = report.totalDurationMs, total1 = M(total0);

// ---- video: normal parts at 1x, ramp middles at f
fs.rmSync(B, { recursive: true, force: true }); fs.mkdirSync(B, { recursive: true });
const parts = []; let t = 0;
for (const r of ramps) { parts.push([t, r.ma, 1]); parts.push([r.ma, r.mb, r.L / r.T]); t = r.mb; }
parts.push([t, null, 1]);
const fc = parts.map(([s, e, f], i) => `[0:v]trim=start=${s / 1000}${e != null ? `:end=${e / 1000}` : ''},setpts=(PTS-STARTPTS)/${f}[v${i}]`).join(';') + ';' + parts.map((_, i) => `[v${i}]`).join('') + `concat=n=${parts.length}:v=1:a=0,fps=30[out]`;
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', `${A}/video.mp4`, '-filter_complex', fc, '-map', '[out]', '-an', '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '30', `${B}/video.mp4`]);

// ---- voice: each scene's voice cut from the old narration, placed at its new start
const af = sc.map((s, i) => `[0:a]atrim=start=${s.startMs / 1000}:end=${(s.startMs + s.durationMs) / 1000},asetpts=PTS-STARTPTS,adelay=${Math.round(M(s.startMs))}:all=1[a${i}]`).join(';')
  + ';' + sc.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${sc.length}:normalize=0:dropout_transition=0,apad,atrim=end=${total1 / 1000}[out]`;
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', `${A}/narration-aligned.wav`, '-filter_complex', af, '-map', '[out]', '-c:a', 'pcm_f32le', '-ar', '24000', '-ac', '1', `${B}/narration-aligned.wav`]);

// ---- timing files and the log
const t1 = Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, Math.round(M(v))]));
fs.writeFileSync(`${B}/.timing.json`, JSON.stringify(t1, null, 2));
fs.writeFileSync(`${B}/scene-report.json`, JSON.stringify({ ...report, demo: fid, totalDurationMs: Math.round(total1), scenes: sc.map(s => { const st = Math.round(M(s.startMs)); return { ...s, startMs: st, endMs: st + s.durationMs }; }), output: `videos/${fid}.mp4` }, null, 2));
if (fs.existsSync(`${A}/.scene-durations.json`)) fs.copyFileSync(`${A}/.scene-durations.json`, `${B}/.scene-durations.json`);
const L1 = x => Math.round(M(x + off) - off);
const log1 = {
  ...log, end: log.end != null ? L1(log.end) : log.end,
  moves: log.moves.map(e => ({ ...e, t: L1(e.t) })), clicks: log.clicks.map(e => ({ ...e, t: L1(e.t) })),
  zooms: log.zooms.map(e => ({ ...e, t: L1(e.t) })), typing: log.typing.map(e => ({ ...e, t0: L1(e.t0), t1: L1(e.t1) })),
  marks: log.marks.map(e => ({ ...e, t: L1(e.t) })), ui: (log.ui ?? []).map(e => ({ ...e, t: L1(e.t) })),
  waits: (log.waits ?? []).map(e => ({ ...e, t: L1(e.t), ms: L1(e.t + e.ms) - L1(e.t), realMs: e.ms })),
  acts: (log.acts ?? []).map(e => ({ ...e, t0: L1(e.t0), t1: L1(e.t1) })), seen: (log.seen ?? []).map(e => ({ ...e, t: L1(e.t) })),
};
fs.writeFileSync(`.argo/${fid}.input.json`, JSON.stringify(log1));
// badge spans, new video seconds; the counter shows real seconds since the wait began
const spans = ramps.map(r => ({ a: M(r.a) / 1000, ma: M(r.ma) / 1000, mb: M(r.mb) / 1000, b: M(r.b) / 1000, head: HEAD / 1000, mid: r.L / 1000, waitS: r.waitMs / 1000, f: r.f }));
fs.writeFileSync(`${B}/speed.json`, JSON.stringify({ of: id, ramps: spans }, null, 1));
fs.writeFileSync(`plans/${fid}.json`, JSON.stringify({ ...plan, id: fid, speedOf: id }, null, 1));
console.log(`speed pass: ${ramps.map(r => `${(r.waitMs / 1000).toFixed(1)} s wait -> ${((r.waitMs - r.S) / 1000).toFixed(1)} s (${r.f}x in the middle)`).join('; ')}; take ${(total0 / 1000).toFixed(1)} -> ${(total1 / 1000).toFixed(1)} s`);
console.log(`next: node studio.mjs plans/${fid}.json --format speed-demo --look looks/<brand>`);

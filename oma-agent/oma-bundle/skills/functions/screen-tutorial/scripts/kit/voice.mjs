// Make the narration first. usage: node voice.mjs <script.json> <outDir>
// script.json: { "say": {"written":"spoken"}, "voice"?: "af_heart", "speed"?: 0.9, "gapMs"?: 350,
//                "lines": [ { "id": "hook", "text": "…" }, … ] }
// Writes <outDir>/narration.wav (mono 24 kHz) and <outDir>/timeline.json [{id,text,start,end}] in seconds.
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import { KokoroTTS } from 'kokoro-js'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const [sp, outDir] = process.argv.slice(2); const sc = JSON.parse(fs.readFileSync(sp, 'utf8'));
fs.mkdirSync(`${outDir}/lines`, { recursive: true });
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const spoken = t => Object.entries(sc.say ?? {}).reduce((a, [w, s]) => a.split(w).join(s), t);
const gap = (sc.gapMs ?? 350) / 1000; let t = 0.3; const tl = []; const list = [];
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(gap), `${outDir}/lines/gap.wav`]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.3', `${outDir}/lines/lead.wav`]);
list.push(`file 'lines/lead.wav'`);
for (const l of sc.lines) {
  const a = await tts.generate(spoken(l.text), { voice: l.voice ?? sc.voice ?? 'af_heart', speed: l.speed ?? sc.speed ?? 0.9 });
  const f = `${outDir}/lines/${l.id}.wav`; await a.save(f);
  const d = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
  tl.push({ id: l.id, text: l.text, start: +t.toFixed(3), end: +(t + d).toFixed(3) }); t += d + gap;
  list.push(`file 'lines/${l.id}.wav'`, `file 'lines/gap.wav'`);
}
// join with a filter (inputs differ: float32 lines, s16 silence), then normalise to -16 LUFS
const files = list.map(x => x.slice(6, -1)).map(f => `${outDir}/${f}`);
const ins = files.flatMap(f => ['-i', f]);
const fc = files.map((_, i) => `[${i}:a]aformat=sample_fmts=s16:sample_rates=24000:channel_layouts=mono[a${i}]`).join(';') + ';' + files.map((_, i) => `[a${i}]`).join('') + `concat=n=${files.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...ins, '-filter_complex', fc, '-map', '[out]', '-ar', '24000', '-ac', '1', `${outDir}/narration.wav`]);
fs.writeFileSync(`${outDir}/timeline.json`, JSON.stringify(tl, null, 2));
console.log(JSON.stringify({ total_s: +t.toFixed(2), lines: tl.length }));

// Cloud narration for a tutorial: ElevenLabs through Composio is the default voice; Kokoro (the kit's local TTS) is the
// fallback when this step is skipped or fails. The agent makes the clips with its Composio tool, one
// ELEVENLABS_TEXT_TO_SPEECH call per line ({voice_id, text, model_id, seed}); this script does the rest.
//   node cloudvoice.mjs lines plans/<id>.json [--look looks/<brand>]  -> prints the exact text to send, one call per line;
//        with --look, the whole Composio call for each line (tool slug and arguments), so no tool search is needed
//   node cloudvoice.mjs map   plans/<id>.json voice/<run> [--wpm 155]   reads voice/<run>/lines.json [{scene, text, url | file}]
//        -> voice/<run>/src/*.mp3, clips/*.wav (float32 24 kHz mono, no metadata: Argo's export needs this), audio-map.json
//   then: TUT_CLEAN=1 TUT_VOICE=<run> TUT_AUDIO_MAP=$PWD/voice/<run>/audio-map.json node make.mjs plans/<id>.json
// The screen take then follows the cloud voice's own timing, the same way the host tier follows the presenter.
import './lib/env.mjs'; // first: temp folder, ffmpeg thread cap, tool paths
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const argv = process.argv.slice(2);
const [mode, planPath, run] = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const WPM = parseFloat(argv[argv.indexOf('--wpm') + 1] || '') || 155; // tutorial pace; cloud voices often read at 170-230
const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
const say = plan.say ?? {}; const spoken = t => Object.entries(say).reduce((a, [w, s]) => a.split(w).join(s), t); // same as make.mjs
const lines = plan.scenes.filter(s => s.say).map(s => ({ scene: s.scene, text: spoken(s.say) }));

if (mode === 'lines') {
  const li = argv.indexOf('--look'), v = li >= 0 ? JSON.parse(fs.readFileSync(path.join(argv[li + 1], 'look.json'), 'utf8')).voice : null;
  if (v?.voice_id) { // the exact call for each line: the agent sends these and keeps each returned url, nothing else to look up
    for (const l of lines) console.log(`${l.scene}: ELEVENLABS_TEXT_TO_SPEECH ${JSON.stringify({ voice_id: v.voice_id, text: l.text, model_id: v.model ?? 'eleven_multilingual_v2', ...(v.seed != null ? { seed: v.seed } : {}) })}`);
  } else {
    if (li >= 0) console.log('NOTE: the look has no cloud voice (voice.voice_id): use Kokoro, look.voice.fallback');
    console.log(JSON.stringify(lines, null, 1));
  }
  console.log(`chars ${lines.reduce((n, l) => n + l.text.length, 0)}; then save voice/<run>/lines.json as [{"scene", "text", "url"}] and run: node cloudvoice.mjs map ${planPath} voice/<run>`);
  process.exit(0);
}
if (mode !== 'map' || !run) { console.error('usage: node cloudvoice.mjs lines|map plans/<id>.json [voice/<run>]'); process.exit(2); }

const got = JSON.parse(fs.readFileSync(`${run}/lines.json`, 'utf8'));
fs.mkdirSync(`${run}/src`, { recursive: true }); fs.mkdirSync(`${run}/clips`, { recursive: true });
const map = {}; const report = [];
for (const l of lines) {
  const g = got.find(x => x.scene === l.scene);
  if (!g) throw new Error(`no clip for scene ${l.scene}`);
  if (g.text !== l.text) throw new Error(`clip text for ${l.scene} is not the plan's line (made from an old plan?)`);
  const src = g.file ?? `${run}/src/${l.scene}.mp3`;
  if (!g.file && !fs.existsSync(src)) execFileSync('curl', ['-sSfL', '--max-time', '120', '-o', src, g.url]);
  // trim the silence the model leaves at both ends (keep 0.2 s at the end)
  const raw = path.resolve(`${run}/clips/${l.scene}.raw.wav`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', src, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.2,areverse', '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_f32le', raw]);
  const d = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', raw]).toString());
  report.push({ scene: l.scene, raw, words: l.text.split(/\s+/).length, rawSeconds: d });
}
// one tempo for the whole video (an even pace), pitch kept; never slower than 0.85 (it starts to sound stretched)
const wpm0 = report.reduce((n, r) => n + r.words, 0) / report.reduce((n, r) => n + r.rawSeconds, 0) * 60;
const tempo = Math.min(1, Math.max(0.85, WPM / wpm0));
for (const r of report) {
  const l = lines.find(x => x.scene === r.scene), wav = path.resolve(`${run}/clips/${r.scene}.wav`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', r.raw, ...(tempo < 0.995 ? ['-af', `atempo=${tempo.toFixed(3)}`] : []),
    '-ac', '1', '-ar', '24000', '-c:a', 'pcm_f32le', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', wav]); // the format Argo's export accepts
  fs.rmSync(r.raw); r.seconds = +(r.rawSeconds / tempo).toFixed(2); r.wpm = Math.round(r.words / r.seconds * 60); delete r.raw; delete r.rawSeconds;
  map[l.text] = wav;
}
console.log(`pace: voice read ${Math.round(wpm0)} wpm; tempo ${tempo.toFixed(3)} -> ${Math.round(wpm0 * tempo)} wpm`);
fs.writeFileSync(`${run}/audio-map.json`, JSON.stringify(map, null, 2));
fs.writeFileSync(`${run}/report.json`, JSON.stringify(report, null, 1));
console.log(report.map(r => `${r.scene} ${r.seconds}s ${r.wpm}wpm`).join(' | '));
console.log(`next: TUT_CLEAN=1 TUT_VOICE=${path.basename(run)} TUT_AUDIO_MAP=${path.resolve(run)}/audio-map.json node make.mjs ${planPath}`);

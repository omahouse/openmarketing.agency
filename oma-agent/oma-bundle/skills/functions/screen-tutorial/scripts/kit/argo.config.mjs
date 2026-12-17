import { defineConfig } from '@argo-video/cli';
import fs from 'node:fs';
// TUT_AUDIO_MAP: {spoken text: wav path}; the clips (from generated presenter takes) replace TTS, so the take is timed to the host's voice
const AMAP = process.env.TUT_AUDIO_MAP ? JSON.parse(fs.readFileSync(process.env.TUT_AUDIO_MAP, 'utf8')) : null;
const fileEngine = AMAP && { async generate(text) { const f = AMAP[text]; if (!f) throw new Error('no clip for line: ' + text); return fs.readFileSync(f); } };
// TUT_CLEAN=1: clean take for styled formats (no frame, no zoom, no cursor ring, the plan's view at 2x, 1600x900 CSS by
// default; make.mjs sets TUT_VW/TUT_VH from the plan); studio.mjs adds the look.
const CLEAN = process.env.TUT_CLEAN === '1';
export default defineConfig({
  baseURL: process.env.TUT_BASE_URL || 'http://127.0.0.1',  // plans use full URLs; this is only Argo's default
  demosDir: 'demos',
  outputDir: 'videos',
  tts: { defaultVoice: process.env.TUT_VOICE || 'af_heart', defaultSpeed: Number(process.env.TUT_SPEED || 0.9), ...(fileEngine ? { engine: fileEngine } : {}) },
  video: {
    width: CLEAN ? Number(process.env.TUT_VW || 1600) : 1920, height: CLEAN ? Number(process.env.TUT_VH || 900) : 1080, fps: 30,
    browser: 'chromium',
    captureMode: 'jpeg-stitch',
    deviceScaleFactor: 2,
    cursorHighlight: !CLEAN,
  },
  export: CLEAN ? { preset: 'veryfast', crf: 20, audio: { loudnorm: true } } : {
    preset: 'slow', crf: 18,
    audio: { loudnorm: true },
    formats: ['9:16'],
    frame: { padding: 76, borderRadius: 14, shadow: 30, background: { type: 'gradient', value: 'linear-gradient(135deg,#1e1b4b,#4c1d95)' } },
    transition: { type: 'dissolve', durationMs: 600 },
  },
  overlays: { autoBackground: !CLEAN },
});

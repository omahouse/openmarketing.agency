import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { frameSpec, isChallengeMedia, probeFrame, register, resolveFrame, validateMouseSteps } from './index.js';

const require = createRequire(import.meta.url);
const { enable } = require('./enable.cjs');
const here = new URL('.', import.meta.url).pathname;

// The image's own config (camofox-browser 1.6.0): a per-plugin object.
const imageConfig = { id: 'camofox-browser', version: '1.6.0', interactive: { mode: 'off' },
  plugins: { youtube: { enabled: true }, persistence: { enabled: true }, vnc: { enabled: false, resolution: '1920x1080' } } };

test("the preload adds the plugin to the image's list and leaves the rest alone", () => {
  const dir = mkdtempSync(join(tmpdir(), 'camofox-config-'));
  const file = join(dir, 'camofox.config.json');
  writeFileSync(file, JSON.stringify(imageConfig));
  assert.equal(enable(file), true);
  assert.equal(enable(file), false);                                   // twice: nothing more to do
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf-8')), { ...imageConfig,
    plugins: { ...imageConfig.plugins, 'oma-captcha': { enabled: true } } });

  writeFileSync(file, JSON.stringify({ plugins: ['youtube'] }));
  enable(file);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf-8')).plugins, ['youtube', 'oma-captcha']);
  writeFileSync(file, JSON.stringify({ id: 'no list' }));             // no list: every folder loads already
  assert.equal(enable(file), false);
  assert.equal(enable(join(dir, 'missing.json')), false);
});

test('preloaded into a node process, it runs only when switched on', () => {
  const dir = mkdtempSync(join(tmpdir(), 'camofox-config-'));
  const file = join(dir, 'camofox.config.json');
  writeFileSync(file, JSON.stringify(imageConfig));
  const run = (flag) => execFileSync(process.execPath, ['-e', ''], { env: { ...process.env, OMA_CAPTCHA_CAMOFOX_CONFIG: file,
    NODE_OPTIONS: `--require ${join(here, 'enable.cjs')}`, OMA_CAPTCHA_PLUGIN: flag } });
  run('0');
  assert.equal(JSON.parse(readFileSync(file, 'utf-8')).plugins['oma-captcha'], undefined);
  run('1');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf-8')).plugins['oma-captcha'], { enabled: true });
});

test('challenge media is only audio and images from challenge hosts', () => {
  assert.equal(isChallengeMedia('https://www.google.com/recaptcha/api2/payload/audio.mp3?p=x', 'audio/mp3'), true);
  assert.equal(isChallengeMedia('https://imgs3.hcaptcha.com/tip/abc', 'image/jpeg'), true);
  assert.equal(isChallengeMedia('https://static.geetest.com/pictures/bg.png', ''), true);
  assert.equal(isChallengeMedia('https://example.com/logo.png', 'image/png'), false);
  assert.equal(isChallengeMedia('https://www.google.com/recaptcha/api.js', 'text/javascript'), false);
});

test('mouse steps are checked and bounded', () => {
  const steps = validateMouseSteps([{ type: 'move', x: 1, y: 2, steps: 500 }, { type: 'down' }, { type: 'wait', ms: 900 }, { type: 'up' }]);
  assert.equal(steps[0].steps, 60);
  assert.throws(() => validateMouseSteps([]), /non-empty/);
  assert.throws(() => validateMouseSteps([{ type: 'scroll' }]), /type must be/);
  assert.throws(() => validateMouseSteps([{ type: 'click', x: 'a', y: 1 }]), /finite/);
  assert.throws(() => validateMouseSteps([{ type: 'wait', ms: 20000 }, { type: 'wait', ms: 20000 }]), /more than/);
});

function fakePage() {
  const main = { url: () => 'https://example.com/', name: () => '', isDetached: () => false };
  const child = { url: () => 'https://www.google.com/recaptcha/api2/bframe?k=x', name: () => 'c-abc', isDetached: () => false };
  return { frames: () => [main, child], mainFrame: () => main, main, child };
}

test('frames are picked by index, address or name', () => {
  const page = fakePage();
  assert.equal(resolveFrame(page, frameSpec({})), page.main);
  assert.equal(resolveFrame(page, frameSpec({ frame: 1 })), page.child);
  assert.equal(resolveFrame(page, frameSpec({ frame: { urlIncludes: '/bframe' } })), page.child);
  assert.equal(resolveFrame(page, frameSpec({ frame: { name: 'c-abc' } })), page.child);
  assert.throws(() => resolveFrame(page, frameSpec({ frame: 5 })), /frame not found/);
  assert.throws(() => frameSpec({ frame: 'side' }), /frame must be/);
});

test('the probe is self-contained so it can run in any frame', () => {
  const source = probeFrame.toString();
  assert.doesNotMatch(source, /\bimport\b|\brequire\(/);
  assert.doesNotThrow(() => new Function(`return (${source})`));
});

test('routes register behind the API key and find tabs in the session', async () => {
  const routes = {};
  const app = { get: (path, auth, handler) => { routes[`GET ${path}`] = { auth, handler }; },
    post: (path, auth, handler) => { routes[`POST ${path}`] = { auth, handler }; } };
  const guard = () => 'guard';
  const page = { ...fakePage(), isClosed: () => false, mouse: { calls: [], move: async (...a) => page.mouse.calls.push(['move', ...a]),
    down: async () => page.mouse.calls.push(['down']), up: async () => page.mouse.calls.push(['up']),
    click: async (...a) => page.mouse.calls.push(['click', ...a]) }, waitForTimeout: async () => {} };
  const tab = { page, toolCalls: 0 };
  const sessions = new Map([['oma-demo', { tabGroups: new Map([['g', new Map([['t1', tab]])]]) }]]);
  await register(app, { sessions, normalizeUserId: (u) => u, log: () => {}, auth: () => guard });
  assert.equal(routes['POST /tabs/:tabId/captcha/mouse'].auth, guard);
  for (const name of ['scan', 'media']) assert.ok(routes[`GET /tabs/:tabId/captcha/${name}`]);
  for (const name of ['eval', 'locate', 'click', 'mouse', 'shot', 'fetch']) assert.ok(routes[`POST /tabs/:tabId/captcha/${name}`]);

  const reply = {};
  const res = { status(code) { reply.status = code; return this; }, json(body) { reply.body = body; } };
  await routes['POST /tabs/:tabId/captcha/mouse'].handler(
    { params: { tabId: 't1' }, body: { userId: 'oma-demo', steps: [{ type: 'move', x: 5, y: 6 }, { type: 'down' }, { type: 'up' }] } }, res);
  assert.deepEqual(reply.body, { ok: true, steps: 3 });
  assert.deepEqual(page.mouse.calls.map((c) => c[0]), ['move', 'down', 'up']);
  assert.equal(tab.toolCalls, 1);

  await routes['POST /tabs/:tabId/captcha/mouse'].handler({ params: { tabId: 'nope' }, body: { userId: 'oma-demo', steps: [{ type: 'down' }] } }, res);
  assert.equal(reply.status, 404);
});

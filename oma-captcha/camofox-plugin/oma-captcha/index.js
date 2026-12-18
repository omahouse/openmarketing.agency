/**
 * OMA CAPTCHA plugin for Camofox.
 *
 * The core API evaluates scripts in a tab's main page only and screenshots the whole viewport, but CAPTCHA
 * widgets (reCAPTCHA, hCaptcha, Turnstile, Arkose, DataDome...) live in cross-origin frames. This plugin gives
 * OMA's solver (oma-captcha) what it needs inside them, on the same browser session the agent drives:
 *
 *   GET  /tabs/:tabId/captcha/scan     every frame with its viewport box and the challenge facts found in it
 *   POST /tabs/:tabId/captcha/eval     evaluate an expression inside one frame
 *   POST /tabs/:tabId/captcha/locate   elements matching a selector inside one frame, with viewport boxes
 *   POST /tabs/:tabId/captcha/click    a trusted, humanized click on an element inside one frame
 *   POST /tabs/:tabId/captcha/mouse    a trusted mouse sequence (move, down, up, click, wait): drags, press-and-hold
 *   POST /tabs/:tabId/captcha/shot     a PNG of one frame, one element or a viewport rectangle
 *   POST /tabs/:tabId/captcha/fetch    download a URL from inside a frame (its origin and cookies), e.g. challenge audio
 *   GET  /tabs/:tabId/captcha/media    challenge audio and images the page loaded since the first scan
 *
 * Enabled by OMA_CAPTCHA_PLUGIN=1 (plugin.json). Every route sits behind Camofox's own API key.
 */

const MAX_FRAMES = 40;
const PROBE_TIMEOUT_MS = 2500;
const MEDIA_KEEP = 16;
const MEDIA_MAX_BYTES = 4 * 1024 * 1024;
const FETCH_MAX_BYTES = 8 * 1024 * 1024;
const MOUSE_MAX_MS = 30000;
const MOUSE_MAX_STEPS = 400;

// Hosts that serve challenge media (audio clips, puzzle images). Anything else a page loads is never kept.
const CHALLENGE_MEDIA = /(google\.com|recaptcha\.net|gstatic\.com)\/recaptcha|hcaptcha\.com|imgs\d*\.hcaptcha|challenges\.cloudflare\.com|arkoselabs\.com|funcaptcha\.com|geetest\.com|captcha-delivery\.com|awswaf|smartcaptcha|mtcaptcha\.com|captcha\.qq\.com|captcha\.qcloud\.com|px-cdn\.net|perimeterx|friendlycaptcha|captcha/i;
const MEDIA_TYPE = /^(audio|image)\//i;
const MEDIA_EXT = /\.(mp3|wav|ogg|m4a|png|jpe?g|webp|gif)(\?|#|$)/i;

export function isChallengeMedia(url, contentType) {
  if (typeof url !== 'string' || !CHALLENGE_MEDIA.test(url)) return false;
  return MEDIA_TYPE.test(contentType || '') || MEDIA_EXT.test(url);
}

/**
 * Runs inside every frame. Returns raw facts only; oma-captcha classifies them, so a new challenge kind needs no
 * plugin change unless it needs a new fact. Must stay self-contained (it is serialized into the page).
 */
export function probeFrame() {
  const doc = document;
  const visible = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity || 1) > 0.05;
  };
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  };
  const one = (sel) => { try { return doc.querySelector(sel); } catch { return null; } };
  const all = (sel) => { try { return Array.from(doc.querySelectorAll(sel)); } catch { return []; } };
  const text = (el, max = 300) => (el ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const attrs = (el) => [el.id, el.className && String(el.className), el.getAttribute('name'), el.getAttribute('alt'),
    el.getAttribute('src'), el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('title')]
    .filter(Boolean).join(' ').slice(0, 600);
  const bgUrl = (el) => {
    if (!el) return '';
    const m = /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(el).backgroundImage || '');
    return m ? m[1] : '';
  };

  const tokens = {};
  for (const name of ['g-recaptcha-response', 'h-captcha-response', 'cf-turnstile-response', 'frc-captcha-solution',
    'frc-captcha-response', 'altcha', 'cap-token', 'mtcaptcha-verifiedtoken', 'procaptcha-response',
    'smart-token', 'captcha_token', 'aws-waf-token', 'geetest_validate', 'pass_token']) {
    const els = all(`[name="${name}"]`);
    if (els.length) tokens[name] = Math.max(...els.map((el) => String(el.value || '').length));
  }
  // Turnstile inside a closed shadow root (Cloudflare's own challenge page, newer embeds): its frame reports no
  // address or position, but the element hosting it, around its response field, has the widget's box.
  const turnstileHosts = all('input[name="cf-turnstile-response"]').map((input) => {
    let el = input.parentElement;
    for (let depth = 0; el && depth < 6; depth += 1, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width >= 120 && r.height >= 40 && r.height <= 160 && visible(el)) return box(el);
    }
    return null;
  }).filter(Boolean).slice(0, 3);

  const widgetSelectors = {
    recaptcha: '.g-recaptcha, [data-sitekey].g-recaptcha, #g-recaptcha',
    hcaptcha: '.h-captcha, [data-hcaptcha-widget-id]',
    turnstile: '.cf-turnstile, [data-turnstile-sitekey]',
    friendly: '.frc-captcha',
    altcha: 'altcha-widget',
    cap: 'cap-widget',
    perimeterx: '#px-captcha',
    awswaf: 'awswaf-captcha, #captcha-container',
    geetest: '.geetest_box, .geetest_panel, .geetest_holder, .geetest_widget, .geetest_captcha',
    mtcaptcha: '.mtcaptcha, #mtcaptcha',
    lemin: '#lemin-cropped-captcha, [id^="lemin"]',
    yandex: '.smart-captcha, [data-smartcaptcha]',
    procaptcha: '.procaptcha, [data-procaptcha]',
  };
  const widgets = [];
  for (const [kind, sel] of Object.entries(widgetSelectors)) {
    for (const el of all(sel).slice(0, 4)) {
      widgets.push({ kind, visible: visible(el), box: box(el), sitekey: el.getAttribute('data-sitekey') || '',
        size: el.getAttribute('data-size') || '', text: text(el, 160) });
    }
  }

  // Pictures may be <img>, <canvas> or a box drawing it as a background (MTCaptcha's labelled div).
  const images = all('img, canvas, [role="img"], [aria-label*="captcha" i], [class*="captcha" i][style*="background"], .mtcap-image').filter((el) => {
    if (!visible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.width <= 500 && r.height >= 15 && r.height <= 300
      && /captcha|mtcap|verif|security.?code|kaptcha|checkcode|validat|imgcode|vcode|seccode/i.test(attrs(el));
  }).slice(0, 6).map((el) => ({ tag: el.tagName.toLowerCase(), box: box(el), hint: attrs(el).slice(0, 200) }));

  const inputs = all('input:not([type]), input[type=text], input[type=tel], input[type=number], input[type=search]')
    .filter((el) => visible(el) && /captcha|mtcap|code|verif|security|answer|characters|kaptcha|vcode|solution/i.test(attrs(el)))
    .slice(0, 6).map((el) => ({ box: box(el), hint: attrs(el).slice(0, 200), name: el.getAttribute('name') || '',
      id: el.id || '' }));

  const body = text(doc.body, 4000).toLowerCase();
  const phrases = ['select all images', 'select all squares', 'click verify once', 'press and hold', 'press & hold',
    'slide to', 'drag the', 'slide the', 'verify you are human', "i'm not a robot", 'i am human', 'checking your browser',
    'just a moment', 'please click', 'please select', 'type the characters', 'enter the characters', 'complete the puzzle',
    'rotate the', 'pick the', 'use the arrows', 'solve this puzzle', 'are you a robot', 'security check', 'human verification',
  ].filter((p) => body.includes(p));

  const anchor = one('#recaptcha-anchor');
  // reCAPTCHA marks its panels by id (#rc-imageselect, #rc-audio); the tiles and the answer field back that up, so a
  // renamed wrapper alone doesn't hide an open puzzle. Only the error message on show counts: the rest stay hidden.
  const shown = (sel) => all(sel).filter(visible).map((el) => text(el)).filter(Boolean).join(' ');
  const recaptcha = {
    anchor: anchor ? { checked: anchor.getAttribute('aria-checked') === 'true', box: box(anchor), visible: visible(anchor) } : null,
    image: visible(one('#rc-imageselect')) || visible(one('.rc-imageselect-challenge'))
      || all('.rc-imageselect-tile').some(visible),
    audio: visible(one('#rc-audio')) || visible(one('.rc-audiochallenge-control')) || visible(one('#audio-response')),
    desc: text(one('.rc-imageselect-desc-wrapper') || one('.rc-imageselect-desc') || one('.rc-imageselect-desc-no-canonical')),
    tiles: all('.rc-imageselect-tile').filter(visible).length,
    selected: all('.rc-imageselect-tileselected').length,
    table: (one('table[class*="rc-imageselect-table"]') || {}).className || '',
    rateLimited: visible(one('.rc-doscaptcha-header')),
    error: ['.rc-audiochallenge-error-message', '.rc-imageselect-incorrect-response', '.rc-imageselect-error-select-more',
      '.rc-imageselect-error-dynamic-more', '.rc-imageselect-error-select-something'].map(shown).filter(Boolean).join(' | '),
    audioSrc: (one('#audio-source') || {}).src || (one('.rc-audiochallenge-tdownload-link') || {}).href || '',
  };

  const hcaptcha = {
    checkbox: one('#checkbox') ? { checked: one('#checkbox').getAttribute('aria-checked') === 'true',
      box: box(one('#checkbox')), visible: visible(one('#checkbox')) } : null,
    prompt: text(one('.prompt-text') || one('h2.prompt-text') || one('[class*="prompt-text"]')),
    tasks: all('.task-image, .task, .task-grid .image').filter(visible).length,
    canvas: all('canvas').filter(visible).length,
    submit: text(one('.button-submit')),
  };

  const geetest = {
    slider: visible(one('.geetest_btn, .geetest_slider_button, .geetest_slider')),
    bg: bgUrl(one('.geetest_bg')),
    slice: bgUrl(one('.geetest_slice_bg')),
    v3canvas: !!one('.geetest_canvas_bg, .geetest_canvas_slice'),
    panel: visible(one('.geetest_box, .geetest_panel_box, .geetest_widget')),
    title: text(one('.geetest_title, .geetest_tip_content, .geetest_text_tips'), 160),
    // Passed: GeeTest marks its widget with a *success* class and says so in its tip (v3 radar, v4 button).
    success: all('[class*="geetest_"][class*="success"]').some(visible)
      || /verification success|success|验证成功|通过/i.test(text(one('.geetest_radar_tip_content, .geetest_btn_click, .geetest_tip_content, .geetest_result_tip'), 80)),
  };

  const title = doc.title || '';
  // A firewall's outright refusal (no check to pass): Cloudflare 1020/1015, Akamai, Imperva/Incapsula, Sucuri,
  // DataDome hard blocks. oma-captcha treats it as blocked only when no solvable check is also on the page.
  const blockMatch = /sorry, you have been blocked|you are unable to access [a-z0-9.-]+\.[a-z]{2,}|error (?:code:? )?10(?:06|07|08|09|10|12|20)\b|error 1015|you are being rate limited|request unsuccessful\. incapsula incident|access denied - sucuri website firewall|you don't have permission to access .{0,80} on this server\.?\s*reference #|the owner of this website .{0,60}has banned/i.exec(body);
  return {
    url: location.href.slice(0, 500),
    title: title.slice(0, 200),
    width: innerWidth,
    height: innerHeight,
    // The layout's own size: Camoufox fakes innerWidth/innerHeight for its fingerprint, not these.
    clientWidth: doc.documentElement ? doc.documentElement.clientWidth : 0,
    clientHeight: doc.documentElement ? doc.documentElement.clientHeight : 0,
    dpr: window.devicePixelRatio || 1,
    cloudflare: /just a moment|attention required|checking your browser|un instant/i.test(title)
      || !!one('#challenge-form, #challenge-stage, #cf-challenge-running, #challenge-running'),
    blocked: blockMatch ? blockMatch[0].slice(0, 120) : '',
    turnstileHosts,
    tokens, widgets, images, inputs, phrases, recaptcha, hcaptcha, geetest,
    slider: visible(one('[class*="slider" i] [class*="btn" i], [class*="slide" i][class*="button" i], .nc_iconfont.btn_slide, #nc_1_n1z')),
    pressHold: visible(one('#px-captcha')),
  };
}

const PROBE_SOURCE = `(${probeFrame.toString()})()`;

function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

export function frameSpec(body = {}) {
  const spec = body.frame ?? null;
  if (spec === null || spec === undefined || spec === 'main') return { index: 0 };
  if (Number.isInteger(spec)) return { index: spec };
  if (typeof spec === 'object' && (Number.isInteger(spec.index) || typeof spec.urlIncludes === 'string'
    || typeof spec.name === 'string')) return spec;
  throw httpError(400, 'frame must be "main", a frame index, or {index|urlIncludes|name}');
}

export function resolveFrame(page, spec) {
  const frames = page.frames().slice(0, MAX_FRAMES);
  let frame;
  if (Number.isInteger(spec.index)) frame = frames[spec.index];
  else if (typeof spec.urlIncludes === 'string') frame = frames.find((f) => f.url().includes(spec.urlIncludes));
  else if (typeof spec.name === 'string') frame = frames.find((f) => f.name() === spec.name);
  if (!frame || frame.isDetached()) throw httpError(404, 'frame not found (the challenge may have closed or reloaded)');
  return frame;
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(httpError(504, `${label} timed out after ${ms}ms`)), ms);
  })]).finally(() => clearTimeout(timer));
}

async function frameBox(frame, page) {
  if (frame === page.mainFrame()) return null;
  try {
    const element = await frame.frameElement();
    return await element.boundingBox();
  } catch {
    return null;
  }
}

function point(value, label) {
  const x = Number(value?.x), y = Number(value?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw httpError(400, `${label} needs finite x and y`);
  return { x, y };
}

export function validateMouseSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) throw httpError(400, 'steps must be a non-empty array');
  if (steps.length > MOUSE_MAX_STEPS) throw httpError(400, `at most ${MOUSE_MAX_STEPS} steps`);
  let waited = 0;
  return steps.map((step, i) => {
    const type = step?.type;
    if (type === 'move') return { type, ...point(step, `step ${i}`), steps: Math.min(Math.max(Number(step.steps) || 1, 1), 60) };
    if (type === 'click') return { type, ...point(step, `step ${i}`), delay: Math.min(Math.max(Number(step.delay) || 60, 0), 400) };
    if (type === 'down' || type === 'up') return { type };
    if (type === 'wait') {
      const ms = Math.min(Math.max(Number(step.ms) || 0, 0), MOUSE_MAX_MS);
      waited += ms;
      if (waited > MOUSE_MAX_MS) throw httpError(400, `waits add up to more than ${MOUSE_MAX_MS}ms`);
      return { type, ms };
    }
    throw httpError(400, `step ${i}: type must be move, down, up, click or wait`);
  });
}

export async function register(app, ctx) {
  const { sessions, normalizeUserId, log } = ctx;
  const auth = typeof ctx.auth === 'function' ? ctx.auth() : (_req, _res, next) => next();
  const media = new WeakMap();

  function tabFor(req) {
    const userId = req.body?.userId ?? req.query?.userId;
    if (!userId) throw httpError(400, 'userId required');
    const session = sessions.get(normalizeUserId(userId));
    if (!session) throw httpError(404, 'session not found');
    session.lastAccess = Date.now();
    for (const group of session.tabGroups.values()) {
      if (group.has(req.params.tabId)) {
        const tabState = group.get(req.params.tabId);
        tabState.toolCalls = (tabState.toolCalls || 0) + 1;
        if (!tabState.page || tabState.page.isClosed()) throw httpError(410, 'tab closed');
        return tabState;
      }
    }
    throw httpError(404, 'tab not found');
  }

  function watch(page) {
    if (media.has(page)) return media.get(page);
    const kept = [];
    media.set(page, kept);
    page.on('response', async (response) => {
      try {
        const url = response.url();
        const type = response.headers()['content-type'] || '';
        if (!isChallengeMedia(url, type)) return;
        const body = await response.body();
        if (!body || body.length > MEDIA_MAX_BYTES) return;
        kept.push({ url: url.slice(0, 2000), type, at: Date.now(), size: body.length, data: body.toString('base64') });
        while (kept.length > MEDIA_KEEP) kept.shift();
      } catch { /* a response without a body (redirect, aborted) is not media */ }
    });
    return kept;
  }

  const route = (method, path, handler) => app[method](`/tabs/:tabId/captcha/${path}`, auth, async (req, res) => {
    try {
      res.json(await handler(req, tabFor(req)));
    } catch (error) {
      const status = error.statusCode || 500;
      if (status >= 500) log('warn', 'oma-captcha route failed', { path, error: error.message });
      res.status(status).json({ error: error.message });
    }
  });

  route('get', 'scan', async (_req, tab) => {
    const page = tab.page;
    watch(page);
    const frames = [];
    for (const [index, frame] of page.frames().slice(0, MAX_FRAMES).entries()) {
      if (frame.isDetached()) continue;
      const item = { index, url: frame.url().slice(0, 500), name: frame.name(), main: frame === page.mainFrame(),
        box: await frameBox(frame, page) };
      try {
        item.facts = await withTimeout(frame.evaluate(PROBE_SOURCE), PROBE_TIMEOUT_MS, 'probe');
      } catch (error) {
        item.error = String(error.message || error).slice(0, 200);
      }
      frames.push(item);
    }
    return { url: page.url(), viewport: page.viewportSize(), frames };
  });

  route('post', 'eval', async (req, tab) => {
    const expression = req.body?.expression;
    if (typeof expression !== 'string' || !expression.trim()) throw httpError(400, 'expression required');
    const frame = resolveFrame(tab.page, frameSpec(req.body));
    return { result: await withTimeout(frame.evaluate(expression), 15000, 'eval') };
  });

  route('post', 'locate', async (req, tab) => {
    const selector = req.body?.selector;
    if (typeof selector !== 'string' || !selector.trim()) throw httpError(400, 'selector required');
    const frame = resolveFrame(tab.page, frameSpec(req.body));
    const items = [];
    const locator = frame.locator(selector);
    const count = Math.min(await locator.count(), 64);
    for (let i = 0; i < count; i++) {
      const element = locator.nth(i);
      const box = await element.boundingBox({ timeout: 2000 }).catch(() => null);
      const text = await element.innerText({ timeout: 1000 }).catch(() => '');
      items.push({ index: i, box, visible: !!box && box.width > 1 && box.height > 1, text: String(text).slice(0, 200) });
    }
    return { items };
  });

  route('post', 'click', async (req, tab) => {
    const selector = req.body?.selector;
    if (typeof selector !== 'string' || !selector.trim()) throw httpError(400, 'selector required');
    const frame = resolveFrame(tab.page, frameSpec(req.body));
    const index = Number.isInteger(req.body?.index) ? req.body.index : 0;
    const box = await frame.locator(selector).nth(index).boundingBox({ timeout: 4000 }).catch(() => null);
    if (!box) throw httpError(404, `no visible element for ${selector}`);
    // A point inside the element but off its exact centre, as a person's click would be.
    const x = box.x + box.width * (0.35 + Math.random() * 0.3);
    const y = box.y + box.height * (0.35 + Math.random() * 0.3);
    await tab.page.mouse.move(x, y, { steps: 8 + Math.floor(Math.random() * 8) });
    await tab.page.waitForTimeout(60 + Math.floor(Math.random() * 120));
    await tab.page.mouse.click(x, y, { delay: 40 + Math.floor(Math.random() * 60) });
    return { ok: true, x, y };
  });

  route('post', 'mouse', async (req, tab) => {
    const steps = validateMouseSteps(req.body?.steps);
    const mouse = tab.page.mouse;
    for (const step of steps) {
      if (step.type === 'move') await mouse.move(step.x, step.y, { steps: step.steps });
      else if (step.type === 'down') await mouse.down();
      else if (step.type === 'up') await mouse.up();
      else if (step.type === 'click') await mouse.click(step.x, step.y, { delay: step.delay });
      else if (step.type === 'wait') await tab.page.waitForTimeout(step.ms);
    }
    return { ok: true, steps: steps.length };
  });

  route('post', 'shot', async (req, tab) => {
    const page = tab.page;
    let buffer, box;
    if (req.body?.clip) {
      const clip = req.body.clip;
      box = { ...point(clip, 'clip'), width: Number(clip.width), height: Number(clip.height) };
      if (!(box.width > 0 && box.height > 0)) throw httpError(400, 'clip needs a positive width and height');
      buffer = await page.screenshot({ type: 'png', clip: box });
    } else {
      const frame = resolveFrame(page, frameSpec(req.body));
      const element = typeof req.body?.selector === 'string'
        ? frame.locator(req.body.selector).nth(Number.isInteger(req.body.index) ? req.body.index : 0)
        : null;
      if (element) {
        box = await element.boundingBox({ timeout: 4000 }).catch(() => null);
        if (!box) throw httpError(404, `no visible element for ${req.body.selector}`);
        buffer = await element.screenshot({ type: 'png', timeout: 8000 });
      } else if (frame !== page.mainFrame()) {
        const handle = await frame.frameElement();
        box = await handle.boundingBox();
        if (!box) throw httpError(404, 'frame is not visible');
        buffer = await handle.screenshot({ type: 'png', timeout: 8000 });
      } else {
        buffer = await page.screenshot({ type: 'png' });
        box = { x: 0, y: 0, ...(page.viewportSize() || {}) };
      }
    }
    return { box, png: buffer.toString('base64') };
  });

  route('post', 'fetch', async (req, tab) => {
    const url = req.body?.url;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw httpError(400, 'an http(s) url is required');
    const frame = resolveFrame(tab.page, frameSpec(req.body));
    const result = await withTimeout(frame.evaluate(async ({ target, max }) => {
      const response = await fetch(target, { credentials: 'include' });
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > max) return { status: response.status, tooLarge: bytes.length };
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { status: response.status, type: response.headers.get('content-type') || '', data: btoa(binary) };
    }, { target: url, max: FETCH_MAX_BYTES }), 20000, 'fetch');
    if (result.tooLarge) throw httpError(413, `response is ${result.tooLarge} bytes`);
    return result;
  });

  route('get', 'media', async (req, tab) => {
    const kept = watch(tab.page);
    const since = Number(req.query?.since) || 0;
    const kind = req.query?.kind;
    return { media: kept.filter((item) => item.at > since && (!kind || item.type.startsWith(kind)
      || (kind === 'audio' && /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(item.url)))) };
  });

  log('info', 'oma-captcha plugin ready');
}

export default register;

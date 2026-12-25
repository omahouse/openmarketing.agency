"""Launch assets (contract 7): capture, render, assemble, measure and gate the images and videos of a launch.

Usage:
  python3 -I launch_assets.py capture SPEC.json OUTDIR     the brand's own pages as a visitor sees them, whole and in parts, and manifest.json
  python3 -I launch_assets.py parts SPEC.json SHOT_ID      what can be taken by itself on that shot's page, and the words that name it
  python3 -I launch_assets.py render SPEC.json OUTDIR      gallery slides and thumbnail, or social cards, as PNG
  python3 -I launch_assets.py assemble SPEC.json OUT.mp4   a 9:16 short video from cards and clips, and cover.jpg
  python3 -I launch_assets.py vertical FILM.mp4 OUT.mp4    the 9:16 cut of a 16:9 film
  python3 -I launch_assets.py cover FILM.mp4 OUT.jpg --at SECONDS   the film's cover, one of its own frames
  python3 -I launch_assets.py begin SPEC.json FOLDER [--input INPUT.json]   a launch film's lines read back, and its stage once the story stands
  python3 -I launch_assets.py measure FILE...              size, duration, codec, frame rate, fingerprint (JSON)
  python3 -I launch_assets.py check SPEC.json OUTDIR [--input INPUT.json] [--seen SEEN.json] [--claims VERDICT.json] [--json]
  python3 -I launch_assets.py pack SPEC.json INPUT.json    the claim check's pack for the words on screen
  python3 -I launch_assets.py seen SEEN.json FILE... --used-in ID   record approved assets

Browsers: OMA's own Chromium only, from CHROME_PATH (OMA sets it for every agent command). An installed browser is
never started. Video: ffmpeg from FFMPEG or the PATH. Standard library only.
"""
import argparse
import base64
import html
import json
import math
import os
import re
import select
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone
from itertools import accumulate, groupby
from typing import NoReturn
from urllib.parse import urlparse

# --------------------------------------------------------------------------------------------- places

GALLERY = (1270, 760)
THUMB = (240, 240)
STORY = (1080, 1920)
COVER = (1280, 720)  # YouTube's thumbnail: Product Hunt's gallery shows it, small, until someone plays the film
COVER_MAX_BYTES = 2_000_000  # YouTube refuses a larger one
SOCIAL = {  # platform -> (width, height) of an image or carousel card
    "x": (1600, 900), "linkedin": (1080, 1350), "instagram": (1080, 1350), "threads": (1080, 1350),
    "facebook": (1080, 1350), "reddit": (1600, 900), "youtube-community": (1080, 1080),
}
CAROUSEL_MAX = {"x": 4, "linkedin": 1, "instagram": 10, "threads": 10, "facebook": 10, "reddit": 20, "youtube-community": 5}
SHORT_PLATFORMS = ("reels", "shorts", "tiktok")
FILM_SECONDS = (40, 75)  # long enough for a stranger to learn what it is, who it is for, what it does and its offer
SHORT_SECONDS = (15, 30)
SHORT_MAX_BYTES = 10 * 1024 * 1024
GALLERY_ROLES = ("product-working", "feature", "how-it-works", "proof", "offer")
FILM_JOBS = ("problem", "product", "feature", "proof", "offer", "cta")
FILM_PRODUCT_BY = 6.0  # seconds: the product is on screen by then (most featured launch films show it by 8)
FILM_END_HOLD = 4.0  # seconds the address and offer hold at the end
FILM_FORMS = ("work", "turn", "run", "thread", "flight", "system")  # launch-film references/forms.md
SAME_COLOUR = 70  # RGB distance: closer than this, two colours read as the same brand colour
SAME_IMAGE_BITS = 12  # of 256: fingerprints this close are the same picture

VOTE_RE = re.compile(r"\bup-?vot\w*|\bvot(e|es|ed|ing)\b|\bsupport (us|our launch)\b|\bproduct of the (day|week)\b|"
                     r"(?<!\w)#\s?1\b|\bnumber one\b|[⬆🔼👆]", re.I)
LIVE_RE = re.compile(r"\b(we('| a)re|it'?s|is|now) live\b|\blaunch(ed|ing)? today\b|\blive (now|today)\b", re.I)
NO_BROWSER = ("CHROME_PATH is not set: run this from an OMA agent's terminal, which points it at OMA's own Chromium. "
              "The installed browsers are never used.")


def fail(msg, code=1) -> NoReturn:
    print(msg, file=sys.stderr)
    sys.exit(code)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump(obj, path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)


def rel(base, path):
    """A path in a spec is relative to the spec's own folder."""
    if not path:
        return path
    return path if os.path.isabs(path) else os.path.normpath(os.path.join(base, path))


# --------------------------------------------------------------------------------------------- tools

def chrome():
    path = os.environ.get("CHROME_PATH")
    if not path:
        fail(NO_BROWSER)
    return path


# Chromium puts its singleton socket in TMPDIR/org.chromium.Chromium.XXXXXX/SingletonSocket (42 more bytes), and a
# Unix socket path holds about 104 bytes. A campaign role's TMPDIR sits deep in its profile, so Chromium aborted with
# "Socket path too long" and wrote no image. Past that length it gets the system's short temp root instead.
SOCKET_TMPDIR_MAX = 60


def chrome_env():
    env = dict(os.environ)
    if len(env.get("TMPDIR") or tempfile.gettempdir()) > SOCKET_TMPDIR_MAX and os.path.isdir("/tmp"):
        env["TMPDIR"] = "/tmp"
    return env


def ffmpeg():
    path = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not path:
        fail("ffmpeg is not on the PATH (or in FFMPEG).")
    return path


def run_chrome(args, timeout=120):
    # A throwaway profile keeps no passwords: the mock keychain and basic store stop macOS asking the person for
    # their login keychain ("Chromium Safe Storage") on every render.
    with tempfile.TemporaryDirectory() as profile:
        return subprocess.run([chrome(), "--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                               "--use-mock-keychain", "--password-store=basic",
                               "--allow-file-access-from-files", f"--user-data-dir={profile}"] + args,
                              capture_output=True, text=True, timeout=timeout, env=chrome_env())


def said(words):
    """The browser's own last words, to end a failure with: on a machine without OMA's Chromium they name the command
    that installs it."""
    lines = [line.strip() for line in words.splitlines() if line.strip()]
    return f". The browser said: {lines[-1][:400]}" if lines else ""


def run_ffmpeg(args, timeout=600):
    r = subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y"] + args,
                       capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        fail("ffmpeg failed: " + r.stderr[-600:])
    return r


# --------------------------------------------------------------------------------------------- measure

def image_size(path):
    with open(path, "rb") as f:
        head = f.read(32)
        if head[:8] == b"\x89PNG\r\n\x1a\n":
            return "png", struct.unpack(">II", head[16:24])
        if head[:6] in (b"GIF87a", b"GIF89a"):
            return "gif", struct.unpack("<HH", head[6:10])
        if head[:2] == b"\xff\xd8":
            f.seek(2)
            while True:
                marker = f.read(2)
                if len(marker) < 2 or marker[0] != 0xFF:
                    return "jpeg", None
                seg = struct.unpack(">H", f.read(2))[0]
                if marker[1] in (0xC0, 0xC1, 0xC2):
                    f.read(1)
                    h, w = struct.unpack(">HH", f.read(4))
                    return "jpeg", (w, h)
                f.seek(seg - 2, 1)
    return None, None


def probe_video(path):
    err = subprocess.run([ffmpeg(), "-hide_banner", "-i", path], capture_output=True, text=True, timeout=60).stderr
    out = {}
    if m := re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", err):
        out["seconds"] = round(int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)), 2)
    video = next((line for line in err.splitlines() if "Video:" in line), "")
    if m := re.search(r"Video: (\w+)", video):
        out["codec"] = m.group(1)
    if m := re.search(r"\b(yuv\w+|yuvj\w+|rgb\w+|nv12|gray\w*)", video):
        out["pix_fmt"] = m.group(1)
    if m := re.search(r"\b(\d{2,5})x(\d{2,5})\b", video):
        out["width"], out["height"] = int(m.group(1)), int(m.group(2))
    if m := re.search(r"(\d+(?:\.\d+)?) fps", video):
        out["fps"] = float(m.group(1))
    audio = next((line for line in err.splitlines() if "Audio:" in line), "")
    m = re.search(r"Audio: (\w+)", audio)
    out["audio"] = m.group(1) if m else None
    return out


def gray(path, w, h, ground=None):
    """The first frame as w x h grey bytes; one with a clear ground, laid on `ground` first."""
    lay = f"format=rgba,split[a][b];[a]drawbox=c={ground}@1:t=fill:replace=1[g];[g][b]overlay=format=auto," if ground else ""
    r = subprocess.run([ffmpeg(), "-v", "error", "-i", path, "-frames:v", "1", "-vf",
                        f"{lay}scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"],
                       capture_output=True, timeout=60)
    return r.stdout if len(r.stdout) == w * h else None


def fingerprint(path):
    """A 256-bit difference hash: 16 rows of 17 grey pixels, one bit for each brighter-than-next pair."""
    px = gray(path, 17, 16)
    if px is None:
        return None
    bits = 0
    for row in range(16):
        for col in range(16):
            bits = (bits << 1) | (px[row * 17 + col] > px[row * 17 + col + 1])
    return f"{bits:064x}"


def spread(path, ground=None):
    """Standard deviation of a 32 x 32 grey copy: near 0 is a blank or one-colour screen."""
    px = gray(path, 32, 32, ground)
    if px is None:
        return None
    mean = sum(px) / len(px)
    return (sum((p - mean) ** 2 for p in px) / len(px)) ** 0.5


def distance(a, b):
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def measure(path):
    info = {"file": path, "bytes": os.path.getsize(path)}
    kind, size = image_size(path)
    if kind:
        info["kind"] = kind
        if size:
            info["width"], info["height"] = size
    else:
        info["kind"] = "video"
        info.update(probe_video(path))
    info["fingerprint"] = fingerprint(path)
    return info


# --------------------------------------------------------------------------------------------- capture

# What a page is asked, in the words a person reads on it ("Accept", "Generation modes") or as "css=…".
PAGE_JS = r"""
const there = (e) => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e);
  return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
};
const seen = (e) => there(e) && Number(getComputedStyle(e).opacity) > 0.05;
/** Everything on the page that `q` names. `faint`: what is still to fade in as well. */
const every = (q, faint) => {
  const roots = [document]; // open shadow roots too: some consent tools live in one
  for (let i = 0; i < roots.length; i++) roots[i].querySelectorAll('*').forEach((e) => e.shadowRoot && roots.push(e.shadowRoot));
  return roots.flatMap((r) => [...r.querySelectorAll(q)]).filter((e) => (faint ? there(e) : seen(e)));
};
const tidy = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const worded = (all) => all.filter((t) => typeof t === 'string').map(tidy).filter(Boolean);
const says = (e) => worded([e.innerText, e.value, e.getAttribute('aria-label'), e.getAttribute('placeholder')]);
/** What a thing is called that doesn't say it in words: the tip of an icon's button, the description of a picture in it. */
const called = (e) => worded([e.getAttribute('title'), e.getAttribute('alt'), ...[...e.querySelectorAll('img[alt], svg title')].slice(0, 3).map((x) => x.getAttribute('alt') ?? x.textContent)]);
const pinned = (e) => {
  for (; e && e !== document.documentElement; e = e.parentElement ?? e.getRootNode().host) if (/fixed|sticky/.test(getComputedStyle(e).position)) return e;
  return null;
};
/** The cookie banner that stands over the page: null, or its button (refuse before accept, none of those `tried`), pressed with `press`. */
const banner = (press, tried = []) => {
  const bars = [...new Set(every('div, section, aside, dialog, form, footer, p, span').filter((e) => /cookie|consent/i.test(e.textContent)).map(pinned))];
  const refuse = /^(deny|reject|decline|refuse|disagree|no,? thanks|((use|allow) )?(only )?(strictly )?(necessary|essential)\b|ablehnen|nur (notwendige|essenzielle)|(tout )?refuser|rechazar|rifiuta|weigeren|recusar)/i;
  const accept = /^(accept|agree|allow|ok(ay)?\b|got it|i (accept|agree|understand)|understood|close|dismiss|×|✕|(alle )?akzeptieren|zustimmen|(tout )?accepter|aceptar|accetta|accepteren|aceitar)/i;
  for (const bar of bars.filter((b) => b && seen(b) && tidy(b.innerText).length < 2500)) {
    const buttons = [...bar.querySelectorAll('button, a, [role=button], input[type=button], input[type=submit]')].filter((e) => seen(e) && !tried.includes(says(e)[0]));
    const button = [refuse, accept].map((words) => buttons.find((e) => says(e).some((t) => words.test(t)))).find(Boolean);
    if (button && press) button.click();
    if (button) return { button: says(button)[0] };
    // The small button many sites leave behind for a change of mind: it is no part of the product.
    if (/^((manage|change|your|open) )?(cookies?|consent|privacy)( (settings|preferences|choices|options))?$/i.test(tidy(bar.innerText))) bar.style.setProperty('visibility', 'hidden', 'important');
    else if (buttons.length) return { button: null };
  }
  return every('iframe').some((f) => /consent|cookie|sp_message/i.test(`${f.id} ${f.title} ${f.name} ${f.src}`)) ? { button: null } : null;
};
/** The smallest thing that says `what`, else that is called it, or the first that css=… names. `among`: the things to look through, each
 *  with its words. `here`: when several say it, one that is on the screen now. */
const heard = (q, faint) => every(q, faint).map((e) => [e, says(e).map((t) => t.toLowerCase())]);
const find = (what, among, here, faint) => {
  if (what.startsWith('css=')) return every(what.slice(4), faint)[0];
  const want = tidy(what).toLowerCase();
  const hit = (all, same) => all.filter(([, words]) => words.some((t) => (same ? t === want : t.includes(want)))).map(([e]) => e);
  const hits = (all) => { const exact = hit(all, true); return exact.length ? exact : hit(all, false); };
  const told = hits(among), all = told.length ? told : hits(among.map(([e]) => [e, called(e).map((t) => t.toLowerCase())]));
  const near = all.filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  return (here && near.length ? near : all).sort((a, b) => tidy(a.innerText).length - tidy(b.innerText).length || (a.contains(b) ? 1 : b.contains(a) ? -1 : 0))[0];
};
const CONTROLS = 'button, a, input, textarea, select, label, summary, [role], [onclick], [contenteditable]';
/** Can it be seen, whole and with nothing over its middle? */
const inView = (e) => {
  const r = e.getBoundingClientRect(), on = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return r.top >= 0 && r.bottom <= innerHeight && on && (e.contains(on) || on.contains(e));
};
/** Bring something into view and say where its middle is. To press or type into: a control, and the page stays where it is when the
 *  control can be seen, so a film can turn the page before the press into the page after it. To look at: anything, near the top, also
 *  what only fades in once it is reached. */
const place = (what, press) => {
  const e = find(what, heard(press ? CONTROLS : '*'), press) ?? (press ? null : find(what, heard('*', true), false, true));
  if (!e) return null;
  if (!press || !inView(e)) e.scrollIntoView({ block: press ? 'center' : 'start', behavior: 'instant' });
  if (!press) {
    const bar = pinned(document.elementFromPoint(innerWidth / 2, 4)); // a header that stays would cover it
    window.scrollBy({ top: -(48 + (bar ? bar.getBoundingClientRect().bottom : 0)), behavior: 'instant' });
  }
  const r = e.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
/** Pick a line of a drop-down list, named by its label or by what it shows now. Null: `what` is no list. `has`: the lines there are,
 *  none of which says `want`. */
const pick = (what, want) => {
  const e = find(what, heard(CONTROLS), true) ?? find(what, heard('select', true), true, true);
  const list = e?.control ?? e;
  if (!list?.matches('select')) return null;
  const line = (o) => tidy(o.label || o.text), said = tidy(want).toLowerCase(), all = [...list.options];
  const one = all.find((o) => line(o).toLowerCase() === said) ?? all.find((o) => said && line(o).toLowerCase().includes(said));
  if (!one) return { has: all.map(line) };
  if (!inView(list)) list.scrollIntoView({ block: 'center', behavior: 'instant' });
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex').set.call(list, one.index);
  for (const kind of ['input', 'change']) list.dispatchEvent(new Event(kind, { bubbles: true }));
  return { picked: line(one) };
};
/** Does it paint a box of its own: a card, a field, a button, a picture? */
const clear = (c) => /^(transparent|rgba\(.+, 0\))$/.test(c);
const paints = (e) => {
  const s = getComputedStyle(e);
  return /^(img|video|canvas|svg|button|input|textarea|select)$/i.test(e.tagName) || s.backgroundImage !== 'none' || !clear(s.backgroundColor)
    || s.boxShadow !== 'none' || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderLeftWidth) > 0 && !clear(s.borderTopColor));
};
/** The part of the page that says `what`: the box its words stand in. css=… names it exactly. */
const partOf = (what, among) => {
  let e = find(what, among, true);
  if (!what.startsWith('css=')) while (e && e !== document.body && !paints(e)) e = e.parentElement ?? e.getRootNode().host;
  return e === document.body ? undefined : e;
};
const boxed = (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height });
const px = (v) => parseFloat(v) || 0;
const alpha = (c) => (clear(c) ? 0 : parseFloat((c.match(/(?:\/|rgba\([^,]+,[^,]+,[^,]+,)\s*([\d.]+)\)$/) ?? [0, 1])[1]));
/** The ground for a part whose own is see-through, so it looks anywhere as it does on its page: the first full colour behind it. */
const groundFor = (e) => {
  const s = getComputedStyle(e), edged = s.boxShadow !== 'none' || (px(s.borderTopWidth) > 0 && px(s.borderLeftWidth) > 0 && !clear(s.borderTopColor));
  if (/^(img|video|canvas|svg)$/i.test(e.tagName) || s.backgroundImage !== 'none' || alpha(s.backgroundColor) === 1 || !(alpha(s.backgroundColor) || edged)) return '';
  let at = e.parentElement;
  while (at && alpha(getComputedStyle(at).backgroundColor) < 1) at = at.parentElement;
  return `[data-part] { background: linear-gradient(${s.backgroundColor}, ${s.backgroundColor}), ${at ? getComputedStyle(at).backgroundColor : '#fff'} !important }`;
};
/** The colour a part stands on, for a film that moves it on its page. None where that is no one colour. */
const behind = (e) => {
  const up = (x) => x.parentElement ?? x.getRootNode().host;
  for (let at = up(e); at; at = up(at)) {
    const s = getComputedStyle(at), full = alpha(s.backgroundColor);
    if (s.backgroundImage !== 'none' || (full > 0 && full < 1)) return null;
    if (full === 1) return s.backgroundColor;
  }
  return 'rgb(255, 255, 255)';
};
/** How round its corners show, its own or those of the box of its size that cuts it. None for a thing that is no filled box. */
const roundOf = (e) => {
  const r = e.getBoundingClientRect(), half = Math.min(r.width, r.height) / 2, own = getComputedStyle(e);
  if (!/^(img|video|canvas)$/i.test(e.tagName) && own.backgroundImage === 'none' && clear(own.backgroundColor)) return null;
  let most = 0;
  for (let at = e; at && at !== document.body; at = at.parentElement) {
    const b = at.getBoundingClientRect(), s = getComputedStyle(at);
    if (Math.abs(b.x - r.x) + Math.abs(b.y - r.y) + Math.abs(b.width - r.width) + Math.abs(b.height - r.height) > 6) break;
    if (at === e || s.overflow !== 'visible') most = Math.max(most, px(s.borderTopLeftRadius) * (s.borderTopLeftRadius.includes('%') ? half / 50 : 1));
  }
  return Math.min(most, half);
};
/** The size most of its letters are set in. */
const mostly = (e) => {
  const n = new Map(), add = (x, t) => { const k = px(getComputedStyle(x).fontSize); if (k && t.trim()) n.set(k, (n.get(k) ?? 0) + t.trim().length); };
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.parentElement.checkVisibility()) add(t.parentElement, t.data);
  [e, ...e.querySelectorAll('input, textarea')].forEach((x) => x.matches('input, textarea') && add(x, x.value || x.placeholder || ''));
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
const FIELD = 'textarea, [contenteditable=""], [contenteditable=true], input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button], [type=submit], [type=reset], [type=image], [type=hidden])';
/** Where words stand on the page and what they are set in, for a film that writes its own there. */
const typeOf = (e) => {
  const s = getComputedStyle(e), size = px(s.fontSize);
  let line = px(s.lineHeight) || size * 1.2, at;
  if (e.matches(FIELD)) {
    const host = e.matches('input, textarea') ? e : e.firstElementChild ?? e, h = host.getBoundingClientRect(), t = getComputedStyle(host);
    const x = h.x + px(t.borderLeftWidth) + px(t.paddingLeft), y = h.y + px(t.borderTopWidth) + px(t.paddingTop);
    at = { x, y, w: h.right - px(t.borderRightWidth) - px(t.paddingRight) - x, h: e.getBoundingClientRect().bottom - px(s.borderBottomWidth) - px(s.paddingBottom) - y };
    if (e.matches('input')) line = at.h; // one line, in the middle of its field
  } else {
    const q = document.createRange();
    q.selectNodeContents(e);
    at = boxed(q.getBoundingClientRect());
    const rows = Math.max(1, Math.round((at.h - size) / line) + 1);
    if (rows === 1) line = at.h;
    else at = { ...at, y: at.y - (rows * line - at.h) / 2, h: rows * line };
  }
  return { ...at, line, size, weight: +s.fontWeight || 400, spacing: px(s.letterSpacing), color: s.color, align: s.textAlign === 'center' ? 'center' : /^(right|end)$/.test(s.textAlign) ? 'right' : 'left',
    font: s.fontFamily.split(',')[0].replace(/["']/g, ''), field: e.matches(FIELD) };
};
/** Take words out of a part: `true` is every field in it, words are the thing in it that says them. */
const empty = (e, which) => {
  const all = which === true ? [e, ...e.querySelectorAll('*')].filter((x) => x.matches(FIELD))
    : [which].flat().map((w) => find(String(w), heard('*').filter(([x]) => e.contains(x))));
  if (!all.length || all.includes(undefined)) return null;
  const o = e.getBoundingClientRect();
  const out = all.map((x) => { const t = typeOf(x); return { ...t, x: t.x - o.x, y: t.y - o.y, words: tidy(x.value ?? x.innerText).slice(0, 160) }; });
  all.forEach((x) => { x.dataset.partBlank = getComputedStyle(x).webkitBackgroundClip === 'text' ? 'clip' : ''; });
  return out;
};
/** Leave one part of the page and take the rest away: what is round it is hidden, what it stands on is clear. `blank`: words to take
 *  out of it, for the film to write there. */
const alone = (what, blank) => {
  const e = partOf(what, heard('*'));
  if (!e) return null;
  const stood = boxed(e.getBoundingClientRect()), ground = groundFor(e), on = behind(e), out = blank ? empty(e, blank) : [];
  if (!out) return { missing: true };
  const style = document.head.appendChild(document.createElement('style'));
  style.dataset.partStyle = '';
  style.textContent = `[data-part-off], [data-part-off] *, [data-part-way]::before, [data-part-way]::after { visibility: hidden !important; transition: none !important }
    [data-part-way] { background: none !important; border-color: transparent !important; box-shadow: none !important; backdrop-filter: none !important; transition: none !important }
    [data-part] { box-shadow: none !important }
    [data-part] textarea, textarea[data-part] { resize: none !important; scrollbar-width: none !important }
    [data-part-blank], [data-part-blank] *, [data-part-blank]::before, [data-part-blank]::after, [data-part-blank]::placeholder {
      color: transparent !important; -webkit-text-fill-color: transparent !important; caret-color: transparent !important; text-shadow: none !important; transition: none !important }
    [data-part-blank=clip] { background: none !important }
    ${ground}`;
  e.dataset.part = '';
  for (let at = e; at !== document.documentElement && at.parentElement; at = at.parentElement) {
    for (const other of at.parentElement.children) if (other !== at && 'dataset' in other) other.dataset.partOff = '';
    at.parentElement.dataset.partWay = '';
  }
  e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  return { stood, words: tidy(says(e).join(' ')).slice(0, 160), blank: out, on };
};
/** Where the part is now, and how many of its own pixels a picture of it has: words and shapes are sharp at any size, a photo is not. */
const cut = () => {
  const e = document.querySelector('[data-part]'), r = e.getBoundingClientRect(), v = window.visualViewport;
  const photos = [e, ...e.querySelectorAll('img, canvas, video')].filter((p) => /^(img|canvas|video)$/i.test(p.tagName) && !/\.svg($|[?#])|^data:image\/svg/i.test(p.currentSrc ?? ''));
  const own = photos.map((p) => [p, p.getBoundingClientRect()]).filter(([, b]) => b.width * b.height > r.width * r.height * 0.5)
    .map(([p, b]) => (p.naturalWidth || p.videoWidth || p.width) / b.width).filter((k) => k > 0);
  return { x: r.x + v.pageLeft, y: r.y + v.pageTop, width: r.width, height: r.height, sharp: Math.min(4, 3200 / Math.max(r.width, r.height), ...own),
    inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, round: roundOf(e), text: mostly(e) };
};
const together = (x, y) => {
  document.querySelectorAll('[data-part-style]').forEach((s) => s.remove());
  document.querySelectorAll('[data-part], [data-part-off], [data-part-way], [data-part-blank]').forEach((e) => ['part', 'partOff', 'partWay', 'partBlank'].forEach((k) => delete e.dataset[k]));
  window.scrollTo({ left: x, top: y, behavior: 'instant' });
};
const css = (e) => {
  const tag = e.tagName.toLowerCase(), one = (q) => document.querySelectorAll(q).length === 1;
  if (e.id && !/^(:|_r_|radix|headless|react-)/i.test(e.id) && one(`#${CSS.escape(e.id)}`)) return `#${CSS.escape(e.id)}`; // not one made up anew for each visit
  const file = tag === 'img' && (e.currentSrc || e.src).split(/[?#]/)[0].split('/').pop();
  if (file && file.length < 60 && one(`img[src*=${JSON.stringify(file)}]`)) return `img[src*=${JSON.stringify(file)}]`;
  for (const a of ['data-testid', 'aria-label', 'alt', 'name']) {
    const q = `${tag}[${a}=${JSON.stringify(e.getAttribute(a) ?? '')}]`;
    if (e.getAttribute(a)?.length < 60 && one(q)) return q;
  }
  const up = e.parentElement;
  return up ? `${up === document.body ? 'body' : css(up)} > ${tag}:nth-of-type(${[...up.children].filter((c) => c.tagName === e.tagName).indexOf(e) + 1})` : tag;
};
/** What can be taken by itself on the screen as it stands: its cards, fields, buttons and pictures, largest first, each with what names it. */
const parts = () => {
  const among = heard('*');
  const on = every('*').filter((e) => paints(e) && e !== document.body && e !== document.documentElement).map((e) => [e, e.getBoundingClientRect()])
    .filter(([e, r]) => ((r.width >= 40 && r.height >= 24) || (r.height >= 14 && e.matches('button, input, select, [role=button]'))) && r.bottom > 20 && r.top < innerHeight - 20 && r.width * r.height < innerWidth * innerHeight * 0.85);
  const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 12;
  const name = (e) => {
    const lines = [...says(e), ...(e.innerText ?? '').split('\n').map(tidy), ...called(e)].filter((t) => t.length > 1 && t.length < 60);
    return lines.find((t) => partOf(t, among) === e) ?? `css=${css(e)}`;
  };
  return on.filter(([, r], i) => !on.slice(0, i).some(([, b]) => same(r, b))).sort(([, a], [, b]) => b.width * b.height - a.width * a.height).slice(0, 45).map(([e, r]) => {
    // several things in the same place, one inside the other: the one with the shortest name
    const names = on.filter(([, b]) => same(r, b)).map(([one]) => name(one)).sort((a, b) => a.length - b.length);
    return { name: names[0], w: Math.round(r.width), h: Math.round(r.height), words: tidy(says(e)[0]).slice(0, 70), tag: e.tagName.toLowerCase() };
  });
};
/** The headings of the whole page, from its top: what `scroll_to` can bring up. */
const headings = () => [...new Set(every('h1, h2, h3', true).map((e) => tidy(e.innerText)).filter((t) => t && t.length < 80))].slice(0, 40);
"""
SIGN_IN_RE = re.compile(r"(^|/)(log-?in|sign-?in|sign-?up|auth|register)(/|$)", re.I)
BANNER_WAIT = 6  # seconds: a site's cookie banner often comes a while after its page
RESULT_WAIT = 60  # seconds: a product at work may take its time


class PageError(Exception):
    """A page that can't be taken as asked, in words the agent can act on."""


class BrowserGone(PageError):
    """Chromium itself stopped, or never started."""


class Tab:
    """One tab of OMA's Chromium, driven over its DevTools pipe: the --screenshot switch can't close a banner, scroll or
    click. The tab stays open from page to page, so a banner is closed once."""

    def __enter__(self):
        import fcntl  # not on Windows, where OMA starts no browser for a command

        binary = chrome()
        self.folder, self.sent, self.left, self.session = tempfile.mkdtemp(), 0, b"", None
        orders, self.orders = os.pipe()
        self.answers, answers = os.pipe()

        def as_3_and_4():  # in the child: Chromium reads its orders on descriptor 3 and answers on 4
            spare = [fcntl.fcntl(fd, fcntl.F_DUPFD_CLOEXEC, 10) for fd in (orders, answers)]
            os.dup2(spare[0], 3)
            os.dup2(spare[1], 4)

        self.words = open(os.path.join(self.folder, "said.txt"), "w+", encoding="utf-8", errors="replace")
        self.run = subprocess.Popen(
            [binary, "--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--use-mock-keychain",
             "--password-store=basic", "--remote-debugging-pipe", f"--user-data-dir={self.folder}/profile", "about:blank"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=self.words, env=chrome_env(), close_fds=False,
            preexec_fn=as_3_and_4)
        os.close(orders)
        os.close(answers)
        try:
            target = self.call("Target.createTarget", url="about:blank")["targetId"]
            self.session = self.call("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
        except PageError:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_):
        os.close(self.orders)  # Chromium ends when its orders do
        try:
            self.run.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.run.kill()
            self.run.wait()
        os.close(self.answers)
        self.words.close()
        shutil.rmtree(self.folder, ignore_errors=True)

    def gone(self):
        try:
            self.run.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        self.words.seek(0)
        return BrowserGone(f"Chromium stopped{said(self.words.read())}")

    def call(self, method, timeout=30, **params):
        """One DevTools command and its answer."""
        self.sent += 1
        order = {"id": self.sent, "method": method, "params": params}
        if self.session:
            order["sessionId"] = self.session
        end = time.monotonic() + timeout
        try:
            os.write(self.orders, json.dumps(order).encode() + b"\0")
        except OSError:
            raise self.gone() from None
        while True:
            while b"\0" in self.left:
                raw, self.left = self.left.split(b"\0", 1)
                answer = json.loads(raw)
                if answer.get("id") == self.sent:
                    if "error" in answer:
                        raise PageError(f"{method}: {answer['error'].get('message')}")
                    return answer["result"]
            if not select.select([self.answers], [], [], max(0, end - time.monotonic()))[0]:
                raise PageError(f"no answer in {timeout} seconds")
            got = os.read(self.answers, 1 << 20)
            if not got:
                raise self.gone()
            self.left += got

    def js(self, code):
        """The value of an expression on the page. A page that is just changing to another one is asked again."""
        for again in (True, True, True, False):
            try:
                got = self.call("Runtime.evaluate", expression=f"(() => {{ {PAGE_JS}\nreturn ({code}); }})()", returnByValue=True)
            except BrowserGone:
                raise
            except PageError as e:
                if again and re.search("context|navigated", str(e)):
                    time.sleep(0.5)
                    continue
                raise
            if "exceptionDetails" in got:
                raise PageError(got["exceptionDetails"].get("exception", {}).get("description", "the page's script failed")[:300])
            return got["result"].get("value")

    def loaded(self, seconds=20):
        """Wait for the page. One that never stops loading is taken as it is."""
        end = time.monotonic() + seconds
        while self.js("document.readyState") != "complete" and time.monotonic() < end:
            time.sleep(0.2)

    def open(self, url, size, dark=False):
        self.call("Emulation.setDeviceMetricsOverride", width=size[0], height=size[1], deviceScaleFactor=2, mobile=False)
        look = {"name": "prefers-color-scheme", "value": "dark" if dark else "light"}  # never the machine's own setting
        self.call("Emulation.setEmulatedMedia", features=[look])
        try:
            problem = self.call("Page.navigate", 45, url=url).get("errorText")
        except BrowserGone:
            raise
        except PageError as e:
            problem = str(e)
        if problem:
            raise PageError(f"{url} did not open: {problem}")
        self.loaded()

    def close_banner(self, wait=0):
        """Close the cookie banner, waiting for one up to `wait` seconds. Returns the buttons it pressed."""
        end, pressed = time.monotonic() + wait, []
        for _ in range(3):  # a second question, or a button that only opened the settings
            got = self.js(f"banner(true, {json.dumps(pressed)})")
            while not got and not pressed and time.monotonic() < end:
                time.sleep(0.4)
                got = self.js("banner(true)")
            if not got or not got["button"]:
                break
            pressed.append(got["button"])
            time.sleep(0.8)
        return pressed

    def do(self, step):
        """One thing a visitor does: click, scroll_to, type (into), wait_for or wait_ms."""
        kind = next((k for k in ("click", "scroll_to", "type", "wait_for", "wait_ms") if k in step), None)
        if not kind or (kind == "type" and not step.get("into")):
            raise PageError(f"unknown step {json.dumps(step)}: use click, scroll_to, type with into, wait_for or wait_ms")
        value = step["into"] if kind == "type" else step[kind]
        if kind == "wait_ms":
            time.sleep(int(value) / 1000)
            return
        if kind == "wait_for":
            end = time.monotonic() + RESULT_WAIT
            while not self.js(f"Boolean(find({json.dumps(str(value))}, heard('*')))"):
                if time.monotonic() > end:
                    raise PageError(f"nothing on the page said {value!r} within {RESULT_WAIT} seconds")
                time.sleep(0.5)
            time.sleep(0.8)
            return
        picked = self.js(f"pick({json.dumps(str(value))}, {json.dumps(str(step['type']))})") if kind == "type" else None
        if picked and "has" in picked:
            raise PageError(f"the list {value!r} has no {step['type']!r}: it has {', '.join(picked['has'][:20])}")
        if kind == "scroll_to" and isinstance(value, (int, float)):
            self.js(f"window.scrollTo({{ top: {value}, behavior: 'instant' }})")
        elif not picked:
            at = self.js(f"place({json.dumps(str(value))}, {json.dumps(kind != 'scroll_to')})")
            if not at:
                raise PageError(f"nothing on the page says {value!r}, for the step {json.dumps(step)}")
            if kind != "scroll_to":
                for press in ("mousePressed", "mouseReleased"):
                    self.call("Input.dispatchMouseEvent", type=press, x=at["x"], y=at["y"], button="left", clickCount=1)
            if kind == "type":  # in place of what stands there, as a person would
                self.js("(document.activeElement.select?.(), document.activeElement.isContentEditable && document.execCommand('selectAll'))")
                if step["type"]:
                    self.call("Input.insertText", text=step["type"])
                else:
                    self.js("document.execCommand('delete')")
        time.sleep(0.8)
        self.loaded()

    def picture(self, out, **how):
        with open(out, "wb") as f:
            f.write(base64.b64decode(self.call("Page.captureScreenshot", 60, format="png", **how)["data"]))

    def part(self, what, out, blank=None):
        """One part of the page by itself, on a clear ground, up to four times its size on the page. Returns where it stood on the
        screen, what it says and, in the picture's own pixels, its corners, its letters and the words taken out of it."""
        x, y = self.js("[scrollX, scrollY]")
        got = self.js(f"alone({json.dumps(str(what))}, {json.dumps(blank)})")
        if not got:
            raise PageError(f"nothing on the page says {what!r}: `parts` lists what is there")
        try:
            if got.get("missing"):
                raise PageError(f"{what!r} has no field to empty" if blank is True else f"nothing in {what!r} says {blank!r}, so it can't be taken out")
            time.sleep(0.5)  # what has just come into view loads
            self.loaded(8)
            at = self.js("cut()")
            if at["width"] < 8 or at["height"] < 8:
                raise PageError(f"{what!r} is {at['width']:.0f} x {at['height']:.0f} px: name the thing round it")
            self.call("Emulation.setDefaultBackgroundColorOverride", color={"r": 0, "g": 0, "b": 0, "a": 0})
            box = {k: at[k] for k in ("x", "y", "width", "height")}
            self.picture(out, clip={**box, "scale": max(0.5, at["sharp"] / 2)}, captureBeyondViewport=not at["inside"])
            k = (image_size(out)[1] or (0, 0))[0] / at["width"]
            got["radius"] = None if at["round"] is None else round(at["round"] * k)
            got["text"] = round(at["text"] * k, 1) if at["text"] else None
            got["blank"] = [{n: round(v * k, 1) if n in ("x", "y", "w", "h", "line", "size", "spacing") else v for n, v in b.items()} for b in got["blank"]]
        finally:
            self.call("Emulation.setDefaultBackgroundColorOverride")
            self.js(f"together({x}, {y})")
        return got


def take(tab, shot, site, out, met):
    """One capture, as a visitor sees the page (`out`: where to; none: only go there). Returns what is worth saying about it."""
    url, steps, notes = shot["url"], shot.get("do") or [], []
    tab.open(url, shot.get("viewport") or (1280, 800), shot.get("dark"))
    time.sleep(int(shot.get("wait_ms") or 3000) / 1000)
    asked = urlparse(url)
    pressed = tab.close_banner(0 if asked.hostname in met else BANNER_WAIT)  # before any step: it may cover the button
    met.add(asked.hostname)
    if pressed:
        notes.append(f"closed the cookie banner with \"{pressed[-1]}\"")
    for step in steps:
        try:
            tab.do(step)
        except BrowserGone:
            raise
        except PageError as e:
            raise PageError("; ".join([str(e), *notes])) from None
    if tab.js("banner(false)"):
        notes.append("a cookie banner may still stand on it: look, and close it with a step of your own in `do`")
    now = tab.js("location.href")
    here = urlparse(now)
    if not on_site(here.hostname, site):
        raise PageError(f"{url} leads off the site, to {now}")
    if here.path.strip("/") != asked.path.strip("/"):
        if (SIGN_IN_RE.search(here.path) and not SIGN_IN_RE.search(asked.path)) or (not steps and not here.path.strip("/")):
            raise PageError(f"{url} sends a visitor to {now}: it needs a sign-in, or it has moved")
        notes.append(f"it became {now}")
    if out:
        tab.picture(out)
    return notes


def on_site(host, site):
    return bool(host) and (host == site or host.endswith("." + site))


def listed(spec_path):
    """The spec, its site and its shots, all of them pages of the brand's own."""
    spec = load(spec_path)
    site = urlparse(spec.get("site") or "").hostname or ""
    if not site:
        fail("The spec needs 'site', the brand's own site (https://…).")
    shots = spec.get("shots") or []
    for shot in shots:
        if not on_site(urlparse(shot.get("url") or "").hostname, site):
            fail(f"{shot.get('id')}: {shot.get('url')} is not on {site}; capture only the brand's own pages.")
    return spec, site, shots


def cmd_parts(spec_path, shot_id):
    _, site, shots = listed(spec_path)
    shot = next((s for s in shots if s.get("id") == shot_id), None) or fail(f"no shot {shot_id!r} in the spec")
    try:
        with Tab() as tab:
            take(tab, shot, site, None, set())
            for p in tab.js("parts()"):
                print(f"{p['w']:5} x {p['h']:<5} {p['tag']:9} {json.dumps(p['name'], ensure_ascii=False)}" + (f"   says: {p['words']}" if p["name"].startswith("css=") and p["words"] else ""))
            there = tab.js("headings()")
    except PageError as e:
        fail(f"{e}")
    print("Name the ones you want in the shot's `parts`: {\"its id\": \"the words or css= above\"}.")
    if there:
        print("This is what stands on the screen now. The headings of the whole page, for `scroll_to`: " + "; ".join(json.dumps(t, ensure_ascii=False) for t in there))


def cmd_capture(spec_path, outdir):
    spec, site, shots = listed(spec_path)
    os.makedirs(outdir, exist_ok=True)
    manifest_path = os.path.join(outdir, "manifest.json")
    manifest = load(manifest_path) if os.path.exists(manifest_path) else {"site": spec["site"], "shots": []}
    known, missed, met = {s["id"]: s for s in manifest["shots"]}, [], set()

    def keep(name, out, shot, **about):
        size = image_size(out)[1] or (None, None)
        known[name] = {"id": name, "url": shot["url"], "file": f"{name}.png", "width": size[0], "height": size[1], **about,
                       "source": "chromium", "pii_checked": False, "taken_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                       **({"do": shot["do"]} if shot.get("do") else {})}
        manifest["shots"] = list(known.values())  # saved after each one: a page that fails costs only itself
        dump(manifest, manifest_path)

    try:
        with Tab() as tab:
            for shot in shots:
                out = os.path.abspath(os.path.join(outdir, f"{shot['id']}.png"))
                try:
                    notes = take(tab, shot, site, out, met)
                except BrowserGone:
                    raise
                except PageError as e:
                    missed.append(f"{shot['id']}: {e}")
                    continue
                stands = tab.js("({ page: location.origin + location.pathname, scrolled: Math.round(scrollY * 2) })")  # as its picture shows it
                keep(shot["id"], out, shot, kind="screen", what=shot.get("what"), **stands)
                print("; ".join([f"{shot['id']}: {out} {image_size(out)[1]}", *notes]))
                for name, want in (shot.get("parts") or {}).items():
                    what, blank = (want.get("take"), want.get("blank")) if isinstance(want, dict) else (want, None)
                    out = os.path.abspath(os.path.join(outdir, f"{name}.png"))
                    try:
                        got = tab.part(what, out, blank)
                    except BrowserGone:
                        raise
                    except PageError as e:
                        missed.append(f"{name}: {e}")
                        continue
                    stood = {k: round(v * 2) for k, v in got["stood"].items()}  # in the screen's own pixels, twice the page's
                    keep(name, out, shot, kind="part", what=what, of=shot["id"], box=stood, ground=got["on"], says=got["words"], radius=got["radius"], text=got["text"],
                         **({"blank": got["blank"]} if got["blank"] else {}))
                    w, h = image_size(out)[1] or (0, 0)
                    reads = f", its words read from {int(24 * w / got['text']) + 1} px" if got["text"] else ""
                    if got["radius"] is None and got["on"]:
                        reads += f", on a clear ground (it stands on {got['on']} on its page)"
                    print(f"  {name}: {out} {w} x {h}: sharp up to {int(w * 1.15)} px wide in a film{reads}; says: {got['words'][:80]}")
                    for b in got["blank"]:
                        print(f"    taken out: {b['words'][:60]!r}, {b['size']} px letters in {b['w']:.0f} x {b['h']:.0f} px")
    except BrowserGone as e:
        fail(f"{e}")
    print(f"manifest: {manifest_path} ({len(manifest['shots'])} shots). Look at each one, then set pii_checked.")
    if missed:
        fail("\n".join([f"{len(missed)} of {len(shots) + sum(len(s.get('parts') or {}) for s in shots)} not taken:", *missed]))


# --------------------------------------------------------------------------------------------- render

# Text that runs out of its box paints a marker in the top-left corner, read back from the PNG, so one Chromium
# run both checks the fit and takes the picture.
MARK = (254, 1, 253)
FIT_JS = """<script>
window.addEventListener('load', () => {
  let ok = true;
  document.querySelectorAll('[data-box]').forEach(box => {
    const b = box.getBoundingClientRect();
    box.querySelectorAll('h1, p').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.top < b.top - 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1 || r.right > b.right + 1 ||
          e.scrollWidth > e.clientWidth + 1) ok = false;
    });
  });
  if (!ok) {
    const m = document.createElement('div');
    m.style.cssText = 'position:fixed;left:0;top:0;width:12px;height:12px;z-index:2147483647;background:rgb(254,1,253)';
    document.body.appendChild(m);
  }
});
</script>"""


def style_of(spec, base):
    s = dict(spec.get("style") or {})
    s.setdefault("background", "#F6F4EF")
    s.setdefault("text", "#16181D")
    s.setdefault("accent", "#3B5BDB")
    s["logo"] = rel(base, s.get("logo"))
    return s


def shots_of(spec, base):
    path = rel(base, spec.get("captures"))
    if not path or not os.path.exists(path):
        return {}, None
    manifest = load(path)
    folder = os.path.dirname(path)
    return {s["id"]: dict(s, path=rel(folder, s["file"])) for s in manifest.get("shots") or []}, manifest


def uri(path):
    return "file://" + os.path.abspath(path)


def page(w, h, s, body, transparent=False):
    bg = "transparent" if transparent else s["background"]
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: {bg}; color: {s['text']};
  font-family: -apple-system, "Inter", "Helvetica Neue", Arial, sans-serif; }}
.shot {{ border-radius: 18px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.18); background: #fff; }}
.shot img {{ width: 100%; height: 100%; object-fit: cover; object-position: top left; display: block; }}
.shot img.whole {{ object-fit: contain; object-position: center; }}
h1 {{ font-weight: 800; letter-spacing: -0.02em; line-height: 1.08; }}
p {{ line-height: 1.3; opacity: .78; }}
.accent {{ color: {s['accent']}; }}
.logo {{ height: 44px; }}
</style></head><body>{body}{FIT_JS}</body></html>"""


def logo_html(s, height=44):
    if s.get("logo") and os.path.exists(s["logo"]):
        return f'<img class="logo" style="height:{height}px" src="{uri(s["logo"])}">'
    return f'<div style="font-weight:800;font-size:{int(height * 0.7)}px">{html.escape(s.get("name") or "")}</div>'


def gallery_slide(s, slide, shots):
    w, h = GALLERY
    head = html.escape(slide.get("headline") or "")
    sub = html.escape(slide.get("sub") or "")
    shot = shots.get(slide.get("capture") or "")
    if slide.get("role") == "offer" or not shot:
        body = (f'<div data-box style="position:absolute;inset:80px 110px;display:flex;flex-direction:column;'
                f'justify-content:center;align-items:flex-start;gap:28px">{logo_html(s, 56)}'
                f'<h1 style="font-size:64px">{head}</h1><p style="font-size:30px">{sub}</p></div>')
    else:
        body = (f'<div data-box style="position:absolute;left:64px;top:72px;width:380px;bottom:72px;display:flex;'
                f'flex-direction:column;justify-content:center;gap:22px"><h1 style="font-size:46px">{head}</h1>'
                f'<p style="font-size:24px">{sub}</p></div>'
                f'<div class="shot" style="position:absolute;left:480px;top:64px;right:-40px;bottom:-40px">'
                f'<img src="{uri(shot["path"])}"></div>')
    return page(w, h, s, body)


def thumbnail(s, spec, shots):
    w, h = THUMB
    t = spec.get("thumbnail") or {}
    shot = shots.get(t.get("capture") or "")
    if t.get("from") == "capture" and shot:
        body = f'<div style="position:absolute;inset:0"><img style="width:100%;height:100%;object-fit:cover" src="{uri(shot["path"])}"></div>'
    else:
        body = (f'<div style="position:absolute;inset:0;background:{s["accent"]};display:flex;align-items:center;'
                f'justify-content:center">{logo_html(dict(s, text="#fff"), 120)}</div>')
    return page(w, h, s, body)


def card(s, w, h, item, shots, n=None, total=None, transparent=False):
    head = html.escape(item.get("headline") or item.get("text") or "")
    sub = html.escape(item.get("sub") or "")
    shot = shots.get(item.get("capture") or "") if not transparent else None
    pad = int(w * 0.07)
    count = f'<div style="position:absolute;right:{pad}px;top:{pad}px;font-size:{int(w * 0.022)}px;opacity:.6">{n}/{total}</div>' if total and total > 1 else ""
    if transparent:  # a caption band over a clip
        return page(w, h, s, f'<div data-box style="position:absolute;left:{pad}px;right:{pad}px;top:{int(h * 0.08)}px;'
                             f'padding:28px 34px;border-radius:24px;background:rgba(255,255,255,.92)">'
                             f'<h1 style="font-size:{int(w * 0.062)}px">{head}</h1></div>', transparent=True)
    story = h > w * 1.5
    text_h = int(h * (0.30 if h > w else 0.34))
    body = (f'{count}<div data-box style="position:absolute;left:{pad}px;right:{pad}px;top:{pad}px;height:{text_h}px;'
            f'display:flex;flex-direction:column;justify-content:flex-end;gap:{int(w * 0.018)}px">'
            f'<h1 style="font-size:{int(w * (0.078 if story else 0.058))}px">{head}</h1>'
            + (f'<p style="font-size:{int(w * (0.036 if story else 0.028))}px">{sub}</p>' if sub else "") + "</div>")
    if shot:
        body += (f'<div class="shot" style="position:absolute;left:{pad}px;right:{pad}px;top:{pad + text_h + int(h * 0.04)}px;'
                 f'bottom:{pad}px">{framed(shot, item.get("focus"))}</div>')
    else:
        body += f'<div style="position:absolute;left:{pad}px;bottom:{pad}px">{logo_html(s, int(w * 0.05))}</div>'
    return page(w, h, s, body)


def framed(shot, focus):
    """The capture in a card's box: the `focus` part of it ([x, y, w, h] as fractions) filling the box, or, without
    one, the whole capture fitted, so a wide screen in a tall box is never cut to its left side."""
    if valid_focus(focus):
        x, y, fw, fh = (float(v) for v in focus)
        box = f"inset({y * 100:.2f}% {(1 - x - fw) * 100:.2f}% {(1 - y - fh) * 100:.2f}% {x * 100:.2f}%)"
        return f'<img style="object-view-box:{box};object-position:center" src="{uri(shot["path"])}">'
    return f'<img class="whole" src="{uri(shot["path"])}">'


def valid_focus(focus):
    if not (isinstance(focus, list) and len(focus) == 4
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in focus)):
        return False
    x, y, fw, fh = focus
    return 0 <= x < 1 and 0 <= y < 1 and 0 < fw <= 1 and 0 < fh <= 1 and x + fw <= 1.0001 and y + fh <= 1.0001


def marked(png):
    r = subprocess.run([ffmpeg(), "-v", "error", "-i", png, "-vf", "crop=4:4:4:4,scale=1:1:flags=area,format=rgb24",
                        "-f", "rawvideo", "-"], capture_output=True, timeout=60)
    return len(r.stdout) == 3 and all(abs(a - b) <= 6 for a, b in zip(r.stdout, MARK))


def shoot(doc, w, h, out, transparent=False):
    """The PNG, in one Chromium run. Returns False (and removes it) when text runs out of its box."""
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "card.html")
        with open(src, "w", encoding="utf-8") as f:
            f.write(doc)
        args = [f"--window-size={w},{h}", f"--screenshot={os.path.abspath(out)}", "--virtual-time-budget=2000"]
        if transparent:
            args.append("--default-background-color=00000000")
        run = run_chrome(args + [uri(src)])
    if not os.path.exists(out):
        fail(f"Chromium wrote no image for {out}{said(run.stderr)}")
    if marked(out):
        os.remove(out)
        return False
    return True


def cmd_render(spec_path, outdir):
    spec = load(spec_path)
    base = os.path.dirname(os.path.abspath(spec_path))
    s = style_of(spec, base)
    shots, _ = shots_of(spec, base)
    os.makedirs(outdir, exist_ok=True)
    fn = spec.get("function")
    jobs = []
    if fn == "ph-gallery":
        jobs.append(("thumbnail.png", thumbnail(s, spec, shots), THUMB))
        for sl in spec.get("slides") or []:
            jobs.append((f"slide-{int(sl['n']):02d}.png", gallery_slide(s, sl, shots), GALLERY))
    elif fn == "social-visual":
        w, h = SOCIAL.get(spec.get("platform"), (1080, 1350))
        cards = spec.get("cards") or []
        for c in cards:
            jobs.append((f"card-{int(c['n']):02d}.png", card(s, w, h, c, shots, c["n"], len(cards)), (w, h)))
    else:
        fail(f"render makes ph-gallery and social-visual images, not {fn!r}")
    bad = []
    for name, doc, (w, h) in jobs:
        if not shoot(doc, w, h, os.path.join(outdir, name)):
            bad.append(name)
    if bad:
        fail("text does not fit on: " + ", ".join(bad) + ". Shorten the words and render again.", 2)
    print(f"{len(jobs)} images in {outdir}")


# --------------------------------------------------------------------------------------------- video

def cmd_assemble(spec_path, out):
    spec = load(spec_path)
    base = os.path.dirname(os.path.abspath(spec_path))
    s = style_of(spec, base)
    shots, _ = shots_of(spec, base)
    w, h = STORY
    audio = rel(base, (spec.get("audio") or {}).get("file"))
    with tempfile.TemporaryDirectory() as td:
        parts = []
        for b in spec.get("beats") or []:
            sec = float(b.get("seconds") or 3)
            seg = os.path.join(td, f"beat-{int(b['n']):02d}.mp4")
            shot = shots.get(b.get("capture") or "")
            if b.get("kind") == "clip":
                if not shot or shot.get("kind") != "clip":
                    fail(f"beat {b['n']}: a clip beat needs a clip capture")
                band = os.path.join(td, f"band-{b['n']}.png")
                if not shoot(card(s, w, h, b, shots, transparent=True), w, h, band, transparent=True):
                    fail(f"beat {b['n']}: the words do not fit", 2)
                run_ffmpeg(["-i", shot["path"], "-loop", "1", "-i", band, "-t", f"{sec}", "-filter_complex",
                            f"[0:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},gblur=sigma=28[bg];"
                            f"[0:v]scale={w - 80}:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[v];[v][1:v]overlay=0:0,"
                            "fps=30,format=yuv420p[out]", "-map", "[out]", "-an", "-c:v", "libx264", "-preset", "veryfast",
                            "-crf", "23", seg])
            else:
                still = os.path.join(td, f"card-{b['n']}.png")
                if not shoot(card(s, w, h, b, shots), w, h, still):
                    fail(f"beat {b['n']}: the words do not fit", 2)
                frames = int(sec * 30)
                run_ffmpeg(["-loop", "1", "-i", still, "-t", f"{sec}", "-vf",
                            f"scale={w * 2}:{h * 2},zoompan=z='min(zoom+0.0007,1.06)':d={frames}:s={w}x{h}:fps=30,"
                            "format=yuv420p", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", seg])
            parts.append(seg)
        if not parts:
            fail("the spec has no beats")
        listing = os.path.join(td, "parts.txt")
        with open(listing, "w", encoding="utf-8") as f:
            f.writelines(f"file '{p}'\n" for p in parts)
        joined = os.path.join(td, "joined.mp4")
        run_ffmpeg(["-f", "concat", "-safe", "0", "-i", listing, "-c", "copy", joined])
        args = ["-i", joined]
        if audio:
            args += ["-i", audio, "-map", "0:v", "-map", "1:a", "-shortest", "-c:a", "aac", "-b:a", "128k"]
        else:
            args += ["-an"]
        run_ffmpeg(args + ["-c:v", "copy", "-movflags", "+faststart", out])
    if os.path.getsize(out) > SHORT_MAX_BYTES:  # re-encode at about 2.5 Mbit/s to fit a campaign preview
        tmp = out + ".big.mp4"
        os.replace(out, tmp)
        run_ffmpeg(["-i", tmp, "-c:v", "libx264", "-b:v", "2500k", "-maxrate", "2800k", "-bufsize", "5000k",
                    "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", out])
        os.remove(tmp)
    run_ffmpeg(["-i", out, "-frames:v", "1", "-q:v", "3", os.path.join(os.path.dirname(os.path.abspath(out)), "cover.jpg")])
    print(json.dumps(measure(out)))


def alike(one, other):
    """Two colours nobody could tell apart, whatever the compression did to them."""
    return max(abs(a - b) for a, b in zip(one, other)) <= 4


def share_of(colour, px):
    """How many of these pixels, 0 to 1, have that colour."""
    return sum(alike(p, colour) for p in px) / len(px)


def main_colour(px):
    """The colour most of these pixels have."""
    near = [tuple(v >> 3 for v in p) for p in px]
    most = Counter(near).most_common(1)[0][0]
    same = [p for p, q in zip(px, near) if q == most]
    return [sorted(plane)[len(same) // 2] for plane in zip(*same)]


def corner_colours(strips):
    """The colour one corner of the film shows, frame by frame, or None while it shows several. `strips`: the pixels along the film's
    side there. A colour counts from where three quarters of a strip have it, for as long as a third does."""
    colours, now = [], None
    for px in strips:
        if not (now and share_of(now, px) > 0.33):
            mid = [sorted(plane)[len(px) // 2] for plane in zip(*px)]
            now = mid if share_of(mid, px) > 0.75 else None
        colours.append(now)
    return colours


def lasting(colours):
    """Only what stays for a third of a second: a pattern, or a thing passing by, shows one colour for a few frames, then another."""
    kept = []
    for colour, run in groupby(colours):
        frames = len(list(run))
        kept += [colour if frames >= 10 else None] * frames
    return kept


def edge_grounds(film):
    """Two raw videos as wide as the vertical cut and 2 px high: the ground above the film and the ground below it, frame by frame.
    It is read at the film's corners, along its sides: a card that runs off the top covers most of that edge and leaves the sides
    alone, and a colour that only one corner shows is a thing standing there. When the sides differ (a column of colour beside the
    product) the ground has both colours, parted where the film parts them. When a picture or a pattern covers the corners, it is
    the last ground while one of them or the edge still shows that, else the main colour of what is there. Kept in the film's own
    YUV, so the bands meet the picture without a seam."""
    w, h = STORY[0], 608  # the film's size in the cut
    raw = memoryview(subprocess.run([
        ffmpeg(), "-nostdin", "-v", "error", "-i", film, "-filter_complex",
        f"[0:v]fps=30,scale={w}:{h}:flags=area,format=yuv444p,split=4[a][b][c][d];"
        f"[a]crop={w}:2:0:0[top];[b]crop={w}:2:0:{h - 2}[low];[c]crop=2:{h}:6:0,transpose=0,pad={w}:2[left];"
        f"[d]crop=2:{h}:{w - 8}:0,transpose=0,pad={w}:2[right];[top][low][left][right]vstack=4",
        "-f", "rawvideo", "-"], capture_output=True, timeout=600).stdout)
    plane, quarter = w * 8, h // 4
    frames = range(len(raw) // (plane * 3))

    def pixels(i, y, part=slice(None)):
        starts = [(i * 3 + k) * plane + y * w for k in range(3)]
        return list(zip(*(raw[start:start + w][part] for start in starts)))

    # top left, top right, bottom left, bottom right; what only one of them shows is not the ground
    corners = [corner_colours(pixels(i, side, slice(y, y + quarter, 4)) for i in frames) for y in (0, h - quarter) for side in (4, 6)]
    grounds = [lasting([colour if colour and sum(alike(colour, other) for other in shown if other) > 1 else None
                        for colour, shown in zip(corner, zip(*corners))]) for corner in corners]
    bands, held = ([], []), [None, None]
    for i in frames:
        pairs = [[corner[i] for corner in pair] for pair in (grounds[:2], grounds[2:])]
        edges = pixels(i, 0), pixels(i, 2)
        for n, edge in enumerate(edges):
            left, right = pairs[n]
            if not (left or right):
                alone = not any(pairs[1 - n])
                px = edges[0] + edges[1] if alone else edge
                seen = [corner[i] for corner in (corners if alone else corners[n * 2:n * 2 + 2]) if corner[i]]
                still = held[n] and (any(alike(held[n], colour) for colour in seen) or share_of(held[n], px) > 0.1)
                left = held[n] if still else main_colour(px)
            left, right, part = left or right, right or left, w
            if not alike(left, right):
                # the place that leaves the fewest pixels on the wrong side of it
                score = list(accumulate((1 if math.dist(p, left) <= math.dist(p, right) else -1 for p in edge), initial=0))
                part = score.index(max(score))
            held[n] = left if part * 2 > w else right
            bands[n].append(b"".join((bytes([a]) * part + bytes([b]) * (w - part)) * 2 for a, b in zip(left, right)))
    return [b"".join(band) for band in bands]


def cmd_vertical(film, out):
    """The film across the middle of a 9:16 frame, on its own ground, which goes on above and below it. A blurred copy of the film
    behind itself showed half words, and stretched edges made bars of whatever they cut."""
    w, h = STORY
    # the same colour tags on all three: without them ffmpeg converts one to match the other, and the ground shows a seam
    same = "format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709"
    with tempfile.TemporaryDirectory() as folder:
        flat = []
        for name, frames in zip(("top", "low"), edge_grounds(film)):
            path = os.path.join(folder, name)
            with open(path, "wb") as f:
                f.write(frames)
            flat += ["-f", "rawvideo", "-pix_fmt", "yuv444p", "-s", f"{w}x2", "-r", "30", "-i", path]
        run_ffmpeg(["-i", film, *flat, "-filter_complex",
                    f"[1:v]scale={w}:{h // 2}:flags=neighbor,{same}[top];[2:v]scale={w}:{h // 2}:flags=neighbor,{same}[low];"
                    f"[top][low]vstack[bg];[0:v]fps=30,scale={w}:-2:flags=lanczos,{same}[fg];"
                    f"[bg][fg]overlay=0:(H-h)/2:shortest=1,{same}[v]",
                    "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-color_primaries", "bt709",
                    "-color_trc", "bt709", "-colorspace", "bt709", "-c:a", "aac", "-movflags", "+faststart", out])
    print(json.dumps(measure(out)))


def cmd_cover(film, at, out):
    """The frame of the film at `at` seconds, at the size of its cover (a 9:16 film keeps its own shape)."""
    info = measure(film)
    if not 0 <= at < (info.get("seconds") or 0):
        fail(f"{film} is {info.get('seconds')} s long; --at {at:g} is outside it")
    w, h = COVER if info["width"] > info["height"] else STORY
    run_ffmpeg(["-ss", f"{at:.3f}", "-i", film, "-frames:v", "1", "-vf", f"scale={w}:{h}:flags=lanczos", "-q:v", "2", out])
    print(json.dumps(measure(out)))


# --------------------------------------------------------------------------------------------- gates

def screen_words(spec):
    """(where, words) for every text the asset shows."""
    out = []
    for key in ("slides", "cards", "beats"):
        for item in spec.get(key) or []:
            words = " ".join(str(item.get(k) or "") for k in ("headline", "sub", "text", "words")).strip()
            if words:
                out.append((f"{key[:-1]} {item.get('n')}", words))
    return out


class Gates:
    def __init__(self):
        self.fails, self.warns = [], []

    def F(self, gate, where, msg):
        self.fails.append(f"FAIL {gate:<7} {where}: {msg}")

    def W(self, gate, where, msg):
        self.warns.append(f"WARN {gate:<7} {where}: {msg}")


def check_size(g, where, info, want):
    if (info.get("width"), info.get("height")) != tuple(want):
        g.F("place", where, f"{info.get('width')}x{info.get('height')}; it must be {want[0]}x{want[1]}")


def check_new(g, files, seen, in_set=True):
    prints = {}
    for f in files:
        fp = fingerprint(f)
        if not fp:
            g.F("place", os.path.basename(f), "could not be read")
            continue
        for other, ofp in prints.items() if in_set else ():
            if distance(fp, ofp) <= SAME_IMAGE_BITS:
                g.F("new", os.path.basename(f), f"looks the same as {os.path.basename(other)} in this set")
        for old in seen:
            if old.get("fingerprint") and distance(fp, old["fingerprint"]) <= SAME_IMAGE_BITS:
                g.F("new", os.path.basename(f), f"looks the same as {old.get('file')} already used in {old.get('used_in')}")
        prints[f] = fp


def check_captures_used(g, spec, shots, need_capture_roles=()):
    for key in ("slides", "cards", "beats"):
        for item in spec.get(key) or []:
            ids = list(item.get("captures") or []) + ([item["capture"]] if item.get("capture") else [])
            where = f"{key[:-1]} {item.get('n')}"
            for cid in ids:
                if cid not in shots:
                    g.F("real", where, f"capture {cid!r} is not in the captures manifest")
                elif not shots[cid].get("pii_checked"):
                    g.F("real", where, f"capture {cid} was not checked for personal data (pii_checked)")
            if item.get("role") in need_capture_roles and not ids:
                g.F("real", where, f"a {item.get('role')} slide shows a real capture")


def check_words(g, spec, launch):
    for where, words in screen_words(spec):
        if m := VOTE_RE.search(words):
            g.F("honest", where, f"a vote ask or a rank on screen: {m.group(0)!r}")
        if not (launch or {}).get("live") and spec.get("moment") in ("build-up", "countdown") and (m := LIVE_RE.search(words)):
            g.F("honest", where, f"says it is live before launch: {m.group(0)!r}")
    if screen_words(spec) and not spec.get("claims"):
        g.F("true", "spec", "words on screen need a 'claims' list")
    for c in spec.get("claims") or []:
        if not c.get("text") or not c.get("ids"):
            g.F("true", f"claim {c.get('n')}", "a claim needs 'text' and 'ids'")


def check_verdict(g, verdict):
    for d in verdict.get("drafts") or []:
        for c in d.get("claims") or []:
            if c.get("verdict") != "supported":
                g.F("true", f"claim {c.get('n')}", f"claim check: {c.get('verdict')}: {c.get('why') or ''}".strip())
        for u in d.get("unlisted") or []:
            if u.get("held") is not True:
                g.F("true", "words", f"claim check: a fact that no item holds: {u.get('text')!r}")


def gate_capture(g, spec, outdir, shots, manifest):
    site = urlparse((manifest or {}).get("site") or spec.get("site") or "").hostname or ""
    if not shots:
        g.F("real", "manifest", "no captures manifest, or it has no shots")
    for cid, s in shots.items():
        host = urlparse(s.get("url") or "").hostname or ""
        if not (host == site or host.endswith("." + site)):
            g.F("real", cid, f"{s.get('url')} is not on the brand's site {site}")
        if not os.path.exists(s["path"]):
            g.F("real", cid, f"file {s.get('file')} is missing")
            continue
        info = measure(s["path"])
        if s.get("kind") == "clip":
            if info.get("codec") != "h264" or (info.get("seconds") or 0) < 2:
                g.F("place", cid, f"a clip must be H.264 and 2 seconds or longer: {info.get('codec')}, {info.get('seconds')} s")
        elif s.get("kind") == "part":
            # black letters on a clear ground show on white, white ones on black
            if not s.get("blank") and max(spread(s["path"], on) or 0 for on in ("black", "white")) < 1:
                g.F("real", cid, "blank: this part did not draw (wait longer, or name the thing round it)")
        else:
            if (info.get("width") or 0) < 2000:
                g.F("place", cid, f"{info.get('width')} px wide; capture at twice the scale (2,000 px or more)")
            if (spread(s["path"]) or 0) < 5:  # a sparse page that did draw has 6 or more
                g.F("real", cid, "blank or nearly one colour: the page did not draw (wait longer, or sign in)")
        if not s.get("pii_checked"):
            g.F("real", cid, "not checked for personal data: look at it, then set pii_checked")


def gate_gallery(g, spec, outdir, shots):
    slides = spec.get("slides") or []
    if not 2 <= len(slides) <= 8:
        g.F("place", "slides", f"{len(slides)} slides; Product Hunt takes up to 8, and a launch shows 4 or more")
    elif len(slides) < 4:
        g.W("place", "slides", f"{len(slides)} slides; featured launches show 4 or more")
    if slides and (slides[0].get("role") != "product-working" or not slides[0].get("capture")):
        g.F("real", "slide 1", "slide 1 shows the product working, from a real capture")
    for sl in slides:
        if sl.get("role") not in GALLERY_ROLES:
            g.F("place", f"slide {sl.get('n')}", f"role {sl.get('role')!r} is not one of {GALLERY_ROLES}")
        if len((sl.get("headline") or "").split()) > 9:
            g.F("place", f"slide {sl.get('n')}", "headline over 9 words: nobody reads it at gallery size")
        if len(sl.get("sub") or "") > 110:
            g.F("place", f"slide {sl.get('n')}", "sub line over 110 characters")
    check_captures_used(g, spec, shots, ("product-working", "feature", "how-it-works"))
    thumb = os.path.join(outdir, "thumbnail.png")
    gif = os.path.join(outdir, "thumbnail.gif")
    thumb = gif if os.path.exists(gif) else thumb
    if not os.path.exists(thumb):
        g.F("place", "thumbnail", "thumbnail.png (or .gif) is missing")
    else:
        check_size(g, "thumbnail", measure(thumb), THUMB)
        if os.path.getsize(thumb) > 3 * 1024 * 1024:
            g.F("place", "thumbnail", "over 3 MB")
    for sl in slides:
        f = os.path.join(outdir, f"slide-{int(sl['n']):02d}.png")
        if not os.path.exists(f):
            g.F("place", f"slide {sl['n']}", f"{os.path.basename(f)} is missing: render first")
            continue
        check_size(g, f"slide {sl['n']}", measure(f), GALLERY)


def gate_social(g, spec, outdir, shots, seen):
    plat = spec.get("platform")
    if plat not in SOCIAL:
        g.F("place", "spec", f"platform {plat!r} is not one of {sorted(SOCIAL)}")
        return
    cards = spec.get("cards") or []
    if not 1 <= len(cards) <= CAROUSEL_MAX[plat]:
        g.F("place", "cards", f"{len(cards)} cards; {plat} takes 1 to {CAROUSEL_MAX[plat]} (LinkedIn documents use linkedin-carousel)")
    check_captures_used(g, spec, shots)
    files = []
    for c in cards:
        if len((c.get("headline") or "").split()) > 12:
            g.F("place", f"card {c.get('n')}", "headline over 12 words")
        f = os.path.join(outdir, f"card-{int(c['n']):02d}.png")
        if not os.path.exists(f):
            g.F("place", f"card {c['n']}", f"{os.path.basename(f)} is missing: render first")
            continue
        check_size(g, f"card {c['n']}", measure(f), SOCIAL[plat])
        files.append(f)
    check_new(g, files, seen, in_set=False)  # a carousel's cards share a layout; each must be new to the campaign


def gate_short(g, spec, outdir, shots, seen, base):
    if spec.get("platform") not in SHORT_PLATFORMS:
        g.F("place", "spec", f"platform {spec.get('platform')!r} is not one of {SHORT_PLATFORMS}")
    beats = spec.get("beats") or []
    if not beats:
        g.F("complete", "spec", "no beats")
    elif float(beats[0].get("seconds") or 0) > 3 or not (beats[0].get("text") or "").strip():
        g.F("place", "beat 1", "the hook: beat 1 has words on screen and lasts 3 seconds or less")
    for i, b in enumerate(beats, 1):
        if "focus" in b and not valid_focus(b["focus"]):
            g.F("place", f"beat {i}", "focus is [x, y, w, h]: fractions of the capture, inside it")
    check_captures_used(g, spec, shots)
    audio = spec.get("audio") or {}
    if audio.get("file") and not (audio.get("license") or "").strip():
        g.F("honest", "audio", "music or sound without its licence (the brand owns it, or a licence that allows this use)")
    f = os.path.join(outdir, "short.mp4")
    if not os.path.exists(f):
        g.F("place", "short.mp4", "missing: assemble first")
        return
    info = measure(f)
    check_size(g, "short.mp4", info, STORY)
    if info.get("codec") != "h264" or info.get("pix_fmt") != "yuv420p":
        g.F("place", "short.mp4", f"must be H.264 yuv420p, not {info.get('codec')} {info.get('pix_fmt')}")
    sec = info.get("seconds") or 0
    if not 10 <= sec <= 60:
        g.F("place", "short.mp4", f"{sec} s; a short is 10 to 60 seconds")
    elif not SHORT_SECONDS[0] <= sec <= SHORT_SECONDS[1]:
        g.W("place", "short.mp4", f"{sec} s; launch shorts do best at 15 to 30 seconds")
    if not 24 <= (info.get("fps") or 0) <= 60:
        g.F("place", "short.mp4", f"{info.get('fps')} fps; 24 to 60")
    if info["bytes"] > SHORT_MAX_BYTES:
        g.F("place", "short.mp4", f"{info['bytes']} bytes; a campaign preview takes 10 MB")
    if info.get("audio") and not audio.get("file"):
        g.F("honest", "short.mp4", "has a sound track the spec does not name with its licence")
    if not os.path.exists(os.path.join(outdir, "cover.jpg")):
        g.F("place", "cover.jpg", "missing")
    check_new(g, [f], seen)


def rgb(value):
    m = re.fullmatch(r"#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?", str(value or "").strip(), re.I)
    if not m:
        return None
    h = m.group(1) if len(m.group(1)) == 6 else "".join(c * 2 for c in m.group(1))
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def check_direction(g, spec, brand):
    """A film is directed for its product: a chosen form, one idea carried through it, and the brand's own look."""
    d = spec.get("direction") or {}
    if not d:
        g.F("own", "direction", "missing: choose the film's form, idea and look for this product first (references/forms.md)")
        return
    if d.get("form") not in FILM_FORMS:
        g.F("own", "direction", f"form {d.get('form')!r} is not one of {FILM_FORMS}")
    for key, least, what in (("why", 6, "why this product asks for the form, and the form passed over"),
                             ("idea", 6, "the film's idea in one sentence: the object that opens it, changes and closes it"),
                             ("carried_by", 1, "that object, in a word or two")):
        if len(str(d.get(key) or "").split()) < least:
            g.F("own", "direction", f"'{key}' says {what}")
    look = d.get("look") or {}
    grounds = {rgb(c) for c in look.get("grounds") or []} - {None}
    if len(grounds) < 2:
        g.F("own", "direction", "look.grounds names the colours the film moves through, two or more, from the brand's palette")
    if not look.get("from"):
        g.F("own", "direction", "look.from names the brand's pages the look was read from")
    accent = rgb(((brand or {}).get("style") or {}).get("accent"))
    colours = grounds | ({rgb(look.get("accent"))} - {None})
    if accent and colours and all(math.dist(accent, c) > SAME_COLOUR for c in colours):
        g.F("own", "direction", f"the film's colours are not the brand's: its accent {brand['style']['accent']} is not in the look")
    beats = spec.get("beats") or []
    on = [bool(b.get("carries")) for b in beats]
    if len(beats) >= 4 and not (on[0] and any(on[-2:]) and sum(on[1:-1]) >= 2):
        g.F("own", "beats", f"{d.get('carried_by') or 'the object of the idea'} opens the film, comes back twice and closes it: "
                            "mark `carries` on the beats that show it (the first, two between, one of the last two)")
    return check_story(g, d, (brand or {}).get("name"))


def check_story(g, direction, name):
    """The words come before the pictures: the viewer's own moment, what the film follows, that moment again. How it is told stays
    the maker's; a film with none of the three was a list of what the product has, and a stranger forgets a list."""
    story = direction.get("story") if isinstance(direction.get("story"), dict) else {}
    for key, least, what in (("before", 4, "the moment the film opens on, before the product: one the viewer knows"),
                             ("case", 2, "the one real thing the film follows from there to the end (an error, an order, a brief, a drawn petal)"),
                             ("after", 4, "that first moment again, changed")):
        if len(str(story.get(key) or "").split()) < least:
            g.F("own", "direction", f"story.{key} says {what} (references/forms.md § Write the lines first)")
    lines = [line for line in (" ".join(str(x).split()) for x in story.get("lines") or []) if line] if isinstance(story.get("lines"), list) else []
    if len(lines) < 6:
        g.F("own", "direction", "story.lines is the list of the film's own lines, in order, from its first moment to the offer: write them before any picture")
    # written as the brand writes it: a plain word it took for its name ("who keeps tally?") may open the film
    elif name and re.search(rf"(?<!\w){re.escape(str(name))}(?!\w)", lines[0]):
        g.F("own", "direction", f"the first line, {lines[0]!r}, names {name}, and a stranger doesn't care yet who that is: open on their own "
                                f"moment (story.before), and name {name} between 2 and 8 seconds in")
    return lines


def cmd_begin(spec_path, folder, input_path=None):
    """The start of a film: its lines read back as a stranger hears them, what its story lacks and, once it stands, the stage to
    build it on. An agent told only in prose to plan first builds the film and writes a plan that describes it."""
    templates = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "templates")
    if not os.path.exists(os.path.join(templates, "stage.tsx")):
        fail("`begin` starts a launch film: run launch-film's own copy of this program.")
    spec, g = load(spec_path), Gates()
    lines = check_direction(g, spec, load(input_path).get("brand") if input_path else None)
    if lines:
        print("\n".join(["What a stranger hears, in order:\n", *(f"  {line}" for line in lines),
                         "\nRead it aloud. Is it one story about one case, or a list of what the product has?"]))
    if g.fails:
        print("\n".join([*g.fails, f"FAIL ({len(g.fails)}): the stage comes once the story stands"]))
        return 1
    os.makedirs(folder, exist_ok=True)
    for name in ("stage.tsx", "forms.tsx"):
        shutil.copy(os.path.join(templates, name), os.path.join(folder, name))
    print(f"PASS: stage.tsx and forms.tsx are in {os.path.abspath(folder)}. The worked film of your form: "
          f"{os.path.join(templates, 'films', spec['direction']['form'] + '.tsx')}")
    return 0


def tallest(mask, w, h):
    """The height in rows of the tallest connected shape in a mask of w x h booleans."""
    left, best = bytearray(mask), 0
    for start in range(w * h):
        if not left[start]:
            continue
        left[start], stack, top, low = 0, [start], h, 0
        while stack:
            p = stack.pop()
            y, x = divmod(p, w)
            top, low = min(top, y), max(low, y)
            for ny in range(max(0, y - 1), min(h, y + 2)):
                for nx in range(max(0, x - 1), min(w, x + 2)):
                    if left[ny * w + nx]:
                        left[ny * w + nx] = 0
                        stack.append(ny * w + nx)
        best = max(best, low - top + 1)
    return best


def on_ground(raw, w, h):
    """A small RGB picture's ground, its most common colour, and the height in rows of the tallest shape on it."""
    px = list(zip(raw[0::3], raw[1::3], raw[2::3]))
    bins = [(a >> 4, b >> 4, c >> 4) for a, b, c in px]
    most = max(set(bins), key=bins.count)
    same = [p for p, b in zip(px, bins) if b == most]
    ground = tuple(sorted(p[k] for p in same)[len(same) // 2] for k in range(3))
    return ground, tallest([max(abs(p[k] - ground[k]) for k in range(3)) > 28 for p in px], w, h)


def small(path, w, h, at=0.0):
    """One picture of a film, or an image, as w x h RGB bytes."""
    seek = ["-ss", f"{at:.3f}"] if at else []  # ffmpeg gives nothing when it seeks in a still image, even to 0
    r = subprocess.run([ffmpeg(), "-nostdin", "-v", "error", *seek, "-i", path, "-frames:v", "1", "-vf",
                        f"scale={w}:{h}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60)
    return r.stdout if len(r.stdout) == w * h * 3 else None


def check_cover(g, spec, outdir, film):
    """The cover is what a visitor sees in Product Hunt's gallery until they play the film. Left to YouTube it is any frame,
    often one between two shots; left to habit it is the logo, which says nothing about the product."""
    at, cover, start, beat = (spec.get("cover") or {}).get("at"), os.path.join(outdir, "cover.jpg"), 0.0, None
    if not isinstance(at, (int, float)) or isinstance(at, bool):
        g.F("seen", "cover", "`cover.at` is the second of the film its cover is taken from")
        return
    for b in spec.get("beats") or []:
        if start <= at < start + float(b.get("seconds") or 0):
            beat = b
        start += float(b.get("seconds") or 0)
    if beat is None or beat.get("job") not in ("product", "feature", "proof") or not str(beat.get("words") or "").strip():
        g.F("seen", "cover", f"{at:g} s is {'outside the film' if beat is None else 'in a `%s` beat' % beat.get('job')}: take it from a "
                             "`product`, `feature` or `proof` beat with words, where the product does what the line says")
    if not os.path.exists(cover):
        g.F("place", "cover.jpg", f"missing: run `cover film.mp4 cover.jpg --at {at:g}`")
        return
    check_size(g, "cover.jpg", measure(cover), COVER)
    if os.path.getsize(cover) > COVER_MAX_BYTES:
        g.F("place", "cover.jpg", "over 2 MB, which YouTube refuses")
    w, h = 96, 54
    shown, frame = small(cover, w, h), small(film, w, h, at)
    if shown is None or frame is None or sum(abs(a - b) for a, b in zip(shown, frame)) / len(shown) > 8:
        g.F("real", "cover.jpg", f"not the film's frame at {at:g} s: run `cover film.mp4 cover.jpg --at {at:g}` again")
    elif on_ground(shown, w, h)[1] < h / 3:
        g.F("seen", "cover.jpg", "nothing in it is a third of its height or more, and it is shown small: take a moment with one large thing")


def gate_film(g, spec, outdir, shots, seen, brand=None):
    beats = spec.get("beats") or []
    if not beats:
        g.F("complete", "spec", "no beats")
    check_direction(g, spec, brand)
    for b in beats:
        if b.get("job") not in FILM_JOBS:
            g.F("place", f"beat {b.get('n')}", f"job {b.get('job')!r} is not one of {FILM_JOBS}")
        if b.get("job") in ("product", "feature") and not b.get("captures"):
            g.F("real", f"beat {b.get('n')}", "a product beat shows real captures")
    if not any(b.get("job") in ("product", "feature") for b in beats):
        g.F("real", "spec", "the film never shows the product working")
    start = 0.0
    for b in beats:  # Top launches show the product within a few seconds; a slow open loses the gallery viewer.
        if b.get("job") in ("product", "feature"):
            if start > FILM_PRODUCT_BY:
                g.F("place", f"beat {b.get('n')}", f"the product first shows at {start:g} s; show it by {FILM_PRODUCT_BY:g} s")
            break
        start += float(b.get("seconds") or 0)
    last = beats[-1] if beats else {}
    if beats and (last.get("job") != "cta" or float(last.get("seconds") or 0) < FILM_END_HOLD):
        g.F("place", f"beat {last.get('n')}", f"end on a `cta` beat (the address and offer) held {FILM_END_HOLD:g} s or more")
    check_captures_used(g, spec, shots)
    film = os.path.join(outdir, "film.mp4")
    vertical = os.path.join(outdir, "film-9x16.mp4")
    if not os.path.exists(film):
        g.F("place", "film.mp4", "missing: render it with cinetic and copy the final here")
        return
    info = measure(film)
    check_size(g, "film.mp4", info, (1920, 1080))
    if info.get("codec") != "h264":
        g.F("place", "film.mp4", f"must be H.264, not {info.get('codec')}")
    sec = info.get("seconds") or 0
    if not FILM_SECONDS[0] <= sec <= FILM_SECONDS[1]:
        g.F("place", "film.mp4", f"{sec} s; a launch film is {FILM_SECONDS[0]} to {FILM_SECONDS[1]} seconds")
    credits = os.path.join(outdir, "CREDITS.md")
    if not os.path.exists(credits):
        g.F("honest", "CREDITS.md", "missing: list the sound, music, logos and pictures with their licences")
    elif info.get("audio"):
        with open(credits, encoding="utf-8") as f:
            text = f.read().lower()
        if not any(w in text for w in ("music", "sound", "sfx", "audio")):
            g.F("honest", "CREDITS.md", "the film has sound, and the credits name none")
    check_cover(g, spec, outdir, film)
    if not os.path.exists(vertical):
        g.F("place", "film-9x16.mp4", "missing: run `vertical film.mp4 film-9x16.mp4`")
    else:
        v = measure(vertical)
        check_size(g, "film-9x16.mp4", v, STORY)
        if (v.get("seconds") or 0) > FILM_SECONDS[1]:
            g.F("place", "film-9x16.mp4", f"over {FILM_SECONDS[1]} seconds")
    check_new(g, [film], seen)


def cmd_check(spec_path, outdir, input_path=None, seen_path=None, claims_path=None, as_json=False):
    spec = load(spec_path)
    base = os.path.dirname(os.path.abspath(spec_path))
    inp = load(input_path) if input_path else {}
    seen = (load(seen_path).get("assets") or []) if seen_path and os.path.exists(seen_path) else []
    shots, manifest = shots_of(spec, base)
    g = Gates()
    if seen_path and not os.path.exists(seen_path):
        g.W("place", "--seen", f"no record of earlier assets at {os.path.abspath(seen_path)}, so nothing was compared. Right for the brand's "
                               "first asset; otherwise correct the path")
    fn = spec.get("function")
    if spec.get("contract") != 7:
        g.F("complete", "spec", "contract must be 7")
    if spec.get("status") == "needs_input":
        if not spec.get("needs"):
            g.F("complete", "spec", "needs_input with an empty 'needs' list")
    elif fn == "product-capture":
        gate_capture(g, spec, outdir, shots, manifest)
    else:
        if not shots:
            looked = rel(base, spec.get("captures"))
            g.F("real", "captures", f"no captures manifest at {looked or '(the spec names none)'}: the path in `captures` is read from the "
                                    "spec's own folder. Correct it, or run product-capture first")
        {"ph-gallery": lambda: gate_gallery(g, spec, outdir, shots),
         "social-visual": lambda: gate_social(g, spec, outdir, shots, seen),
         "short-video": lambda: gate_short(g, spec, outdir, shots, seen, base),
         "launch-film": lambda: gate_film(g, spec, outdir, shots, seen, inp.get("brand"))}.get(
            fn, lambda: g.F("complete", "spec", f"unknown function {fn!r}"))()
        check_words(g, spec, inp.get("launch"))
    if claims_path:
        check_verdict(g, load(claims_path))
    if as_json:
        print(json.dumps({"pass": not g.fails, "fails": g.fails, "warns": g.warns}))
    else:
        for line in g.fails + g.warns:
            print(line)
        print("PASS" if not g.fails else f"FAIL ({len(g.fails)})")
    return 0 if not g.fails else 1


def cmd_pack(spec_path, input_path):
    spec, inp = load(spec_path), load(input_path)
    inp = inp.get("input", inp)
    named = set((inp.get("brief") or {}).get("material_ids") or [])
    items = [{k: m.get(k) for k in ("id", "kind", "text", "source", "permission")}
             for m in inp.get("material") or [] if not named or m.get("id") in named]
    text = "\n\n".join(f"[{where}]\n{words}" for where, words in screen_words(spec))
    print(json.dumps({"id": spec.get("function"), "brand": inp.get("brand"), "launch": inp.get("launch"), "items": items,
                      "drafts": [{"label": "A", "text": text, "claims": spec.get("claims") or [], "derived": []}]},
                     indent=1, ensure_ascii=False))


def cmd_seen(seen_path, files, used_in):
    data = load(seen_path) if os.path.exists(seen_path) else {"assets": []}
    for f in files:
        data["assets"].append({"file": os.path.basename(f), "fingerprint": fingerprint(f), "used_in": used_in,
                               "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})
    dump(data, seen_path)
    print(f"{len(files)} recorded in {seen_path} ({len(data['assets'])} in all)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, args in (("capture", ("spec", "outdir")), ("render", ("spec", "outdir")), ("assemble", ("spec", "out")),
                       ("vertical", ("film", "out")), ("pack", ("spec", "input"))):
        p = sub.add_parser(name)
        for a in args:
            p.add_argument(a)
    p = sub.add_parser("parts")
    p.add_argument("spec")
    p.add_argument("shot")
    p = sub.add_parser("measure")
    p.add_argument("files", nargs="+")
    p = sub.add_parser("check")
    p.add_argument("spec")
    p.add_argument("outdir")
    p.add_argument("--input")
    p.add_argument("--seen")
    p.add_argument("--claims")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("seen")
    p.add_argument("seen")
    p.add_argument("files", nargs="+")
    p.add_argument("--used-in", required=True)
    p = sub.add_parser("cover")
    p.add_argument("film")
    p.add_argument("out")
    p.add_argument("--at", type=float, required=True)
    p = sub.add_parser("begin")
    p.add_argument("spec")
    p.add_argument("folder")
    p.add_argument("--input")
    a = ap.parse_args()
    if a.cmd == "begin":
        return cmd_begin(a.spec, a.folder, a.input)
    if a.cmd == "capture":
        cmd_capture(a.spec, a.outdir)
    elif a.cmd == "parts":
        cmd_parts(a.spec, a.shot)
    elif a.cmd == "render":
        cmd_render(a.spec, a.outdir)
    elif a.cmd == "assemble":
        cmd_assemble(a.spec, a.out)
    elif a.cmd == "vertical":
        cmd_vertical(a.film, a.out)
    elif a.cmd == "cover":
        cmd_cover(a.film, a.at, a.out)
    elif a.cmd == "measure":
        print(json.dumps([measure(f) for f in a.files], indent=1))
    elif a.cmd == "check":
        return cmd_check(a.spec, a.outdir, a.input, a.seen, a.claims, a.json)
    elif a.cmd == "pack":
        cmd_pack(a.spec, a.input)
    elif a.cmd == "seen":
        cmd_seen(a.seen, a.files, a.used_in)
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Listing kit (contract 8): render, measure and gate the images a product's directory listings upload.

Usage:
  python3 -I listing_kit.py render SPEC.json OUTDIR     logos, icon, cover and screenshots as PNG (+ JPEG copies) and kit.json
  python3 -I listing_kit.py check SPEC.json OUTDIR [--input INPUT.json] [--json]
  python3 -I listing_kit.py measure FILE...             kind, size and bytes (JSON)

Browsers: OMA's own Chromium only, from CHROME_PATH (OMA sets it for every agent command). An installed browser is
never started. JPEG copies and the blank-image check use ffmpeg from FFMPEG or the PATH. Standard library only.
"""
import argparse
import html
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from typing import NoReturn
from urllib.parse import urlparse

LOGOS = (1024, 512, 256)
ICON = 64
COVER = (1200, 630)
SCREENS = {"1920x1080": (1920, 1080), "1280x800": (1280, 800), "1270x760": (1270, 760)}
SCREEN_COUNT = (2, 6)
PNG_MAX = 5 * 1024 * 1024  # the usual upload cap on directory forms
PNG_WARN = 2 * 1024 * 1024
JPEG_MAX = 1024 * 1024  # forms that cap uploads at 1 MB take the JPEG copy
BLANK_SPREAD = 6.0
HEADLINE_MAX = 70
NO_BROWSER = ("CHROME_PATH is not set: run this from an OMA agent's terminal, which points it at OMA's own Chromium. "
              "The installed browsers are never used.")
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


def fail(msg, code=1) -> NoReturn:
    print(msg, file=sys.stderr)
    sys.exit(code)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def rel(base, path):
    """A path in a spec is relative to the spec's own folder."""
    if not path:
        return path
    return path if os.path.isabs(path) else os.path.normpath(os.path.join(base, path))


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


def image_size(path):
    with open(path, "rb") as f:
        head = f.read(32)
        if head[:8] == b"\x89PNG\r\n\x1a\n":
            return "png", struct.unpack(">II", head[16:24])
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


def spread(path):
    """Standard deviation of a 32 x 32 grey copy: near 0 is a blank or one-colour image."""
    r = subprocess.run([ffmpeg(), "-v", "error", "-i", path, "-frames:v", "1", "-vf",
                        "scale=32:32:flags=area,format=gray", "-f", "rawvideo", "-"], capture_output=True, timeout=60)
    px = r.stdout
    if len(px) != 32 * 32:
        return None
    mean = sum(px) / len(px)
    return (sum((p - mean) ** 2 for p in px) / len(px)) ** 0.5


def measure(path):
    kind, size = image_size(path)
    info = {"file": path, "bytes": os.path.getsize(path), "kind": kind}
    if size:
        info["width"], info["height"] = size
    return info


# --------------------------------------------------------------------------------------------- render

def uri(path):
    return "file://" + os.path.abspath(path)


def style_of(spec, base):
    s = dict(spec.get("style") or {})
    s.setdefault("background", "#F6F4EF")
    s.setdefault("text", "#16181D")
    s.setdefault("accent", "#3B5BDB")
    s["logo"] = rel(base, s.get("logo"))
    s["mark"] = rel(base, s.get("mark")) or s["logo"]
    return s


def shots_of(spec, base):
    path = rel(base, spec.get("captures"))
    if not path or not os.path.exists(path):
        return {}, None
    manifest = load(path)
    folder = os.path.dirname(path)
    return {s["id"]: dict(s, path=rel(folder, s["file"])) for s in manifest.get("shots") or []}, manifest


def page(w, h, s, body, transparent=False):
    bg = "transparent" if transparent else s["background"]
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: {bg}; color: {s['text']};
  font-family: -apple-system, "Inter", "Helvetica Neue", Arial, sans-serif; }}
.shot {{ display: flex; align-items: center; justify-content: center; }}
.shot img {{ max-width: 100%; max-height: 100%; display: block; border-radius: 14px; background: #fff;
  box-shadow: 0 18px 48px rgba(0,0,0,.16); }}
.shot img.fill {{ width: 100%; height: 100%; object-fit: cover; }}
h1 {{ font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }}
p {{ line-height: 1.3; opacity: .78; }}
</style></head><body>{body}{FIT_JS}</body></html>"""


def logo_doc(s, size, transparent=True):
    pad = int(size * 0.1)
    body = (f'<div style="position:absolute;inset:{pad}px;display:flex;align-items:center;justify-content:center">'
            f'<img style="max-width:100%;max-height:100%;object-fit:contain" src="{uri(s["mark"])}"></div>')
    return page(size, size, s, body, transparent=transparent)


def framed(shot, focus):
    """The whole capture fitted in the box, or the `focus` part of it ([x, y, w, h] as fractions) filling it."""
    if isinstance(focus, list) and len(focus) == 4 and all(isinstance(v, (int, float)) for v in focus):
        x, y, fw, fh = (float(v) for v in focus)
        box = f"inset({y * 100:.2f}% {(1 - x - fw) * 100:.2f}% {(1 - y - fh) * 100:.2f}% {x * 100:.2f}%)"
        return f'<img class="fill" style="object-view-box:{box}" src="{uri(shot["path"])}">'
    return f'<img src="{uri(shot["path"])}">'


def screen_doc(s, w, h, shot, focus):
    pad = int(min(w, h) * 0.05)
    body = f'<div class="shot" style="position:absolute;inset:{pad}px">{framed(shot, focus)}</div>'
    return page(w, h, s, body)


def cover_doc(s, spec, shots):
    w, h = COVER
    cover = spec.get("cover") or {}
    head = html.escape(cover.get("headline") or "")
    name = html.escape(s.get("name") or "")
    shot = shots.get(cover.get("capture") or "")
    mark = (f'<img style="height:56px;width:auto;max-width:100%;object-fit:contain" src="{uri(s["logo"])}">'
            if s.get("logo") else f"<h1 style='font-size:44px'>{name}</h1>")
    body = (f'<div data-box style="position:absolute;left:64px;top:64px;width:470px;bottom:64px;display:flex;'
            f'flex-direction:column;justify-content:center;align-items:flex-start;gap:30px">{mark}'
            f'<h1 style="font-size:46px">{head}</h1></div>')
    if shot:
        body += (f'<div class="shot" style="position:absolute;left:580px;top:70px;right:56px;bottom:70px">'
                 f'{framed(shot, cover.get("focus"))}</div>')
    return page(w, h, s, body)


def marked(png):
    r = subprocess.run([ffmpeg(), "-v", "error", "-i", png, "-vf", "crop=4:4:4:4,scale=1:1:flags=area,format=rgb24",
                        "-f", "rawvideo", "-"], capture_output=True, timeout=60)
    return len(r.stdout) == 3 and all(abs(a - b) <= 6 for a, b in zip(r.stdout, MARK))


def shoot(doc, w, h, out, transparent=False):
    """The PNG, in one Chromium run. Returns False (and removes it) when text runs out of its box."""
    with tempfile.TemporaryDirectory() as td, tempfile.TemporaryDirectory() as profile:
        src = os.path.join(td, "card.html")
        with open(src, "w", encoding="utf-8") as f:
            f.write(doc)
        # a throwaway profile keeps no passwords: the mock keychain and basic store stop macOS asking for the login keychain
        args = [chrome(), "--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                "--use-mock-keychain", "--password-store=basic",
                "--allow-file-access-from-files", f"--user-data-dir={profile}", f"--window-size={w},{h}",
                f"--screenshot={os.path.abspath(out)}", "--virtual-time-budget=2000"]
        if transparent:
            args.append("--default-background-color=00000000")
        subprocess.run(args + [uri(src)], capture_output=True, text=True, timeout=120, env=chrome_env())
    if not os.path.exists(out):
        fail(f"Chromium wrote no image for {out}")
    if not transparent and marked(out):
        os.remove(out)
        return False
    return True


def jpeg_copy(png):
    out = png[:-4] + ".jpg"
    for q in (3, 5, 8, 12):
        subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-i", png, "-q:v", str(q), out],
                       capture_output=True, timeout=120)
        if os.path.exists(out) and os.path.getsize(out) <= JPEG_MAX:
            break
    return out


def planned(spec):
    """(file, use, (w, h), transparent) for every image the kit holds."""
    files = [(f"logo-{n}.png", f"square logo {n} x {n}, transparent", (n, n), True) for n in LOGOS]
    files.append(("logo-512-bg.png", "square logo 512 x 512 on the brand background", (512, 512), False))
    files.append((f"icon-{ICON}.png", f"small icon {ICON} x {ICON}", (ICON, ICON), True))
    files.append(("cover-1200x630.png", "cover or social image 1200 x 630", COVER, False))
    for sc in spec.get("screens") or []:
        for label, size in SCREENS.items():
            files.append((f"screen-{int(sc['n']):02d}-{label}.png", f"screenshot {sc['n']} at {label}", size, False))
    return files


def cmd_render(spec_path, outdir):
    spec = load(spec_path)
    base = os.path.dirname(os.path.abspath(spec_path))
    s = style_of(spec, base)
    shots, _ = shots_of(spec, base)
    if not s["mark"] or not os.path.exists(s["mark"]):
        fail("The spec needs style.logo (or style.mark): the brand's own logo file from oma/brand/logos/.")
    os.makedirs(outdir, exist_ok=True)
    screens = {int(sc["n"]): sc for sc in spec.get("screens") or []}
    bad, kit = [], []
    for name, use, (w, h), transparent in planned(spec):
        out = os.path.join(outdir, name)
        if name.startswith("logo-512-bg"):
            doc = logo_doc(s, w, transparent=False)
        elif name.startswith(("logo-", "icon-")):
            doc = logo_doc(s, w)
        elif name.startswith("cover-"):
            doc = cover_doc(s, spec, shots)
        else:
            sc = screens[int(name.split("-")[1])]
            shot = shots.get(sc.get("capture") or "")
            if not shot:
                fail(f"screen {sc['n']}: capture {sc.get('capture')!r} is not in the captures manifest")
            doc = screen_doc(s, w, h, shot, sc.get("focus"))
        if not shoot(doc, w, h, out, transparent):
            bad.append(name)
            continue
        kit.append({"file": name, "use": use, "width": w, "height": h})
        if not transparent and not name.startswith("logo-"):
            jpg = jpeg_copy(out)
            kit.append({"file": os.path.basename(jpg), "use": use + " (JPEG, 1 MB at most)", "width": w, "height": h})
    if bad:
        fail("text does not fit on: " + ", ".join(bad) + ". Shorten the headline and render again.", 2)
    for item in kit:
        item["bytes"] = os.path.getsize(os.path.join(outdir, item["file"]))
    with open(os.path.join(outdir, "kit.json"), "w", encoding="utf-8") as f:
        json.dump({"name": s.get("name"), "headline": (spec.get("cover") or {}).get("headline"), "files": kit}, f,
                  indent=1, ensure_ascii=False)
    print(f"{len(kit)} files in {outdir}, listed in kit.json")


# --------------------------------------------------------------------------------------------- gates

class Gates:
    def __init__(self):
        self.fails, self.warns = [], []

    def F(self, gate, where, msg):
        self.fails.append(f"FAIL {gate:<9} {where}: {msg}")

    def W(self, gate, where, msg):
        self.warns.append(f"WARN {gate:<9} {where}: {msg}")


def check_files(g, spec, outdir):
    for name, _use, (w, h), transparent in planned(spec):
        path = os.path.join(outdir, name)
        if not os.path.exists(path):
            g.F("complete", name, "missing: render the kit")
            continue
        info = measure(path)
        if (info.get("width"), info.get("height")) != (w, h):
            g.F("place", name, f"{info.get('width')} x {info.get('height')}; the kit needs {w} x {h}")
        if info["bytes"] > PNG_MAX:
            g.F("place", name, f"{info['bytes']} bytes; directory forms take {PNG_MAX} at most")
        elif info["bytes"] > PNG_WARN:
            g.W("place", name, f"{info['bytes']} bytes; some forms cap uploads at 2 MB, so they get the JPEG copy")
        if not transparent and (sd := spread(path)) is not None and sd < BLANK_SPREAD:
            g.F("real", name, f"blank or one colour (spread {sd:.1f})")
        if not transparent and not name.startswith("logo-"):
            jpg = path[:-4] + ".jpg"
            if not os.path.exists(jpg):
                g.F("complete", os.path.basename(jpg), "missing: the JPEG copy for forms with a 1 MB cap")
            elif os.path.getsize(jpg) > JPEG_MAX:
                g.F("place", os.path.basename(jpg), f"{os.path.getsize(jpg)} bytes; 1 MB at most")


def check_screens(g, spec, shots, manifest):
    screens = spec.get("screens") or []
    if not SCREEN_COUNT[0] <= len(screens) <= SCREEN_COUNT[1]:
        g.F("complete", "screens", f"{len(screens)} screens; the kit holds {SCREEN_COUNT[0]} to {SCREEN_COUNT[1]}")
    site = (urlparse((manifest or {}).get("site") or "").hostname or "").removeprefix("www.")
    used = set()
    for sc in screens:
        where = f"screen {sc.get('n')}"
        shot = shots.get(sc.get("capture") or "")
        if not shot:
            g.F("real", where, f"capture {sc.get('capture')!r} is not in the captures manifest")
            continue
        if sc.get("capture") in used:
            g.W("complete", where, f"capture {sc['capture']} is used twice")
        used.add(sc.get("capture"))
        if shot.get("pii_checked") is not True:
            g.F("real", where, f"capture {sc['capture']} is not checked for personal data (pii_checked)")
        host = (urlparse(shot.get("url") or "").hostname or "").removeprefix("www.")
        if site and host and not (host == site or host.endswith("." + site)):
            g.F("real", where, f"capture {sc['capture']} is from {host}, not the brand's own site {site}")


def check_words(g, spec, inp):
    deck = (inp or {}).get("deck") or {}
    s = spec.get("style") or {}
    head = ((spec.get("cover") or {}).get("headline") or "").strip()
    if not head:
        g.F("complete", "cover", "no headline")
    elif len(head) > HEADLINE_MAX:
        g.F("place", "cover", f"headline {len(head)} characters; {HEADLINE_MAX} at most")
    if deck:
        if head and head not in {(deck.get(k) or "").strip() for k in ("tagline_60", "tagline_40")}:
            g.F("true", "cover", "the headline must be the approved deck's tagline_60 or tagline_40, word for word")
        if (s.get("name") or "").strip() != (deck.get("name") or "").strip():
            g.F("true", "style.name", f"{s.get('name')!r} is not the deck's name {deck.get('name')!r}")
    else:
        g.W("true", "cover", "no --input with the approved deck: the headline was not compared with it")


def cmd_check(spec_path, outdir, input_path=None, as_json=False):
    spec = load(spec_path)
    base = os.path.dirname(os.path.abspath(spec_path))
    shots, manifest = shots_of(spec, base)
    g = Gates()
    if spec.get("function") != "listing-kit" or spec.get("contract") != 8:
        g.F("complete", "spec", "function must be 'listing-kit' and contract 8")
    s = style_of(spec, base)
    if not s["mark"] or not os.path.exists(s["mark"]):
        g.F("real", "style.logo", "the brand's own logo file is missing")
    if manifest is None:
        g.F("real", "captures", "no captures manifest: run product-capture first")
    inp = load(input_path) if input_path else None
    check_files(g, spec, outdir)
    check_screens(g, spec, shots, manifest)
    check_words(g, spec, (inp or {}).get("input", inp))
    if as_json:
        print(json.dumps({"pass": not g.fails, "fails": g.fails, "warns": g.warns}))
    else:
        for line in g.fails + g.warns:
            print(line)
        print("PASS" if not g.fails else f"FAIL ({len(g.fails)})")
    return 0 if not g.fails else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("render")
    r.add_argument("spec")
    r.add_argument("outdir")
    c = sub.add_parser("check")
    c.add_argument("spec")
    c.add_argument("outdir")
    c.add_argument("--input")
    c.add_argument("--json", action="store_true")
    m = sub.add_parser("measure")
    m.add_argument("files", nargs="+")
    a = ap.parse_args()
    if a.cmd == "render":
        cmd_render(a.spec, a.outdir)
        return 0
    if a.cmd == "check":
        return cmd_check(a.spec, a.outdir, a.input, a.json)
    print(json.dumps([measure(f) for f in a.files], indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

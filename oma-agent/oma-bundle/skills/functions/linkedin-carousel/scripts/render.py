"""Render a linkedin-carousel output (JSON) to a PDF, one 1080 x 1350 page for each page.

Usage:
  python3 -I render.py <output.json> <out.pdf> [--brand "Name"] [--color "#1f4e79"] [--png DIR]

Before the PDF, it checks that the text of each page fits above the footer. A page that does not fit
stops the render (exit 2) and is named, so the function can shorten it.
--png DIR also writes one PNG for each page, for a person or a judge to look at.
Uses OMA's own Chromium in headless mode: the browser in CHROME_PATH, which OMA sets for every command an
agent runs. It never starts an installed browser (Google Chrome, Edge, Safari). No network access.
"""
import argparse
import html
import json
import os
import re
import subprocess
import sys
import tempfile

NO_BROWSER = ("CHROME_PATH is not set: run this from an OMA agent's terminal, which points it at OMA's own "
              "Chromium. The installed browsers are never used.")

CSS = """
@page { size: 1080px 1350px; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
.page { width: 1080px; height: 1350px; padding: 110px 96px; display: flex; flex-direction: column;
        page-break-after: always; background: #fbfaf7; color: #1d1d1f; position: relative; overflow: hidden; }
.page.cover, .page.action { background: ACCENT; color: #ffffff; justify-content: center; }
.label { font-size: 40px; font-weight: 700; color: ACCENT; margin-bottom: 36px; }
.cover .label, .action .label { color: rgba(255,255,255,0.75); }
h1 { font-size: 92px; line-height: 1.08; font-weight: 800; letter-spacing: -1px; margin-bottom: 44px; }
.point h1, .context h1 { font-size: 76px; }
p { font-size: 46px; line-height: 1.35; max-width: 860px; }
.page.point, .page.context { justify-content: center; padding-bottom: 200px; }
.point .label { font-size: 110px; line-height: 1; margin-bottom: 28px; }
.short h1 { font-size: 96px; }
.short p { font-size: 58px; }
.mid h1 { font-size: 84px; }
.mid p { font-size: 52px; }
.foot { position: absolute; left: 96px; right: 96px; bottom: 70px; display: flex; justify-content: space-between;
        font-size: 30px; opacity: 0.65; }
"""

# Marks each page whose text runs into the footer or out of the page.
FIT_JS = """
<script>
window.addEventListener('load', () => {
  document.querySelectorAll('.page').forEach(pg => {
    const foot = pg.querySelector('.foot').getBoundingClientRect().top;
    let bottom = 0;
    pg.querySelectorAll('h1, p, .label').forEach(e => { bottom = Math.max(bottom, e.getBoundingClientRect().bottom); });
    pg.setAttribute('data-fit', bottom <= foot - 20 ? 'yes' : 'no');
  });
});
</script>
"""


def deck_size(pages):
    """One type size for the whole deck, from its longest point or context page."""
    longest = max((len(f"{p.get('headline') or ''} {p.get('body') or ''}".split())
                   for p in pages if p.get("role") in ("point", "context")), default=0)
    return " short" if longest <= 16 else " mid" if longest <= 30 else ""


def page_html(p, total, brand, size=""):
    role = p.get("role") or "point"
    label = ""
    head = p.get("headline") or ""
    if role == "point" and head[:3].strip().rstrip(".").isdigit():
        label, head = head.split(" ", 1)[0].rstrip("."), head.split(" ", 1)[1] if " " in head else head
    size = size if role in ("point", "context") else ""
    return (f'<section class="page {html.escape(role)}{size}" data-n="{p.get("n")}">'
            + (f'<div class="label">{html.escape(label)}</div>' if label else "")
            + f'<h1>{html.escape(head)}</h1><p>{html.escape(p.get("body") or "")}</p>'
            + f'<div class="foot"><span>{html.escape(brand)}</span><span>{p.get("n")}/{total}</span></div></section>')


def doc(sections, color, script=""):
    return (f"<!doctype html><html><head><meta charset='utf-8'><style>{CSS.replace('ACCENT', color)}</style></head>"
            f"<body>{''.join(sections)}{script}</body></html>")


def chrome(args, timeout=120):
    # The mock keychain and basic store stop macOS asking for the login keychain ("Chromium Safe Storage").
    return subprocess.run([os.environ["CHROME_PATH"], "--headless", "--disable-gpu", "--hide-scrollbars",
                           "--use-mock-keychain", "--password-store=basic"] + args,
                          capture_output=True, text=True, timeout=timeout)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("output")
    ap.add_argument("pdf")
    ap.add_argument("--brand", default="")
    ap.add_argument("--color", default="#1f4e79")
    ap.add_argument("--png", help="folder for one PNG for each page")
    a = ap.parse_args()
    if not os.environ.get("CHROME_PATH"):
        print(NO_BROWSER, file=sys.stderr)
        return 1
    out = json.load(open(a.output))
    d = next(x for x in out["drafts"] if x.get("label") == out.get("pick")) if out.get("drafts") else None
    if not d:
        print("no draft to render", file=sys.stderr)
        return 1
    pages = d["pages"]
    size = deck_size(pages)
    sections = [page_html(p, len(pages), a.brand, size) for p in pages]
    with tempfile.TemporaryDirectory() as td:
        # 1. Fit check
        check = os.path.join(td, "check.html")
        open(check, "w").write(doc(sections, a.color, FIT_JS))
        dom = chrome(["--virtual-time-budget=3000", "--window-size=1080,1350", "--dump-dom", "file://" + check]).stdout
        bad = re.findall(r'data-n="(\d+)"[^>]*data-fit="no"|data-fit="no"[^>]*data-n="(\d+)"', dom)
        if "data-fit=" not in dom:
            print("the fit check did not run (no data-fit in the page)", file=sys.stderr)
            return 1
        if bad:
            print("text does not fit on page(s): " + ", ".join(x or y for x, y in bad), file=sys.stderr)
            return 2
        # 2. PDF
        src = os.path.join(td, "deck.html")
        open(src, "w").write(doc(sections, a.color))
        r = chrome(["--no-pdf-header-footer", f"--print-to-pdf={os.path.abspath(a.pdf)}", "file://" + src])
        if not os.path.exists(a.pdf):
            print("Chrome did not write the PDF:", r.stderr[-400:], file=sys.stderr)
            return 1
        # 3. PNGs
        if a.png:
            os.makedirs(a.png, exist_ok=True)
            for p, s in zip(pages, sections):
                one = os.path.join(td, f"p{p.get('n')}.html")
                open(one, "w").write(doc([s], a.color))
                png = os.path.abspath(os.path.join(a.png, f"page-{int(p.get('n')):02d}.png"))
                chrome([f"--screenshot={png}", "--window-size=1080,1350", "file://" + one])
    raw = open(a.pdf, "rb").read()
    n = raw.count(b"/Type /Page") - raw.count(b"/Type /Pages")
    print(f"{a.pdf}: {n} pages, {os.path.getsize(a.pdf)} bytes; all pages fit" + (f"; PNGs in {a.png}" if a.png else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())

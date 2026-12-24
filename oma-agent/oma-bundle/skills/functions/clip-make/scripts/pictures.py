"""Find real pictures that a clip may show: free licences only, with the maker's name saved beside each file.

usage: python -I pictures.py "<what the speaker names>" <folder> [--n 8]
       python -I pictures.py --own <file> <folder> --by "<brand or person who owns it>"

Looks on Wikimedia Commons, in the Wikipedia article with that name, then on Openverse. Says so when one of them does not
answer: then "nothing found" means "not searched", so try again later and do not change the words. Keeps public domain, CC0 and CC BY. Leaves out share-alike, no-derivatives,
non-commercial and unknown licences, and pictures under 900 pixels wide. Writes <folder>/<name>.jpg, <name>.json (credit,
licence, page, faces) and sheet.jpg with a number on each picture: look at it and take the one that shows the right thing.
"""
import argparse, html, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

import cv2
import numpy as np

getattr(cv2, "setLogLevel", lambda n: None)(2)    # errors only

ap = argparse.ArgumentParser()
ap.add_argument("what"); ap.add_argument("folder"); ap.add_argument("--n", type=int, default=8); ap.add_argument("--own", action="store_true"); ap.add_argument("--by", default="")
a = ap.parse_args(); OUT = Path(a.folder); OUT.mkdir(parents=True, exist_ok=True)
AGENT = {"User-Agent": "clip-kit/6 (picture search)"}
plain = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


SILENT = {}                                       # a library that did not answer, and why


def get(url, as_json=True, who=""):
    """One page, with patience: the libraries sometimes answer "too busy"."""
    why = "no answer"
    for wait in (2, 6, 15, 0):
        try:
            raw = urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40).read(); out = json.loads(raw) if as_json else raw
            if not (as_json and "busy" in str(out.get("error", ""))):
                return out
            why = "too busy"
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            code = getattr(e, "code", 0); why = "too many questions" if code == 429 else str(e)
            if code == 429:
                m = re.search(r"available in (\d+) second", e.read(2000).decode("utf-8", "replace"))
                if m and int(m[1]) > 60:                # a limit for the hour or the day: waiting here does not help
                    why = f"its limit is reached for {round(int(m[1]) / 3600, 1)} hours"; break
            if code in (400, 401, 403, 404):
                break
        time.sleep(wait)
    if who:
        SILENT[who] = why
    return None


INFO = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 1920}


def commons(q):
    yield from wiki(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({**INFO, "generator": "search", "gsrsearch": q, "gsrnamespace": 6, "gsrlimit": 30}), who="Wikimedia Commons"))


def article(q):
    """The pictures of the Wikipedia article with this name."""
    yield from wiki(get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({**INFO, "generator": "images", "titles": q[:1].upper() + q[1:], "redirects": 1, "gimlimit": 50}), who="Wikipedia"))


def wiki(d):
    for x in sorted((d or {}).get("query", {}).get("pages", {}).values(), key=lambda x: x.get("index", 0)):
        if not x.get("imageinfo"):
            continue
        i = x["imageinfo"][0]; m = {k: plain(str(v.get("value", ""))) for k, v in i.get("extmetadata", {}).items()}
        yield {"title": re.sub(r"\.\w+$", "", x["title"][5:]), "licence": m.get("LicenseShortName", ""), "by": m.get("Artist", ""), "page": i["descriptionurl"], "url": i.get("thumburl") or i["url"],
               "w": i["width"], "h": i["height"], "mime": i["mime"], "note": m.get("Restrictions", ""), "about": m.get("ImageDescription", "")[:160]}


def openverse(q):
    d = get("https://api.openverse.org/v1/images/?" + urllib.parse.urlencode({"q": q, "license": "by,cc0,pdm", "page_size": 20}), who="Openverse") or {}
    for x in d.get("results", []):
        yield {"title": x.get("title") or "", "licence": {"by": f"CC BY {x.get('license_version') or ''}".strip(), "cc0": "CC0", "pdm": "Public domain"}.get(x["license"], x["license"]), "by": x.get("creator") or "",
               "page": x.get("foreign_landing_url") or "", "url": x["url"], "w": x.get("width") or 0, "h": x.get("height") or 0, "mime": "image/" + (x.get("filetype") or "jpeg"), "note": "the uploader says it is free: is it their own photo?", "about": ""}


free = lambda s: bool(re.fullmatch(r"(public domain|pd.*|cc0.*|cc[- ]by[- ]\d.*|no restrictions)", s.strip().lower()))


def save(raw, name, info):
    im = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if im is None or im.shape[1] < 900:
        return None
    if im.shape[1] > 2000:
        im = cv2.resize(im, (2000, round(im.shape[0] * 2000 / im.shape[1])), interpolation=cv2.INTER_AREA)
    h, w = im.shape[:2]; s = min(1, 900 / max(h, w)); small = cv2.resize(im, (int(w * s), int(h * s)))
    det = cv2.FaceDetectorYN.create(str(Path(__file__).with_name("models") / "face_detection_yunet_2023mar.onnx"), "", (small.shape[1], small.shape[0]), 0.75, 0.3, 50)
    _, f = det.detect(small); faces = [[round(float(v / s)) for v in r[:4]] for r in (f if f is not None else [])]
    cv2.imwrite(str(OUT / f"{name}.jpg"), im, [cv2.IMWRITE_JPEG_QUALITY, 92])
    json.dump({**info, "size": [w, h], "faces": faces}, open(OUT / f"{name}.json", "w"), indent=1, ensure_ascii=False)
    return im


name = re.sub(r"[^a-z0-9]+", "-", (Path(a.what).stem if a.own else a.what).lower()).strip("-")[:40]
if a.own:
    if not a.by:
        sys.exit("--by says who owns the picture")
    if save(Path(a.what).read_bytes(), name, {"title": Path(a.what).stem, "licence": "own", "by": a.by, "credit": "", "page": ""}) is None:
        sys.exit("not a picture, or under 900 pixels wide")
    print(OUT / f"{name}.jpg"); sys.exit()
kept, left, seen, tiles = [], 0, set(), []
for find in (commons, article, openverse):
    for x in find(a.what):
        if len(kept) >= a.n:
            break
        if x["page"] in seen or x["w"] < 900 or not x["mime"].startswith(("image/jp", "image/png", "image/web")):
            continue
        seen.add(x["page"])
        if not free(x["licence"]):
            left += 1; continue
        who = re.sub(r"^(photo|picture|image)?\s*by\s+", "", x["by"], flags=re.I)[:60] or "unknown maker"
        raw = get(x["url"], False); one = f"{name}-{len(kept) + 1}"
        need = x["licence"].lower().startswith("cc by")
        im = save(raw, one, {**{k: x[k] for k in ("title", "licence", "by", "page", "note", "about")}, "credit": f"{who}, {x['licence']}" if need else who if who != "unknown maker" else ""}) if raw else None
        if im is None:
            continue
        kept.append(one); t = np.full((300, 400, 3), 30, np.uint8); s = min(400 / im.shape[1], 300 / im.shape[0]); r = cv2.resize(im, (int(im.shape[1] * s), int(im.shape[0] * s)), interpolation=cv2.INTER_AREA)
        t[:r.shape[0], :r.shape[1]] = r; cv2.rectangle(t, (0, 0), (52, 46), (0, 0, 0), -1); cv2.putText(t, str(len(kept)), (8, 36), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 3); tiles.append(t)
        print(f"{len(kept)}  {one}.jpg  {im.shape[1]}x{im.shape[0]}  {x['licence']}  {x['title'][:70]}" + (f"  [{x['note']}]" if x["note"] else ""))
        time.sleep(0.4)
if tiles:
    tiles += [np.full((300, 400, 3), 30, np.uint8)] * (-len(tiles) % 4)
    cv2.imwrite(str(OUT / f"{name}.sheet.jpg"), np.vstack([np.hstack(tiles[i:i + 4]) for i in range(0, len(tiles), 4)]))
for who, why in SILENT.items():
    print(f"NOT SEARCHED: {who} ({why})")
print(f"{len(kept)} pictures kept, {left} left out for their licence" + (f". Look at {OUT / (name + '.sheet.jpg')}" if kept else ". Try again in 10 minutes with the same words." if SILENT else ". Use other words, or a drawing."))

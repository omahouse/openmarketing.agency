"""Music beds for clips: a short list of calm, licensed library tracks, and the brand's own music.

usage: python -I music.py list [group]                  # the tracks, by group: story, warm, tech, playful, tension
       python -I music.py get <id> <folder>             # downloads the track and writes <folder>/<id>.json (licence, credit)
       python -I music.py --own <file> <folder> --by "<owner>" --licence "<how the brand may use it>"

render.py uses a track only with its .json beside it. Credit lines that the licence asks for go into `credits`.
"""
import argparse, json, shutil, subprocess, sys, time, urllib.request
from pathlib import Path

LIST = json.load(open(Path(__file__).with_name("music.json")))
UA = {"User-Agent": "clip-kit/6 (music)"}

ap = argparse.ArgumentParser(); ap.add_argument("what", nargs="*"); ap.add_argument("--own"); ap.add_argument("--by"); ap.add_argument("--licence")
a = ap.parse_args()


def length(f):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)], capture_output=True, text=True).stdout or 0)


if a.own:
    if not (a.what and a.by and a.licence):
        sys.exit("usage: music.py --own <file> <folder> --by \"<owner>\" --licence \"<how the brand may use it>\"")
    src, folder = Path(a.own), Path(a.what[0]); folder.mkdir(parents=True, exist_ok=True); dst = folder / ("own-" + src.name)
    shutil.copyfile(src, dst)
    json.dump({"id": dst.stem, "title": src.stem, "by": a.by, "licence": "own", "licence_text": a.licence, "credit": None, "page": None,
               "good_from_s": 0.0, "duration_s": round(length(dst), 1)}, open(dst.with_suffix(".json"), "w"), indent=1)
    print(dst); sys.exit()

if not a.what or a.what[0] == "list":
    group = a.what[1] if len(a.what) > 1 else None
    for g, about in LIST["groups"].items():
        if group and g != group:
            continue
        print(f"\n{g}: {about}")
        for t in (t for t in LIST["tracks"] if t["group"] == g):
            need = "credit in the post" if t["credit"] else "no credit needed"
            print(f"  {t['id']:34} {', '.join(t['mood'][:3]):38} energy {t['energy']}  {t['bpm_measured']:.0f} bpm  {need}")
    sys.exit()

if a.what[0] == "get" and len(a.what) == 3:
    t = next((t for t in LIST["tracks"] if t["id"] == a.what[1]), None)
    if not t:
        sys.exit(f"no track {a.what[1]}: see music.py list")
    folder = Path(a.what[2]); folder.mkdir(parents=True, exist_ok=True); dst = folder / f"{t['id']}.mp3"
    for n in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(t["file_url"], headers=UA), timeout=60) as r, open(dst, "wb") as f:
                shutil.copyfileobj(r, f)
            break
        except Exception as e:
            if n == 2:
                sys.exit(f"the track did not download: {e}")
            time.sleep(5 * (n + 1))
    lic = LIST["licences"][t["licence"]]
    json.dump({"id": t["id"], "title": t["title"], "by": t["artist"], "licence": lic["name"], "licence_url": lic["url"], "credit": t["credit"],
               "page": t["page_url"], "group": t["group"], "good_from_s": t.get("good_from_s", 0.0), "duration_s": round(length(dst), 1),
               "energy_4s": t.get("energy_4s")}, open(dst.with_suffix(".json"), "w"), indent=1)
    print(f"{dst}  {t['title']} by {t['artist']}, {lic['name']}" + (f". Credit: {t['credit']}" if t["credit"] else ", no credit needed"))
    sys.exit()

sys.exit(__doc__)

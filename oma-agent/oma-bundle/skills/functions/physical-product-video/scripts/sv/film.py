"""The film: turn a checked storyboard into a plan (colours, beats, frames), draw it with HyperFrames, and finish the file."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from . import brand as brands
from . import photos as pictures
from .storyboard import Mistakes, nearest

KIT = Path(__file__).resolve().parents[2] / "kit"
FPS = 30
CLIP_TAIL = 12  # frames a clip runs on under the next scene; more than TURN in kit/src/timing.mjs
TURN_LEAD = 5  # frames a scene starts before its beat; LEAD in kit/src/timing.mjs
TURNS = ("slab", "push", "iris", "lift")
CUT_OUT = "1.31.1"  # onnxruntime-node (MIT)
# ISNet "general use" by Xuebin Qin et al. (github.com/xuebinqin/DIS, Apache-2.0), as ONNX from the rembg project's release
MODEL = ("https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx",
         "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a")
CHROME_NEEDS = ("libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 "
                "libgbm1 libasound2t64 libpango-1.0-0 libcairo2 libdbus-1-3")
MB = 1024 * 1024
PREVIEW_LIMIT = 100 * MB  # the largest file a campaign preview shows; check_video.py has the same number


class Stop(Exception):
    """Something outside the storyboard went wrong: a tool, a download, a render."""


# ------------------------------------------------------------------------------------------------ tools


def cinetic():
    """Cinetic's folder: its kit holds the engine, the versions and the sound tools used here."""
    here = Path(__file__).resolve()
    for up in here.parents:
        for place in ("cinetic", "video/cinetic", "skills/cinetic", "skills/video/cinetic"):
            if (up / place / "kit" / "scripts" / "sfx.mjs").is_file():
                return up / place
    raise Stop("The cinetic skill is not installed beside this one. It holds the music list and the engine that draws the film: add it to this agent's skills.")


def cache():
    root = os.environ.get("SOCIAL_VIDEO_CACHE") or os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "oma-social-video")
    path = Path(root)
    path.mkdir(parents=True, exist_ok=True)
    return path


def explained(what, said):
    """A failed tool's last words, or what to do about them when that is known."""
    missing = re.search(r"error while loading shared libraries: (\S+?):", said)
    if missing:
        return Stop(f"{what} failed: the browser that draws the film can't start, this machine has no {missing.group(1)}. On Debian or Ubuntu an "
                    f"administrator installs what it needs once: apt-get install {CHROME_NEEDS}")
    return Stop(f"{what} failed: {said[-1200:]}")


def run(args, cwd=None, what=""):
    done = subprocess.run([str(a) for a in args], cwd=cwd, text=True, capture_output=True)
    if done.returncode != 0:
        raise explained(what or str(args[0]), done.stderr + done.stdout)
    return done.stdout


def packages():
    kit = json.loads((cinetic() / "kit" / "package.json").read_text(encoding="utf-8"))["dependencies"]
    engine = ("hyperframes", "puppeteer-core", "esbuild", "react", "react-dom", "@fontsource-variable/inter")
    return {"name": "oma-social-video", "private": True, "type": "module", "dependencies": {**{name: kit[name] for name in engine}, "onnxruntime-node": CUT_OUT}}


def kit_files():
    """Where every file of the tool folder comes from: this kit, and cinetic's engine beside it."""
    theirs = cinetic() / "kit"
    files = {f.relative_to(KIT): f for f in KIT.rglob("*") if f.is_file()}
    files[Path("engine.mjs")] = theirs / "scripts" / "engine.mjs"
    files.update({Path("src", "engine", f.name): f for f in (theirs / "src" / "engine").iterdir() if f.is_file()})
    return files


def tools(say=print):
    """The folder with the packages and this kit's current files. Installed once per machine (about 300 MB)."""
    text = json.dumps(packages(), indent=1)
    home = cache() / f"tools-{hashlib.sha256(text.encode()).hexdigest()[:12]}"
    if not (home / "node_modules").is_dir():
        for need in ("node", "npm", "ffmpeg", "ffprobe"):
            if not shutil.which(need):
                raise Stop(f"{need} is not on the PATH.")
        say("Installing the video tools (once per machine, about two minutes) ...")
        fresh = Path(tempfile.mkdtemp(prefix="installing-", dir=cache()))
        (fresh / "package.json").write_text(text, encoding="utf-8")
        run(["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts"], fresh, "npm install")
        trim(fresh)
        if (home / "node_modules").is_dir():  # another run was faster
            shutil.rmtree(fresh)
        else:
            shutil.rmtree(home, ignore_errors=True)
            fresh.rename(home)
    for name, f in kit_files().items():
        to = home / name
        if not to.is_file() or to.read_bytes() != f.read_bytes():
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, to)
    return home


def trim(folder):
    """The cut-out package carries the programs of every system: keep this one's."""
    system = {"linux": "linux", "darwin": "darwin", "win32": "win32"}.get(sys.platform, sys.platform)
    for d in (folder / "node_modules" / "onnxruntime-node" / "bin").glob("napi-v*/*"):
        if d.name != system:
            shutil.rmtree(d)


def model(say=print):
    url, want = MODEL
    path = cache() / "models" / f"isnet-general-use-{want[:8]}.onnx"
    if not path.is_file():
        say("Fetching the cut-out model (once per machine, 170 MB) ...")
        path.parent.mkdir(exist_ok=True)
        part = path.with_suffix(f".{os.getpid()}.part")
        try:
            with urllib.request.urlopen(url, timeout=60) as r, part.open("wb") as f:
                shutil.copyfileobj(r, f, MB)
        except OSError as e:
            part.unlink(missing_ok=True)
            raise Stop(f"The cut-out model could not be fetched: {e}. Run the command again.") from None
        if hashlib.sha256(part.read_bytes()).hexdigest() != want:
            part.unlink()
            raise Stop("The cut-out model did not arrive whole. Run the command again.")
        part.rename(path)
    return path


def prepare_photos(files, say=print):
    try:
        return pictures.prepared(files, cache(), lambda: (tools(say), model(say)), say)
    except subprocess.CalledProcessError as e:
        raise Stop(f"Cutting out the photos failed (exit {e.returncode}). It needs about 1 GB of free memory.") from None


# ------------------------------------------------------------------------------------------------ the plan


def on_beats(seconds, beat, limit):
    """Frames where each scene starts and the film ends: as near the storyboard's seconds as the music's beats allow."""
    step = beat if beat <= 0.5 else beat / 2
    marks, t = [0], 0.0
    for s in seconds:
        t += s
        marks.append(max(marks[-1] + 1, round(t / step)))
    while len(marks) > 2 and marks[-1] * step > limit:
        marks[-1] -= 1
    starts = [0] + [round(m * step * FPS) - TURN_LEAD for m in marks[1:-1]]
    return starts, round(marks[-1] * step * FPS)


def plan(board, brand, photos, beat):
    """Everything the scenes need, with nothing left to choose."""
    shape = board.shape
    starts, total = on_beats([s.seconds for s in board.scenes], beat, shape.seconds[1])
    scenes, used = [], []
    for i, s in enumerate(board.scenes):
        kinds = [photos[n] for n in s.photos]
        sets = []
        for p in kinds:
            sets.append(brands.choose_set(brand, p.color if p.cut else p.ground, used + [x["wall"] for x in sets], s.set if not sets else "", s.type == "float"))
        if s.type == "clip":
            sets.append(brands.choose_set(brand, brand.accent, used, s.set))
        one = brands.choose_set(brand, kinds[0].color, used + [x["wall"] for x in sets], s.set) if s.type == "bands" else sets[0]
        used.append(one["wall"])
        scenes.append({
            "type": s.type, "from": starts[i], "frames": (starts[i + 1] if i + 1 < len(starts) else total) - starts[i], "words": s.words, "more": s.more or None,
            "labels": s.labels or None, "action": s.action or None, "number": s.number or None, "clip": f"clips/{i}" if s.clip else None, "set": one, "sets": sets, "first": i == 0,
            "last": i == len(board.scenes) - 1, "seed": i, "turn": TURNS[i % len(TURNS)],
            "photos": [{"name": p.name, "dir": f"photos/{n}", "cut": p.cut, "color": p.color, "ground": p.ground, "width": p.width, "height": p.height,
                        "box": p.box, "cut_width": p.cut_width, "cut_height": p.cut_height, "parts": p.parts} for n, p in zip(s.photos, kinds)],
        })
    return {"width": shape.width, "height": shape.height, "fps": FPS, "beat": beat * FPS, "frames": total, "scenes": scenes,
            "brand": {"name": brand.name, "url": brand.url, "ink": brand.ink, "paper": brand.paper, "accent": brand.accent, "font": "BrandFont"}}


def find_clip(name, folder, brand):
    """The file a storyboard means: one of the brand's videos by name, else a path."""
    if name in brand.videos:
        return brand.videos[name]
    path = Path(name).expanduser()
    return path if path.is_absolute() else folder / path


def look_at(path):
    """A clip's length in seconds, and whether it is HDR, as many phones film."""
    said = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "format=duration:stream=color_transfer", "-of", "json", path],
                          what="reading a clip"))
    return float(said["format"]["duration"]), (said["streams"] or [{}])[0].get("color_transfer") in ("arib-std-b67", "smpte2084")


def check_clips(board, folder, brand):
    """Sets every clip's whole path. Mistakes when one is missing or too short, or nobody can say where it is from."""
    wrong = []
    for n, s in enumerate(board.scenes, 1):
        if s.type != "clip":
            continue
        path, where = find_clip(s.clip, folder, brand), f"scene {n} (clip)"
        if not path.is_file():
            wrong.append(f"{where}: there is no file at {path}.{nearest(s.clip, brand.videos)}")
            continue
        s.clip = str(path)
        length, hdr = look_at(path)
        if s.start + s.seconds > length:
            wrong.append(f"{where}: {path.name} is {length:.1f} s long; it can't show {s.seconds:g} s from second {s.start:g}.")
        if path not in brand.videos.values() and clip_record(path) is None:
            wrong.append(f"{where}: nobody can say where {path.name} is from. Put the brand's own clips in {brand.folder / 'videos'}, and generated ones in the folder that \"generated\" names. "
                         "Fetch stock clips with cinetic's assets.mjs get, which writes licences.json.")
        if hdr and "zscale" not in run(["ffmpeg", "-hide_banner", "-filters"]):
            wrong.append(f"{where}: {path.name} is HDR, and this machine's ffmpeg can't turn it into normal colours. Export it as SDR.")
    if wrong:
        raise Mistakes(wrong)


def clip_record(path):
    """What cinetic's assets.mjs wrote down about a stock clip: its source, page and licence."""
    for up in list(path.parents)[:4]:
        for file in (up / "licences.json", up / "assets" / "licences.json"):
            if file.is_file():
                for row in json.loads(file.read_text(encoding="utf-8")).get("items", []):
                    if Path(row.get("file") or "").name == path.name:
                        return row
    return None


def clip_filter(path):
    """Phone HDR brought down to normal colours; nothing for any other clip. HDR puts normal white at 203 nits, its brightest light near 1000."""
    return ("zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0:peak=4.93,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
            if look_at(path)[1] else "")


def clip_frames(scene, shape, out, count):
    """The clip as one picture a frame, cut to the film's shape. Its last picture holds when it ends under the next scene."""
    out.mkdir(parents=True)
    w, h = shape
    run(["ffmpeg", "-v", "error", "-ss", scene.start, "-i", scene.clip, "-an", "-vf",
         f"{clip_filter(scene.clip)}fps={FPS},scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,"
         f"crop={w}:{h}:(iw-ow)*{scene.focus}:(ih-oh)/2,setsar=1,tpad=stop_mode=clone:stop_duration=2",
         "-frames:v", count, "-start_number", 0, "-q:v", 2, out / "%04d.jpg"], what="reading a clip")


def clip_sheet(files, out, job):
    """One row a clip: eight moments, each with its second, so a scene's `start` can be read off."""
    from PIL import Image, ImageDraw, ImageFont
    w, h, top = 300, 300, 26
    sheet = Image.new("RGB", (8 * w, len(files) * (h + 2 * top)), "white")
    draw, font = ImageDraw.Draw(sheet), ImageFont.load_default(18)
    for row, path in enumerate(files):
        length, _ = look_at(path)
        y = row * (h + 2 * top)
        draw.text((6, y + 3), f"{path.name}   {length:.1f} s", "black", font)
        for i in range(8):
            second = round(length * (i + 0.5) / 8, 1)
            shot = job / f"{row}-{i}.jpg"
            run(["ffmpeg", "-v", "error", "-ss", second, "-i", path, "-frames:v", 1, "-vf", f"{clip_filter(path)}scale={w - 6}:{h}:force_original_aspect_ratio=decrease", shot],
                what="reading a clip")
            sheet.paste(Image.open(shot), (i * w + 3, y + 2 * top))
            draw.text((i * w + 6, y + top + 2), f"{second:g} s", "black", font)
    sheet.save(out, quality=88)


def stage(home, film, brand, photos, job):
    """A folder the film is drawn from: the built scenes with this film's font, mark and photos beside them."""
    code = hashlib.sha256(b"".join(f.read_bytes() for name, f in sorted(kit_files().items()) if name.parts[0] in {"src", "engine.mjs"})).hexdigest()[:12]
    built = home / f"bundle-{code}"
    if not (built / "index.html").is_file():
        fresh = home / f"bundling-{os.getpid()}"
        run(["node", "render.mjs", "bundle", "src/index.tsx", fresh], home, "building the scenes")
        shutil.rmtree(built, ignore_errors=True)
        fresh.rename(built)
    site = job / "site"
    shutil.copytree(built, site)
    public = site / "public"
    public.mkdir(exist_ok=True)
    font = brand.font or next((home / "node_modules" / "@fontsource-variable" / "inter" / "files").glob("inter-latin-wght-normal.woff2"))
    shutil.copyfile(font, public / f"font{font.suffix}")
    film["brand"]["fontFile"] = f"font{font.suffix}"
    film["brand"].update(markShape=1, markTone="dark")
    if brand.mark:
        name, shape, tone = brands.mark_for(brand.mark, public)
        film["brand"].update(mark=name, markShape=shape, markTone=tone)
    for s in film["scenes"]:
        for p in s["photos"]:
            if not (public / p["dir"]).exists():
                shutil.copytree(photos[Path(p["dir"]).name].dir, public / p["dir"])
    file = job / "plan.json"
    file.write_text(json.dumps(film), encoding="utf-8")
    return site, file


def sounds(home, file):
    return json.loads(run(["node", "render.mjs", "sounds", file], home, "reading the scenes' events"))


def stills(home, site, file, frames, out):
    out.mkdir(parents=True, exist_ok=True)
    run(["node", "render.mjs", "stills", site, file, out, ",".join(map(str, frames))], home, "drawing the frames")
    return [out / f"{f:05d}.jpg" for f in frames]


def free_memory():
    """Bytes this machine can still give, or None where that can't be read."""
    try:
        for line in Path("/proc/meminfo").read_text(encoding="ascii").splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) * 1024
    except OSError:
        pass
    return None


def render(home, site, file, out, say=print):
    free = free_memory()
    workers = os.environ.get("SOCIAL_VIDEO_WORKERS") or ("1" if free is not None and free < 3000 * MB else "2")
    say(f"Drawing the film ({workers} at a time) ...")
    started = time.time()
    done = subprocess.run(["node", "render.mjs", "film", str(site), str(file), str(out), "17"], cwd=home, text=True, stderr=subprocess.PIPE,
                          env={**os.environ, "SOCIAL_VIDEO_WORKERS": workers})
    if done.returncode != 0:
        raise explained("the render", done.stderr or "")
    say(f"Drawn in {time.time() - started:.0f} s.")


def small_enough(silent, seconds, job, limit=PREVIEW_LIMIT):
    """The picture again at a lower rate when the finished file would be over the limit (bytes)."""
    if silent.stat().st_size + 26000 * seconds < limit:
        return silent
    rate = int((limit * 0.93 / seconds - 26000) * 8)
    out = job / "small.mp4"
    base = ["ffmpeg", "-v", "error", "-y", "-i", silent, "-c:v", "libx264", "-preset", "slow", "-b:v", rate, "-maxrate", rate * 2, "-bufsize", rate * 2, "-pix_fmt", "yuv420p",
            "-threads", "2", "-passlogfile", job / "pass"]
    run([*base, "-pass", "1", "-an", "-f", "null", os.devnull], job, "making the file smaller")
    run([*base, "-pass", "2", "-an", out], job, "making the file smaller")
    return out


def contact_sheet(files, notes, out, tall):
    from PIL import Image, ImageDraw, ImageFont
    w, h = (270, 480) if tall else (480, 270)
    cols = min(len(files), 8 if tall else 4)
    rows = -(-len(files) // cols)
    sheet = Image.new("RGB", (cols * (w + 8), rows * (h + 34)), "white")
    draw, font = ImageDraw.Draw(sheet), ImageFont.load_default(19)
    for i, (f, note) in enumerate(zip(files, notes)):
        x, y = i % cols * (w + 8), i // cols * (h + 34)
        sheet.paste(Image.open(f).convert("RGB").resize((w, h), Image.Resampling.LANCZOS), (x, y + 28))
        draw.text((x + 4, y + 4), note, "black", font)
    sheet.save(out, quality=88)

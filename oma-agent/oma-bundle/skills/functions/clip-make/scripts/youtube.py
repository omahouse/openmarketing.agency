"""Fetch one of the brand's own YouTube videos with yt-dlp, as a source for clips.

usage: python -I youtube.py here <url> <out.mp4>            # yt-dlp on this machine
       python -I youtube.py cell <url>                       # prints the code for one COMPOSIO_REMOTE_WORKBENCH call
       python -I youtube.py join <result link> <out.mp4>     # gets what the workbench uploaded, checks it, joins it

here: writes <out.mp4> (at most 1080p), <out>.info.json (title, date, channel, chapters) and, when YouTube has automatic
captions in the language of the video, <out>.captions.json for second.py. YouTube refuses many
cloud machines ("Sign in to confirm you're not a bot"): then it prints REFUSED and exits with 3. Use cell.
cell: yt-dlp runs in Composio's workbench, which YouTube does not refuse. One call stops after about 150 s: while it
prints RUNNING, run the same code again. It ends with "DONE <result link>", or "FAILED <reason>".
join: downloads the parts, checks each file against its sha256, and joins picture and sound without encoding again.
Never give yt-dlp cookies, an account or a password.
"""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, urllib.request
from pathlib import Path

KEEP = ("id", "title", "duration", "upload_date", "channel", "channel_id", "uploader_id", "webpage_url", "description", "chapters", "language")
FORMAT = ["-f", "bv*+ba/b", "-S", "res:1080,vcodec:h264,acodec:m4a"]       # 1080p or less; H.264 and AAC when YouTube has them
CAPTIONS = ["--skip-download", "--no-playlist", "--write-auto-subs", "--sub-format", "json3"]
MEDIA = ("mp4", "m4a", "webm", "mkv", "opus", "mp3")
REFUSED = re.compile(r"confirm you.re not a bot|Sign in to confirm|HTTP Error 429|This content isn.t available", re.I)


def captions(folder):
    """YouTube's automatic captions (json3) as [[time, text], ...]. No captions is not an error."""
    files = sorted(Path(folder).glob("cap*.json3"), key=lambda f: "-orig" not in f.name)
    if not files:
        return None
    return [[round((e["tStartMs"] + s.get("tOffsetMs", 0)) / 1000, 2), s["utf8"].strip()] for e in json.load(open(files[0])).get("events", []) for s in e.get("segs") or [] if s.get("utf8", "").strip()]


def save_captions(words, out):
    if words:
        json.dump({"words": words}, open(out.with_suffix(".captions.json"), "w"), ensure_ascii=False); print(f"captions: {len(words)} words from YouTube, for second.py")
    else:
        print("captions: YouTube has none for this video")


def small_info(info):
    return {k: info[k] for k in KEEP if info.get(k) is not None}


def duration(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                                capture_output=True, text=True, check=True).stdout)


def join_files(files, out):
    """One file: remux to mp4. A picture and a sound file: put them together. No new encoding."""
    cmd = ["ffmpeg", "-v", "error", "-y"]
    for f in files:
        cmd += ["-i", str(f)]
    if len(files) == 2:
        cmd += ["-map", "0:v:0?", "-map", "1:v:0?", "-map", "0:a:0?", "-map", "1:a:0?"]
    subprocess.run(cmd + ["-c", "copy", "-movflags", "+faststart", str(out)], check=True)


def check_length(out, info):
    got, want = duration(out), float(info.get("duration") or 0)
    if want and abs(got - want) > 3:
        sys.exit(f"FAILED the file has {got:.0f} s, the video {want:.0f} s: run it again")
    print(f"OK {out}: {got / 60:.1f} min, {info.get('title', '')!r}, {info.get('upload_date', '')}")


mode = sys.argv[1] if len(sys.argv) > 1 else ""
if mode == "here" and len(sys.argv) == 4:
    url, out = sys.argv[2], Path(sys.argv[3])
    tmp = Path(tempfile.mkdtemp(prefix="yt-"))
    try:
        r = subprocess.run([sys.executable, "-m", "yt_dlp", "--js-runtimes", "node", *FORMAT, "--merge-output-format", "mp4",
                            "--write-info-json", "--no-playlist", "--no-progress", "-o", str(tmp / "src.%(ext)s"), url],
                           capture_output=True, text=True)
        if r.returncode:
            err = (r.stderr or r.stdout).strip().splitlines()[-1:] or ["no message"]
            if REFUSED.search(r.stderr + r.stdout):
                print(f"REFUSED YouTube refuses this machine ({err[0][:120]}). Use: youtube cell {url}"); sys.exit(3)
            sys.exit(f"FAILED {err[0][:300]}")
        info = json.load(open(tmp / "src.info.json"))
        out.parent.mkdir(parents=True, exist_ok=True)
        join_files(sorted(f for f in tmp.glob("src.*") if f.suffix[1:] in MEDIA), out)
        json.dump(small_info(info), open(out.with_suffix(".info.json"), "w"), indent=1)
        lang = (info.get("language") or "en").split("-")[0]
        subprocess.run([sys.executable, "-m", "yt_dlp", "--js-runtimes", "node", *CAPTIONS, "--sub-langs", f"{lang}-orig,{lang}", "-o", str(tmp / "cap.%(ext)s"), url], capture_output=True, text=True)
        save_captions(captions(tmp), out)
        check_length(out, info)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

elif mode == "cell" and len(sys.argv) == 3:
    url = sys.argv[2]
    if not re.match(r"^https://(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/|live/)|youtu\.be/)[\w-]{11}", url):
        sys.exit("FAILED give one video link (https://www.youtube.com/watch?v=...), not a channel or a playlist")
    job = hashlib.sha256(url.encode()).hexdigest()[:12]
    print(f'''import glob, hashlib, json, os, subprocess, time
URL, D, KEEP = {url!r}, "/home/user/yt-{job}", {KEEP!r}
os.makedirs(D, exist_ok=True); t0 = time.time()
if not os.path.exists(D + "/started"):
    subprocess.run("pip install -q -U 'yt-dlp[default]'", shell=True, capture_output=True)
    open(D + "/started", "w").write(str(t0))
    subprocess.Popen("cd " + D + " && python3 -m yt_dlp --js-runtimes node -f 'bv*+ba/b' -S res:1080,vcodec:h264,acodec:m4a "
                     "--write-info-json --no-playlist --newline -o 'src.%(ext)s' '" + URL + "' > log.txt 2>&1; echo $? > exit.txt", shell=True)
while not os.path.exists(D + "/exit.txt") and time.time() - t0 < 150:
    time.sleep(5)
log = open(D + "/log.txt").read() if os.path.exists(D + "/log.txt") else ""
if not os.path.exists(D + "/exit.txt"):
    print("RUNNING", ([l for l in log.splitlines() if "%" in l] or ["starting"])[-1].strip()[:90], "- run this same code again")
elif open(D + "/exit.txt").read().strip() != "0":
    print("FAILED", (log.strip().splitlines() or ["no message"])[-1][:300])
elif os.path.exists(D + "/result.link"):
    print("DONE", open(D + "/result.link").read())
else:
    info = json.load(open(D + "/src.info.json")); files = []; lang = (info.get("language") or "en").split("-")[0]
    if not os.path.exists(D + "/captions.txt"):
        if time.time() - t0 > 100:
            print("RUNNING captions - run this same code again"); raise SystemExit
        open(D + "/captions.txt", "w").write("asked")
        try:
            subprocess.run(["python3", "-m", "yt_dlp", "--js-runtimes", "node", *{CAPTIONS!r}, "--sub-langs", lang + "-orig," + lang, "-o", D + "/cap.%(ext)s", URL], capture_output=True, timeout=60)
        except subprocess.TimeoutExpired:
            pass
    cap = sorted(glob.glob(D + "/cap*.json3"), key=lambda f: "-orig" not in f)
    cap = [[round((e["tStartMs"] + s.get("tOffsetMs", 0)) / 1000, 2), s["utf8"].strip()] for e in json.load(open(cap[0])).get("events", []) for s in e.get("segs") or [] if s.get("utf8", "").strip()] if cap else None
    up = json.load(open(D + "/up.json")) if os.path.exists(D + "/up.json") else {{}}
    for f in sorted(g for g in glob.glob(D + "/src.*") if g.rsplit(".", 1)[-1] in {MEDIA!r}):
        h = hashlib.sha256()
        with open(f, "rb") as fh:
            for b in iter(lambda: fh.read(1 << 20), b""):
                h.update(b)
        if not glob.glob(f + ".piece*"):
            subprocess.run(["split", "-b", "40m", "-d", "-a", "3", f, f + ".piece"], check=True)
        urls = []
        for p in sorted(glob.glob(f + ".piece*")):
            if p not in up:
                if time.time() - t0 > 160:
                    json.dump(up, open(D + "/up.json", "w")); print("RUNNING uploading - run this same code again"); raise SystemExit
                r, e = upload_local_file(p)
                if e:
                    raise SystemExit("FAILED upload: " + str(e)[:200])
                up[p] = r.get("data", r)["s3_url"]
            urls.append(up[p])
        files.append({{"file": os.path.basename(f), "size": os.path.getsize(f), "sha256": h.hexdigest(), "parts": urls}})
    json.dump(up, open(D + "/up.json", "w"))
    json.dump({{"info": {{k: info[k] for k in KEEP if info.get(k) is not None}}, "files": files, "captions": cap}}, open(D + "/result.json", "w"))
    r, e = upload_local_file(D + "/result.json")
    if e:
        raise SystemExit("FAILED upload: " + str(e)[:200])
    open(D + "/result.link", "w").write(r.get("data", r)["s3_url"]); print("DONE", r.get("data", r)["s3_url"])''')

elif mode == "join" and len(sys.argv) == 4:
    link, out = sys.argv[2], Path(sys.argv[3])
    get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "clip-kit"}), timeout=120)
    res = json.load(get(link))
    tmp = Path(tempfile.mkdtemp(prefix="yt-")); files = []
    try:
        for f in res["files"]:
            path, h = tmp / f["file"], hashlib.sha256()
            with open(path, "wb") as fh:
                for u in f["parts"]:
                    with get(u) as r:
                        for b in iter(lambda: r.read(1 << 20), b""):
                            fh.write(b); h.update(b)
            if h.hexdigest() != f["sha256"] or path.stat().st_size != f["size"]:
                sys.exit(f"FAILED {f['file']} arrived broken: run join again")
            files.append(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        join_files(files, out)
        json.dump(res["info"], open(out.with_suffix(".info.json"), "w"), indent=1)
        save_captions(res.get("captions"), out)
        check_length(out, res["info"])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
else:
    sys.exit(__doc__)

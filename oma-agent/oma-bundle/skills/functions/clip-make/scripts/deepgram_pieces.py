"""The default transcript: Deepgram Nova-3 on Composio's instant account (about $0.004 a minute, no account needed).

usage: python -I deepgram_pieces.py split <video or audio> <folder>       # piece-000.wav ... and pieces.json
       python -I deepgram_pieces.py cell <folder> <urls.json> [--language hi]    # prints the code for one workbench call
       python -I deepgram_pieces.py join <folder> <out words.json> [--results all.json] [--source name]

split: mono 16 kHz WAV pieces of at most 58 s (under 2 MB), cut in the longest silence near the end of each piece, so no
word is cut. Publish the folder; urls.json is what the publish command prints.
cell: the code to run in COMPOSIO_REMOTE_WORKBENCH. It transcribes every piece and prints one link to all the results, so
the long word lists never pass through the chat. Download that link as all.json.
--language: the instant account hears English only. With the brand's own Deepgram account in Composio: its code (hi, es, de), or multi
for two languages in one sentence.
join: adds each piece's start to its word times and writes the kit's words.json.
"""
import argparse, json, re, subprocess, sys
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["split", "cell", "join"]); ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--source", default=""); ap.add_argument("--results"); ap.add_argument("--language", default="")
a = ap.parse_args()
MAX = 58.0

if a.mode == "split":
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.src],
                               capture_output=True, text=True, check=True).stdout)
    err = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", a.src, "-vn", "-af", "silencedetect=n=-32dB:d=0.25", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    sil = [(float(e) - float(d), float(e) - float(d) / 2) for e, d in re.findall(r"silence_end: ([\d.]+) \| silence_duration: ([\d.]+)", err)]
    pieces, t = [], 0.0
    while dur - t > 0.2:
        end = dur
        if dur - t > MAX:                          # the longest silence in the last 25 s of the piece
            near = [(2 * (mid - s), mid) for s, mid in sil if t + MAX - 25 <= mid <= t + MAX]
            end = max(near)[1] if near else t + MAX
        name = f"piece-{len(pieces):03d}.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-t", f"{end - t:.3f}", "-i", a.src, "-vn", "-ac", "1",
                        "-ar", "16000", "-c:a", "pcm_s16le", str(out / name)], check=True)
        pieces.append({"file": name, "start": round(t, 3), "end": round(end, 3)}); t = end
    json.dump({"source": Path(a.src).name, "duration": dur, "pieces": pieces}, open(out / "pieces.json", "w"), indent=1)
    print(f"{len(pieces)} pieces, longest {max(p['end'] - p['start'] for p in pieces):.1f} s, {dur / 60:.1f} min of sound")
    sys.exit()


if a.mode == "cell":
    urls = {u.rsplit("/", 1)[-1]: u for u in json.load(open(a.out))["urls"] if u.endswith(".wav")}
    want = [p["file"] for p in json.load(open(Path(a.src) / "pieces.json"))["pieces"]]
    lost = [f for f in want if f not in urls]
    if lost:
        sys.exit(f"no public link for {', '.join(lost)}")
    base = {urls[f].rsplit("/", 1)[0] for f in want}
    if len(base) != 1 or want != [f"piece-{i:03d}.wav" for i in range(len(want))]:
        sys.exit("the pieces are not in one public folder")
    print(f"""import io, json, sys, time
from concurrent.futures import ThreadPoolExecutor
BASE, N = {json.dumps(base.pop())}, {len(want)}
def one(i):
    err = None
    for _ in range(2):
        r, err = run_composio_tool("DEEPGRAM_SPEECH_TO_TEXT_PRE_RECORDED", {{"audio_url": f"{{BASE}}/piece-{{i:03d}}.wav", "content_type": "audio/wav",
            "model": "nova-3", "language": {json.dumps(a.language or "en")}, "punctuate": True, "smart_format": True}})
        if r and not err:
            return f"piece-{{i:03d}}", r
        time.sleep(2)
    return f"piece-{{i:03d}}", {{"failed": str(err)[:200]}}
shown, sys.stdout = sys.stdout, io.StringIO()
try:
    with ThreadPoolExecutor(8) as ex:
        out = dict(ex.map(one, range(N)))
    json.dump(out, open("/mnt/files/deepgram_all.json", "w"))
    up, err = upload_local_file("/mnt/files/deepgram_all.json")
finally:
    sys.stdout = shown
cost = sum(float((r.get("instant_charge") or {{}}).get("amount") or 0) for r in out.values())
print("pieces", len(out), "failed", [k for k, r in out.items() if "failed" in r], "cost $%.4f" % cost)
print("results", (up or {{}}).get("s3_url"), err or "")""")
    sys.exit()


def words_of(d):
    """The word list, wherever the wrapper put Deepgram's results."""
    if isinstance(d, dict):
        if isinstance(d.get("words"), list) and d["words"] and "start" in d["words"][0]:
            return d["words"]
        d = list(d.values())
    if isinstance(d, list):
        for x in d:
            w = words_of(x) if isinstance(x, (dict, list)) else None
            if w:
                return w
    return None


def plain_numbers(words):
    """A speech service writes "port 5,000" and "in 2,026". Ports, years and version-like numbers take no comma."""
    bare = lambda w: re.sub(r"\W", "", w["w"].lower()) if w else ""
    for i, w in enumerate(words):
        m = re.fullmatch(r"(\d{1,2}),(\d{3})(\W*)", w["w"])
        if not m:
            continue
        near = {bare(words[j]) for j in (i - 2, i - 1, i + 1) if 0 <= j < len(words)}
        number = int(m.group(1) + m.group(2))
        if near & {"port", "ports", "localhost"} or (1990 <= number <= 2049 and near & {"in", "since", "year", "by", "january", "december"}):
            w["w"] = m.group(1) + m.group(2) + m.group(3)
    return words


folder = Path(a.src); P = json.load(open(folder / "pieces.json")); words, missing = [], []
together = json.load(open(a.results)) if a.results else None
for p in P["pieces"]:
    f = folder / p["file"].replace(".wav", ".json")
    one = together.get(f.stem) if together is not None else (json.load(open(f)) if f.exists() else None)
    if one is None or "failed" in one:
        missing.append(f.name); continue
    for w in words_of(one) or []:
        words.append({"w": w.get("punctuated_word") or w["word"], "s": round(w["start"] + p["start"], 2),
                      "e": round(w["end"] + p["start"], 2), "p": w.get("confidence")})
if missing:
    sys.exit(f"no result for {', '.join(missing)}")
segs, cur = [], []
for w in plain_numbers(words):
    if cur and w["s"] - cur[-1]["e"] >= 1.0:
        segs.append(cur); cur = []
    cur.append(w)
if cur:
    segs.append(cur)
json.dump({"source": a.source or P["source"], "duration": P["duration"], "model": "deepgram nova-3", "language": a.language or "en",
           "segments": [{"s": s[0]["s"], "e": s[-1]["e"], "text": " ".join(w["w"] for w in s), "words": s} for s in segs]},
          open(a.out, "w"), indent=0)
print(f"{len(words)} words, {len(segs)} segments")
unsure = sum((w["p"] or 1) < 0.6 for w in words) / max(1, len(words))
if unsure > 0.15:                               # clear English speech has 1 to 4%
    print(f"WARN {unsure:.0%} of the words are unsure: another language than {a.language or 'en'}, or bad sound. Read the text before you go on")

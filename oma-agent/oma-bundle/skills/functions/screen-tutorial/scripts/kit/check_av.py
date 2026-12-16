# Checks for any narrated video made from a script.json + timeline.json (motion explainer, presenter reel).
# usage: check_av.py <video.mp4> <script.json> <timeline.json> <out_prefix>  -> <out_prefix>.check.json, <out_prefix>.sheet.png
import json, re, subprocess, sys, difflib, os
video, sp, tp, pre = sys.argv[1:5]
sc, tl = json.load(open(sp)), json.load(open(tp))
out = {"video": video, "fails": [], "warns": []}
def run(a): return subprocess.run(a, capture_output=True, text=True)
probe = json.loads(run(["ffprobe","-v","error","-show_entries","format=duration:stream=codec_type,width,height,r_frame_rate","-of","json",video]).stdout)
dur = float(probe["format"]["duration"]); out["duration_s"] = round(dur, 1)
v = [s for s in probe["streams"] if s["codec_type"] == "video"][0]; out["size"] = f'{v["width"]}x{v["height"]}'
if not any(s["codec_type"] == "audio" for s in probe["streams"]): out["fails"].append("no audio stream")
log = run(["ffmpeg","-hide_banner","-nostats","-i",video,"-vf","blackdetect=d=0.04:pix_th=0.05","-af","silencedetect=n=-45dB:d=2.5,ebur128=framelog=quiet","-f","null","-"]).stderr
out["black"] = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", log)
m = re.search(r"I:\s+(-?[\d.]+) LUFS", log); out["lufs"] = float(m.group(1)) if m else None
sil = re.findall(r"silence_start: ([\d.]+)[\s\S]*?silence_duration: ([\d.]+)", log)
if out["black"]: out["fails"].append(f"black frames at {out['black']}")
if out["lufs"] is None or not (-18 <= out["lufs"] <= -13): out["fails"].append(f"loudness {out['lufs']} not in -18..-13")
long = [(a, d) for a, d in sil if float(d) > 4.0]
if long: out["fails"].append(f"silence over 4 s at {long}")
if dur > tl[-1]["end"] + 4: out["fails"].append(f"video runs {round(dur - tl[-1]['end'],1)} s past the last line")
from faster_whisper import WhisperModel
run(["ffmpeg","-loglevel","error","-y","-i",video,"-ar","16000","-ac","1",pre + ".wav"])
segs, _ = WhisperModel("small", device="cpu", compute_type="int8").transcribe(pre + ".wav", word_timestamps=True, initial_prompt=" ".join((sc.get("say") or {}).keys()) or None)
words = [w for s in segs for w in s.words]
norm = lambda x: re.sub(r"[^a-z0-9' ]", " ", x.lower()).split()
script, heard = norm(" ".join(l["text"] for l in sc["lines"])), norm(" ".join(w.word for w in words))
sm = difflib.SequenceMatcher(None, script, heard)
out["script_match"] = round(sm.ratio(), 3)
out["diffs"] = [[" ".join(script[a:b]), " ".join(heard[c:d])] for op,a,b,c,d in sm.get_opcodes() if op != "equal"]
out["wpm_overall"] = round(len(heard) / (dur / 60))
if out["script_match"] < 0.95: out["fails"].append(f"transcript match {out['script_match']}: {out['diffs'][:6]}")
elif out["diffs"]: out["warns"].append(f"heard differently: {out['diffs'][:6]}")
if out["wpm_overall"] > 170: out["fails"].append(f"pace {out['wpm_overall']} wpm > 170")
os.makedirs(pre + "_frames", exist_ok=True)
for i, l in enumerate(tl):
    t = l["start"] + 0.7 * (l["end"] - l["start"])
    run(["ffmpeg","-loglevel","error","-y","-ss",f"{t:.2f}","-i",video,"-frames:v","1","-vf","scale=640:-1",f"{pre}_frames/{i:02d}.png"])
n = len(tl); cols = 3 if n > 4 else 2
run(["ffmpeg","-loglevel","error","-y","-pattern_type","glob","-i",f"{pre}_frames/*.png","-filter_complex",f"tile={cols}x{(n+cols-1)//cols}","-frames:v","1",pre + ".sheet.png"])
out["sheet"] = pre + ".sheet.png"; out["pass"] = not out["fails"]
out["note"] = "pass covers only the machine checks; review the sheet (one frame at 70% of each line)."
json.dump(out, open(pre + ".check.json", "w"), indent=2); print(json.dumps(out, indent=2))

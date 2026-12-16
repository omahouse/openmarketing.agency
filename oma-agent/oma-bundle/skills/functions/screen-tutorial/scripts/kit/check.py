# Self-checks for a finished tutorial. usage: check.py <id> <plan.json>  -> videos/<id>.check.json
import json, re, subprocess, sys, difflib, os
vid_id, plan_path = sys.argv[1], sys.argv[2]
plan = json.load(open(plan_path))
final = f"videos/{vid_id}.final.mp4"
out = {"id": vid_id, "fails": [], "warns": []}
def ff(args): return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *args], capture_output=True, text=True).stderr
dur = float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",final],capture_output=True,text=True).stdout)
out["duration_s"] = round(dur, 1)
log = ff(["-i", final, "-vf", "blackdetect=d=0.05:pix_th=0.10", "-af", "silencedetect=n=-45dB:d=2.5,ebur128=framelog=quiet", "-f", "null", "-"])
out["black"] = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", log)
out["silence"] = re.findall(r"silence_start: ([\d.]+)", log)
m = re.search(r"I:\s+(-?[\d.]+) LUFS", log); out["lufs"] = float(m.group(1)) if m else None
if out["black"]: out["fails"].append(f"black frames at {out['black']}")
if out["lufs"] is None or not (-18 <= out["lufs"] <= -14): out["fails"].append(f"loudness {out['lufs']} not in -18..-14")
sil = re.findall(r"silence_start: ([\d.]+)[\s\S]*?silence_duration: ([\d.]+)", log)
long = [(a, d) for a, d in sil if float(d) > 4.0]
if long: out["fails"].append(f"silence over 4 s at {long}: split that scene into two scenes, each with its own say line")
elif out["silence"]: out["warns"].append(f"silence over 2.5 s at {out['silence']}")
# actions
alog = f".argo/{vid_id}.actions.json"
if os.path.exists(alog):
    bad = [a for a in json.load(open(alog)) if not a.get("ok")]
    if bad: out["fails"].append(f"actions failed: {bad}")
# transcript vs script
from faster_whisper import WhisperModel
subprocess.run(["ffmpeg","-loglevel","error","-y","-i",final,"-ar","16000","-ac","1",f".argo/{vid_id}.wav"])
model = WhisperModel("small", device="cpu", compute_type="int8")
segs, _ = model.transcribe(f".argo/{vid_id}.wav", word_timestamps=True, initial_prompt=" ".join(plan.get("say", {}).keys()) or None)
words = [w for s in segs for w in s.words]
norm = lambda x: re.sub(r"[^a-z0-9' ]", " ", x.lower()).split()
script = norm(" ".join(s.get("say","") for s in plan["scenes"]))
heard = norm(" ".join(w.word for w in words))
sm = difflib.SequenceMatcher(None, script, heard)
out["script_match"] = round(sm.ratio(), 3)
out["diffs"] = [[" ".join(script[a:b]), " ".join(heard[c:d])] for op,a,b,c,d in sm.get_opcodes() if op != "equal"]
spoken = sum(w.end - w.start for w in words)
out["wpm_overall"] = round(len(heard) / (dur / 60))
if out["script_match"] < 0.95: out["fails"].append(f"transcript match {out['script_match']} < 0.95: {out['diffs'][:6]}")
elif out["diffs"]: out["warns"].append(f"heard differently: {out['diffs'][:6]}")
if out["wpm_overall"] > 170: out["fails"].append(f"pace {out['wpm_overall']} wpm > 170")
# claims: "N steps" / "under a minute" in title text vs reality
claim = " ".join([plan.get("title",""), plan.get("subtitle","")]).lower()
if "under a minute" in claim and dur > 60: out["fails"].append("title claims under a minute")
m = re.search(r"(\d+) steps", claim)
if m and int(m.group(1)) != sum(1 for s in plan["scenes"] if (s.get("chip") or "").lower().startswith("step")): out["fails"].append("title step count differs from chips")
# frames for a vision review: one per scene, mid-scene
scenes = json.load(open(f"videos/{vid_id}.meta.json"))["scenes"]
os.makedirs(f".argo/{vid_id}/frames", exist_ok=True)
srt = open(f"videos/{vid_id}.srt").read()
starts = [sum(float(x)*f for x,f in zip(re.split('[:,]',t)[:3]+[re.split('[:,]',t)[3]],[3600,60,1,0.001])) for t in re.findall(r"(\d\d:\d\d:\d\d,\d\d\d) -->", srt)]
frames = []
ends = starts[1:] + [dur]
for i, t in enumerate(starts):
    ts = t + 0.75 * (ends[i] - t)
    p = f".argo/{vid_id}/frames/{i:02d}.png"
    subprocess.run(["ffmpeg","-loglevel","error","-y","-ss",f"{ts:.2f}","-i",final,"-frames:v","1","-vf","scale=960:-1",p]); frames.append(p)
subprocess.run(["ffmpeg","-loglevel","error","-y","-pattern_type","glob","-i",f".argo/{vid_id}/frames/*.png","-filter_complex","tile=3x3","-frames:v","1",f"videos/{vid_id}.sheet.png"])
out["sheet"] = f"videos/{vid_id}.sheet.png"
out["pass"] = not out["fails"]
out["note"] = "pass here is only the machine checks. You must still review the sheet (one frame at 75% of each scene)."
json.dump(out, open(f"videos/{vid_id}.check.json","w"), indent=2)
print(json.dumps(out, indent=2))

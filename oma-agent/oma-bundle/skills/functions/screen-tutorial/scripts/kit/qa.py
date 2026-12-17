"""Machine gate for styled tutorial videos (studio.mjs / carousel.mjs output).
usage: .venv/bin/python -I qa.py <video.mp4> <plan.json>   -> <video>.qa.json + exit 1 on fail
Checks: audio present, loudness -16 +-1.5 LUFS and true peak <= -1 dBTP, no black frames, no still stretch over 4 s
(outside the last 3.5 s), transcript vs script >= 0.95 (a word respelled in the plan's "say" counts when the transcript has
the word, the respelling or a close spelling), wpm <= 170, and the frame check (frames.py): the voice names each control
before it is used (voice_after_action_s <= 0.5), what the voice talks about stays in view and uncovered, the control in use
is not under a caption, on 9:16 the app fills the safe box with no text cut at its edges, the app's read text reaches
22 px on 9:16 and 15 px on 16:9, the step chip is off the app,
the intro title is gone before the card reaches it, and text colours reach their contrast.
Host videos (a plan scene has host full/split): a face is found in each host-visible scene (>= 80% of samples, 2 per s);
warns on two faces, a face size jump inside a scene, or a face in an 'off' scene. Haar frontal-face finds a missing or
badly broken face, not a subtly wrong one.
A pass here is necessary, not enough: the frame sheet (<video>.frames.jpg) goes on the approval card for the owner."""
import sys
if '--help' in sys.argv: print(__doc__); sys.exit(0)
import json, os, re, subprocess, sys, difflib
# the tool paths setup.sh found (kit.env.json, e.g. OMA's own ffmpeg), and kit/bin (ffmpeg with a thread cap), first on PATH
KIT = os.path.dirname(os.path.abspath(__file__))
_kenv = json.load(open(os.path.join(KIT, 'kit.env.json'))) if os.path.exists(os.path.join(KIT, 'kit.env.json')) else {}
os.environ['PATH'] = os.pathsep.join([os.path.join(KIT, 'bin'), *_kenv.get('path', []), os.environ.get('PATH', '')])

vid, plan_path = sys.argv[1], sys.argv[2]
plan = json.load(open(plan_path))
A = f".argo/{plan['id']}"
res = {"video": vid, "checks": {}, "fails": [], "warns": []}
def run(cmd): return subprocess.run(cmd, capture_output=True, text=True)

p = run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", vid])
info = json.loads(p.stdout); dur = float(info["format"]["duration"])
streams = info["streams"]; v = next(s for s in streams if s["codec_type"] == "video")
res["checks"]["size"] = f'{v["width"]}x{v["height"]}'; res["checks"]["duration"] = round(dur, 2)
if not any(s["codec_type"] == "audio" for s in streams): res["fails"].append("no audio stream")

e = run(["ffmpeg", "-nostats", "-i", vid, "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr
I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1]); tp = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", e)[-1])
res["checks"]["lufs"] = I; res["checks"]["true_peak"] = tp
if not -17.5 <= I <= -14.5: res["fails"].append(f"loudness {I} LUFS (want -16 +-1.5)")
if tp > -1.0: res["fails"].append(f"true peak {tp} dBTP (want <= -1)")

b = run(["ffmpeg", "-i", vid, "-vf", "blackdetect=d=0.05:pix_th=0.05", "-an", "-f", "null", "-"]).stderr
blacks = re.findall(r"black_start:([\d.]+)", b); res["checks"]["black_spans"] = len(blacks)
if blacks: res["fails"].append(f"black frames at {blacks[:3]}")

f = run(["ffmpeg", "-i", vid, "-vf", "freezedetect=n=0.0015:d=2", "-map", "0:v:0", "-f", "null", "-"]).stderr
fr = [(float(a), float(c)) for a, c in zip(re.findall(r"freeze_start: ([\d.]+)", f), re.findall(r"freeze_duration: ([\d.]+)", f))]
still = [(round(a, 1), round(d, 1)) for a, d in fr if a < dur - 3.5]
res["checks"]["still_spans"] = still
for a, d in still:
    (res["fails"] if d > 4 else res["warns"]).append(f"nothing moves for {d} s at {a} s")

rep = json.load(open(f"{A}/scene-report.json"))

script = " ".join(s["say"] for s in plan["scenes"] if s.get("say"))
words = json.load(open(f"{A}/words.json")) if os.path.exists(f"{A}/words.json") else []
norm = lambda t: re.sub(r"[^a-z0-9' ]", " ", t.lower()).split()
heard = " ".join(w["w"] for w in words)
# A word the plan respells for the voice ("say": {"Presenton": "Pre-sen-ton"}) counts as said when the transcript has the
# word, its respelling, or a close spelling of either (speech-to-text writes a rare name its own way). So a respelling
# that helps the voice never fails the match, and changing a respelling to please the check is never needed.
forms = {}
for i, (w, sp) in enumerate(plan.get("say", {}).items()):
    for f_ in (w, sp): forms[re.sub(r"[^a-z0-9]", "", f_.lower())] = f"<say{i}>"
forms.pop("", None)
def fold(toks, fuzzy):
    out, i = [], 0
    while i < len(toks):
        hit = None
        for n in (3, 2, 1):
            if i + n > len(toks): continue
            j = "".join(toks[i:i + n]).replace("'", "")
            hit = forms.get(j) or (fuzzy and len(j) >= 4 and next((k for f_, k in forms.items() if difflib.SequenceMatcher(None, j, f_).ratio() >= 0.8), None))
            if hit: out.append(hit); i += n; break
        if not hit: out.append(toks[i]); i += 1
    return out
ratio = difflib.SequenceMatcher(None, fold(norm(script), False), fold(norm(heard), True)).ratio() if words else 0
res["checks"]["script_match"] = round(ratio, 3)
if ratio < 0.95: res["fails"].append(f"transcript matches the script {ratio:.2f} (want >= 0.95)")
if words:
    wpm = len(words) / max(1e-6, (words[-1]["e"] - words[0]["s"]) / 60); res["checks"]["wpm"] = round(wpm)
    if wpm > 170: res["fails"].append(f"voice {wpm:.0f} wpm (want <= 170)")

# ---- host face check
hosts = {s["scene"]: s.get("host") for s in plan["scenes"] if s.get("host")}
if hosts:
    try:
        import cv2, numpy as np
        vw_, vh_ = int(v["width"]), int(v["height"]); sw = 540 if vh_ > vw_ else 720; sh_ = round(vh_ * sw / vw_ / 2) * 2
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", vid, "-vf", f"fps=2,scale={sw}:{sh_},format=gray", "-f", "rawvideo", "-"], capture_output=True).stdout
        fr_ = np.frombuffer(raw, np.uint8).reshape(-1, sh_, sw)
        det = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        starts = [(sc["scene"], sc["startMs"] / 1000) for sc in rep["scenes"]]
        ends = [starts[i + 1][1] if i + 1 < len(starts) else rep["totalDurationMs"] / 1000 for i in range(len(starts))]
        face = {}
        for (name, a), b in zip(starts, ends):
            mode = hosts.get(name)
            if not mode: continue
            pad = (b - a) * 0.1; idx = [i for i in range(len(fr_)) if a + pad <= i / 2 < b - pad]
            got = [det.detectMultiScale(fr_[i], 1.1, 5, minSize=(24, 24)) for i in idx]
            sizes = [max(w for (_, _, w, _) in g) if len(g) else 0 for g in got]
            n = [sum(1 for (_, _, w, _) in g if w >= sz * 0.5) for g, sz in zip(got, sizes)]  # a doubled face is near the main face's size; small hits are noise
            face[name] = {"mode": mode, "samples": len(n), "with_face": sum(1 for k in n if k >= 1), "two_faces": sum(1 for k in n if k >= 2)}
            if mode == "off":
                if face[name]["with_face"] > len(n) * 0.3: res["warns"].append(f"a face shows in '{name}' where the host is off")
                continue
            if n and face[name]["with_face"] < len(n) * 0.8: res["fails"].append(f"host face missing in '{name}' ({face[name]['with_face']}/{len(n)} samples)")
            if n and face[name]["two_faces"] > len(n) * 0.2: res["warns"].append(f"two faces in '{name}': check for a doubled or warped face")
            jumps = [i for i in range(1, len(sizes)) if sizes[i] and sizes[i - 1] and max(sizes[i], sizes[i - 1]) / min(sizes[i], sizes[i - 1]) > 1.5]
            if jumps: res["warns"].append(f"face size jumps {len(jumps)}x in '{name}': check for a glitch")
        res["checks"]["host_face"] = face
    except ImportError:
        res["warns"].append("face check skipped: opencv-python-headless is not installed")

# ---- frame check (frames.py): voice vs action, covered targets, captions over controls, 9:16 layout
fp = subprocess.run([sys.executable, "-I", os.path.join(os.path.dirname(os.path.abspath(__file__)), "frames.py"), vid, plan_path, "--json"], capture_output=True, text=True)
try:
    fr = json.loads(fp.stdout.strip().splitlines()[-1])
    res["checks"]["voice_after_action_s"] = fr["checks"].pop("voice_after_action_s", {})
    res["checks"]["frames"] = {k: v for k, v in fr["checks"].items() if k != "voice_vs_action"}
    res["fails"] += fr["fails"]; res["warns"] += fr["warns"]; res["sheet"] = fr.get("sheet")
except Exception:
    res["fails"].append("the frame check did not run: " + ((fp.stderr or fp.stdout).strip().splitlines() or ["no output"])[-1][:300])

res["pass"] = not res["fails"]
out = re.sub(r"\.mp4$", ".qa.json", vid); json.dump(res, open(out, "w"), indent=1)
print(("PASS" if res["pass"] else "FAIL"), os.path.basename(vid), json.dumps({k: v for k, v in res["checks"].items() if k != "frames"}))
for m in res["fails"]: print("FAIL", m)
for m in res["warns"]: print("warn", m)
if res.get("sheet"): print("frame sheet", res["sheet"])
sys.exit(0 if res["pass"] else 1)

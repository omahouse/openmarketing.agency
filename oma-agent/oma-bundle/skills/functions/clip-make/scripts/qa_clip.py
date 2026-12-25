"""Check a rendered clip. FAIL and WARN lines, then PASS or FAIL.

usage: python -I qa_clip.py <clip.mp4> [--min 14] [--max 60]     # 14: pauses that the renderer cut can take a second off a pick of 15
Checks: 1080x1920 H.264 yuv420p at 30 fps with AAC sound; length; loudness -14 LUFS (+-1.5) and true peak <= -1 dBTP;
no black stretch over 0.5 s; no frozen picture over 2.5 s; file under 10 MB.
"""
import argparse, json, os, re, subprocess, sys

ap = argparse.ArgumentParser()
ap.add_argument("clip"); ap.add_argument("--min", type=float, default=14); ap.add_argument("--max", type=float, default=60)
a = ap.parse_args()
if not os.path.exists(a.clip):
    print(f"FAIL {a.clip}: there is no film. The render stopped: read its last lines, repair clip.json and render again"); sys.exit(1)

p = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                               "stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate:format=duration,size",
                               "-of", "json", a.clip], capture_output=True, text=True, check=True).stdout)
lines = []
v = next((s for s in p["streams"] if s["codec_type"] == "video"), None)
au = next((s for s in p["streams"] if s["codec_type"] == "audio"), None)
dur = float(p["format"]["duration"]); size = int(p["format"]["size"])
if not v or (v["width"], v["height"]) != (1080, 1920) or v["codec_name"] != "h264" or v.get("pix_fmt") != "yuv420p":
    lines.append(f"FAIL video stream is not 1080x1920 H.264 yuv420p: {v}")
elif v["r_frame_rate"] not in ("30/1", "30000/1001"):
    lines.append(f"WARN frame rate {v['r_frame_rate']}")
if not au or au["codec_name"] != "aac":
    lines.append("FAIL no AAC sound")
if not a.min <= dur <= a.max:
    lines.append(f"FAIL length {dur:.1f} s is outside {a.min:.0f}-{a.max:.0f} s")
if size > 10 * 1024 * 1024:
    lines.append(f"FAIL file is {size / 1e6:.1f} MB: OMA takes files up to 10 MB")

err = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", a.clip,
                      "-filter_complex", "[0:a]ebur128=peak=true[aout];[0:v]blackdetect=d=0.5:pix_th=0.10,freezedetect=n=0.003:d=2.5[vout]",
                      "-map", "[aout]", "-map", "[vout]", "-f", "null", "-"], capture_output=True, text=True).stderr
m = re.findall(r"I:\s+(-?[\d.]+) LUFS", err); tp = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", err)
if m:
    lufs = float(m[-1])
    if abs(lufs + 14) > 1.5:
        lines.append(f"FAIL loudness {lufs:.1f} LUFS (target -14)")
if tp and float(tp[-1]) > -1.0:
    lines.append(f"WARN true peak {float(tp[-1]):.1f} dBTP (over -1)")
for b in re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", err):
    lines.append(f"FAIL black picture {float(b[0]):.1f}-{float(b[1]):.1f} s")
for f in re.findall(r"freeze_start: ([\d.]+)", err):
    lines.append(f"WARN frozen picture from {float(f):.1f} s")
for line in lines:
    print(line)
fails = sum(l.startswith("FAIL") for l in lines)
print(f"{'PASS' if not fails else 'FAIL'} {a.clip}: {dur:.1f} s, {m[-1] if m else '?'} LUFS, {size / 1e6:.1f} MB")
sys.exit(1 if fails else 0)

"""The sound of a cut video: the kept ranges joined, a quiet music bed under the voice, -14 LUFS. Used by render.py and other video kits.

bed = choose_bed("music/mixkit-tauro-596.mp3", duration)      # or None: no music
write_sound("source.mp4", ranges, speed, duration, "picture.mp4", "out.mp4", bed)
"""
import json, re, subprocess, sys
from pathlib import Path

LIMIT = "alimiter=limit=0.82:attack=3:release=60:level=disabled"


def choose_bed(music, duration):
    """The music file with its facts from music.py, the second it starts from and how far it lies under the voice. music: a path or {"file", "from", "under"}."""
    m_ = music if isinstance(music, dict) else {"file": music}; mf = Path(m_["file"])
    if not mf.exists() or not mf.with_suffix(".json").exists():
        sys.exit(f"{mf}: no music with its licence file. Get music with music.py, also the brand's own (--own)")
    bed = {**json.load(open(mf.with_suffix(".json"))), **m_}; e4 = bed.get("energy_4s") or []
    if "from" not in m_:                        # the steadiest stretch after the track is established: no build-up or drop under the voice
        first, n_ = int(-(-bed.get("good_from_s", 0) // 4)), int(-(-(duration + 1) // 4))
        spots = [(max(e4[k:k + n_]) - min(e4[k:k + n_]), k) for k in range(first, len(e4) - n_ + 1) if min(e4[k:k + n_]) > 0.2]
        bed["from"] = min(spots)[1] * 4.0 if spots else bed.get("good_from_s", 0.0)
    bed["from"] = max(0.0, min(bed["from"], bed["duration_s"] - duration - 1)); bed.setdefault("under", 18)
    if not 12 <= bed["under"] <= 30:
        sys.exit("music: \"under\" is 12 to 30 dB under the voice")
    return bed


def loud(args, chain):
    """The loudness (LUFS) of a filter chain."""
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", subprocess.run(["ffmpeg", "-v", "info", "-nostats", *args, "-filter_complex", chain + ",ebur128[m]", "-map", "[m]", "-f", "null", "-"], capture_output=True, text=True).stderr)[-1])


def write_sound(source, ranges, speed, duration, video, out, bed=None, tail=0.0):
    """Joins the ranges with short fades at each cut, lays the bed under the voice, and writes video + sound to out.
    tail: seconds without a voice at the end (an end card); the bed goes on. duration is the whole film, with the tail."""
    parts, labels = [], []
    for i, ((a, b), sp) in enumerate(zip(ranges, speed)):
        dd = (b - a) / sp
        parts.append(f"[0:a]atrim={a:.3f}:{a + dd:.3f},asetpts=PTS-STARTPTS," + ("volume=0," if sp > 1 else "") + "afade=t=in:d=0.012,"
                     f"afade=t=out:st={max(0.0, dd - 0.025):.3f}:d=0.025[a{i}]")
        labels.append(f"[a{i}]")
    join = ";".join(parts) + f";{''.join(labels)}concat=n={len(ranges)}:v=0:a=1" + (f",apad=pad_dur={tail:.3f}" if tail else "")
    voice_and = lambda i: join
    if bed:                                     # the bed sits bed["under"] dB under the voice and ducks a little more while people talk
        s0 = loud(["-i", source], join); m0 = loud(["-ss", f"{bed['from']:.2f}", "-t", f"{duration:.2f}", "-i", bed["file"]], "[0:a]anull")
        fmt = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
        voice_and = lambda i: (f"{join},{fmt},asplit=2[v][k];[{i}:a]atrim=start={bed['from']:.3f}:duration={duration:.3f},asetpts=PTS-STARTPTS,{fmt},volume={s0 - bed['under'] - m0:.2f}dB,"
                               f"afade=t=in:d=0.5,afade=t=out:st={max(0.0, duration - 1.5):.3f}:d=1.5[bed];[bed][k]sidechaincompress=threshold=0.03:ratio=3:attack=30:release=400[duck];"
                               f"[v][duck]amix=inputs=2:duration=first:normalize=0")
    music = ["-i", bed["file"]] if bed else []; gain = 0.0
    for _ in range(3):                          # the limiter takes a little off, so measure the result and correct
        lufs = loud(["-i", source] + music, f"{voice_and(1)},volume={gain:.2f}dB,{LIMIT}")
        if abs(lufs + 14) <= 0.3:
            break
        gain += -14 - lufs
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-i", video] + music + ["-filter_complex", f"{voice_and(2)},volume={gain:.2f}dB,{LIMIT},aresample=48000[aout]",
                    "-map", "1:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest",
                    "-movflags", "+faststart", out], check=True)

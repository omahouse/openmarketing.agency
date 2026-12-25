"""The sound: pick and fetch a licensed track, find its beat, lay effects on what happens, master the loudness, write credits.

Everything is fetched by Cinetic's sfx.mjs, which keeps each file's title, page and licence. See references/sound.md.
"""
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

LOUD = -14.0  # LUFS
TRUE_PEAK = -1.3  # dBTP
# what is heard when something happens: catalogue id, volume over a bed at -14 LUFS (dB)
EFFECTS = {
    "land": ("kenney-rpg-dropleather", 2.0), "switch": ("mixkit-3124", 1.0), "snap": ("kenney-interface-bong_001", -2.0),
    "slide": ("kenney-rpg-cloth1", 3.0), "cloth": ("kenney-rpg-cloth2", 7.0),
}
APART = 1.0  # seconds between two effects


class NoSound(Exception):
    pass


@dataclass
class Track:
    file: Path
    start: float  # seconds into the track where the film begins, on a beat
    beat: float  # seconds
    about: dict  # title, artist, page, licence, credit


def sfx(cinetic, folder, *args):
    run = subprocess.run(["node", str(cinetic / "kit" / "scripts" / "sfx.mjs"), *map(str, args)], cwd=folder, capture_output=True, text=True)
    if run.returncode != 0:
        raise NoSound((run.stderr or run.stdout).strip().splitlines()[-1] if (run.stderr or run.stdout).strip() else f"sfx.mjs {args[0]} failed")
    return run.stdout


def tracks(cinetic):
    return {t["id"]: t for t in json.loads((cinetic / "kit" / "scripts" / "music-shortlist.json").read_text(encoding="utf-8"))["tracks"]}


def choices(cinetic, folder, mood, seconds=0):
    """Track ids that fit the mood words best, first. Tracks whose licence asks for a credit line come after the others."""
    known = tracks(cinetic)
    ids = [line.split()[0] for line in sfx(cinetic, folder, "shortlist", "--mood", mood).splitlines() if line.split() and line.split()[0] in known]
    long_enough = [i for i in ids if float(known[i].get("duration_s") or 999) > seconds + 5]
    words = [w for w in re.split(r"[\s,;/]+", mood.lower()) if len(w) > 2]
    def fits(i):
        t = known[i]
        text = " ".join([*t.get("mood", []), t.get("vibe", ""), *t.get("good_for", [])]).lower()
        return sum(w in text for w in words)
    return sorted(long_enough, key=lambda i: (-fits(i), bool(known[i].get("credit"))))  # sorted() keeps sfx.mjs's order in ties


def fetch(cinetic, folder, music, seconds, fps, say=print):
    """The first track that can be fetched, started on the first beat of a bar so that frame 0 is a beat."""
    known = tracks(cinetic)
    wish = [music] if music in known else choices(cinetic, folder, music, seconds)[:4]
    why = "no track fits"
    for ident in wish:
        try:
            sfx(cinetic, folder, "music", ident, "--as", ident)
            about = json.loads((folder / "public" / "music" / "music.json").read_text(encoding="utf-8"))[ident]
            file = folder / "public" / about["src"]
            told = sfx(cinetic, folder, "fit", file, "--hit", 0, "--len", round(seconds * fps), "--fps", fps)
        except (NoSound, KeyError) as e:
            why = str(e)
            say(f"  {ident} could not be fetched ({why}); trying the next track.")
            continue
        found = re.findall(r"startFrom=\{([\d.]+)\}(.*)", told)
        starts = [float(s) for s, _ in sorted(found, key=lambda x: "first beat of a bar" not in x[1])] + [float(about.get("startFrom") or 0)]
        start = next((s for s in starts if heard_throughout(file, s, seconds)), None)
        if start is None:
            why = f"{ident} has long quiet passages"
            say(f"  {why}; trying the next track.")
            continue
        every = re.search(r"a beat every ([\d.]+) frames", told)
        return Track(file, start, float(every.group(1)) / fps if every else 0.5, {**about, "id": ident})
    raise NoSound(f"No music could be fetched: {why}. Set \"music\" to another track id from the music command and run it again.")


def heard_throughout(file, start, seconds):
    """Whether this stretch of the track plays all the way: no pause that would leave the film silent once it is mastered."""
    piece = ["-ss", f"{start:.3f}", "-t", f"{seconds:.3f}", "-i", str(file)]
    quiet = loudness(piece)[0] - 30
    run = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *piece, "-af", f"silencedetect=noise={quiet:.1f}dB:d=0.4", "-f", "null", "-"], capture_output=True, text=True)
    played = re.search(r"time=(\d+):(\d+):([\d.]+)", run.stderr[run.stderr.rfind("time="):])
    length = int(played.group(1)) * 3600 + int(played.group(2)) * 60 + float(played.group(3)) if played else seconds
    return length > seconds - 0.5 and sum(map(float, re.findall(r"silence_duration: ([\d.]+)", run.stderr))) < 0.05 * seconds


def pick_effects(events, fps, limit, last):
    """The events that get a sound: a second apart, none in the last `last` seconds."""
    chosen, before = [], -9.0
    for e in sorted(events, key=lambda e: e["frame"]):
        t = e["frame"] / fps
        if e["kind"] in EFFECTS and t - before >= APART and t < last:
            chosen.append((t, e["kind"]))
            before = t
    while len(chosen) > limit:  # thin out evenly, the first one stays
        del chosen[1 + (len(chosen) * 5) % (len(chosen) - 1)]
    return chosen


def fetch_effects(cinetic, folder, kinds):
    if kinds:
        sfx(cinetic, folder, "get", *[EFFECTS[k][0] for k in kinds])
    path = folder / "public" / "sfx" / "sfx.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def loudness(args):
    run = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *args, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    text = run.stderr[run.stderr.rfind("Summary:"):]
    level, peak = re.search(r"I:\s+(-?[\d.]+) LUFS", text), re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", text)
    if not level or not peak:
        raise NoSound(f"ffmpeg could not measure the sound: {run.stderr[-300:]}")
    return float(level.group(1)), float(peak.group(1))


def mix(silent, out, track, effects, found, folder, seconds, video=("-c:v", "copy")):
    """Lay music and effects under the picture and bring the whole to -14 LUFS. Returns (LUFS, dBTP) of the file."""
    piece = ["-ss", f"{track.start:.3f}", "-t", f"{seconds:.3f}", "-i", str(track.file)]
    bed = LOUD - loudness(piece)[0]
    extra, ceiling = 0.0, 0.75
    for _ in range(5):
        inputs, graph, names = [], [f"[1:a]aresample=48000,volume={bed + extra:.2f}dB,afade=t=in:d=0.06,afade=t=out:st={max(0, seconds - 1.3):.2f}:d=1.3[bed]"], ["[bed]"]
        for i, (t, kind) in enumerate(effects):
            ident, volume = EFFECTS[kind]
            info = found[ident]
            inputs += ["-i", str(folder / "public" / info["src"])]
            wait = max(0, round(t * 1000 - (info.get("leadMs") or 0)))
            graph.append(f"[{i + 2}:a]aresample=48000,volume={volume + extra:.2f}dB,adelay={wait}:all=1[e{i}]")
            names.append(f"[e{i}]")
        graph.append(f"{''.join(names)}amix=inputs={len(names)}:duration=first:normalize=0,aresample=192000,"
                     f"alimiter=limit={ceiling:.3f}:attack=2:release=80:level=false,aresample=48000[mix]")
        run = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(silent), *piece, *inputs, "-filter_complex", ";".join(graph), "-map", "0:v", "-map", "[mix]",
                              "-map_metadata", "-1", "-map_chapters", "-1", *video, "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-t", f"{seconds:.3f}",
                              "-movflags", "+faststart", str(out)], capture_output=True, text=True)
        if run.returncode != 0:
            raise NoSound(f"ffmpeg could not mix the sound: {run.stderr[-400:]}")
        level, peak = loudness(["-i", str(out)])
        if abs(level - LOUD) <= 0.8 and peak <= TRUE_PEAK:
            break
        if peak > TRUE_PEAK:
            ceiling *= 10 ** ((TRUE_PEAK - 0.4 - peak) / 20)
        else:
            extra += LOUD - level
    return level, peak


def clip_credit(brand, path, record):
    if record is None:
        return f"- {brand.name}'s own footage: {path.name}. Publish it only when everyone who can be recognised in it has said yes."
    return (f"- Stock footage: \"{record.get('title') or path.name}\". Page: {record.get('page')}. Licence: {record.get('licence')}, {record.get('licence_url')}. "
            f"Limits: {record.get('limits') or 'none noted'}. The people in it have nothing to do with the brand.")


def credits(track, effects, found, brand, photos, clips=()):
    a = track.about
    by = f" by {a['artist']}" if a.get("artist") else ""
    lines = ["# Credits", "", "## Sound",
             f"- Music: \"{a.get('title') or a['id']}\"{by}. File: {a.get('url')}. Page: {a.get('page')}. Licence: {a.get('licence')}"
             f"{', ' + a['licenceUrl'] if a.get('licenceUrl') else ''}. Fetched {a.get('fetched')}. Track id: {a['id']}."]
    for ident in dict.fromkeys(EFFECTS[k][0] for _, k in effects):
        info = found[ident]
        lines.append(f"- Effect: \"{info.get('title') or ident}\". Page: {info.get('page')}. Licence: {info.get('licence')}.")
    own = [p.name for p in photos if p not in brand.generated]
    made = [p.name for p in (*photos, *(path for path, _ in clips)) if p in brand.generated]
    lines += ["", "## Pictures", *([f"- {brand.name}'s own photos, from the brand record: {', '.join(own)}."] if own else []),
              *([f"- Generated with AI: {', '.join(made)}. Where one looks real, the post says so: the channel's AI setting, or \"Made with AI.\" in the caption."] if made else []),
              *[clip_credit(brand, path, record) for path, record in clips if path not in brand.generated],
              "- The sets, light, water and tools around the product are drawn by this function.",
              "", "## Must be in the caption or description", a.get("credit") or "None.", ""]
    return "\n".join(lines)

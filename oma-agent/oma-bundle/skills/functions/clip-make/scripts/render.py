"""Render one 9:16 clip from a long recording: people talking, a shared screen, or slides.

usage: python -I render.py <clip.json> [--plan]      # --plan: print what is shown and when, check it, and stop

clip.json:
  {"source": "path/to/source.mp4", "words": "....words.json", "layout": "....layout.json",
   "look": "path/to/look folder (look.json: colours, logo, and "type": {"set": "clean"}; see TYPE_SETS in brand.py)",
   "start": 138.1, "end": 170.9,              # first word start and last word end, from the picked units
   "hook": "One API call makes the deck",      # readable with the sound off; people: first seconds, screens: the whole clip
   "style": "brand",                           # brand | light | glass | headline: how the words and the ground look
   "fix": {"rota fox": "Rotafox"},             # caption spellings (lower-case key, words joined by one space)
   "open_with": {"from": "the AI ended", "to": "for itself"},       # optional, people only: play this line of the clip first
   "skip": [{"from": "it's such a", "to": "experience I mean"}],    # optional: leave out a stumble or a side remark
                                               # {"at": 3082.6}: leave out a voice for which the transcript has no words
   "no_words": "laughter",                     # optional: such a place stays, because this is what is heard there
   "beats": [{"at": 0, "show": "half", "scene": "counter", "args": {"to": 8000000, "prefix": "$"}},
             {"at": "I don't know", "show": "speaker"}],            # optional: what the viewer sees, from the moment these
                                               # words are said. Every phrase is searched after the beat before it.
   "show_as": "pip",                           # a shared screen: stack, person, pip or center (people: chosen when left out)
   "people": "equal",                          # optional, two people: "equal" halves, or "both" always visible
   "captions": false,                          # optional: only when the recording has its own captions in the picture all the time
   "music": {"file": "music/mixkit-tauro-596.mp3"},   # optional: a bed from music.py; "from" (second in the track) and
                                               # "under" (dB under the voice, 18) are chosen when left out
   "out": "clips/name.mp4"}
A trailer or a recap joins moments that lie far apart (people only). Instead of start, end, skip and open_with:
   "parts": [{"start": 6478.0, "end": 6484.9, "skip": [...], "label": "Pool pee becomes gas"}, ...],     # in the order they play;
                                               # label: a few words at the top for the first 3 seconds of that part
   "badge": "Part 2 of 3",                     # a series: stays at the top when the hook is gone
   "end_card": {"over": "Full episode on YouTube", "title": "Counter Talk", "sub": "Episode 12, with Ana Ruiz", "sec": 2.4},
                                               # after the last word: where the whole recording is, or what the next part gives

Layouts (chosen from what the picture shows during this clip):
  face    one speaker fills the whole phone screen, closer on every second sentence
  duo     two people side by side: the one who speaks fills the phone screen; when that would be too soft, both stay,
          one over the other, and the speaker gets the larger part
  shots   people filmed by several cameras: every camera shot has its own view. One person fills the phone screen, two people
          stand one over the other, and a drawing or a wide view is shown whole in the middle, over its own blurred copy.
          Also every upright recording (a phone film, a phone screen): the picture fills the phone as it is
  stack   a shared screen with a small camera picture: the whole screen on top at full width, the speaker cut out of
          the corner and shown large below. The small picture is taken out of the screen when the ground around it is
          plain, so nobody appears twice. (The default for a screen with a camera.)
  person  the speaker large in a card under the hook; beats "screen" bring in the screen as in pip
  pip     the whole screen on top, the captions under it, the speaker in a large round picture under them
  center  the whole screen in the middle, its own blurred copy around it; a camera picture stays where it was recorded.
          The only layout for a screen or slides without a camera.
On every screen layout the screen starts whole (without the corner camera when the speaker is shown apart), then zooms to
the place where something happens and back out. It zooms only where no word is cut at the sides; else it stays whole.
A silent wait over 4 s while the screen changes plays fast (about 2.5 s, up to 16 times) with a "12x" mark.
Beats (the viewer sees what the speaker talks about; the scenes are in scenes/scenes.js):
  speaker   people: the layout above; "scene" may draw over it on a clear ground (a name tag)
  close     people: nearer to the one who speaks
  half      people: a scene in the upper half, the speaker in the lower half
  screen    a shared screen: the screen as the layout shows it
  person    a shared screen with a camera: the speaker large (person needs these beats; stack and pip may use them)
  full      a scene over the whole picture; the voice goes on
  "captions": false when the scene writes the words itself (chat).
Styles (the same clip can be rendered in each):
  brand     the brand's colours, the spoken word in a box
  light     white and bright, dark text
  glass     the blurred picture, dark; large white words, the spoken word changes colour
  headline  a dark ground, the hook very large, captions two words at a time
The parts, each of use to other videos too: cuts.py (what stays), crop.py (the window on people), captions.py, sound.py (joined
sound, music, loudness), brand.py (colours and type), screens.py (a shared screen), who.py (who speaks). This file chooses the
layout, checks the beats and puts the parts together.
Writes <out> and <out>.json (ranges, layout, zooms) for the checks. The only model here is the small face finder in analyze.py.
"""
import json, os, re, shutil, subprocess, sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import burned  # noqa: E402
import screens  # noqa: E402  (the kit runs with -I, which leaves its own folder off the path)
import who  # noqa: E402
from brand import WHITE, Brand, as_layer, hexrgb, lum, mix, wrap  # noqa: E402
from captions import Captions  # noqa: E402
from pages import above_or_beside, corner, exact, without_corner  # noqa: E402
from crop import SOFT, SOFTEST, both_box, closer_at, content, follow_face, lean, half_box, nearer, person, shot_kinds, shot_of_frames, shrink, window  # noqa: E402
from cuts import Cut, join_words, joined, lost_speech  # noqa: E402
from letters import amount, join, noto_for, plain, said_runs  # noqa: E402
from sound import choose_bed, write_sound  # noqa: E402

C = json.load(open(sys.argv[1])); PLAN = "--plan" in sys.argv          # --plan: only say what will be shown, and check it
OUT = Path(C["out"]); OUT.parent.mkdir(parents=True, exist_ok=True)
for old in () if PLAN else (OUT, Path(str(OUT) + ".json"), OUT.with_suffix(".sheet.jpg")):      # a render that fails must not leave the film of the last one for the checks
    old.unlink(missing_ok=True)
L = json.load(open(C["layout"])); T = json.load(open(C["words"]))
BRAND = Brand(C["look"]); PAL, INK, PRIMARY, ACCENT = BRAND.palette, BRAND.ink, BRAND.primary, BRAND.accent
FPS = 30
W, H = 1080, 1920
SRC_W, SRC_H = L["size"]


# ---------- 1. Words and the kept ranges ----------
words = join_words(T); SCREENS = ("stack", "person", "pip", "center")
# A long wait on a shared screen plays fast; with people its middle is cut.
PLAY, PART_OF = joined(words, C["parts"]) if C.get("parts") else (None, [])
_pre = [b for t, b in L["faces"] if (any(a - 0.3 <= t <= b_ + 0.3 for a, b_ in PLAY) if PLAY else C.get("start", 0) - 0.3 <= t <= C.get("end", 1e9) + 0.3)]
FASTER = C.get("show_as") in SCREENS or not C.get("show_as") and sum(1 for b in _pre if b and b[2] * b[3] >= 0.012 * SRC_W * SRC_H) < 0.8 * max(1, len(_pre))
_moving = [t for (t, b), m in zip(L.get("activity") or [], L.get("moved") or [1.0] * len(L.get("activity") or [])) if b and m >= 0.0012]
cut = Cut(C["source"], words, C.get("start"), C.get("end"), PLAY, C.get("skip"), C.get("open_with"), C.get("fix"), FASTER, _moving, L["duration"], T.get("language"))
ranges, inside, DUR, FIRST, LAST = cut.ranges, cut.inside, cut.duration, cut.first, cut.last
FULL_H = SRC_H
PART_AT = [cut.starts[PART_OF.index(n)] for n in range(len(C["parts"]))] if PLAY else [0.0]      # when each joined part starts in the film
CARD_ = C.get("end_card") or {}; END_S = round(float(CARD_.get("sec", 2.4)) * FPS) / FPS if CARD_ else 0.0
# The recording's own captions, in this clip: cut the picture above them. An upright film keeps them, and we draw none.
OWN = burned.burned(C["source"], ranges, (SRC_W, SRC_H)) if C.get("captions") is not False and not L.get("facecam") and not L.get("caption_band") and C.get("show_as") not in SCREENS else None
if OWN and SRC_H >= 1.6 * SRC_W and C.get("captions") is None:
    C["captions"] = False; print("the recording has its own captions in this clip: they stay, and no others are drawn (\"captions\": true draws them)")
elif OWN and SRC_H < 1.6 * SRC_W and OWN[0] >= 0.66 * SRC_H:
    SRC_H = OWN[0] // 2 * 2; L["size"] = [SRC_W, SRC_H]; print(f"the recording has its own captions in this clip: the picture ends above them, at {SRC_H} of {OWN[1]} px")
    for p_ in (L.get("duo") or {}).get("panels") or []:
        p_[3] = min(p_[3], SRC_H - p_[1])
elif OWN and SRC_H < 1.6 * SRC_W:
    print("WARN the recording has its own captions high in the picture: look at the frame sheet, two captions may stand over each other")
LOST = [[a, b] for lo_, hi_ in PLAY or [[FIRST, LAST]] for a, b in lost_speech(C["source"], words, max(0.0, lo_ - 30), hi_ + 30) if sum(max(0.0, min(b, r[1]) - max(a, r[0])) for r in ranges) > 0.9]


# ---------- 2. Layout ----------
shots = L.get("shots", []); duo = L.get("duo")
BIG = 0.012 * SRC_W * SRC_H                     # a face this large is the subject of the picture, not a small camera picture
faces = [(t, b) for t, b in L["faces"]]


def in_clip(t):
    return any(a - 0.3 <= t <= b + 0.3 for a, b in ranges)


def in_place(b):
    """One of the two people sits where the two-person view has them, at that size (the other may hide a face for a while)."""
    return any(abs(b[0] + b[2] / 2 - f[0] - f[2] / 2) < 0.8 * f[2] and abs(b[1] + b[3] / 2 - f[1] - f[3] / 2) < 0.8 * f[3]
               and 0.5 < b[2] * b[3] / (f[2] * f[3]) < 2 for f in duo["faces"])


_f = [b for t, b in faces if in_clip(t)]
people = sum(1 for b in _f if b and b[2] * b[3] >= BIG) / max(1, len(_f))
# A page that the show lays over the picture while people read from it: they look away, so fewer faces are found, but they are there.
PAGES = [p for p in L.get("pages") or [] if any(min(b, p["to"]) - max(a, p["from"]) > 0.3 for a, b in ranges)]
if PAGES and people >= 0.25:
    people = sum(1 for t, b in faces if in_clip(t) and (b and b[2] * b[3] >= BIG or any(p["from"] - 0.6 <= t <= p["to"] + 0.6 for p in PAGES))) / max(1, len(_f))
_cam = L.get("facecam"); _cam = _cam if _cam and _cam[2] >= 0.07 * SRC_W else None      # smaller: a face in a wide view, not a camera picture
fz = _cam and (L.get("facecam_zone") or _cam)
_in = [b for b in _f if b and fz and fz[0] <= b[0] + b[2] / 2 <= fz[0] + fz[2] and fz[1] <= b[1] + b[3] / 2 <= fz[1] + fz[3]]
if duo and sum(1 for b in _f if b and in_place(b)) / max(1, len(_f)) >= 0.6 and any(in_clip(t) for t in L.get("pairs") or []):
    layout = "duo"
elif people >= 0.8:
    layout = "face"
else:
    layout = "stack" if fz and len(_in) >= 0.4 * max(1, len(_f)) else "center"
# Several cameras: the views change from shot to shot. (A recording that has both people side by side all the time is "duo".)
KINDS = shot_kinds(L["people"], shots, FIRST, LAST, (SRC_W, SRC_H), L.get("alone")) if L.get("people") else []
if PLAY:                                        # only the camera shots of the joined parts, not the hours between them
    KINDS = [s for s in KINDS if any(min(b, s["to"]) > max(a, s["from"]) for a, b in ranges)]
_long = {k: sum(max(0.0, min(b, s["to"]) - max(a, s["from"])) for s in KINDS if s["kind"] == k for a, b in ranges) for k in ("one", "two", "whole")}
_seen = {k for k, v in _long.items() if v > 0.2}
if KINDS and layout != "stack" and _long["one"] + _long["two"] >= 0.2 * sum(_long.values()) and (_seen != {"one"} or any(s.get("far") for s in KINDS)) and not (duo and duo["share"] >= 0.6) and not (_seen == {"two"} and layout == "duo"):
    layout = "shots"
TALL = SRC_H >= 1.6 * SRC_W                      # filmed or recorded upright: the picture fills the phone as it is
if TALL and KINDS and layout != "face":
    layout = "shots"
layout = C.get("show_as") or layout
for s in KINDS if TALL else []:
    s["kind"] = "whole" if s["kind"] == "two" else s["kind"]
if layout not in ("face", "duo", "shots", "stack", "person", "pip", "center"):
    sys.exit(f"unknown layout {layout!r}: face, duo, shots, stack, person, pip or center")
if layout == "shots" and not KINDS:
    sys.exit("shots needs the large faces of every sample: run analyze.py again")
SCREEN = layout in ("stack", "person", "pip", "center")
CAM = layout in ("stack", "person", "pip")       # the speaker's camera picture is shown apart from the screen
if CAM and not fz:
    sys.exit(f"{layout} needs a camera picture in the recording, and this one has none: use center")
if SCREEN and not cut.in_order:
    sys.exit("parts in another order work for people only: a screen would jump back")
# ---------- 2a. Music: a quiet bed under the voice, from music.py (licence file beside it) ----------
MUSIC = choose_bed(C["music"], DUR + END_S) if C.get("music") else None

# ---------- 2b. Beats: what the viewer sees, and when ----------
# The arguments each scene needs, and those that hold words which must be said while the scene is on.
SCENES = {"counter": ["to"], "call": ["name"], "collect": ["items"], "list": ["items"], "pitch": ["to"], "chat": ["name", "messages"], "article": ["source", "title", "url"], "versus": ["few", "fewLabel", "many"],
          "bars": ["from", "to"], "hello": ["items"], "photo": ["file"], "photos": ["items"], "tag": ["name", "sub"], "trend": ["label"]}
BEATS, problems, FACE = [], [], ("speaker", "close")      # FACE: the people fill the picture (close: nearer to the one who speaks)
PLAIN = FACE + ("screen", "person")              # shows that need no scene (a scene may lie over them on a clear ground)
SHOWS = ("screen", "person", "full") if SCREEN else ("speaker", "close", "half", "full")
if C.get("beats"):
    said = [(plain(p), w["os"]) for w in inside for p in w["w"].split() if plain(p)]

    def said_at(phrase, lo=0.0, hi=1e9, n=1):
        hits = [said[i][1] for i, _ in said_runs([x for x, _ in said], phrase) if lo - 0.1 <= said[i][1] < hi]
        return hits[n - 1] if len(hits) >= n else None

    # A drawing or a film that the recording itself shows while somebody speaks is a new picture too.
    DRAWN = [(cut.out_time(max(s["from"], FIRST)), cut.out_time(min(s["to"], LAST))) for s in KINDS if s["kind"] == "whole" and min(s["to"], LAST) - max(s["from"], FIRST) >= 1.5] if layout == "shots" else []
    DRAWN += [(cut.out_time(max(p["from"], a)), cut.out_time(min(p["to"], b))) for p in PAGES for a, b in ranges if min(p["to"], b) - max(p["from"], a) >= 1.5] if layout in ("face", "shots") else []

    DRAWN += [(t, t) for t in PART_AT[1:]]          # a new moment of a trailer or a recap is a new picture

    def only_face(lo, hi):
        """The longest time in lo..hi without a picture that the recording shows."""
        t, best = lo, 0.0
        for d0, d1 in sorted(DRAWN) + [(hi, hi)]:
            if d1 > lo and d0 <= hi:
                best = max(best, min(d0, hi) - t); t = max(t, d1)
        return best

    for i, b in enumerate(C["beats"]):
        t_ = 0.0 if i == 0 else b["at"] if isinstance(b.get("at"), (int, float)) else said_at(b.get("at") or "", BEATS[-1]["t"] + 0.2 if BEATS else 0, n=b.get("n", 1))
        if t_ is None:
            problems.append(f"FAIL beat {i + 1}: \"{b.get('at')}\" is not said after the beat in front of it. Copy the caption words, in the order they are said"); continue
        if b.get("show") not in SHOWS or b["show"] not in PLAIN and not b.get("scene"):
            problems.append(f"FAIL beat {i + 1}: in the {layout} layout show is {', '.join(SHOWS[:-1])} or {SHOWS[-1]}; "
                            + ("full needs a scene" if SCREEN else "half and full need a scene"))
        elif b["show"] == "person" and not CAM:
            problems.append(f"FAIL beat {i + 1}: person needs the speaker's camera picture; center shows the screen only")
        elif BEATS and b["show"] == BEATS[-1]["show"] and not b.get("scene") and not BEATS[-1].get("scene"):
            problems.append(f"FAIL beat {i + 1} (\"{b.get('at')}\"): it changes nothing on the screen. Take it out, show a scene, or go \"close\" to the speaker")
        BEATS.append({**b, "t": max(0, round((t_ - (0.06 if i else 0)) * FPS)) / FPS})
    for b, after in zip(BEATS, BEATS[1:] + [{"t": DUR}]):
        b["end"] = after["t"]; long_ = b["end"] - b["t"]; who_ = f"beat at {b['t']:.1f} s ({b.get('scene') or b['show']})"
        if long_ < (1.1 if b.get("scene") and b["show"] not in PLAIN else 0.6):
            problems.append(f"FAIL {who_}: only {long_:.1f} s long, nobody can read it: join it with the next one")
        elif b["show"] in FACE + ("person",) and only_face(b["t"], b["end"]) > 12:
            problems.append(f"FAIL {who_}: {only_face(b['t'], b['end']):.1f} s of the same face. Show what is said, or go \"close\" and back to \"speaker\" at a new sentence")
        elif (only_face(b["t"], b["end"]) if b["show"] in FACE else long_) > (9 if b.get("scene") and b["show"] not in PLAIN else 8) and b["show"] != "screen":      # the screen zooms by itself
            problems.append(f"WARN {who_}: {long_:.1f} s without a new picture")
        s_, args_ = b.get("scene"), b.get("args") or {}
        if s_ and s_ not in SCENES and not C.get("scenes"):
            problems.append(f"FAIL {who_}: no such scene. The scenes: {', '.join(SCENES)}")
        for k in SCENES.get(s_, []):
            if args_.get(k) in (None, ""):
                problems.append(f"FAIL {who_}: \"{k}\" is missing in args")
        if s_ == "trend" and args_.get("shape", "even") not in ("even", "faster", "slower", "down"):
            problems.append(f"FAIL {who_}: shape is even, faster, slower or down")
        elif s_ == "trend" and args_.get("shape") in ("faster", "slower") and not args_.get("said"):
            problems.append(f"FAIL {who_}: a {args_['shape']} line says more than an even one: put the speaker's words for it in \"said\", or take \"even\"")
        cues = [args_.get("on"), args_.get("said") if s_ == "trend" else None] + [x.get("on") for k in ("items", "messages") for x in args_.get(k) or [] if isinstance(x, dict)] + [x.get(k) for x in (args_.get("aside"), args_.get("paper"), args_.get("to")) if isinstance(x, dict) for k in ("on",)]
        cues += [m["doc"].get("sign") for m in args_.get("messages") or [] if isinstance(m, dict) and m.get("doc")]
        if s_ == "chat" and b["show"] == "half":
            problems.append(f"FAIL {who_}: a chat needs the whole picture (\"show\": \"full\"): half of it cuts the second message")
        need = [(f"{k[:-1]} {i}", x) for k in ("items", "messages") if s_ in ("list", "collect", "chat") for i, x in enumerate(args_.get(k) or [], 1)] + [(k, args_[k]) for k in ("aside", "paper", "to") if isinstance(args_.get(k), dict)]
        for what, x in need:
            if not (isinstance(x, dict) and x.get("on")):
                problems.append(f"FAIL {who_}: {what} has no \"on\": the word that is said when it appears")
        for c in cues:
            if c and said_at(c, b["t"], b["end"]) is None:
                problems.append(f"FAIL {who_}: \"{c}\" is not said while the scene is on ({' '.join(x for x, t in said if b['t'] - 0.1 <= t < b['end'])})")
        files = [x for x in [args_, *[y for y in args_.get("items") or [] if isinstance(y, dict)]] if x.get("file")]
        for x in files:
            if not Path(x["file"]).exists() or not Path(x["file"]).with_suffix(".json").exists():
                problems.append(f"FAIL {who_}: {x['file']} has no licence file beside it. Get pictures with pictures.py, also your own (--own)")
        spoken_ = " ".join(x for x, _ in said); digits = lambda v: re.sub(r"\D", "", str(v))
        for v in set(re.findall(r"\d+(?:[.,]\d+)*", json.dumps({k: v for k, v in args_.items() if k not in ("url", "file", "source", "title", "sec", "y", "from", "to", "items", "messages", "many") or s_ != "article" and k == "title" or s_ == "trend" and k in ("from", "to")}, ensure_ascii=False))):
            if digits(v) and digits(v) not in digits(spoken_):
                problems.append(f"WARN {who_}: the number {v} is drawn but not said")
    face_ = sum(b["end"] - b["t"] for b in BEATS if b["show"] != "full") / DUR
    if face_ < 0.35 and not SCREEN:
        problems.append(f"WARN the speaker is in view for only {face_:.0%} of the clip: people stay for a person")
    if len({b.get("scene") for b in BEATS if b.get("scene")}) < 2 and DUR > 20 and not SCREEN and not PLAY:
        problems.append("WARN fewer than two kinds of pictures in this clip")
    run_ = None                     # "speaker" and "close" one after the other are still only the face
    for b in BEATS + [{"show": "", "t": DUR}]:
        if b["show"] in FACE and not b.get("scene"):
            run_ = b["t"] if run_ is None else run_
        elif run_ is not None:
            if only_face(run_, b["t"]) > 16 and not SCREEN:
                problems.append(f"FAIL {only_face(run_, b['t']):.0f} s of only the speaker ({run_:.1f} to {b['t']:.1f} s): show what is said there "
                                "(a name, a number, a list, a headline), take a shorter stretch, or the reserve pick")
            run_ = None
NAMED = {"port", "version", "v", "model", "localhost", "build", "error", "code", "http", "https", "api", "gpt", "iphone", "windows", "macos", "python", "node", "ios", "android"}
for i, w in enumerate(inside):      # the transcript writes some numbers as amounts: "5,000 port" is port 5000
    j = i + 1 if re.fullmatch(r"\d{1,3}", w["w"]) and re.fullmatch(r",\d{3}[.,!?]?", (inside[i + 1:i + 2] or [{"w": ""}])[0]["w"]) else i
    num = "".join(x["w"] for x in inside[i:j + 1])
    near = {re.sub(r"\W", "", x["w"].lower()) for x in inside[max(0, i - 1):i] + inside[j + 1:j + 2]}
    key = " ".join(x["w"] for x in inside[i:j + 1]).lower().strip(".,!?")
    if re.fullmatch(r"\d{1,3}(,\d{3})+[.,!?]?", num) and near & NAMED and not any(f'"{key}"' in x for x in problems):
        problems.append(f"WARN \"{key}\" at {w['os']:.1f} s, next to \"{' / '.join(sorted(near & NAMED))}\": a port, version or model number has "
                        f"no comma. Check it, then \"fix\": {{\"{key}\": \"{num.strip('.,!?').replace(',', '')}\"}}")
for a, b in LOST:                   # the captions would have a hole here
    if not C.get("no_words"):
        problems.append(f"FAIL a voice or laughter of {b - a:.1f} s has no words in the transcript (at {cut.out_time(a):.1f} s of the clip): another language, or "
                        f"people who speak at once. Take other edges. When the clip says the same without it: \"skip\": [{{\"at\": {a}}}]. Is it laughter: \"no_words\": \"laughter\"")
if PLAY and SCREEN:
    problems.append("FAIL a trailer or a recap works with people only: the moments of a shared screen need the steps between them")
for n_, p_ in enumerate(C.get("parts") or []):
    if isinstance(p_, dict) and p_.get("label") and not 1 <= amount(p_["label"]) <= 6:
        problems.append(f"FAIL part {n_ + 1}: the label has {amount(p_['label'])} words (1 to 6)")
    if isinstance(p_, dict) and p_.get("label") and PLAY:
        t0_ = max(PART_AT[n_] + 0.1, 3.7 if C.get("hook") and not (BEATS and BEATS[0]["show"] in ("half", "full")) else 0.0); t1_ = min(t0_ + 3.0, (PART_AT + [DUR])[n_ + 1] - 0.1)
        seen_ = t1_ - t0_ - sum(max(0.0, min(b["end"], t1_) - max(b["t"], t0_)) for b in BEATS if b["show"] in ("half", "full"))
        if seen_ < 1.5:
            problems.append(f"FAIL part {n_ + 1}: its label is in view for {max(0, seen_):.1f} s (a picture or the hook stands there): start the picture later")
if CARD_ and (not CARD_.get("title") or not 1.5 <= END_S <= 4):
    problems.append("FAIL end_card needs a title, and 1.5 to 4 seconds")
if PLAY and not CARD_:
    problems.append("FAIL a trailer or a recap ends on an end_card: the name of the recording, who is in it and where to see all of it")
if not (BRAND.look.get("type") or {}).get("set"):
    problems.append("FAIL the look has no type set: pick one as Fonts says and write it into look.json, "
                    "\"type\": {\"set\": \"clean\", \"why\": \"...\"}; every clip and tutorial of the brand then uses it")
if layout == "person" and not any(b["show"] == "screen" for b in BEATS):
    problems.append("FAIL person shows the speaker large and brings the screen in when the result is on it: "
                    "add beats, {\"at\": \"<words>\", \"show\": \"screen\"} and back to \"person\"")
if (layout == "person" or any(b["show"] == "person" for b in BEATS)) and 1000 / (1.5 * L["facecam"][2]) > 4.7:
    problems.append(f"FAIL the camera picture is too small to show the speaker large ({1000 / (1.5 * L['facecam'][2]):.1f} times): use pip, stack or center")
if PLAN:
    print(f"{DUR:.1f} s, {layout}, {len(cut.parts)} part(s)" + (f", music {MUSIC['title']} from {MUSIC['from']:.0f} s, {MUSIC['under']} dB under the voice" if MUSIC else ", no music"))
    for n_, t_ in enumerate(PART_AT if PLAY else []):
        p_ = C["parts"][n_]; print(f"{t_:5.1f}  part {n_ + 1} starts" + (f", label \"{p_['label']}\"" if isinstance(p_, dict) and p_.get("label") else ""))
    for b in BEATS or [{"t": 0, "end": DUR, "show": "screen" if SCREEN else "speaker"}]:
        print(f"{b['t']:5.1f} to {b['end']:5.1f}  {b['show']:8}{b.get('scene') or '':9}| {' '.join(w['w'] for w in inside if b['t'] - 0.02 <= w['os'] < b['end'] - 0.02)}")
    for p in PAGES if layout in ("face", "shots") else []:
        for a, b in [(max(p["from"], a), min(p["to"], b)) for a, b in ranges if min(p["to"], b) - max(p["from"], a) > 0.3]:
            print(f"{cut.out_time(a):5.1f} to {cut.out_time(b):5.1f}  a page lies over the picture: the clip shows the page above and the speaker below, also in speaker and close")
    for t0, t1, sp in cut.waits:
        print(f"{t0:5.1f} to {t1:5.1f}  a silent wait of {(t1 - t0) * sp:.0f} s plays {sp} times faster")
    nums = [i for i, w in enumerate(inside) if re.search(r"\d", w["w"])]
    if nums:
        print("numbers in the captions, check each against the screen or the recording (a wrong one goes into fix): "
              + "; ".join(f"{' '.join(x['w'] for x in inside[max(0, i - 1):i + 2])} ({inside[i]['os']:.1f} s)" for i in nums[:15]))
    bare = lambda s: re.sub(r"[^\w%$]+", "", s.lower())
    for a, b, ours, theirs in T.get("differ") or []:
        here = [w for w in inside if a - 0.05 <= w["s"] and w["e"] <= b + 0.05]
        if here and bare("".join(w["w"] for w in here)) == bare(ours):
            print(f"two transcripts differ at {here[0]['os']:.1f} s: the captions say \"{ours}\", YouTube hears \"{theirs}\". Take the one that makes sense (into fix)")
for x in problems:
    print(x)
if PLAN or any(x.startswith("FAIL") for x in problems):
    print("PLAN FAIL" if any(x.startswith("FAIL") for x in problems) else "PLAN OK"); sys.exit(1 if any(x.startswith("FAIL") for x in problems) else 0)

STYLE = C.get("style") or "brand"
if STYLE not in ("brand", "light", "glass", "headline"):
    sys.exit(f"unknown style {STYLE!r}: brand, light, glass or headline")

N = int(round(DUR * FPS)); src_times, stand = cut.frames(FPS, shots)


def panel(w, h):
    """The place (x, y, w, h) of a whole picture in the middle of the phone: as wide as the phone, but never so high that the hook or the captions lose their room."""
    high = int(round(W * h / w)) // 2 * 2
    if high <= 1250:
        return 0, max(430, (H - high) // 2 - 70), W, high
    wide = int(W * 1250 / high) // 2 * 2; return (W - wide) // 2, 340, wide, 1250


PANEL_X, PANEL_W = 0, W


def drawings():
    """{shot number: (part of the picture, place on the phone)} for the shots that show a drawing with empty ground around it: larger than the whole picture."""
    out, run = {}, []
    for i, s in enumerate(KINDS + [{"kind": "end"}]):
        if s["kind"] == "whole":
            lo, hi = max(s["from"], FIRST), min(s["to"], LAST); w_ = 480; h_ = round(SRC_H * w_ / SRC_W); fh_ = round(FULL_H * w_ / SRC_W)
            raw = subprocess.run(["ffmpeg", "-v", "fatal", "-ss", f"{lo + 0.1:.3f}", "-t", f"{max(0.3, hi - lo - 0.2):.3f}", "-i", C["source"], "-vf", f"fps=2,scale={w_}:{fh_}:flags=area",
                                  "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
            g = np.frombuffer(raw[:len(raw) // (w_ * fh_) * w_ * fh_], np.uint8).reshape(-1, fh_, w_)[:, :h_]; run.append((i, g))
            continue
        found = [(n_, content(g)) for n_, g in run if len(g)]; run = []
        if not found or any(c is None for _, c in found):
            continue
        r = SRC_W / 480; x0, y0 = min(c[0] for _, c in found) * r, min(c[1] for _, c in found) * r        # one window for all steps of the drawing
        x1, y1 = max(c[0] + c[2] for _, c in found) * r, max(c[1] + c[3] for _, c in found) * r
        cw = min(SRC_W, max((x1 - x0) + 0.08 * SRC_W, (y1 - y0) * 1.04 * W / 1000, 0.45 * SRC_W)); high = int(min(1000, SRC_H * W / cw)) // 2 * 2; ch = high * cw / W
        if cw <= 0.85 * SRC_W and y1 - y0 <= ch:
            box = (min(max(0, (x0 + x1 - cw) / 2), SRC_W - cw), min(max(0, (y0 + y1 - ch) / 2), SRC_H - ch), cw, ch)
            out.update({n_: (box, (max(430, (H - high) // 2 - 70), high)) for n_, _ in found})
    return out

# ---------- 3. The window on the speaker ----------
CAP_PERSON = None                               # where captions go over the speaker's card (screen layouts with a camera)
path, camera_cuts, boxes, brow, chin = [], 0, [], [], []      # brow and chin: their height on the screen, for the hook and the captions
zooms = closer_at(inside, DUR) if layout in ("face", "shots") and H / SRC_H <= SOFT else []
if layout == "face":
    path, about = follow_face(C["source"], faces, shots, src_times, (SRC_W, SRC_H), FIRST, LAST, zooms)
    brow, chin, camera_cuts, blur = about["brow"], about["chin"], about["cuts"], about["enlarged"]
    CAP_Y = int(min(1430, max(1290, max(chin) + 110)))      # under the chin, above the platform's buttons
elif layout == "shots":
    SHOT = shot_of_frames(C["source"], ranges, cut.speed, src_times, KINDS); one = [i for i, s in enumerate(KINDS) if s["kind"] == "one"]
    path, about = follow_face(C["source"], faces, shots, src_times, (SRC_W, SRC_H), FIRST, LAST, zooms, [(s["from"], s["to"]) for s in KINDS if s.get("far")]); camera_cuts = sum(x != y for x, y in zip(SHOT, SHOT[1:]))
    told_at = [sum(1 for s in KINDS[1:] if t >= s["from"] - 1e-6) for t in src_times]       # a change that moved by a frame takes the window of its own shot
    for k in [k for k in range(N) if told_at[k] != SHOT[k]]:
        path[k] = path[min((j for j in range(N) if told_at[j] == SHOT[k]), key=lambda j: abs(j - k), default=k)]
    face_at = {t: (b, c) for t, b, c in zip(about["from"], about["brow"], about["chin"])}; mine = [face_at.get(KINDS[i]["from"], (300, 1180)) for i in one]
    HALF_TILE = {i: [person(s["duo"], j, W, H // 2) for j in (0, 1)] for i, s in enumerate(KINDS) if s["kind"] == "two"}
    PANEL_X, PANEL_Y, PANEL_W, PANEL_H = panel(SRC_W, SRC_H)
    CAP_Y = int(min(1430, max(1290, max([c for _, c in mine] or [0]) + 110))) if not TALL or one else 1430; DRAWING = {} if TALL else drawings()
    # The hook lies over the first shots: over the hair of one person or of the upper one of two, or in the room over a whole picture.
    for i in sorted({SHOT[k] for k in range(min(N, int(3.6 * FPS)))}):
        s = KINDS[i]; tile = HALF_TILE[i][0] if s["kind"] == "two" else None
        brow.append(face_at.get(s["from"], (300, 0))[0] if s["kind"] == "one" else 520 if TALL else PANEL_Y - 20 if s["kind"] == "whole"
                    else (s["duo"]["faces"][0][1] + 0.14 * s["duo"]["faces"][0][3] - tile[1]) * (H // 2) / tile[3])
    blur = max([H / path[k][3] for k in range(N) if KINDS[SHOT[k]]["kind"] == "one"] + [H // 2 / b[3] for t in HALF_TILE.values() for b in t] + [max(W / SRC_W, H / SRC_H) if TALL else PANEL_W / SRC_W])
elif SCREEN:
    SAMPLES = screens.samples(C["source"], ranges, (SRC_W, SRC_H))
    area = screens.area_of(SAMPLES, L.get("stage"), L.get("caption_band"), (SRC_W, SRC_H))
    erase = None; PANEL_H = int(round(W * area[3] / area[2])) // 2 * 2
    if CAM:
        own = np.median(np.array(_in), axis=0) if _in else np.array(L["facecam"], float)
        *cam, sure = screens.camera_window(screens.spread(C["source"], L["duration"], (SRC_W, SRC_H)), own, (SRC_W, SRC_H))
        if screens.plain_around(SAMPLES, cam, (SRC_W, SRC_H)):
            erase = screens.WithoutCamera(cam, (SRC_W, SRC_H))
    keys = screens.plan(SAMPLES, area, L["activity"], L.get("moved"), shots, cut.out_time, cam if CAM and not erase else None, L.get("stage"), 0.8 if layout == "center" else 0.45); keys = screens.held(keys); path = screens.zoom_path(keys, N, FPS)
    PANEL_Y = 400 if layout == "stack" else 420
    if CAM:
        mx, my = int(0.05 * cam[2]), int(0.05 * cam[3]); cx_, cy_, cw_, ch_ = cam[0] + mx, cam[1] + my, cam[2] - 2 * mx, cam[3] - 2 * my      # inside round corners
        fx, fy, fw, fh = own
        inside_cam = lambda w_, h_, up: (min(max(fx + fw / 2 - w_ / 2, cx_), cx_ + cw_ - w_), min(max(fy + fh / 2 - up * h_, cy_), cy_ + ch_ - h_), w_, h_)
        # person: the camera picture large, in a card under the hook; as wide as the phone screen allows, no taller than the room
        CARD_W, room = W - 80, H - PANEL_Y - 330       # room: down to the platform's own text
        w_ = min(cw_, max(CARD_W / 4.2, ch_ * CARD_W / room)); CARD_H = int(min(room, CARD_W * ch_ / w_)) // 2 * 2      # taller: a narrower part, enlarged up to 4.2 times
        card_box = inside_cam(w_, w_ * CARD_H / CARD_W, 0.42); CARD = (40, PANEL_Y, CARD_W, CARD_H); card_big = CARD_W / w_
        CAP_PERSON = int(min(PANEL_Y + CARD_H - 100, max(PANEL_Y + (fy + fh - card_box[1]) * CARD_H / card_box[3] + 110, PANEL_Y + 0.62 * CARD_H)))
        if (layout == "person" or any(b["show"] == "person" for b in BEATS)) and card_big > 4.7:
            sys.exit(f"the camera picture is too small to show the speaker large ({card_big:.1f} times): use pip, stack or center")
        # pip: a round picture of the face under the captions that sit under the screen. It fills the room down to
        # 240 px over the bottom: the face stays above the platform's own text, the shoulders may go under it.
        cap_half = int({"glass": 86, "headline": 112, "light": 72}.get(STYLE, 78) * 1.02); dot_y = PANEL_Y + PANEL_H + 80 + cap_half + 24
        s_ = min(cw_, ch_, 2.4 * fh); dot_box = inside_cam(s_, s_, 0.47)
        DOT = int(max(360, min(540, H - 240 - dot_y, 3.4 * s_))) // 2 * 2      # enlarged at most 3.4 times, unless 360 px needs more
        DOT_AT = ((W - DOT) // 2, dot_y)
    if layout in ("person", "pip"):
        CAP_Y = PANEL_Y + PANEL_H + 80
        blur = max(W / min(v[1][2] for v in keys), DOT / dot_box[2], card_big if layout == "person" or any(b["show"] == "person" for b in BEATS) else 0)
    if layout == "stack":
        top_ = PANEL_Y + PANEL_H; asp = W / (H - top_); w_ = min(cw_, ch_ * asp)
        if W / w_ <= 4.7:                       # the speaker fills the rest of the phone screen
            CAMERA = (0, top_, W, H - top_); CAP_Y = top_ + 66
        else:                                   # a very small camera: a picture of its own under the captions, not larger than it can bear
            asp = cw_ / ch_ if cw_ > 1.25 * ch_ else 1.0; w_ = min(cw_, ch_ * asp); cam_w = int(min(4.0 * w_, W - 80, (H - top_ - 150 - 180) * asp))      # a wide picture stays whole: a name is often written in it
            CAMERA = ((W - cam_w) // 2, top_ + 150, cam_w, int(cam_w / asp)); CAP_Y = top_ + 76
        h_ = w_ / asp; cam_box = (min(max(fx + fw / 2 - w_ / 2, cx_), cx_ + cw_ - w_), min(max(fy + fh / 2 - 0.56 * h_, cy_), cy_ + ch_ - h_), w_, h_)
        blur = CAMERA[2] / w_
    elif layout == "center":
        PANEL_X, PANEL_Y, PANEL_W, PANEL_H = panel(area[2], area[3]); CAP_Y = PANEL_Y + PANEL_H + 84; blur = PANEL_W / min(v[1][2] for v in keys)
else:
    ALONE = max(H / person(duo, i, W, H)[3] for i in (0, 1)) <= 2.9 and C.get("people") != "both"      # sharp enough to fill the phone screen
    SIDE = []
    for (a, b), line in zip(ranges, who.speaking(C["source"], ranges, duo["faces"], (SRC_W, FULL_H), L["duration"])):
        SIDE += [line[min(len(line) - 1, int(k / FPS * who.FPS))] for k in range(int(round((b - a) * FPS)))]
    SIDE = (SIDE + SIDE[-1:] * N)[:N]; camera_cuts = sum(x != y for x, y in zip(SIDE, SIDE[1:]))
    # The listener's part is as high as their whole picture at full width, so no logo or name in it is cut.
    part_ = [int(min(800, max(560, W * p[3] / p[2]))) // 2 * 2 for p in duo["panels"]]
    want = [H // 2 if C.get("people") == "equal" else H - part_[1] if s == 0 else part_[0] for s in SIDE]; split = [float(want[0])]      # the line between the two people
    for y_ in want[1:]:
        split.append(split[-1] + (y_ - split[-1]) * 0.22)
    split = [int(round(y / 2)) * 2 for y in split]
    for i in (0, 1):
        tall = [H] if ALONE else [part_[i], H - part_[1 - i]]
        for h_ in tall:
            _, y_, _, ch = person(duo, i, W, h_); fy, fh = duo["faces"][i][1], duo["faces"][i][3]
            if i == 0 or ALONE:
                brow.append((fy + 0.14 * fh - y_) * h_ / ch); chin.append((fy + fh - y_) * h_ / ch)
            boxes.append(h_ / ch)
    brow = [min(brow)] * 2 if ALONE else [700, 700]; path = [(0.0, 0.0, float(SRC_W), float(SRC_H))] * N
    blur = max(boxes)
    CAP_Y = int(min(1430, max(1290, max(chin) + 110))) if ALONE else None       # None: on the line between the two people
if blur > SOFTEST and not SCREEN:               # the speaker is too small to fill the phone screen: show the whole picture in the middle
    print(f"{OUT.stem}: the speaker would be enlarged {blur:.1f} times, so the whole picture goes in the middle")
    again = Path(str(OUT) + ".center.clip.json"); json.dump({**C, "show_as": "center"}, open(again, "w"), indent=1)
    sys.exit(subprocess.run([sys.executable, "-I", __file__, str(again)]).returncode)

LEAN = [0.0] * N
if layout in ("face", "shots"):       # a speaker who leans out of the window takes it along, also when a "close" beat makes it smaller
    LEAN = lean(path, src_times, faces, shots, [1.3 if any(b["show"] == "close" and b["t"] <= k / FPS < b["end"] for b in BEATS) else 1.0 for k in range(N)], (SRC_W, SRC_H))
    if layout == "shots":
        LEAN = [v if KINDS[SHOT[k]]["kind"] == "one" and told_at[k] == SHOT[k] else 0.0 for k, v in enumerate(LEAN)]


def on_face(k, close=False):
    """The window on the one speaker at this frame."""
    x, y, w, h = nearer(path[k], close); return (min(max(x + LEAN[k], 0), SRC_W - w), y, w, h) if LEAN[k] else (x, y, w, h)


def lower_chin(t0, t1):
    """Two people, one above the other: how low the chin of the lower one comes in this time."""
    fy, fh = duo["faces"][1][1], duo["faces"][1][3]; low = [split[min(N - 1, int(t * FPS))] for t in np.arange(t0, t1, 0.1)]
    return max(y + (fy + fh - person(duo, 1, W, H - y)[1]) * (H - y) / person(duo, 1, W, H - y)[3] for y in low)


# ---------- 4. The hook ----------
hook = (C.get("hook") or "").strip()
HOOK_TOP, HOOK_S = 150, 3.6                     # under the platform's own buttons; on screen for the first seconds only
HOOK_Y = 1290 if layout == "duo" and not ALONE else 0      # two faces: the top is a face, so the hook goes on the lower person's chest


def fit_hook(maxw, sizes, rows, high, weight=None, lead=1.14):
    """The largest size whose lines fit the width, the rows and the height over the speaker's head."""
    for size in sizes:
        f = BRAND.font("title", size, weight); lines = wrap(hook, f, maxw)
        if len(lines) <= rows and max(f.getlength(x) for x in lines) <= maxw and size * lead * len(lines) <= high:
            break
    return f, lines, size, int(size * lead)


GROUND = None
if layout == "shots" or PAGES:                           # around a whole picture: its own blurred copy, dark, or bright in the light style
    GROUND = (np.array(mix(WHITE, PRIMARY, 0.06)[::-1], np.float32)[None, None, :], 0.42, 0.60) if STYLE == "light" else (np.array(mix(INK, PRIMARY, 0.2)[::-1], np.float32)[None, None, :] * 0.5, 0.50, 0.60)
if SCREEN:                                      # the ground around the screen: the recording itself, blurred, in the style's colours
    yy = np.linspace(0, 1, H)[:, None, None]; g0, g1 = [np.array(hexrgb(x)[::-1], np.float32) for x in (PAL["gradient"][0], PAL["gradient"][-1])]
    tint = {"brand": g0 * (1 - yy) + g1 * yy, "light": np.array(mix(WHITE, PRIMARY, 0.06)[::-1], np.float32)[None, None, :],
            "glass": np.array(mix(INK, PRIMARY, 0.2)[::-1], np.float32)[None, None, :] * 0.5, "headline": np.array(mix(INK, PRIMARY, 0.10)[::-1], np.float32)[None, None, :]}[STYLE]
    GROUND = (tint, {"brand": 0.45, "light": 0.42, "glass": 0.50, "headline": 0.20}[STYLE], {"brand": 0.50, "light": 0.60, "glass": 0.60, "headline": 0.80}[STYLE])
ON_LIGHT = SCREEN and (STYLE == "light" or STYLE == "brand" and lum(PRIMARY) > 0.62)

HOOK = None
if hook and SCREEN:                             # over the screen, for the whole clip: that place is empty
    im = Image.new("RGBA", (W, PANEL_Y), (0, 0, 0, 0)); d = ImageDraw.Draw(im); big = STYLE == "headline"
    fh, lines, size, lh = fit_hook(980, (118, 108, 98, 88, 80, 72, 64, 56) if big else (92, 84, 76, 68, 60, 52), 3 if big else 2, PANEL_Y - 150, 800 if big else None, 1.08)
    y_ = 130 + (PANEL_Y - 150 - lh * len(lines)) // 2
    for j, text in enumerate(lines):
        fh.draw(im, (50 if big else (W - fh.getlength(text)) / 2, y_ + j * lh), text,
                (INK if ON_LIGHT else ACCENT if big and j == len(lines) - 1 and len(lines) > 1 else WHITE) + (255,))
    HOOK = as_layer(im); HOOK_S = DUR + 1
elif hook:
    room = max(190.0, min(brow[0] if layout == "duo" else min(brow), 700) - HOOK_TOP)     # it may cover hair, never the eyes
    im = Image.new("RGBA", (W, 1100), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if STYLE in ("brand", "light"):
        fh, lines, size, lh = fit_hook(840, (86, 78, 70, 62, 56, 50), 3, room - 60)
        wide = max(fh.getlength(x) for x in lines); bw_, bh_ = int(wide + 88), lh * len(lines) + 52; x_ = (W - bw_) // 2
        d.rounded_rectangle((x_, HOOK_TOP + 12, x_ + bw_, HOOK_TOP + 12 + bh_), 34, fill=(0, 0, 0, 120)); im = im.filter(ImageFilter.GaussianBlur(12)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((x_, HOOK_TOP, x_ + bw_, HOOK_TOP + bh_), 34, fill=(WHITE if STYLE == "light" else PRIMARY) + (255,))
        for j, text in enumerate(lines):
            fh.draw(im, ((W - fh.getlength(text)) / 2, HOOK_TOP + 24 + j * lh), text, (INK if STYLE == "light" else WHITE if lum(PRIMARY) < 0.62 else INK) + (255,))
    else:
        big = STYLE == "headline"
        fh, lines, size, lh = fit_hook(980, (132, 120, 108, 96, 86, 76, 66, 58) if big else (92, 84, 76, 68, 60, 52), 4 if big else 3, room, 800, 1.06 if big else 1.14)
        high = HOOK_TOP + lh * len(lines)
        shade = np.zeros((1100, W, 4), np.uint8); fall = np.clip(1 - (np.arange(1100) - high * 0.55) / (high * 0.75), 0, 1) ** 1.2
        shade[..., 3] = (fall * (205 if big else 120)).astype(np.uint8)[:, None]; im = Image.fromarray(shade, "RGBA"); sh = Image.new("RGBA", im.size, (0, 0, 0, 0)); ds = ImageDraw.Draw(sh)
        at = [(50 if big else (W - fh.getlength(t)) / 2, HOOK_TOP + j * lh) for j, t in enumerate(lines)]
        for (x_, y_), text in zip(at, lines):
            fh.draw(sh, (x_ + 2, y_ + 5), text, (0, 0, 0, 220), 8, (0, 0, 0, 130))
        im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(12))); d = ImageDraw.Draw(im)
        for j, ((x_, y_), text) in enumerate(zip(at, lines)):
            fh.draw(im, (x_, y_), text, (ACCENT if big and j == len(lines) - 1 and len(lines) > 1 else WHITE) + (255,))
    HOOK = as_layer(im)

# ---------- 4b. Labels: a few words at the top when a new part starts, or "Part 2 of 3" all the time ----------
LABELS = []                                     # (from, to, y, colours, how much they cover)


def label_layer(text):
    """One or two short lines on a small plate, at the hook's place, over hair at most. The plate follows the style."""
    room = 180.0 if HOOK_Y else max(120.0, min(min(brow) if brow else 700, 700) - HOOK_TOP); plate = {"brand": PRIMARY, "light": WHITE}.get(STYLE, mix(INK, PRIMARY, 0.10))
    for size in (58, 52, 46, 40):
        f = BRAND.font("title", size); lines = wrap(text, f, 860)
        if len(lines) <= 2 and max(f.getlength(x) for x in lines) <= 860 and size * 1.16 * len(lines) + 36 <= room:
            break
    lh = int(size * 1.16); bw_, bh_ = int(max(f.getlength(x) for x in lines) + 64), lh * len(lines) + 36; x_ = (W - bw_) // 2
    im = Image.new("RGBA", (W, bh_ + 60), (0, 0, 0, 0)); ImageDraw.Draw(im).rounded_rectangle((x_, 28, x_ + bw_, 28 + bh_), 26, fill=(0, 0, 0, 120)); im = im.filter(ImageFilter.GaussianBlur(10))
    ImageDraw.Draw(im).rounded_rectangle((x_, 20, x_ + bw_, 20 + bh_), 26, fill=plate + (255 if STYLE in ("brand", "light") else 225,))
    for j, line in enumerate(lines):
        f.draw(im, ((W - f.getlength(line)) / 2, 20 + 16 + j * lh), line, (INK if lum(plate) > 0.62 else WHITE) + (255,))
    return as_layer(im)


def label_y(t0, t1):
    """Where a label lies: at the top. Two people: the large one keeps their face. The upper one is large: at the top, over the forehead.
    The lower one is large, or both are equal: under the chin of the lower one."""
    if not HOOK_Y or np.median(split[int(t0 * FPS):max(int(t0 * FPS) + 1, int(t1 * FPS))]) > 0.55 * H:
        return HOOK_TOP - 20
    return int(min(1540, max(1290, lower_chin(t0, t1) + 20)))


free_ = HOOK_S + 0.1 if hook and not (BEATS and BEATS[0]["show"] in ("half", "full")) else 0.0          # the hook has this place first
for n_, t_ in enumerate(PART_AT):
    p_ = (C.get("parts") or [{}])[n_]; text = (p_.get("label") if isinstance(p_, dict) else None) or ""
    if text:
        t0_ = max(t_ + 0.1, free_); t1_ = min(t0_ + 3.0, (PART_AT + [DUR])[n_ + 1] - 0.1); LABELS.append((t0_, t1_, label_y(t0_, max(t1_, t0_ + 0.1)), *label_layer(text)))
if C.get("badge") and not SCREEN:
    at_ = [free_]                               # two people: it changes its place when the other one becomes large
    if HOOK_Y:
        big_ = [y > 0.55 * H for y in split]; at_ += [k / FPS for k in range(1, N) if big_[k] != big_[k - 1] and k / FPS > free_ + 0.3]
    for a_, b_ in zip(at_, at_[1:] + [DUR]):
        LABELS.append((a_, b_, label_y(a_, b_), *label_layer(C["badge"])))


def lay_label(canvas, t):
    for t0, t1, y, rgb, al in LABELS:
        if t0 <= t < t1:
            al = al * min(1.0, (t - t0) / 0.2 + 0.05, (t1 - t) / 0.2); h_ = rgb.shape[0]
            canvas[y:y + h_] = canvas[y:y + h_] * (1 - al) + rgb * al


# ---------- 4c. The end card: the last picture, soft and dark, with the name of the recording ----------
def end_card():
    """The words of the end card as one layer: a small line, the name in large letters, a line under it."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im); rows = []
    for text, role, sizes, colour, most, gap in ((CARD_.get("over"), "caption", (52, 46, 40), WHITE, 2, 34), (CARD_["title"], "title", (124, 112, 100, 90, 80, 70, 60), WHITE, 4, 34), (CARD_.get("sub"), "caption", (56, 50, 44, 38), WHITE, 3, 0)):
        if not text:
            continue
        for size in sizes:
            f = BRAND.font(role, size); lines = wrap(text, f, 900)
            if len(lines) <= most and max(f.getlength(x) for x in lines) <= 900:
                break
        rows.append((f, lines, int(size * 1.14), colour, gap))
    high = sum(lh * len(lines) + gap for _, lines, lh, _, gap in rows); y = (H - high) // 2 - 60; first = True
    for f, lines, lh, colour, gap in rows:
        if first and CARD_.get("over"):         # the small line stands on the brand's colour
            w_ = int(max(f.getlength(x) for x in lines)) + 64; ImageDraw.Draw(im).rounded_rectangle(((W - w_) // 2, y - 18, (W + w_) // 2, y + lh * len(lines) + 14), 26, fill=PRIMARY + (255,)); colour = INK if lum(PRIMARY) > 0.62 else WHITE; gap += 24
        first = False
        for line in lines:
            f.draw(im, ((W - f.getlength(line)) / 2, y), line, colour + (255,)); y += lh
        y += gap
    return as_layer(im)


# ---------- 5. Captions ----------
CAPS = Captions(BRAND, STYLE, inside, DUR, 92 if layout == "duo" and STYLE == "headline" else None, on_brand=SCREEN and STYLE == "brand" and not ON_LIGHT)

# ---------- 5b. Draw the scenes ----------
CREDITS = []


def told(v):
    """Every word and number a scene draws, and the title of each real picture."""
    if isinstance(v, dict):
        own_ = [json.load(open(Path(v["file"]).with_suffix(".json")))["title"]] if v.get("file") else []
        return own_ + [x for k, y in v.items() if k not in ("file", "on", "sign", "icon", "sec", "y", "from", "to") or isinstance(y, dict) or k == "to" and not isinstance(y, list) for x in told(y)]
    return [x for y in v for x in told(y)] if isinstance(v, list) else [] if isinstance(v, bool) else [str(v)]


DRAWN = [" | ".join(told(b.get("args") or {})) for b in BEATS]
if BEATS:
    def with_pictures(d):
        """Each {"file": ...} in a scene gets its size, its focus and the name of its maker from the file that pictures.py wrote."""
        for v in list(d.values()) if isinstance(d, dict) else d:
            if isinstance(v, (dict, list)):
                with_pictures(v)
        if isinstance(d, dict) and d.get("file"):
            f_ = Path(d["file"]).resolve(); about = f_.with_suffix(".json")
            if not f_.exists() or not about.exists():
                sys.exit(f"{d['file']}: no picture with its licence file")
            P_ = json.load(open(about)); w_, h_ = P_["size"]; fs = P_["faces"]; big = [f for f in fs if f[3] >= 0.5 * max(x[3] for x in fs)]
            focus = [sum(f[0] + f[2] / 2 for f in big) / len(big) / w_, sum(f[1] + f[3] / 2 for f in big) / len(big) / h_] if big else [0.5, 0.5]
            soft = work_ / f"soft-{f_.stem}.jpg"; cv2.imwrite(str(soft), cv2.GaussianBlur(cv2.resize(cv2.imread(str(f_)), (160, max(1, 160 * h_ // w_)), interpolation=cv2.INTER_AREA), (0, 0), 6))
            d.update(url=f_.as_uri(), soft=soft.resolve().as_uri(), w=w_, h=h_, credit=P_["credit"]); d.setdefault("focus", focus)
            if P_["licence"] != "own" and P_["page"] not in [c["page"] for c in CREDITS]:
                CREDITS.append({k: P_[k] for k in ("title", "by", "licence", "page")})

    css = lambda c: "#%02x%02x%02x" % tuple(c); g0_, g1_ = (hexrgb(PAL["gradient"][i]) for i in (0, -1)) if PAL.get("gradient") else (PRIMARY, mix(PRIMARY, INK, 0.35))
    work_ = Path(str(OUT) + ".scenes"); shutil.rmtree(work_, ignore_errors=True); work_.mkdir(parents=True); jobs = []
    for i, b in enumerate(BEATS):
        if not b.get("scene"):
            continue
        b["dir"] = str(work_ / f"{i:02d}"); args_ = dict(b.get("args") or {})
        if b["show"] in FACE and layout == "duo" and not ALONE:
            # a name tag lies under the chin of the lower person, and over the buttons of the app
            args_.setdefault("y", int(min(1580, max(1500, lower_chin(b["t"], b["end"]) + 120))))
        elif b["scene"] == "tag" and b["show"] in FACE and layout in ("face", "shots") and not TALL:
            # over the hair at most: when the eyes stand as high as the tag, it goes under the caption
            eyes = [(f[1] + 0.14 * f[3] - box[1]) * H / box[3] for k_ in range(int(b["t"] * FPS), min(N, int(b["end"] * FPS)), 6) for box in [on_face(k_, b["show"] == "close")]
                    for f in [min(((abs(t - src_times[k_]), f) for t, f in faces if f), key=lambda x: x[0], default=(9, None))] if f[0] < 0.6 for f in [f[1]]]
            if eyes and min(eyes) < 300 + 86 + 12 or HOOK and b["t"] < HOOK_S:      # the hook has the place at the top
                args_.setdefault("y", min(1610, CAP_Y + 210))
        with_pictures(args_)
        jobs.append({"dir": b["dir"], "scene": b["scene"], "args": args_, "w": W, "h": H // 2 if b["show"] == "half" else H, "dur": b["end"] - b["t"], "clear": b["show"] in PLAIN,
                     "words": [[p, round(t - b["t"], 3)] for p, t in said if b["t"] - 0.1 <= t < b["end"]]})
    ttf = lambda role: str(BRAND.font_file(role)[0]); drawn_ = json.dumps([j["args"] for j in jobs], ensure_ascii=False)
    more_ = [{"for": name, "file": str(file), "letters": letters} for name, role in (("Display", "title"), ("Body", "caption")) for file, letters in noto_for(drawn_, ttf(role))]      # letters the brand's font does not have
    json.dump({"fps": FPS, "fonts": {"Display": ttf("title"), "Body": ttf("caption")}, "more": more_, "own": C.get("scenes"), "scenes": jobs,
               "colours": {"accent": css(ACCENT), "accent2": css(PRIMARY), "ink": css(mix(INK, PRIMARY, 0.06)), "ink2": css(mix(INK, PRIMARY, 0.34)), "paper": "#FFFFFF", "warm1": css(g0_), "warm2": css(g1_)}}, open(work_ / "jobs.json", "w"))
    if jobs and subprocess.run(["node", str(Path(__file__).with_name("scenes") / "draw.mjs"), str(work_ / "jobs.json")]).returncode:
        sys.exit("the scenes were not drawn")
    if not SCREEN and (BEATS[0]["show"] not in FACE or BEATS[0].get("scene") and not (BEATS[0]["scene"] == "tag" and layout in ("face", "shots") and not TALL)):
        HOOK = None                             # the first scene is the opening (over a screen the hook is the title of the whole clip)

CAPS.break_at([b["t"] for b in BEATS] + cut.starts)      # a new picture or a new part starts a new caption line
HALF = H // 2


def beat_at(t):
    return next((b for b in reversed(BEATS) if t >= b["t"] - 1e-6), None)


def blurred(frame):
    """The ground around a picture that does not fill the phone screen: its own middle, very soft, in the style's colour."""
    tint, keep, cover = GROUND; cw_ = min(SRC_W, SRC_H * 9 // 16); x_ = (SRC_W - cw_) // 2
    soft = cv2.resize(cv2.GaussianBlur(cv2.resize(frame[:, x_:x_ + cw_], (68, 120), interpolation=cv2.INTER_AREA), (0, 0), 5), (W, H), interpolation=cv2.INTER_CUBIC)
    return soft.astype(np.float32) * keep + tint * cover


# A page over the picture: the whole page above, the speaker below in a window that leaves the page out. One window for each camera view.
PAGE_AT, PAGE_BOX, PAGE_CORNER = [None] * N, {}, {}
if PAGES and layout in ("face", "shots"):
    PAGES = [{**p, "at": exact(C["source"], p, (SRC_W, SRC_H), FPS)} for p in PAGES]
    for k, t in enumerate(src_times):
        i_ = next((i for i, p in enumerate(PAGES) if p["at"][0] - 0.01 <= t < p["at"][1] - 0.01), None)
        if i_ is None or layout == "shots" and KINDS[SHOT[k]]["kind"] != "one":
            continue
        key = (i_, sum(1 for s in shots if t >= s))
        if key not in PAGE_BOX:
            lo_, hi_ = max([s for s in shots if s <= t] + [0]), min([s for s in shots if s > t] + [1e9])
            seen_ = [b for u, b in faces if b and lo_ <= u < hi_ and abs(u - t) < 30 and b[2] * b[3] >= BIG and PAGES[i_]["at"][0] - 8 < u < PAGES[i_]["at"][1] + 8]
            x_, y_ = [float(np.median([b[j] + b[j + 2] / 2 for b in seen_])) for j in (0, 1)] if seen_ else (path[k][0] + path[k][2] / 2, 0.35 * SRC_H)
            PAGE_BOX[key] = above_or_beside(PAGES[i_]["box"], x_, y_, W, H - HALF, (SRC_W, SRC_H), 2 * (float(np.percentile([b[1] + b[3] for b in seen_], 80)) - y_) if seen_ else 0.0)
            PAGE_CORNER[key] = PAGE_BOX[key] and corner(PAGES[i_]["box"], PAGE_BOX[key], (SRC_W, SRC_H))
        if PAGE_BOX[key]:
            PAGE_AT[k] = key
    blur = max([blur] + [(H - HALF) / b[3] for b in PAGE_BOX.values() if b])
    top_ = HOOK_Y + int(np.where(HOOK[1].max(axis=(1, 2)) > 0.05)[0].max()) + 24 if HOOK else 330


def with_page(frame, k):
    # Under the hook first; when the hook is gone it takes the room, in the middle of the upper half.
    x, y, w, h = PAGES[PAGE_AT[k][0]]["box"]; g_ = min(1.0, max(0.0, (k / FPS - HOOK_S) / 0.4)) if HOOK else 1.0; g_ = g_ * g_ * (3 - 2 * g_)
    s0, s1 = min(1000 / w, (HALF - 40 - top_) / h), min(1000 / w, 660 / h); s = s0 + (s1 - s0) * g_; w_, h_ = int(w * s), int(h * s); x_, y_ = (W - w_) // 2, int((HALF - 40 - h_) * (1 - g_) + ((HALF - h_) / 2 + 50) * g_)
    up = blurred(frame)[:HALF]; shade = np.zeros((HALF, W), np.float32); shade[y_:y_ + h_, x_:x_ + w_] = 0.5; up *= 1 - cv2.GaussianBlur(shade, (0, 0), 16)[..., None]
    up[y_:y_ + h_, x_:x_ + w_] = window(frame, (x, y, w, h), w_, h_) if s > 1 else shrink(frame, (x, y, w, h), w_, h_)
    return np.concatenate([up, by_page(frame, k)])


def by_page(frame, k):
    """The speaker without the page that lies over the picture, for the lower half."""
    part = PAGE_CORNER[PAGE_AT[k]]; return window(without_corner(frame, part) if part else frame, PAGE_BOX[PAGE_AT[k]], W, H - HALF).astype(np.float32)


def people_now(frame, k, close=False):
    """The people in the picture at this frame, without a scene. close: nearer to the one who speaks."""
    if PAGE_AT[k]:
        return with_page(frame, k)
    if layout == "shots":
        kind = KINDS[SHOT[k]]["kind"]
        if kind == "one":
            return window(frame, on_face(k, close), W, H).astype(np.float32)
        if kind == "two":
            return np.concatenate([window(frame, box, W, H // 2) for box in HALF_TILE[SHOT[k]]]).astype(np.float32)
        if TALL:
            h_ = min(SRC_H, SRC_W * H / W); w_ = h_ * W / H; return window(frame, ((SRC_W - w_) / 2, (SRC_H - h_) / 2, w_, h_), W, H).astype(np.float32)
        view = blurred(frame)
        if SHOT[k] in DRAWING:
            box, (y, h) = DRAWING[SHOT[k]]; view[y:y + h] = shrink(frame, box, W, h)
        else:
            view[PANEL_Y:PANEL_Y + PANEL_H, PANEL_X:PANEL_X + PANEL_W] = shrink(frame, (0, 0, SRC_W, SRC_H), PANEL_W, PANEL_H)
        return view
    if layout == "face":
        return window(frame, on_face(k, close), W, H).astype(np.float32)
    if ALONE:
        return window(frame, nearer(person(duo, SIDE[k], W, H), close), W, H).astype(np.float32)
    s = split[k]
    return np.concatenate([window(frame, nearer(person(duo, 0, W, s), close and SIDE[k] == 0), W, s), window(frame, nearer(person(duo, 1, W, H - s), close and SIDE[k] == 1), W, H - s)]).astype(np.float32)


# ---------- 6. Frames ----------
# OMA's approval card and its posts take files up to 10 MB: cap the bit rate so the clip with its sound stays under 9.6 MB.
RATE = int(min(6000, (9.4e6 * 8 / (DUR + END_S) - 170e3) / 1000))
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
                        "-r", str(FPS), "-i", "-", "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
                        "-maxrate", f"{RATE}k", "-bufsize", f"{RATE * 2}k",
                        "-pix_fmt", "yuv420p", str(OUT) + ".video.mp4"], stdin=subprocess.PIPE)
fsize = SRC_W * FULL_H * 3


if SCREEN:                                      # a soft shadow over and under the screen; round corners for a small camera picture
    d_ = np.concatenate([np.arange(26)[::-1], np.zeros(PANEL_H), np.arange(26)]) + 1; SHADE = (1 - (0.20 if STYLE == "light" else 0.40) / d_ ** 0.6)[:, None, None].astype(np.float32)
    if layout == "stack":
        m_ = np.full((CAMERA[3], CAMERA[2]), 255, np.uint8)
        if CAMERA[2] < W:
            m_ = np.asarray(Image.new("L", (CAMERA[2], CAMERA[3]), 0)).copy(); cv2.rectangle(m_, (40, 0), (CAMERA[2] - 41, CAMERA[3] - 1), 255, -1); cv2.rectangle(m_, (0, 40), (CAMERA[2] - 1, CAMERA[3] - 41), 255, -1)
            for c_ in ((40, 40), (CAMERA[2] - 41, 40), (40, CAMERA[3] - 41), (CAMERA[2] - 41, CAMERA[3] - 41)):
                cv2.circle(m_, c_, 40, 255, -1)
            m_ = cv2.GaussianBlur(m_, (3, 3), 0)
        CAMERA_MASK = m_.astype(np.float32)[..., None] / 255
    if CAM:                                     # the card of the person and the round picture, each with a soft shadow
        def soft_shape(w, h, r, pad=40):
            m_ = Image.new("L", (w * 4, h * 4), 0); ImageDraw.Draw(m_).rounded_rectangle((0, 0, w * 4 - 1, h * 4 - 1), r * 4, fill=255)
            m_ = np.asarray(m_.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
            sh_ = cv2.GaussianBlur(cv2.copyMakeBorder(m_, pad, pad, pad, pad, cv2.BORDER_CONSTANT), (0, 0), 16)
            return m_[..., None], np.roll(sh_, 12, axis=0)[..., None]
        CARD_MASK, CARD_SHADE = soft_shape(CARD_W, CARD_H, 44)
        DOT_MASK, DOT_SHADE = soft_shape(DOT, DOT, DOT // 2); RING_MASK, _ = soft_shape(DOT + 16, DOT + 16, (DOT + 16) // 2)
        RING = np.array((PRIMARY if STYLE == "light" else WHITE)[::-1], np.float32)

        def paste(canvas, pic, at, mask, shade, ring=None):
            x, y = at; h, w = mask.shape[:2]; p_ = (shade.shape[0] - h) // 2
            canvas[y - p_:y + h + p_, x - p_:x + w + p_] *= 1 - (0.55 if STYLE != "light" else 0.3) * shade
            if ring is not None:
                rm = RING_MASK; canvas[y - 8:y + h + 8, x - 8:x + w + 8] = canvas[y - 8:y + h + 8, x - 8:x + w + 8] * (1 - rm) + ring * rm
            canvas[y:y + h, x:x + w] = canvas[y:y + h, x:x + w] * (1 - mask) + pic * mask

k = 0; canvas = np.zeros((H, W, 3), np.float32); JOINS = {int(round(t * FPS)) for t in PART_AT[1:]}; SOFT_JOIN = 4; before = None
for (a, b), (early, late), sp in zip(ranges, stand, cut.speed):
    n = int(round((b - a) / sp * FPS))
    if early:                                   # the first picture after the camera change, from the start of the range
        still_ = subprocess.run(["ffmpeg", "-v", "fatal", "-ss", f"{early + 0.06:.3f}", "-i", C["source"], "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True).stdout
    dec = subprocess.Popen(["ffmpeg", "-v", "fatal", "-ss", f"{a:.3f}", "-i", C["source"], "-t", f"{b - a + 0.2:.3f}",
                            "-vf", f"fps={FPS / sp:.4f}", "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    last = None
    for j_ in range(n):
        if k >= N:
            break
        buf = dec.stdout.read(fsize); now_ = a + j_ * sp / FPS
        buf = still_ if early and now_ < early + 0.05 else b"" if late and now_ > late - 0.05 else buf
        frame = np.frombuffer(buf, np.uint8).reshape(FULL_H, SRC_W, 3)[:SRC_H] if len(buf) == fsize else last
        last = frame; t_out = k / FPS
        if k in JOINS:                          # two far-apart moments meet: a very short dissolve, so that it does not look like a fault
            before, joint = canvas.copy(), k
        beat = beat_at(t_out); pic = None
        if beat and beat.get("scene"):
            i_ = min(int(round((t_out - beat["t"]) * FPS)), len(os.listdir(beat["dir"])) - 1)
            pic = cv2.imread(f"{beat['dir']}/{i_:05d}.{'png' if beat['show'] in PLAIN else 'jpg'}", cv2.IMREAD_UNCHANGED).astype(np.float32)
        if SCREEN:
            show = beat["show"] if beat else "person" if layout == "person" else "screen"
            if show == "full":
                canvas = pic
            else:
                canvas = blurred(frame)
                if show == "person":
                    paste(canvas, window(frame, card_box, CARD_W, CARD_H).astype(np.float32), CARD[:2], CARD_MASK, CARD_SHADE)
                else:
                    canvas[PANEL_Y - 26:PANEL_Y + PANEL_H + 26, PANEL_X:PANEL_X + PANEL_W] *= SHADE
                    canvas[PANEL_Y:PANEL_Y + PANEL_H, PANEL_X:PANEL_X + PANEL_W] = shrink(erase(frame) if erase else frame, path[k], PANEL_W, PANEL_H)
                    if layout == "stack":
                        x, y, w, h = CAMERA; cam_pic = window(frame, cam_box, w, h).astype(np.float32)
                        canvas[y:y + h, x:x + w] = canvas[y:y + h, x:x + w] * (1 - CAMERA_MASK) + cam_pic * CAMERA_MASK
                    elif CAM:
                        paste(canvas, window(frame, dot_box, DOT, DOT).astype(np.float32), DOT_AT, DOT_MASK, DOT_SHADE, RING)
                if pic is not None:
                    al = pic[..., 3:] / 255; canvas = canvas * (1 - al) + pic[..., :3] * al
        elif layout in ("face", "duo", "shots"):
            if beat and beat["show"] == "full":
                canvas = pic
            elif beat and beat["show"] == "half":
                canvas = np.concatenate([pic, by_page(frame, k) if PAGE_AT[k] else window(frame, both_box(KINDS[SHOT[k]], (SRC_W, SRC_H)) if layout == "shots" and KINDS[SHOT[k]]["kind"] != "one" else half_box(path[k], (SRC_W, SRC_H)) if layout in ("face", "shots") else person(duo, SIDE[k], W, H - HALF), W, H - HALF).astype(np.float32)])
            else:
                canvas = people_now(frame, k, bool(beat) and beat["show"] == "close")
                if pic is not None:
                    al = pic[..., 3:] / 255; canvas = canvas * (1 - al) + pic[..., :3] * al
        if HOOK and t_out < HOOK_S and not (beat and beat["show"] in ("full", "half")):      # a scene takes the hook's place
            rgb, al = HOOK; al = al * min(1.0, (HOOK_S - t_out) / 0.3); h_ = min(rgb.shape[0], H - HOOK_Y)
            canvas[HOOK_Y:HOOK_Y + h_] = canvas[HOOK_Y:HOOK_Y + h_] * (1 - al[:h_]) + rgb[:h_] * al[:h_]
        beat = beat_at(t_out)
        if C.get("captions") is not False and not (beat and beat.get("captions") is False):
            under_ = DRAWING.get(SHOT[k]) if layout == "shots" and (not beat or beat["show"] in FACE) and KINDS[SHOT[k]]["kind"] == "whole" else None
            CAPS.lay(canvas, t_out, HALF + 20 if PAGE_AT[k] and (not beat or beat["show"] in FACE) else max(CAP_Y, sum(under_[1]) + 84) if under_ else {"half": HALF + 20, "full": 1480, "person": CAP_PERSON}.get(beat["show"] if beat else "person" if layout == "person" else "", H // 2 + 20 if layout == "shots" and KINDS[SHOT[k]]["kind"] == "two" else CAP_Y or split[k] + 20))
        fz = next((sp_ for t0, t1, sp_ in cut.waits if t0 <= t_out < t1), None)
        if fz:
            rgb, al = CAPS.fast_badge(fz); y = (CAP_PERSON if beat and beat["show"] == "person" else CAP_Y or 1480) - rgb.shape[0] // 2
            canvas[y:y + rgb.shape[0]] = canvas[y:y + rgb.shape[0]] * (1 - al) + rgb * al
        lay = LABELS and not (beat and beat["show"] in ("full", "half"))
        if lay or before is not None:
            canvas = np.array(canvas, np.float32)       # a scene's own picture is not ours to write on
        if lay:
            lay_label(canvas, t_out)
        if before is not None:
            g_ = (k - joint + 1) / (SOFT_JOIN + 1); canvas = canvas * g_ + before * (1 - g_); before = None if k - joint + 1 >= SOFT_JOIN else before
        enc.stdin.write(canvas.clip(0, 255).astype(np.uint8).tobytes())
        k += 1
    dec.stdout.close(); dec.wait()
while k < N:
    enc.stdin.write(canvas.clip(0, 255).astype(np.uint8).tobytes()); k += 1
if END_S:
    rgb, al = end_card(); small = cv2.GaussianBlur(cv2.resize(canvas.clip(0, 255).astype(np.uint8), (W // 8, H // 8), interpolation=cv2.INTER_AREA), (0, 0), 9).astype(np.float32); tint = np.array(mix(INK, PRIMARY, 0.16)[::-1], np.float32)
    for j_ in range(int(round(END_S * FPS))):       # the ground moves a little, so that the picture never stands still
        z_ = 1.10 + 0.05 * j_ / FPS; w_, h_ = W / 8 / z_, H / 8 / z_
        ground = cv2.resize(cv2.getRectSubPix(small, (int(w_), int(h_)), (W / 16 + 1.2 * j_ / FPS, H / 16)), (W, H), interpolation=cv2.INTER_CUBIC) * 0.30 + tint * 0.62
        g_ = min(1.0, (j_ + 1) / 7); t_ = min(1.0, max(0.0, (j_ - 3) / 7)); shown = ground * (1 - al * t_) + rgb * al * t_
        enc.stdin.write((canvas * (1 - g_) + shown * g_).clip(0, 255).astype(np.uint8).tobytes())
enc.stdin.close(); enc.wait()

# ---------- 7. Sound: the same ranges, short fades at each cut, -14 LUFS ----------
write_sound(C["source"], ranges, cut.speed, DUR + END_S, str(OUT) + ".video.mp4", str(OUT), MUSIC, END_S)
if MUSIC:
    print(f"music: {MUSIC['title']} by {MUSIC['by']} from {MUSIC['from']:.0f} s, {MUSIC['under']} dB under the voice")
    if MUSIC.get("credit") or MUSIC["licence"] == "own":
        CREDITS.append({"kind": "music", "title": MUSIC["title"], "by": MUSIC["by"], "licence": MUSIC["licence"], "page": MUSIC.get("page"), "credit": MUSIC.get("credit")})
os.remove(str(OUT) + ".video.mp4")

json.dump({"layout": layout, "style": STYLE, "duration": round(DUR + END_S, 2), "speech_ends": round(DUR, 2) if END_S else None, "end_card": CARD_ or None, "badge": C.get("badge"),
           "joined": [{"at": round(t, 2), "from": round(cut.parts[PART_OF.index(n)][0], 2), "label": (C["parts"][n].get("label") if isinstance(C["parts"][n], dict) else None),
                       "said": " ".join(w["w"] for w in inside if t - 0.02 <= w["os"] < (PART_AT + [DUR + 1])[n + 1] - 0.02)} for n, t in enumerate(PART_AT)] if PLAY else None, "ranges": [[round(a, 2), round(b, 2)] + ([sp] if sp > 1 else []) for (a, b), sp in zip(ranges, cut.speed)],
           "captions": join([w["w"] for w in CAPS.shown]), "own_captions": OWN, "words": len(inside), "caption_groups": len(CAPS.groups),
           "people": round(people, 2), "enlarged": round(blur, 2), "camera_cuts": camera_cuts, "shots": [{"from": round(s["from"], 2), "to": round(s["to"], 2), "show": s["kind"]} for s in KINDS] if layout == "shots" else [],
           "pages": [[round(cut.out_time(max(a, p["at"][0])), 1), round(cut.out_time(min(b, p["at"][1])), 1)] for p in PAGES for a, b in ranges if min(b, p["at"][1]) > max(a, p["at"][0])] if any(PAGE_AT) else None,
           "closer_at": [round(t, 1) for t in zooms], "zooms": [{"t": round(t, 1), "view": [int(v) for v in view], "closer": round(area[2] / view[2], 2)} for t, view, _ in keys] if SCREEN else [],
           "fillers_cut": cut.cut_fillers, "fillers_left_in_sound": cut.kept_fillers,
           "speech_without_words": cut.unheard, "hook": hook, "start": C.get("start", FIRST), "end": C.get("end", LAST), "parts": cut.parts, "credits": CREDITS, "music": MUSIC and {k: MUSIC.get(k) for k in ("id", "title", "by", "licence", "credit", "from", "under")},
           "left_out": " ".join(w["w"] for w in words if C.get("start", 1e9) <= w["s"] and w["e"] <= C.get("end", 0) and not any(a <= (w["s"] + w["e"]) / 2 <= b for a, b in cut.parts)),
           "drawn": [{"said": " ".join(w["w"] for w in inside if b["t"] - 0.02 <= w["os"] < b["end"] - 0.02), "scene": b["scene"], "shows": DRAWN[i]} for i, b in enumerate(BEATS) if b.get("scene")],
           "beats": [{"t": round(b["t"], 2), "show": b["show"], "scene": b.get("scene")} for b in BEATS]},
          open(str(OUT) + ".json", "w"), indent=1)
print(f"{OUT}: {layout} {STYLE} {DUR:.1f} s, {len(ranges)} ranges, people {people:.0%}, enlarged {blur:.1f}x, "
      + (f"{len(keys) - 1} zooms, screen {area}" if SCREEN else f"{len(zooms)} size changes"))

# ---------- 8. The frame sheet: one picture from every beat, or one every 3 seconds ----------
times = [b["t"] + 0.75 * (b["end"] - b["t"]) for b in BEATS] if BEATS else [1.0 + 3 * i for i in range(int(DUR // 3))]
if BEATS:
    times = sorted([0.1] + times + [b["t"] + 0.3 * (b["end"] - b["t"]) for b in BEATS if b["end"] - b["t"] > 4])
times = sorted(times + [t + 1.2 for t in PART_AT[1:]] + ([DUR + 0.7 * END_S] if END_S else []))
cap_ = cv2.VideoCapture(str(OUT)); tiles = []
for t in times[:35 if PLAY else 20]:
    cap_.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap_.read()
    if ok:
        f = cv2.copyMakeBorder(cv2.resize(f, (270, 480), interpolation=cv2.INTER_AREA), 30, 0, 0, 0, cv2.BORDER_CONSTANT); cv2.putText(f, f"{t:.1f} s", (6, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2); tiles.append(f)
cols = 7; tiles += [np.zeros((510, 270, 3), np.uint8)] * (-len(tiles) % cols)
cv2.imwrite(str(OUT.with_suffix(".sheet.jpg")), np.vstack([np.hstack(tiles[i:i + cols]) for i in range(0, len(tiles), cols)]), [cv2.IMWRITE_JPEG_QUALITY, 88])
print(f"look at {OUT.with_suffix('.sheet.jpg')}")

"""The storyboard: what a video is made of, and every rule it has to keep, with messages that say how to fix a mistake.

Nothing here needs the network, a picture library or a render, so a storyboard is checked in a moment.
"""
import difflib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class Format:
    width: int
    height: int
    seconds: tuple
    scenes: int  # at least this many scenes
    types: int  # of at least this many different types
    photos: int  # showing at least this many different photos


VERTICAL = Format(1080, 1920, (10, 30), 5, 4, 3)
FORMATS = {"reel": VERTICAL, "short": VERTICAL, "youtube": Format(1920, 1080, (30, 180), 10, 6, 5)}


@dataclass(frozen=True)
class Kind:
    """One scene type: what it shows, what it is good for, and what it takes."""

    shows: str
    good_for: str
    photos: tuple = (1, 1)
    cut: bool = True  # its photos must have a clean cut-out
    words: int = 34  # characters
    more: int = 44  # characters of the second line; 0 when there is no room for one
    labels: str = ""  # "", "may" or "must": one short label per photo
    seconds: tuple = (1.8, 5.0)


KINDS = {
    "drop": Kind("the product falls on to a block, squashes, bounces, then hops on the beat", "an opening, a new product"),
    "closeup": Kind("the camera travels close over the product", "material, texture, a detail", (1, 2), cut=False),
    "slide": Kind("the product slides in past the camera and brakes", "speed, a new part of the story", (1, 2)),
    "swap": Kind("an edge sweeps across: product and set change colour together", "colours or versions of one product", (2, 4),
                 more=0, labels="may", seconds=(2.4, 6.0)),
    "duo": Kind("two products come in from opposite edges and fill the frame", "a pair, two ranges", (2, 2)),
    "pile": Kind("products drop in and pile up until the frame is full", "the whole range, plenty", (1, 6), more=0, seconds=(2.4, 5.0)),
    "photo": Kind("a whole photo fills the frame, its layers moving apart", "people, places, the product in use", cut=False),
    "clip": Kind("footage fills the frame", "somebody using the product, life around it", (0, 0), cut=False),
    "snap": Kind("the small parts on the product fly in and snap on one by one", "charms, buttons, add-ons", seconds=(2.4, 6.0)),
    "word": Kind("one huge word, the product passing behind and in front of it", "the one word to remember", words=11, more=30),
    "split": Kind("two halves, each growing in turn", "this or that, before choosing", (2, 2), words=26, more=0, labels="must",
                  seconds=(2.8, 6.0)),
    "step": Kind("something is done to the product: see action", "how-to steps", seconds=(2.8, 7.0)),
    "bands": Kind("one band of colour per product, sliding in one after another", "a list of three to five", (3, 5), words=26, more=0,
                  labels="may", seconds=(2.4, 6.0)),
    "float": Kind("the product floats between clouds", "light, soft, comfortable"),
    "end": Kind("the product large with the brand's mark and one line", "always the last scene, only there", more=26, seconds=(2.4, 5.0)),
}
ACTIONS = {
    "wash": "water, foam and mud rinsing off", "brush": "a brush scrubs the mud off", "wipe": "a cloth wipes the mud off",
    "dry": "drops dry in moving air and leaf shade", "avoid": "a hot sun is crossed out and shade comes over",
    "measure": "a ruler slides in under the product", "squeeze": "the product is pressed and springs back",
}
BOARD_FIELDS = ("format", "brand", "generated", "music", "scenes")
LABEL = 14  # characters
ON_SCREEN_TWICE = 2  # a scene type may come back this often in a short video (3 times in a long one, a step as often as needed)


def fields_of(kind):
    out = ["type", *(["clip", "start", "focus"] if kind == "clip" else ["photo"]), "words"]
    if KINDS[kind].more:
        out.append("more")
    if KINDS[kind].labels:
        out.append("labels")
    if kind == "step":
        out += ["action", "number"]
    return [*out, "seconds", "set"]


@dataclass
class Scene:
    type: str
    photos: list
    words: str
    seconds: float
    more: str = ""
    labels: list = field(default_factory=list)
    action: str = ""
    number: int = 0
    set: str = ""
    clip: str = ""  # one of the brand's videos by name, or a video file, beside the storyboard or with its whole path
    start: float = 0.0  # where in the clip the scene begins, in seconds
    focus: float = 0.5  # which part stays in a narrower frame: 0 its left edge, 1 its right edge


@dataclass
class Board:
    format: str
    brand: str
    music: str
    scenes: list

    @property
    def shape(self):
        return FORMATS[self.format]

    @property
    def seconds(self):
        return sum(s.seconds for s in self.scenes)


class Mistakes(Exception):
    """A storyboard that can't be made yet: `list` holds one plain sentence per mistake."""

    def __init__(self, mistakes):
        super().__init__("\n".join(mistakes))
        self.list = mistakes


def nearest(word, options):
    near = difflib.get_close_matches(str(word), list(options), 1, 0.55)
    return f' Did you mean "{near[0]}"?' if near else ""


def read(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise Mistakes([f"There is no storyboard at {path}. Write it first."]) from None
    except json.JSONDecodeError as e:
        raise Mistakes([f"{path} is not valid JSON at line {e.lineno}: {e.msg}. Check the commas and quotes around that line."]) from None
    if not isinstance(data, dict):
        raise Mistakes(['The storyboard must be one object: {"format": ..., "brand": ..., "music": ..., "scenes": [...]}.'])
    return data


def spoken(text):
    return len(re.findall(r"[^\s*]+", text))


def time_to_read(scene):
    """Seconds a viewer needs for this scene's words: a moment to look, then about four words a second."""
    count = spoken(scene.words) + spoken(scene.more) + sum(spoken(t) for t in scene.labels)
    return round(0.9 + 0.25 * count, 1)


class Checker:
    """Reads a storyboard's data into a Board and collects what is wrong with it."""

    def __init__(self, data, photos, sets):
        self.data, self.photos, self.sets = data, photos, sets
        self.wrong = []

    def text(self, where, name, value, limit, needed=False):
        if value is None and not needed:
            return ""
        if not isinstance(value, str) or not value.strip():
            self.wrong.append(f'{where}: "{name}" is missing. Write the words people see, up to {limit} characters.')
            return ""
        value = value.strip()
        plain = value.replace("*", "")
        if "\n" in value:
            self.wrong.append(f'{where}: take the line break out of "{name}". Lines are broken for you.')
        if re.search("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f]", value):
            self.wrong.append(f'{where}: take the emoji out of "{name}". Only words are shown.')
        if value.count("*") not in (0, 2) or re.search(r"\*[^*]*\s[^*]*\*", value):
            self.wrong.append(f'{where}: "{name}" may mark one single word with stars, like "Start with the *colour*".')
        if len(plain) > limit:
            self.wrong.append(f'{where}: "{name}" has {len(plain)} characters, at most {limit} fit. Shorten "{plain}".')
        return value

    def scene(self, n, raw, fmt):
        if not isinstance(raw, dict):
            self.wrong.append(f'scene {n}: must be an object like {{"type": "drop", "photo": "...", "words": "...", "seconds": 2.5}}.')
            return None
        kind = raw.get("type")
        if kind not in KINDS:
            self.wrong.append(f'scene {n}: there is no scene type "{kind}".{nearest(kind, KINDS)} Types: {", ".join(KINDS)}.')
            return None
        rule, where, fields = KINDS[kind], f"scene {n} ({kind})", fields_of(kind)
        for name in raw:
            if name not in fields:
                self.wrong.append(f'{where}: "{name}" is not a field here.{nearest(name, fields)} Use only: {", ".join(fields)}.')
        photos = [] if kind == "clip" else self.photo_list(where, raw.get("photo"), rule)
        wide = 1 if fmt.width < fmt.height else 1.25  # a wide frame has room for a few more letters
        words = self.text(where, "words", raw.get("words"), round(rule.words * wide) if kind != "word" else rule.words, needed=True)
        more = self.text(where, "more", raw.get("more"), round(rule.more * wide)) if rule.more else ""
        scene = Scene(kind, photos, words, 0.0, more, self.labels(where, raw.get("labels"), rule, len(photos)))
        if kind == "step":
            self.step(where, raw, scene)
        if kind == "clip":
            self.clip(where, raw, scene)
        self.seconds(where, raw.get("seconds"), rule, scene)
        scene.set = self.set_name(where, raw.get("set"))
        return scene

    def photo_list(self, where, value, rule):
        names = [value] if isinstance(value, str) else value
        low, high = rule.photos
        need = f"{low}" if low == high else f"{low} to {high}"
        if not isinstance(names, list) or not names or not all(isinstance(x, str) for x in names):
            self.wrong.append(f'{where}: "photo" is missing. Give {need} photo name{"s in a list" if high > 1 else ""}, like {json.dumps(list(self.photos)[:max(1, low)])}.')
            return []
        if not low <= len(names) <= high:
            self.wrong.append(f"{where}: takes {need} photo{'s' if high > 1 else ''}, you gave {len(names)}.")
        found = []
        for name in names:
            key = self.find(name)
            if key is None:
                self.wrong.append(f'{where}: there is no photo "{name}".{nearest(name, self.photos)} Photos: {", ".join(self.photos)}.')
            else:
                found.append(key)
        if len(set(found)) < len(found) and rule.photos[0] > 1:
            self.wrong.append(f"{where}: shows the same photo more than once. Give different photos.")
        return found

    def find(self, name):
        if name in self.photos:
            return name
        stem = Path(name).stem
        return stem if stem in self.photos else None

    def labels(self, where, value, rule, photos):
        if value is None and rule.labels != "must":
            return []
        if not rule.labels:
            return []
        if not isinstance(value, list) or not all(isinstance(x, str) and x.strip() for x in value) or len(value) != photos:
            self.wrong.append(f'{where}: "labels" must be a list with one short label per photo ({photos}), in the same order.')
            return []
        for label in value:
            if len(label.strip()) > LABEL:
                self.wrong.append(f'{where}: the label "{label}" has {len(label.strip())} characters, at most {LABEL} fit.')
        return [x.strip() for x in value]

    def step(self, where, raw, scene):
        scene.action = raw.get("action") or ""
        if scene.action not in ACTIONS:
            self.wrong.append(f'{where}: "action" must say what is done: {", ".join(ACTIONS)}.{nearest(scene.action, ACTIONS) if scene.action else ""}')
        number = raw.get("number")
        if number is not None and (not isinstance(number, int) or isinstance(number, bool) or not 1 <= number <= 9):
            self.wrong.append(f'{where}: "number" is the step\'s number, 1 to 9, without quotes.')
        else:
            scene.number = number or 0

    def clip(self, where, raw, scene):
        if not isinstance(raw.get("clip"), str) or not raw["clip"].strip():
            self.wrong.append(f'{where}: "clip" is missing. Give the name of one of the brand\'s videos, or the path of a video file.')
            return
        scene.clip = raw["clip"].strip()
        for name, high, says in (("start", 3600, "the second of the clip where the scene begins"), ("focus", 1, "from 0 (left) to 1 (right)")):
            value = raw.get(name, getattr(scene, name))
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= high:
                self.wrong.append(f'{where}: "{name}" is {says}, a number without quotes.')
            else:
                setattr(scene, name, float(value))

    def seconds(self, where, value, rule, scene):
        low, high = rule.seconds
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            self.wrong.append(f'{where}: "seconds" is missing. Give a number from {low:g} to {high:g}, without quotes.')
            return
        scene.seconds = float(value)
        if not low <= value <= high:
            self.wrong.append(f"{where}: {value:g} seconds; this scene works from {low:g} to {high:g}.")
        need = time_to_read(scene)
        if value < need <= high:
            self.wrong.append(f"{where}: {value:g} seconds is too short to read its words. Give it {need:g} or cut words.")
        elif need > high:
            self.wrong.append(f"{where}: too many words for one scene. Cut some or move them to another scene.")

    def set_name(self, where, value):
        if value is None:
            return ""
        if value not in self.sets:
            self.wrong.append(f'{where}: "set" is the name of a brand colour, not "{value}".{nearest(value, self.sets)} Colours: {", ".join(self.sets)}. Or leave it out: a colour that fits is picked.')
            return ""
        return value

    def whole(self, scenes, fmt, name):
        long = fmt.width > fmt.height
        types = [s.type for s in scenes]
        if types[-1] != "end":
            self.wrong.append('The last scene must be "end": the product, one line and the brand\'s mark.')
        if types.count("end") > 1 or "end" in types[:-1]:
            self.wrong.append('Use "end" once, as the last scene.')
        for i in range(1, len(types)):
            if types[i] == types[i - 1]:
                self.wrong.append(f'scenes {i} and {i + 1} are both "{types[i]}". Put another type between them, or change one.')
        for kind in sorted(set(types) - {"step", "clip"}):  # every second scene may be a clip
            limit = ON_SCREEN_TWICE + long
            if types.count(kind) > limit:
                self.wrong.append(f'"{kind}" is used {types.count(kind)} times, at most {limit}. Change some to types you have not used.')
        if len(scenes) < fmt.scenes:
            self.wrong.append(f"{len(scenes)} scenes; a {name} needs at least {fmt.scenes}.")
        if len(set(types)) < min(fmt.types, len(KINDS)):
            unused = [k for k in KINDS if k not in types]
            self.wrong.append(f"Only {len(set(types))} different scene types, at least {fmt.types}. Not used yet: {', '.join(unused)}.")
        shown = {p for s in scenes for p in s.photos or [s.clip]}
        want = min(fmt.photos, len(self.photos))
        if len(shown) < want:
            unused = [p for p in self.photos if p not in shown]
            self.wrong.append(f"Only {len(shown)} different photos, at least {want}. Not used yet: {', '.join(unused[:12])}.")
        for i in range(2, len(scenes)):
            same = {tuple(s.photos) for s in scenes[i - 2:i + 1]}
            if len(same) == 1 and next(iter(same)):
                self.wrong.append(f"scenes {i - 1}, {i} and {i + 1} all show {', '.join(scenes[i].photos)}. Use another photo in one of them.")
        seen = [re.sub(r"\W+", " ", s.words).strip().lower() for s in scenes if s.type != "end"]
        for text in sorted({t for t in seen if t and seen.count(t) > 1}):
            self.wrong.append(f'"{text}" is on screen in more than one scene. Say something new each time.')
        total = sum(s.seconds for s in scenes)
        low, high = fmt.seconds
        if not low <= total <= high:
            fix = "Add a scene or give scenes more seconds" if total < low else "Take a scene out or give scenes fewer seconds"
            self.wrong.append(f"The scenes add up to {total:g} seconds; a {name} is {low} to {high}. {fix}.")

    def board(self):
        for name in self.data:
            if name not in BOARD_FIELDS:
                self.wrong.append(f'"{name}" is not a field of the storyboard.{nearest(name, BOARD_FIELDS)} Use only: {", ".join(BOARD_FIELDS)}.')
        name = self.data.get("format")
        if name not in FORMATS:
            self.wrong.append(f'"format" must be one of: {", ".join(FORMATS)}.')
        fmt = FORMATS.get(name, VERTICAL)
        music = self.data.get("music")
        if not isinstance(music, str) or not music.strip():
            self.wrong.append('There is no music. Set "music" to 2 or 3 mood words, like "warm acoustic relaxed", or to a track id from the music command.')
            music = ""
        raw = self.data.get("scenes")
        if not isinstance(raw, list) or not raw:
            self.wrong.append('"scenes" must be a list of scenes, the first one first.')
            raise Mistakes(self.wrong)
        scenes = [self.scene(i + 1, r, fmt) for i, r in enumerate(raw)]
        if all(scenes):
            self.whole(scenes, fmt, name if name in FORMATS else "video")
        if self.wrong:
            raise Mistakes(self.wrong)
        return Board(name, str(self.data.get("brand", "")), music.strip(), scenes)


def check(data, photos, sets):
    """The Board in `data`, or Mistakes. `photos` are the names it may show, `sets` the brand's colour names."""
    return Checker(data, list(photos), list(sets)).board()


def check_photos(board, prepared):
    """What only shows once the photos are cut out: scenes that need a clean product, or parts that can fly in."""
    wrong = []
    clean = [n for n, p in prepared.items() if p.cut]
    for n, s in enumerate(board.scenes, 1):
        for name in s.photos:
            p = prepared[name]
            if KINDS[s.type].cut and not p.cut:
                wrong.append(f"scene {n} ({s.type}): {name} can't be cut out: {p.why}. Use it in closeup or photo, or take another "
                             f"photo here{': ' + ', '.join(clean) if clean else ''}.")
        if s.type == "snap" and s.photos and prepared[s.photos[0]].cut and not prepared[s.photos[0]].parts:
            ready = [x for x, p in prepared.items() if p.parts]
            wrong.append(f"scene {n} (snap): no small parts were found on {s.photos[0]}. "
                         + (f"Use one of: {', '.join(ready)}." if ready else "Use another scene type."))
    if wrong:
        raise Mistakes(wrong)

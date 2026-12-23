"""The brand on a video: its colours, its type set, and text broken into even lines. Used by render.py, captions.py and other video kits.

brand = Brand("path/to/look folder")       # look.json: palette, logo, "type": {"set": "clean"}
brand.primary, brand.ink, brand.accent      # (r, g, b); accent is light enough to read on a dark ground
brand.font("caption", 86)                   # letters of every script in the brand's type set; roles: title, caption
"""
import itertools, json, os, re
from pathlib import Path

import cv2
import numpy as np

from letters import STOPS, Letters, pieces

WHITE = (255, 255, 255)
# Type: one of the four fixed type sets that every OMA video uses (the same as the tutorials: brand-look,
# references/type-sets.md). A brand's own display font often reads badly at video sizes, so the brand's fonts are used
# only when the owner asked for them in so many words: "type": {"set": "brand"} in look.json. Colours stay the brand's.
TYPE_SETS = {                                   # role: (font file in fonts/sets, weight). title: hook and scene titles; caption: captions and scene words
    "clean": {"title": ("InterTight", 800), "caption": ("InterTight", 800)},
    "friendly": {"title": ("PlusJakartaSans", 800), "caption": ("PlusJakartaSans", 800)},
    "technical": {"title": ("Geist", 800), "caption": ("Geist", 800)},
    "editorial": {"title": ("SourceSerif4", 700), "caption": ("InterTight", 800)},     # the serif for the hook only
}


def hexrgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(c, e, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(c, e))


def lum(c):
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255


def bright(c, at_least=0.6):
    """The brand's colour, light enough to read on a dark ground."""
    for t in range(0, 11):
        if lum(mix(c, WHITE, t / 10)) >= at_least:
            return mix(c, WHITE, t / 10)
    return WHITE


def deep(c, ink, at_most=0.4):
    """The brand's colour, dark enough to read on white."""
    for t in range(0, 11):
        if lum(mix(c, ink, t / 10)) <= at_most:
            return mix(c, ink, t / 10)
    return ink


class Brand:
    def __init__(self, folder):
        self.folder = Path(folder); self.look = json.load(open(self.folder / "look.json")); self.palette = p = self.look["palette"]
        type_ = (self.look.get("type") or {}).get("set")
        self.type = type_ if type_ == "brand" and self.look.get("fonts") or type_ in TYPE_SETS else "clean"
        self.ink = hexrgb(p.get("ink") or "#12101C")
        if lum(self.ink) > 0.35:
            self.ink = (18, 16, 28)
        self.primary = hexrgb(p["primary"]); self.accent = bright(hexrgb(p.get("highlight") or p.get("accent") or p["primary"]))

    def font_file(self, role):
        """The TrueType file and the weight for a role. With "brand": the look's display font for titles, its body font for captions."""
        here = Path(__file__).with_name("fonts")
        if self.type != "brand":
            name, weight = TYPE_SETS[self.type][role]; return here / "sets" / f"{name}.ttf", weight
        spec = self.look["fonts"]["display" if role == "title" else "body"]; src = self.folder / spec["file"]
        if src.suffix == ".woff2":              # converted once into a cache folder
            cache = Path(os.environ.get("CLIP_KIT_CACHE", here)); cache.mkdir(parents=True, exist_ok=True)
            if not (cache / (src.stem + ".ttf")).exists():
                from fontTools.ttLib import TTFont
                f = TTFont(str(src)); f.flavor = None; f.save(str(cache / (src.stem + ".ttf")))
            src = cache / (src.stem + ".ttf")
        return src, spec.get("weight", 700) if role == "title" else 800

    def font(self, role, size, weight=None):
        path, w_ = self.font_file(role); return Letters(path, size, weight or w_)


def wrap(text, f, maxw):
    """As few lines as fit, broken so that the lines have about the same length: no word stands alone on the last line."""
    ws = pieces(re.sub(r"(\d) (million|billion|thousand|percent|minutes|seconds|hours|days|months|years)\b", "\\1\u00a0\\2", text))     # "8 million" stays together
    line = lambda i, j: "".join(ws[i:j]).rstrip(" "); wide = lambda i, j: f.getlength(line(i, j)); ends = lambda k: ws[k].rstrip(" ")[-1] in STOPS
    for n in range(1, len(ws) + 1):
        best = min(itertools.combinations(range(1, len(ws)), n - 1), key=lambda c: max(wide(i, j) for i, j in zip((0, *c), (*c, len(ws))))
                   * (1 + sum(k > 1 and ends(k - 2) and not ends(k - 1) for k in c)))      # a line never ends on the first word of a new sentence
        edges_ = (0, *best, len(ws))
        if max(wide(i, j) for i, j in zip(edges_, edges_[1:])) <= maxw:
            break
    return [line(i, j) for i, j in zip(edges_, edges_[1:])]


def as_layer(im):
    """A Pillow picture as (colours for OpenCV, how much it covers), to lay over a video frame."""
    arr_ = np.asarray(im).astype(np.float32)
    return cv2.cvtColor(arr_[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR).astype(np.float32), arr_[..., 3:] / 255

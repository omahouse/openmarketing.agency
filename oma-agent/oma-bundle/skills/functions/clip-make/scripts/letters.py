"""Text in every script on a video frame: Hindi, Arabic, Chinese, Russian and others as well as English. Used by brand.py.

face = Letters("fonts/sets/InterTight.ttf", 86, 800)
face.getlength("नमस्ते world")      face.draw(picture, (x, y), "नमस्ते world", (255, 255, 255, 255), stroke_width=7, stroke_fill=...)
The brand's font draws every letter it has. For the others a free Noto font (SIL Open Font License) is fetched once, by checksum,
into fonts/more. HarfBuzz joins and places the letters: Pillow alone breaks Hindi and Arabic words.
"""
import hashlib, os, re, sys, unicodedata, urllib.parse, urllib.request
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FROM = "https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl/"      # a fixed version
NOTO = {                                        # script: (file, git checksum)
    "Devanagari": ("notosansdevanagari/NotoSansDevanagari[wdth,wght].ttf", "163f04bddc5a96fc523e4080466cac5c588f6594"),
    "Bengali": ("notosansbengali/NotoSansBengali[wdth,wght].ttf", "25e13e26dc15c4933f8fe49c9efcda54152349db"),
    "Gurmukhi": ("notosansgurmukhi/NotoSansGurmukhi[wdth,wght].ttf", "49878eb913077538cc8973dcf4ad7c51f3e5fb22"),
    "Gujarati": ("notosansgujarati/NotoSansGujarati[wdth,wght].ttf", "3c760c2d69bf49c43d6fa2a0bed24c1b59263b43"),
    "Oriya": ("notosansoriya/NotoSansOriya[wdth,wght].ttf", "70b24d4a0dd8a990f5efb60dca92bef52dfef4df"),
    "Tamil": ("notosanstamil/NotoSansTamil[wdth,wght].ttf", "cb08d499b2d05ef6fd8e470c36c2be47ff368f0d"),
    "Telugu": ("notosanstelugu/NotoSansTelugu[wdth,wght].ttf", "e84dfdcd06a9cf32e992ecb96b4f641e8ddf3edd"),
    "Kannada": ("notosanskannada/NotoSansKannada[wdth,wght].ttf", "8a3ff863d2d742be0583d5602ea1b1637dcec939"),
    "Malayalam": ("notosansmalayalam/NotoSansMalayalam[wdth,wght].ttf", "3a9a05e57c1567114386422a987280f4ff10f6fd"),
    "Sinhala": ("notosanssinhala/NotoSansSinhala[wdth,wght].ttf", "4e65c3d072ed4759f6682b008af4087781c056ba"),
    "Thai": ("notosansthai/NotoSansThai[wdth,wght].ttf", "34b48ab6f74867dbfce19410a2f452abef34e3ff"),
    "Lao": ("notosanslao/NotoSansLao[wdth,wght].ttf", "c9e20f733b5b0c8edebc5eb9a8783dc2caa67f5a"),
    "Myanmar": ("notosansmyanmar/NotoSansMyanmar[wdth,wght].ttf", "a7af8e405d24076f2930c0840523110b3236560b"),
    "Khmer": ("notosanskhmer/NotoSansKhmer[wdth,wght].ttf", "4ede67c660e1a5921a9a6830f346808097c2ef86"),
    "Ethiopic": ("notosansethiopic/NotoSansEthiopic[wdth,wght].ttf", "0910ed80aac7398582c515225304623a60d6f35a"),
    "Georgian": ("notosansgeorgian/NotoSansGeorgian[wdth,wght].ttf", "2b52bdf12ef35bfe9a18cad49d4e1303d9474e52"),
    "Armenian": ("notosansarmenian/NotoSansArmenian[wdth,wght].ttf", "b36ecaf73f746d66f3ac3e4acb029a5784efdf55"),
    "Hebrew": ("notosanshebrew/NotoSansHebrew[wdth,wght].ttf", "f31f73b8be8086692ff0156544f80975640e5a42"),
    "Arabic": ("notosansarabic/NotoSansArabic[wdth,wght].ttf", "f1d01edce4ebaedcbe9a06fc75fec07b304ec3df"),
    "Japanese": ("notosansjp/NotoSansJP[wght].ttf", "cdd8f083c1f5928ff3361f8cda4d3fc9462cbe89"),
    "Korean": ("notosanskr/NotoSansKR[wght].ttf", "b386890ba945e1f39448a6b59f20c5d194f58808"),
    "Chinese": ("notosanssc/NotoSansSC[wght].ttf", "fb0637bafbcd804fe32152370a1225990745b4bc"),
    "Latin": ("notosans/NotoSans[wdth,wght].ttf", "75575046c015ff623a848096a15779867ba71453"),       # also Greek and Cyrillic
}
NAMES = (("DEVANAGARI", "Devanagari"), ("BENGALI", "Bengali"), ("GURMUKHI", "Gurmukhi"), ("GUJARATI", "Gujarati"), ("ORIYA", "Oriya"), ("TAMIL", "Tamil"), ("TELUGU", "Telugu"),
         ("KANNADA", "Kannada"), ("MALAYALAM", "Malayalam"), ("SINHALA", "Sinhala"), ("THAI", "Thai"), ("LAO", "Lao"), ("MYANMAR", "Myanmar"), ("KHMER", "Khmer"), ("ETHIOPIC", "Ethiopic"),
         ("GEORGIAN", "Georgian"), ("ARMENIAN", "Armenian"), ("HEBREW", "Hebrew"), ("ARABIC", "Arabic"), ("HIRAGANA", "Japanese"), ("KATAKANA", "Japanese"), ("HANGUL", "Korean"),
         ("CJK", "Chinese"), ("IDEOGRAPHIC", "Chinese"), ("FULLWIDTH", "Chinese"))
UNSPACED = ("Chinese", "Japanese", "Thai", "Lao", "Myanmar", "Khmer")      # written without a space between words
STOPS = ".?!।॥。！？؟۔።"
END = re.compile(r"[.!?…।॥。！？؟۔።]['\")\]”’」』]*$")                          # the end of a sentence, in every script here


@lru_cache(None)
def script(ch):
    name = unicodedata.name(ch, ""); return next((s for n, s in NAMES if name.startswith(n)), "Latin")


def plain(text):
    """The letters and digits of a word in every script, for comparing words: no signs, no capitals. "$" and "'" stay."""
    return "".join(c for c in unicodedata.normalize("NFC", text.lower()) if c in "$'" or unicodedata.category(c)[0] in "LMN")


def right_to_left(text):
    return next((unicodedata.bidirectional(c) in ("R", "AL") for c in text if unicodedata.bidirectional(c) in ("L", "R", "AL")), False)


def order(words):
    """The numbers of the words from left to right as they stand on the screen. In an Arabic or Hebrew line the first word is at the right."""
    rtl = [right_to_left(w) for w in words]; n = len(words)
    if not any(rtl):
        return list(range(n))
    line_rtl = rtl[0] or sum(rtl) * 2 > n; runs, i = [], 0
    while i < n:                                    # words of one direction that stand together keep their own order
        j = i
        while j < n and rtl[j] == rtl[i]:
            j += 1
        runs.append(list(range(i, j))[::-1] if rtl[i] else list(range(i, j))); i = j
    return [i for r in (runs[::-1] if line_rtl else runs) for i in r]


def spaced(a, b):
    """Is there a space between these two words?"""
    return not (a and b and script(a.rstrip("\"')]”’。、，！？")[-1:] or a[-1]) in UNSPACED and script(b[0]) in UNSPACED)


def join(words):
    return "".join(w + (" " if i + 1 < len(words) and spaced(w, words[i + 1]) else "") for i, w in enumerate(words))


def said_runs(said, phrase):
    """Where a phrase is said: [(first word, last word)]. said: the plain words. Chinese, Japanese and Thai have no spaces, so their letters are compared."""
    q = [plain(x) for x in phrase.split() if plain(x)]
    if not q:
        return []
    if not any(script(c) in UNSPACED for x in q for c in x):
        return [(i, i + len(q) - 1) for i in range(len(said) - len(q) + 1) if said[i:i + len(q)] == q]
    want, out = "".join(q), []
    for i in range(len(said)):
        j, got = i, ""
        while j < len(said) and len(got) < len(want):
            got += said[j]; j += 1
        if got == want:
            out.append((i, j - 1))
    return out


def amount(text):
    """About how many words a text has, also where words have no space between them."""
    return sum(max(1, round(sum(unicodedata.category(c)[0] == "L" for c in w) / 2)) if any(script(c) in UNSPACED for c in w) else 1 for w in text.split())


def pieces(text):
    """The parts of a title between which a line may break: words with the space after them, and in Chinese and Japanese every letter."""
    out = []; parts = [w for w in text.split(" ") if w]
    for w in [w + " " for w in parts[:-1]] + parts[-1:]:
        if not any(script(c) in ("Chinese", "Japanese") for c in w):
            out.append(w); continue
        cur = ""
        for c in w:
            if cur and (script(c) in ("Chinese", "Japanese") or script(cur[-1]) in ("Chinese", "Japanese")) and unicodedata.category(c)[0] == "L" and c not in "ーっゃゅょッャュョ":
                out.append(cur); cur = ""
            cur += c
        out.append(cur)
    return out


@lru_cache(None)
def noto(name):
    """The Noto font for a script, fetched once."""
    path, sha = NOTO[name]; folder = Path(os.environ.get("CLIP_KIT_CACHE", Path(__file__).with_name("fonts"))) / "more"; to = folder / f"Noto-{name}.ttf"
    if not to.exists():
        try:
            data = urllib.request.urlopen(FROM + urllib.parse.quote(path), timeout=60).read()
        except OSError as e:
            sys.exit(f"the font for {name} letters could not be fetched ({e}): the captions cannot be drawn")
        if hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest() != sha:
            sys.exit(f"the font for {name} letters is not the expected file: not used")
        folder.mkdir(parents=True, exist_ok=True); part = to.with_suffix(f".{os.getpid()}"); part.write_bytes(data); part.replace(to)
    return to


@lru_cache(None)
def has(path):
    from fontTools.ttLib import TTFont
    return frozenset(TTFont(str(path), lazy=True).getBestCmap())


def noto_for(text, path):
    """[(Noto file, letters)] for the letters of a text that the font at this path does not have."""
    lack = {}; kana = any(script(c) == "Japanese" for c in text)
    for c in sorted(set(text)):
        if ord(c) > 0x7F and ord(c) not in has(path):
            lack.setdefault("Japanese" if kana and script(c) == "Chinese" else script(c), []).append(c)
    return [(noto(name), "".join(letters)) for name, letters in lack.items() if set(map(ord, letters)) & has(noto(name))]


class Letters:
    """One font at one size. ascent: from the top of the line to the foot of the letters."""

    def __init__(self, path, size, weight):
        self.path, self.size, self.weight = Path(path), size, weight; self.pil = ImageFont.truetype(str(path), size)
        try:                                    # a variable font: set its weight axis by name (some fonts have an optical size axis first)
            self.pil.set_variation_by_axes([weight if a["name"] in (b"Weight", "Weight") else a["default"] for a in self.pil.get_variation_axes()])
        except Exception:
            pass
        self.own = has(self.path); self.ascent = self.pil.getmetrics()[0]; self._shaped, self._faces = {}, {}

    def runs(self, text):
        """[(part of the text, script or None for the brand's own font)]"""
        out = []; kana = any(script(c) == "Japanese" for c in text)
        for c in text:
            name = None if ord(c) in self.own else "Japanese" if kana and script(c) == "Chinese" else script(c)
            if out and unicodedata.category(c) in ("Mn", "Mc", "Cf"):
                name = out[-1][1]                 # a sign belongs to the letter before it
            if out and (out[-1][1] == name or c == " " and out[-1][1]):
                out[-1][0] += c
            else:
                out.append([c, name])
        return out

    def _shape(self, text, name):
        """The glyphs of a run in a Noto font: [(picture, x, y from the foot of the letters)], and its width."""
        if (text, name) in self._shaped:
            return self._shaped[text, name]
        import freetype
        import uharfbuzz as hb
        if name not in self._faces:
            file = str(noto(name)); hf = hb.Font(hb.Face(hb.Blob.from_file_path(file))); hf.scale = (self.size * 64, self.size * 64); hf.set_variations({"wght": self.weight})
            ft = freetype.Face(file); ft.set_pixel_sizes(0, self.size); axes = ft.get_variation_info().axes
            ft.set_var_design_coords([min(a.maximum, max(a.minimum, self.weight)) if a.tag == "wght" else a.default for a in axes]); self._faces[name] = hf, ft
        hf, ft = self._faces[name]; buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties(); hb.shape(hf, buf)
        x, glyphs = 0.0, []
        for g, p in zip(buf.glyph_infos, buf.glyph_positions):
            ft.load_glyph(g.codepoint, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_NO_HINTING); b = ft.glyph.bitmap
            if b.width and b.rows:
                pic = np.array(b.buffer, np.uint8).reshape(b.rows, b.pitch)[:, :b.width]
                glyphs.append((pic, round(x + p.x_offset / 64) + ft.glyph.bitmap_left, -round(p.y_offset / 64) - ft.glyph.bitmap_top))
            x += p.x_advance / 64
        self._shaped[text, name] = glyphs, x
        return glyphs, x

    def getlength(self, text):
        parts = self.runs(text)
        if all(name is None for _, name in parts):
            return self.pil.getlength(text)
        return sum(self.pil.getlength(t) if name is None else self._shape(t, name)[1] for t, name in parts)

    def draw(self, im, at, text, fill, stroke_width=0, stroke_fill=None):
        """Draws a line of text into a Pillow RGBA picture; at: its left upper corner, as in Pillow."""
        parts = self.runs(text); dr = ImageDraw.Draw(im); x, y = at
        if all(name is None for _, name in parts):
            dr.text(at, text, font=self.pil, fill=fill, **({"stroke_width": stroke_width, "stroke_fill": stroke_fill} if stroke_width else {})); return
        words = text.split(" ")
        if len(words) > 1 and any(right_to_left(w) for w in words):
            for i in order(words):
                self.draw(im, (x, y), words[i], fill, stroke_width, stroke_fill); x += self.getlength(words[i]) + self.getlength(" ")
            return
        if right_to_left(text):                       # "word." stands as ".word"
            parts = parts[::-1]
        mask = np.zeros((im.height, im.width), np.uint8); own = []
        for t, name in parts:
            if name is None:
                own.append((x, t)); x += self.pil.getlength(t); continue
            glyphs, wide = self._shape(t, name)
            for pic, gx, gy in glyphs:
                x0, y0 = round(x) + gx, round(y) + self.ascent + gy; x1, y1 = max(0, x0), max(0, y0); x2, y2 = min(im.width, x0 + pic.shape[1]), min(im.height, y0 + pic.shape[0])
                if x2 > x1 and y2 > y1:
                    mask[y1:y2, x1:x2] = np.maximum(mask[y1:y2, x1:x2], pic[y1 - y0:y2 - y0, x1 - x0:x2 - x0])
            x += wide
        for grow, colour in ([(stroke_width, stroke_fill)] if stroke_width else []) + [(0, fill)]:
            m = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1))) if grow else mask
            im.paste(Image.new("RGBA", im.size, tuple(colour)), (0, 0), Image.fromarray(m))
        for x_, t in own:
            dr.text((x_, y), t, font=self.pil, fill=fill, **({"stroke_width": stroke_width, "stroke_fill": stroke_fill} if stroke_width else {}))

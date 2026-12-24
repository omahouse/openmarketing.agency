"""Captions on a 9:16 video: short groups of words, the spoken word marked, in one of four styles. Used by render.py and other video kits.

caps = Captions(Brand(look), "glass", words, duration)      # words: [{"w": "Hello", "os": 0.4, "oe": 0.7}, ...], times in the video
caps.lay(canvas, t, y)                                       # draws the caption of second t with its middle at height y (float BGR frame)
Styles: brand (the spoken word in a box), light (a white plate), glass (the spoken word changes colour), headline (very large, two words)
"""
import re

from PIL import Image, ImageDraw, ImageFilter

from brand import WHITE, as_layer, deep, lum, mix
from letters import STOPS, UNSPACED, join, order, plain, script, spaced

W = 1080
SIZES = {"glass": (86, 3), "headline": (112, 2), "light": (72, 4), "brand": (78, 4)}      # letter size, and the most words in a group
WIDEST, PAUSE = 940, 0.6                       # the widest line, and a pause that ends a group
SMALL = {"i", "it", "the", "a", "an", "we", "you", "to", "and", "so", "is", "in", "of", "that", "this", "can", "if"}


def tidy(words):
    """Captions leave out a repeated small word ("it it", "the the") and commas: a caption line is too short to need them."""
    shown = []
    for w in words:
        bare = re.sub(r"\W", "", w["w"].lower())
        if shown and bare in SMALL and bare == re.sub(r"\W", "", shown[-1]["w"].lower()) and w["s"] - shown[-1]["e"] < 0.6:
            shown[-1] = {**shown[-1], "e": w["e"], "oe": w["oe"]}; continue
        shown.append({**w, "w": w["w"].rstrip(",，、،") or w["w"]})
        key_ = [plain(x["w"]) for x in shown[-4:]]
        if len(key_) == 4 and key_[:2] == key_[2:] and shown[-1]["e"] - shown[-4]["s"] < 2.5:     # "as an as an"
            del shown[-2:]
    return shown


class Captions:
    """size: another letter size. on_brand: the ground is in the brand's colour already, so the box must stand out from it."""

    def __init__(self, brand, style, words, duration, size=None, on_brand=False):
        self.brand, self.style, self.duration = brand, style, duration
        self.size, most = SIZES[style]; self.size = size or self.size
        self.font = brand.font("caption", self.size, 800); self.height = int(self.size * 2.03)
        self.box, self.box_text = brand.primary, WHITE if lum(brand.primary) < 0.62 else brand.ink
        if on_brand:
            self.box, self.box_text = WHITE, mix(brand.primary, brand.ink, 0.55)
        self.shown = tidy(words); self.groups, self._done, self._badges, g = [], {}, {}, []
        for w in self.shown:
            if g:
                text = join([x["w"] for x in g + [w]]); long_ = script(w["w"][0]) in UNSPACED      # there a transcript gives letters, not words: the width counts
                if len(g) >= most and not long_ or self.font.getlength(text) > WIDEST * (0.7 if long_ else 1) or w["s"] - g[-1]["e"] > PAUSE or g[-1]["w"].rstrip()[-1:] in STOPS:
                    self.groups.append(g); g = []
            g.append(w)
        if g:
            self.groups.append(g)

    def break_at(self, times):
        """A new picture or a new part starts a new caption line."""
        for t_ in times:
            self.groups = [part for g in self.groups for part in ([w for w in g if w["os"] < t_ - 0.02], [w for w in g if w["os"] >= t_ - 0.02]) if part]
        self._done.clear()

    def at(self, t):
        """(group, word) of the caption at second t, or None."""
        for gi, gw in enumerate(self.groups):
            end = self.groups[gi + 1][0]["os"] if gi + 1 < len(self.groups) else self.duration
            if gw[0]["os"] - 0.05 <= t < end:
                if t > gw[-1]["oe"] + 0.6:          # a pause after the group: no caption
                    return None
                wi = 0
                for j, w in enumerate(gw):
                    if t >= w["os"] - 0.03:
                        wi = j
                return gi, wi
        return None

    def draw(self, gi, wi):
        """The group gi with its word wi marked, as a layer of W x self.height."""
        key = (gi, wi)
        if key in self._done:
            return self._done[key]
        gw, f, size = self.groups[gi], self.font, self.size
        seq = order([x["w"] for x in gw]); widths = [f.getlength(x["w"]) for x in gw]       # seq: from left to right
        gaps = [f.getlength(" ") if spaced(gw[min(a, b)]["w"], gw[max(a, b)]["w"]) else 0 for a, b in zip(seq, seq[1:])] + [0]; total = sum(widths) + sum(gaps)
        pad, y = 18, int(size * 0.4); im = Image.new("RGBA", (W, self.height), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
        xs, x = [0.0] * len(gw), (W - total) / 2; left = x
        for i, gap in zip(seq, gaps):
            xs[i] = x; x += widths[i] + gap
        if self.style == "light":                    # one white plate behind the line, the spoken word in the brand's colour
            plate = (left - 34, y - 14, left + total + 34, y + int(size * 1.3))
            dr.rounded_rectangle((plate[0], plate[1] + 8, plate[2], plate[3] + 8), 26, fill=(0, 0, 0, 110)); im = im.filter(ImageFilter.GaussianBlur(7)); dr = ImageDraw.Draw(im)
            dr.rounded_rectangle(plate, 26, fill=WHITE + (255,))
        else:                                        # a shadow keeps the words readable over any picture
            for x, x_w in zip(xs, gw):
                f.draw(im, (x + 3, y + 5), x_w["w"], (8, 6, 20, 230), 7, (8, 6, 20, 210))
            im = im.filter(ImageFilter.GaussianBlur(4)); dr = ImageDraw.Draw(im)
            if self.style == "brand":
                dr.rounded_rectangle((xs[wi] - pad, y - 8, xs[wi] + widths[wi] + pad, y + int(size * 1.25)), 22, fill=self.box + (255,))
        rest, now = (self.brand.ink, deep(self.brand.primary, self.brand.ink)) if self.style == "light" else (WHITE, self.box_text if self.style == "brand" else self.brand.accent)
        for j, (x, x_w) in enumerate(zip(xs, gw)):
            f.draw(im, (x, y), x_w["w"], (now if j == wi else rest) + (255,))
        self._done[key] = as_layer(im)
        return self._done[key]

    def lay(self, canvas, t, middle):
        """Draws the caption of second t into the frame, its middle at this height."""
        cap = self.at(t)
        if cap:
            rgb, al = self.draw(*cap); y = middle - self.height // 2
            canvas[y:y + self.height] = canvas[y:y + self.height] * (1 - al) + rgb * al

    def fast_badge(self, sp):
        """The mark over a wait that plays fast: two arrows and "12x"."""
        if sp not in self._badges:
            light = self.style == "light"; f = self.brand.font("caption", 60, 800); text = f"{sp}\u00d7"; tw = f.getlength(text); bw, bh = int(tw + 150), 104
            im = Image.new("RGBA", (W, bh + 20), (0, 0, 0, 0)); d = ImageDraw.Draw(im); x0 = (W - bw) // 2
            d.rounded_rectangle((x0, 10, x0 + bw, 10 + bh), bh // 2, fill=(WHITE + (255,)) if light else (12, 10, 24, 170))
            ink = (self.brand.ink if light else WHITE) + (255,); cy = 10 + bh // 2
            for dx in (0, 30):
                d.polygon([(x0 + 40 + dx, cy - 20), (x0 + 40 + dx, cy + 20), (x0 + 68 + dx, cy)], fill=ink)
            d.text((x0 + 116, cy), text, font=f.pil, fill=ink, anchor="lm")
            self._badges[sp] = as_layer(im)
        return self._badges[sp]

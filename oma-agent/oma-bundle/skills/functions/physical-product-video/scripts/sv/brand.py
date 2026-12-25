"""What the video takes from the OMA brand record: name, colours, font, mark and photos. And the set colours made from it."""
import colorsys
import re
from dataclasses import dataclass, field
from pathlib import Path

PICTURES = (".webp", ".png", ".jpg", ".jpeg")
VIDEOS = (".mp4", ".mov", ".m4v", ".webm")
FONTS = (".woff2", ".woff", ".ttf", ".otf")
NOT_A_SET = re.compile(r"danger|error|warning|success|line|border|muted|ink|text", re.I)  # colours with another job
WANT_TEXT = 4.5  # contrast of the words against their set


class NoBrand(Exception):
    pass


@dataclass
class Brand:
    folder: Path
    name: str
    url: str
    colors: dict  # name -> #rrggbb
    ink: str
    paper: str
    accent: str
    photos: dict  # name -> file
    font: Path | None = None
    mark: Path | None = None
    sets: dict = field(default_factory=dict)  # the colours a set may have
    videos: dict = field(default_factory=dict)  # name -> file, its own footage
    generated: set = field(default_factory=set)  # the files among them that an image or video tool made

    def add_generated(self, folder):
        """Put the pictures and clips made for this campaign beside the brand's own, by their file names."""
        if not folder.is_dir():
            raise NoBrand(f'There is no folder at {folder}. Set "generated" to the folder with the generated pictures and clips, or leave it out.')
        for file in sorted(folder.iterdir()):
            kind = file.suffix.lower()
            names = self.photos if kind in PICTURES else self.videos if kind in VIDEOS else None
            if names is None:
                continue
            if file.stem in names:
                raise NoBrand(f"{file} has the same name as {names[file.stem]}. Give it another name.")
            names[file.stem] = file
            self.generated.add(file)


def rgb(color):
    return tuple(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))


def hexed(values):
    return "#" + "".join(f"{round(min(1, max(0, v)) * 255):02x}" for v in values)


def light(color):
    lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb(color)]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast(a, b):
    x, y = sorted((light(a), light(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def saturation(color):
    r, g, b = rgb(color)
    return max(r, g, b) - min(r, g, b)


def distance(a, b):
    """How far apart two colours look, about 0 to 1."""
    x, y = rgb(a), rgb(b)
    mean = (x[0] + y[0]) / 2
    d = [(p - q) ** 2 for p, q in zip(x, y)]
    return ((2 + mean) * d[0] + 4 * d[1] + (3 - mean) * d[2]) ** 0.5 / 3


def tuned(color, lighter=0.0, richer=1.0):
    h, l, s = colorsys.rgb_to_hls(*rgb(color))
    return hexed(colorsys.hls_to_rgb(h, min(1, max(0, l + lighter)), min(1, s * richer)))


def read_yaml(path):
    text = path.read_text(encoding="utf-8")
    try:
        import yaml
        parse, broken = yaml.safe_load, yaml.YAMLError
    except ImportError:
        from ruamel.yaml import YAML
        from ruamel.yaml.error import YAMLError
        parse, broken = YAML(typ="safe").load, YAMLError
    try:
        data = parse(text)
    except broken as e:
        raise NoBrand(f"{path} is not valid YAML: {' '.join(str(e).split())[:200]}") from None
    return data if isinstance(data, dict) else {}


def names_in(value):
    """Files named in the record, whichever way it lists them: a list, a mapping, or objects with a file."""
    if isinstance(value, dict):
        return [v for v in value.values() if isinstance(v, str)] or [v.get("file") for v in value.values() if isinstance(v, dict)]
    return [v if isinstance(v, str) else v.get("file") for v in value or [] if isinstance(v, (str, dict))]


def existing(folder, names, kinds):
    return [folder / n for n in names if n and Path(n).suffix.lower() in kinds and (folder / n).is_file()]


def family(path):
    """The words of a font file's name that say which typeface it is."""
    skip = {"latin", "ext", "wght", "normal", "variable", "regular", "bold", "medium", "semibold", "vf", "italic", "cyrillic", "greek", "opsz"}
    return [w for w in re.split(r"[-_ \[\],.]+", path.stem.lower()) if w and w not in skip and not w.isdigit()]


def display_font(folder, record):
    """The font for headlines: the one the design system calls display or headline, else the record's first."""
    files = [p for p in existing(folder, names_in(record.get("fonts")), FONTS) if "italic" not in p.stem.lower() and "-ext-" not in p.stem.lower()]
    if len(files) < 2:
        return files[0] if files else None
    design = folder / ((record.get("design_system") or {}).get("guidelines") or "design/DESIGN.md")
    lines = design.read_text(encoding="utf-8").splitlines() if design.is_file() else []
    for line in lines:
        head = line[:220].lower()
        if re.search(r"display|headline|heading|title", head):
            for p in files:
                if all(w in head for w in family(p)):
                    return p
    return files[0]


def mark_of(folder, record):
    """The brand's mark: its wordmark if the record has one, a picture before an SVG."""
    logos = record.get("logos") or {}
    entries = list(logos.items()) if isinstance(logos, dict) else [(Path(n).stem, n) for n in names_in(logos)]
    files = [(str(k).lower(), folder / v) for k, v in entries if isinstance(v, str) and (folder / v).is_file()]
    def rank(item):
        name, path = item
        kind = 0 if "wordmark" in name else 1 if "logo" in name or "primary" in name else 2 if "lockup" in name else 3
        return kind, path.suffix.lower() == ".svg", "dark" in name or "white" in name
    files = [f for f in files if f[1].suffix.lower() in (".svg", *PICTURES)]
    return min(files, key=rank)[1] if files else None


def load(folder):
    folder = Path(folder).expanduser().resolve()
    config = folder / "config.yaml"
    if not config.is_file():
        raise NoBrand(f'There is no brand record at {folder}. Set "brand" to the folder that holds the brand\'s config.yaml.')
    record = read_yaml(config)
    colors = {str(k): v.lower() for k, v in (record.get("palette") or {}).items() if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v)}
    photos = existing(folder, names_in(record.get("images")), PICTURES)
    if not photos and (folder / "images").is_dir():
        photos = sorted(p for p in (folder / "images").iterdir() if p.suffix.lower() in PICTURES)
    site = re.sub(r"^https?://(www\.)?|/$", "", str((record.get("website") or {}).get("url") or ""))
    darkest = min(colors.values(), key=light, default="#141414")
    lightest = max(colors.values(), key=light, default="#ffffff")
    ink = darkest if light(darkest) < 0.06 else "#141414"
    named = [v for k, v in colors.items() if re.search(r"accent|primary|brand", k, re.I)]
    free = [v for k, v in colors.items() if not NOT_A_SET.search(k)]
    accent = named[0] if named else max(free or ["#ffb703"], key=saturation)
    videos = {p.stem: p for p in sorted((folder / "videos").glob("*")) if p.suffix.lower() in VIDEOS}
    return Brand(folder, str(record.get("name") or folder.name), site, colors, ink, lightest if light(lightest) > 0.8 else "#ffffff",
                 accent, {p.stem: p for p in photos}, display_font(folder, record), mark_of(folder, record), set_colors(colors, accent, ink), videos)


def set_colors(colors, accent, ink):
    """The colours a room may be painted in: the brand's own, without those kept for text, lines and errors."""
    out = {k: v if light(v) > 0.86 or light(v) < 0.05 or saturation(v) > 0.35 else tuned(v, -0.05, 1.45)  # a tint fills a card; a room needs more of it
           for k, v in colors.items() if not NOT_A_SET.search(k)}
    out.setdefault("accent", accent)
    out["dark"] = ink
    return out


def painted(brand, wall, accent=None):
    """A set in one colour: wall, floor, and words that can be read on it."""
    while max(contrast(brand.ink, wall), contrast(brand.paper, wall)) < WANT_TEXT:  # a middle tone: paler, until words can be read
        wall = tuned(wall, 0.02)
    ink = brand.ink if contrast(brand.ink, wall) >= WANT_TEXT else brand.paper
    options = [accent or brand.accent, *[c for c in brand.sets.values() if saturation(c) > 0.25], brand.paper, brand.ink]
    mark = next((c for c in options if distance(c, wall) > 0.22), brand.ink)
    on = brand.ink if contrast(brand.ink, mark) > contrast(brand.paper, mark) else brand.paper
    floor = tuned(wall, 0.035 if light(wall) < 0.05 else -0.03, 1.08)
    return {"wall": wall, "floor": floor, "ink": ink, "accent": mark, "onAccent": on}


def choose_set(brand, product, used, wish="", day=False):
    """The set for one product: far enough from its colour to stand out, not the set just seen, rather bold than pale.
    `day`: a scene in the open air, never a dark or a white one."""
    if wish:
        return painted(brand, brand.sets[wish])
    options = {k: v for k, v in brand.sets.items() if not (day and not 0.2 < light(v) < 0.72)} or dict(brand.sets)
    vivid = saturation(product) > 0.4  # its own colour, a tone apart: a vivid one goes paler, for a darker one turns muddy
    options["own"] = tuned(product, 0.32 if light(product) < 0.12 else 0.24 if vivid or light(product) < 0.4 else -0.16, 0.8)
    def worth(item):
        color = item[1]
        apart = distance(color, product)
        score = min(apart, 0.42) * 2.2 + min(saturation(color), 0.55) * 0.75
        score -= 1.2 if apart < 0.17 else 0
        score -= 0.4 if light(color) > 0.8 else 0  # near white looks like an empty page
        score -= 0.45 + 0.6 * sum(light(old) < 0.05 for old in used) if light(color) < 0.05 else 0  # one dark room is a contrast, two are gloom
        for back, old in enumerate(reversed(used[-5:])):
            if distance(old, color) < 0.09:
                score -= 0.75 / (back + 1)
        score -= 0.22 * sum(distance(old, color) < 0.09 for old in used)
        return score
    return painted(brand, max(options.items(), key=worth)[1])


def mark_for(mark, out):
    """Copy the mark beside the film, a picture with its empty border cut off. Returns its file name, shape (w / h) and
    tone: `dark` or `light` marks may be turned white or black to be seen on a set, a `tile` is shown as it is."""
    if mark.suffix.lower() == ".svg":
        text = mark.read_text(encoding="utf-8")
        box = re.search(r'viewBox="[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)"', text)
        (out / "mark.svg").write_text(text, encoding="utf-8")
        return "mark.svg", float(box.group(1)) / float(box.group(2)) if box else 1.0, "dark"
    from PIL import Image
    pic = Image.open(mark).convert("RGBA")
    pic = pic.crop(pic.getchannel("A").getbbox() or (0, 0, *pic.size))
    pic.save(out / "mark.png")
    if pic.getchannel("A").getextrema()[0] > 250:
        return "mark.png", pic.width / pic.height, "tile"
    small = pic.resize((64, 64))
    values = [sum(p[:3]) / 3 for p in small.getdata() if p[3] > 128] or [0]
    return "mark.png", pic.width / pic.height, "light" if sum(values) / len(values) > 170 else "dark"

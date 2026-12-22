"""Get a brand photo ready for the scenes: cut the product out, light it for a new set, and say what it is good for.

Each photo is worked on once and kept in the cache under its own fingerprint. A photo whose product can't be cut out
cleanly (it runs out of the picture, or its edge is unclear) is still useful as a whole picture; `why` says so.
"""
import hashlib
import json
import math
import subprocess
import tempfile
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

VERSION = "9"  # raise it when the pictures made here change, so old cached ones are not used
SIDE = 1024  # the model's input
LONG = 1900  # pixels of a cut-out's long side as the scenes use it
CROPPED = 0.012  # this share of the photo's border touched by the product: it runs out of the picture
SMALL = 480  # pixels of the product's long side: fewer look soft when it fills the screen
UNSURE = 0.16  # this share of the product with an unclear edge: a poor cut-out


@dataclass
class Photo:
    """One prepared photo. `cut` is true when the product can stand on any set; `parts` can fly on to it."""

    name: str
    file: str
    dir: str
    width: int
    height: int
    cut: bool = False
    why: str = ""
    color: str = "#888888"
    ground: str = "#dddddd"
    box: tuple = (0.0, 0.0, 1.0, 1.0)  # the product inside the photo: x, y, w, h as shares
    cut_width: int = 0
    cut_height: int = 0
    parts: list = field(default_factory=list)  # [{"file", "x", "y", "w", "h"}] as shares of the cut-out


def fingerprint(path):
    return hashlib.sha256(VERSION.encode() + Path(path).read_bytes()).hexdigest()[:20]


def hexed(rgb):
    return "#" + "".join(f"{int(round(min(255, max(0, v)))):02x}" for v in rgb)


def fill(rgb, known):
    """Paint the unknown pixels from the known ones around them, smoothly (a push-pull pyramid)."""
    if min(known.shape) <= 2 or known.min() > 0.999:
        w = known.sum()
        mean = (rgb * known[..., None]).sum((0, 1)) / max(w, 1e-6)
        return np.where(known[..., None] > 0.001, rgb, mean)
    h, w = known.shape
    ph, pw = h + h % 2, w + w % 2
    k = np.pad(known, ((0, ph - h), (0, pw - w)), mode="edge")
    c = np.pad(rgb, ((0, ph - h), (0, pw - w), (0, 0)), mode="edge") * k[..., None]
    ks = k.reshape(ph // 2, 2, pw // 2, 2).sum((1, 3))
    cs = c.reshape(ph // 2, 2, pw // 2, 2, 3).sum((1, 3))
    small = fill(cs / np.maximum(ks, 1e-6)[..., None], np.minimum(ks, 1.0))
    up = np.stack([np.asarray(Image.fromarray(small[..., i].astype(np.float32)).resize((pw, ph), Image.Resampling.BILINEAR))
                   for i in range(3)], -1)[:h, :w]
    return rgb * known[..., None] + up * (1 - known[..., None])


def labels(mask):
    """Connected areas of a small mask, largest first, as boolean arrays."""
    left, out = mask.copy(), []
    while left.any() and len(out) < 40:
        y, x = np.unravel_index(int(np.argmax(left)), left.shape)
        area = np.zeros_like(left)
        stack = [(y, x)]
        left[y, x] = False
        while stack:
            cy, cx = stack.pop()
            area[cy, cx] = True
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < left.shape[0] and 0 <= nx < left.shape[1] and left[ny, nx]:
                    left[ny, nx] = False
                    stack.append((ny, nx))
        out.append(area)
    return sorted(out, key=lambda a: -a.sum())


def resized(gray, size, how=Image.Resampling.BICUBIC):
    return np.clip(np.asarray(Image.fromarray(gray.astype(np.float32)).resize(size, how)), 0, 1)


def blurred(gray, radius):
    pic = Image.fromarray((np.clip(gray, 0, 1) * 255).astype(np.uint8))
    return np.asarray(pic.filter(ImageFilter.GaussianBlur(radius)), np.float32) / 255


def tidy(alpha):
    """Firm up the edge, drop specks and everything much smaller than the product."""
    a = np.clip((alpha - 0.12) / 0.76, 0, 1)
    small = resized(a, (256, 256), Image.Resampling.BOX) > 0.35
    areas = labels(small)
    if not areas:
        return a * 0
    keep = np.zeros_like(small)
    for area in areas:
        if area.sum() >= 0.08 * areas[0].sum():
            keep |= area
    near = Image.fromarray((keep * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))
    return a * (np.asarray(near.resize(a.shape[::-1], Image.Resampling.BILINEAR), np.float32) / 255 > 0.3)


def verdict(a):
    """Why this product can't stand on a new set, or an empty string."""
    share = float((a > 0.5).mean())
    if share < 0.03:
        return "no clear product in it"
    border = np.concatenate([a[:3].max(0), a[-3:].max(0), a[:, :3].max(1), a[:, -3:].max(1)])
    if float((border > 0.5).mean()) > CROPPED:
        return "the product runs out of the picture"
    unsure = float(((a > 0.08) & (a < 0.92)).sum() / max((a > 0.5).sum(), 1))
    if unsure > UNSURE or share > 0.9:
        return "the product's edge is unclear"
    return ""


def too_small(a, scale):
    ys, xs = np.nonzero(a > 0.5)
    size = round(max(np.ptp(xs), np.ptp(ys)) * scale)
    return f"the product is only {size} pixels large in it, too few to fill the screen" if size < SMALL else ""


def lab(rgb):
    v = np.clip(rgb, 0, 255) / 255
    v = np.where(v > 0.04045, ((v + 0.055) / 1.055) ** 2.4, v / 12.92)
    xyz = v @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]])
    f = np.cbrt(np.maximum(xyz / np.array([0.9505, 1.0, 1.089]), 0.008856))
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def find_parts(rgb, a):
    """Small things of another colour fixed on the product (charms, buttons, badges): masks, or an empty list."""
    side = 384
    small = np.stack([np.asarray(Image.fromarray(rgb[..., i].astype(np.float32)).resize((side, side), Image.Resampling.BOX))
                      for i in range(3)], -1)
    inside = resized(a, (side, side), Image.Resampling.BOX) > 0.97
    if inside.sum() < 500:
        return []
    px = lab(small)
    L, ab = px[..., 0], px[..., 1:]
    light = inside & (L > np.percentile(L[inside], 35))
    main, main_l = np.median(ab[light], 0), np.median(L[light])
    want = main * np.clip(L / max(main_l, 1), 0.25, 1.15)[..., None]
    far = np.linalg.norm(ab - want, axis=-1)
    odd = inside & (far > max(13.0, 0.36 * np.linalg.norm(main))) & (L > 18)
    pic = Image.fromarray((odd * 255).astype(np.uint8))
    pic = pic.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MinFilter(3)).filter(
        ImageFilter.MaxFilter(3))
    size = inside.sum()
    out = []
    for area in labels(np.asarray(pic) > 127):
        ys, xs = np.nonzero(area)
        h, w = np.ptp(ys) + 1, np.ptp(xs) + 1
        solid = area.sum() / (h * w)
        if 0.004 * size < area.sum() < 0.08 * size and solid > 0.42 and max(h, w) < 2.4 * min(h, w):
            out.append(area)
    if not 2 <= len(out) <= 9:
        return []
    return out


def save(rgb, alpha, path, size=None, sharp=True):
    arr = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha, 0, 1) * 255]).round().astype(np.uint8)
    pic = Image.fromarray(arr, "RGBA")
    if size and size != pic.size:
        pic = pic.resize(size, Image.Resampling.LANCZOS)
        if sharp:
            r, g, b, al = pic.split()
            rgb_pic = Image.merge("RGB", (r, g, b)).filter(ImageFilter.UnsharpMask(radius=2.2, percent=70, threshold=2))
            pic = Image.merge("RGBA", (*rgb_pic.split(), al))
    pic.save(path, quality=90, method=4)


def ground_shadow(alpha, w, h):
    """The dark line where the product touches the floor, and the soft pool around it, from the product's own outline."""
    pad = w // 6
    a = np.zeros((h + pad, w + 2 * pad), np.float32)
    a[:h, pad:pad + w] = alpha
    solid = a > 0.5
    has = solid.any(0)
    low = np.where(has, a.shape[0] - 1 - np.argmax(solid[::-1], 0), 0).astype(np.float32)
    floor = low[has].max() if has.any() else h
    near = has & (low > floor - 0.34 * h)  # columns whose lowest point is the sole, not a strap in the air
    ys = np.arange(a.shape[0], dtype=np.float32)[:, None]
    under = np.where(near, low, -1e6)[None]
    touch = ((ys > under - 0.05 * h) & (ys < under + 0.018 * h)).astype(np.float32)
    pool = ((ys > under - 0.16 * h) & (ys < under + 0.07 * h)).astype(np.float32)
    dark = np.maximum(0.85 * blurred(touch, w * 0.008), 0.55 * blurred(pool, w * 0.03))
    return dark, pad


def prepare(path, out, alpha):
    """Write one photo's pictures into `out` and return its Photo. `alpha` is the model's 1024 x 1024 mask."""
    src = Image.open(path).convert("RGB")
    photo = Photo(name=Path(path).stem, file=str(path), dir=str(out), width=src.width, height=src.height)
    scale = min(2.0, LONG / max(src.size))
    big = src.resize((round(src.width * scale), round(src.height * scale)), Image.Resampling.LANCZOS)
    big.filter(ImageFilter.UnsharpMask(radius=2.2, percent=60, threshold=2)).save(out / "photo.jpg", quality=92)
    work = src
    if max(src.size) > 1500:
        k = 1500 / max(src.size)
        work = src.resize((round(src.width * k), round(src.height * k)), Image.Resampling.LANCZOS)
    rgb = np.asarray(work, np.float32)
    a = tidy(resized(alpha.astype(np.float32) / 255, work.size))
    photo.why = verdict(a) or too_small(a, src.width / a.shape[1])
    photo.cut = not photo.why
    edge = np.concatenate([rgb[:8].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    photo.ground = hexed(np.median(edge, 0))
    solid = a > 0.95
    if solid.sum() > 200:
        px = rgb[solid]
        lum = px.mean(1)
        photo.color = hexed(np.median(px[(lum > np.percentile(lum, 40)) & (lum < np.percentile(lum, 92))], 0))
        ys, xs = np.nonzero(a > 0.5)
        photo.box = tuple(round(float(v), 4) for v in (xs.min() / a.shape[1], ys.min() / a.shape[0],
                                                      np.ptp(xs) / a.shape[1], np.ptp(ys) / a.shape[0]))
        clean = fill(rgb, (np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)))
                           > 127).astype(np.float32))
        clean = np.where((a > 0.985)[..., None], rgb, clean)
        layers(photo, out, rgb, clean, a)
    (out / "photo.json").write_text(json.dumps(asdict(photo)), encoding="utf-8")
    return photo


def layers(photo, out, rgb, clean, a):
    """The product alone, its blurred twin for the foreground, its shadow, its parts, and the photo without it."""
    size = Image.open(out / "photo.jpg").size
    wide = np.asarray(Image.fromarray(((a > 0.04) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13)), np.float32) / 255
    plate = fill(rgb, 1 - wide)
    Image.fromarray(np.clip(plate, 0, 255).astype(np.uint8)).resize(size, Image.Resampling.LANCZOS).save(
        out / "plate.jpg", quality=90)
    save(clean, a, out / "layer.webp", size)
    ys, xs = np.nonzero(a > 0.02)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    c, m = clean[y0:y1, x0:x1], a[y0:y1, x0:x1]
    h, w = m.shape
    k = min(2.2, LONG / max(h, w))
    photo.cut_width, photo.cut_height = round(w * k), round(h * k)
    save(c, m, out / "cut.webp", (photo.cut_width, photo.cut_height))
    pad = w // 5
    soft = Image.fromarray(np.dstack([np.pad(c, ((pad, pad), (pad, pad), (0, 0)), mode="edge"),
                                      np.pad(m, pad) * 255]).clip(0, 255).astype(np.uint8), "RGBA")
    f = 500 / max(soft.size)
    soft = soft.resize((round(soft.width * f), round(soft.height * f)), Image.Resampling.LANCZOS)
    soft.filter(ImageFilter.GaussianBlur(9)).save(out / "near.webp", quality=80)
    cast = Image.fromarray((np.pad(m, pad) * 255).astype(np.uint8)).resize(soft.size, Image.Resampling.LANCZOS)
    black = Image.new("RGBA", soft.size, (0, 0, 0, 0))
    black.putalpha(cast.filter(ImageFilter.GaussianBlur(5)))
    black.save(out / "cast.webp", quality=80)
    sw = 700
    sh = round(sw * h / w)
    dark, spad = ground_shadow(resized(m, (sw, sh)), sw, sh)
    shadow = np.zeros((*dark.shape, 4), np.uint8)
    shadow[..., 3] = (np.clip(dark, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(shadow, "RGBA").save(out / "shadow.webp", quality=85)
    if photo.cut:
        cut_parts(photo, out, c, m, a, rgb, (x0, y0, x1, y1), k)


def cut_parts(photo, out, c, m, a, rgb, crop, k):
    x0, y0, x1, y1 = crop
    masks = find_parts(rgb, a)
    if not masks:
        return
    gone = np.zeros_like(m)
    for n, area in enumerate(masks):
        full = resized(area.astype(np.float32), a.shape[::-1], Image.Resampling.BILINEAR)[y0:y1, x0:x1]
        grown = blurred(np.asarray(Image.fromarray(((full > 0.5) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)),
                                   np.float32) / 255, 1.2)
        ys, xs = np.nonzero(grown > 0.02)
        ty, by, lx, rx = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        name = f"part-{n}.webp"
        save(c[ty:by, lx:rx], grown[ty:by, lx:rx] * m[ty:by, lx:rx], out / name, (math.ceil((rx - lx) * k), math.ceil((by - ty) * k)))
        h, w = m.shape
        photo.parts.append({"file": name, "x": lx / w, "y": ty / h, "w": (rx - lx) / w, "h": (by - ty) / h})
        halo = np.asarray(Image.fromarray(((grown > 0.02) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)), np.float32) / 255
        gone = np.maximum(gone, halo)
    bare = fill(c, (1 - gone) * (m > 0.9))
    soft = blurred(gone, 2)[..., None]
    save(c * (1 - soft) + bare * soft, m, out / "bare.webp", (photo.cut_width, photo.cut_height))


def load(folder):
    return Photo(**json.loads((folder / "photo.json").read_text(encoding="utf-8")))


def prepared(paths, cache, tools, say=print):
    """Every photo ready to use, by path. `tools()` gives (node folder, model file) and is only asked when needed."""
    folders = {str(p): cache / "photos" / fingerprint(p) for p in paths}
    todo = [p for p, d in folders.items() if not (d / "photo.json").is_file()]
    if todo:
        home, model = tools()
        say(f"Cutting the product out of {len(todo)} photo{'s' if len(todo) > 1 else ''} (once per photo) ...")
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            args = []
            for i, p in enumerate(todo):
                raw = Path(tmp) / f"{i}.rgb"
                raw.write_bytes(Image.open(p).convert("RGB").resize((SIDE, SIDE), Image.Resampling.LANCZOS).tobytes())
                args += [str(raw), str(Path(tmp) / f"{i}.gray")]
            subprocess.run(["node", str(home / "cutout.mjs"), str(model), *args], check=True, cwd=home)
            for i, p in enumerate(todo):
                mask = np.frombuffer((Path(tmp) / f"{i}.gray").read_bytes(), np.uint8).reshape(SIDE, SIDE)
                folders[p].mkdir(parents=True, exist_ok=True)
                prepare(p, folders[p], mask)
    found = {}
    for p, d in folders.items():
        photo = load(d)
        photo.name, photo.file, photo.dir = Path(p).stem, p, str(d)
        found[p] = photo
    return found


def sheet(photos, path):
    """One picture of every photo with its name, its cut-out and what it can do."""
    from PIL import ImageDraw, ImageFont
    cols, cell = min(5, len(photos)), 300
    rows = math.ceil(len(photos) / cols)
    out = Image.new("RGB", (cols * cell, rows * (cell + 46)), "white")
    draw, font = ImageDraw.Draw(out), ImageFont.load_default(20)
    for i, p in enumerate(photos):
        x, y = i % cols * cell, i // cols * (cell + 46)
        pic = Image.open(Path(p.dir) / "photo.jpg")
        pic.thumbnail((cell - 8, cell - 8))
        out.paste(pic, (x + 4, y + 4))
        draw.text((x + 8, y + cell), p.name[:28], "black", font)
        note = ("cut-out" + (f", {len(p.parts)} parts" if p.parts else "")) if p.cut else "whole photo only"
        draw.text((x + 8, y + cell + 21), note, "#0a7a2f" if p.cut else "#b03010", font)
    out.save(path, quality=88)

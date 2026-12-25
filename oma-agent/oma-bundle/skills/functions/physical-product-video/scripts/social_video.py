"""Make a finished social video from a storyboard: product scenes, words, music and effects, checked.

  python3 -I social_video.py photos BRAND [--out photos.jpg]        what the brand's photos can do, with a picture of them all;
                                                                    --generated FOLDER adds the ones made for the campaign
  python3 -I social_video.py music "warm acoustic relaxed"          licensed tracks that fit, with their ids
  python3 -I social_video.py check storyboard.json                  every mistake, and how to fix it
  python3 -I social_video.py draft storyboard.json OUT              OUT/draft.jpg: two frames of every scene, in about a minute
  python3 -I social_video.py make storyboard.json OUT               OUT/video.mp4, cover.jpg, CREDITS.md, storyboard.json

BRAND is the folder with the brand's config.yaml. The first run installs its tools once (about 500 MB in the cache folder).
Exit 0: done. 1: something to fix, said in plain words. 2: a tool, download or render failed.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def with_pictures():
    """Go on in a Python that has numpy and Pillow: OMA's own, when `python3` on the PATH is a bare one."""
    try:
        import numpy  # noqa: F401
        import PIL  # noqa: F401
        return
    except ImportError:
        pass
    tried = {os.path.realpath(sys.executable)} if not os.environ.get("SOCIAL_VIDEO_PYTHON") else set()
    places = [os.environ.get("HERMES_PYTHON") or "", *[os.path.join(d, "python3") for d in os.environ.get("PATH", "").split(os.pathsep)]]
    for python in places:
        if not os.path.isfile(python) or os.environ.get("SOCIAL_VIDEO_PYTHON"):
            continue
        if python in tried:
            continue
        tried.add(python)
        if subprocess.run([python, "-I", "-c", "import numpy, PIL"], capture_output=True).returncode == 0:
            os.environ["SOCIAL_VIDEO_PYTHON"] = python
            os.execv(python, [python, "-I", str(Path(__file__).resolve()), *sys.argv[1:]])
    sys.exit("This needs OMA's own Python, the one with numpy and Pillow. None was found on the PATH.")


def brand_of(data, file):
    """The brand's record, with the campaign's generated pictures and clips beside its own. A path may start at the storyboard."""
    from sv import brand
    folder = data.get("brand")
    if not isinstance(folder, str) or not folder:
        raise brand.NoBrand('Set "brand" to the folder that holds the brand\'s config.yaml.')
    record = brand.load(file.parent / Path(folder).expanduser())
    if generated := data.get("generated"):
        record.add_generated(file.parent / Path(str(generated)).expanduser())
    return record


def checked(file):
    """The storyboard, its brand and its photos, ready to film. Raises with every mistake found."""
    from sv import film, storyboard
    data = storyboard.read(file)
    brand = brand_of(data, file)
    board = storyboard.check(data, brand.photos, brand.sets)
    film.check_clips(board, Path(file).parent, brand)
    if len(sound_tracks := music_ids()) and "-" in board.music and " " not in board.music and board.music not in sound_tracks:
        raise storyboard.Mistakes([f'There is no track "{board.music}".{storyboard.nearest(board.music, sound_tracks)} Use an id from the music command, or mood words.'])
    names = list(dict.fromkeys(n for s in board.scenes for n in s.photos))
    done = film.prepare_photos([brand.photos[n] for n in names])
    photos = {n: done[str(brand.photos[n])] for n in names}
    try:
        storyboard.check_photos(board, photos)
    except storyboard.Mistakes:  # say which of the brand's other photos would do
        every = film.prepare_photos(list(brand.photos.values()))
        storyboard.check_photos(board, {n: every[str(p)] for n, p in brand.photos.items()})
        raise
    return board, brand, photos


def music_ids():
    from sv import film, sound
    return sound.tracks(film.cinetic())


def photos_command(args):
    from sv import brand, film, photos
    record = brand.load(args.brand)
    if args.generated:
        record.add_generated(Path(args.generated).expanduser().resolve())
    if not record.photos:
        print(f"The brand record at {record.folder} lists no photos. Ask for product photos: this video is made from them.")
        return 1
    found = list(film.prepare_photos(list(record.photos.values())).values())
    out = Path(args.out).resolve()
    photos.sheet(found, out)
    print(f"{record.name}: {len(found)} photos. Look at {out}")
    made = {file.stem for file in record.generated}
    for p in found:
        does = "cut-out: every scene" if p.cut else f"whole photo: closeup and photo only ({p.why})"
        print(f"  {p.name:<24} {p.color}  {'generated, ' if p.name in made else ''}{does}{f'; {len(p.parts)} parts: snap' if p.parts else ''}")
    print(f"Set colours: {', '.join(record.sets)}")
    if record.videos:
        print(f"Videos of its own: {', '.join(record.videos)}. Look at them with the clips command.")
    return 0


def clips_command(args):
    from sv import brand, film
    files = []
    for name in args.clips:
        path = Path(name).expanduser().resolve()
        files += list(brand.load(path).videos.values()) if (path / "config.yaml").is_file() else [path]
    lost = [str(p) for p in files if not p.is_file()]
    if lost or not files:
        print(f"There is no file at {', '.join(lost)}." if lost else "The brand record has no videos folder with clips in it.")
        return 1
    out = Path(args.out).resolve()
    with tempfile.TemporaryDirectory(dir=film.cache()) as tmp:
        film.clip_sheet(files, out, Path(tmp))
    print(f"Look at {out}: one row a clip, each picture with its second.")
    return 0


def music_command(args):
    from sv import film, sound
    known = music_ids()
    with tempfile.TemporaryDirectory(dir=film.cache()) as tmp:
        ids = sound.choices(film.cinetic(), tmp, args.mood)[:8]
    for i in ids:
        t = known[i]
        print(f"  {i:<40} {t.get('bpm_measured')} bpm  {', '.join(t.get('mood', []))}{'  (needs a credit line in the caption)' if t.get('credit') else ''}")
    return 0


def check_command(args):
    board, _, _ = checked(Path(args.storyboard).resolve())
    print(f"The storyboard is ready: {len(board.scenes)} scenes, {board.seconds:g} seconds, {board.format}.")
    return 0


def staged(args, job):
    """Everything up to the render: (board, brand, track, film, tool folder, site, plan file)."""
    from sv import film, sound
    file = Path(args.storyboard).resolve()
    board, brand, photos = checked(file)
    home = film.tools()
    print("Fetching the music ...")
    folder = film.cache() / "sound"
    folder.mkdir(exist_ok=True)
    track = sound.fetch(film.cinetic(), folder, board.music, board.seconds, film.FPS)
    made = film.plan(board, brand, photos, track.beat)
    site, plan = film.stage(home, made, brand, photos, job)
    for scene, drawn in zip(board.scenes, made["scenes"]):
        if scene.clip:
            film.clip_frames(scene, (made["width"], made["height"]), site / "public" / drawn["clip"], drawn["frames"] + film.CLIP_TAIL)
    return board, brand, track, made, home, site, plan


def draft_command(args):
    from sv import film
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=film.cache()) as tmp:
        job = Path(tmp)
        _, _, _, made, home, site, plan = staged(args, job)
        frames, notes = [], []
        for n, s in enumerate(made["scenes"], 1):
            for share in (0.3, 0.8):
                f = min(made["frames"] - 1, s["from"] + round(s["frames"] * share))
                frames.append(f)
                notes.append(f"{n} {s['type']} {f / film.FPS:.1f} s")
        film.contact_sheet(film.stills(home, site, plan, frames, job / "stills"), notes, out / "draft.jpg", made["height"] > made["width"])
    print(f"Look at {out / 'draft.jpg'}: every scene at two moments. Change the storyboard, or run make.")
    return 0


def cover_frame(first):
    """The moment of the opening scene that shows it whole: before the first change of colour, after everything has arrived."""
    if first["type"] == "swap":
        return 18
    return round(first["frames"] * 0.8) if first["type"] in ("bands", "pile", "snap", "step") else min(first["frames"] - 8, 40)


def make_command(args):
    from sv import film, sound
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=film.cache()) as tmp:
        job = Path(tmp)
        board, brand, track, made, home, site, plan = staged(args, job)
        seconds = made["frames"] / film.FPS
        long = board.format == "youtube"
        effects = sound.pick_effects(film.sounds(home, plan), film.FPS, 12 if long else 6, made["scenes"][-1]["from"] / film.FPS)
        folder = film.cache() / "sound"
        found = sound.fetch_effects(film.cinetic(), folder, dict.fromkeys(k for _, k in effects))
        first = made["scenes"][0]
        cover = film.stills(home, site, plan, [cover_frame(first)], job / "cover")[0]
        film.render(home, site, plan, job / "silent.mp4")
        silent = film.small_enough(job / "silent.mp4", seconds, job)
        level, peak = sound.mix(silent, out / "video.mp4", track, effects, found, folder, seconds)
        print(f"Sound: {level:.1f} LUFS, peak {peak:.1f} dBTP, {len(effects)} effects, \"{track.about.get('title')}\" ({track.about['id']}).")
        shutil.copyfile(cover, out / "cover.jpg")
    shown = list(dict.fromkeys(brand.photos[n] for s in board.scenes for n in s.photos))
    (out / "CREDITS.md").write_text(sound.credits(track, effects, found, brand, shown, [(Path(c), film.clip_record(Path(c))) for c in dict.fromkeys(s.clip for s in board.scenes if s.clip)]), encoding="utf-8")
    if Path(args.storyboard).resolve() != out / "storyboard.json":
        shutil.copyfile(args.storyboard, out / "storyboard.json")
    print(f"Made {out / 'video.mp4'}: {seconds:.1f} seconds, {(out / 'video.mp4').stat().st_size / film.MB:.1f} MB. Checking it ...")
    sys.stdout.flush()
    verdict = subprocess.run([sys.executable, "-I", str(HERE / "check_video.py"), str(out / "video.mp4"), "--format", board.format, "--credits", str(out / "CREDITS.md"),
                              "--cover", str(out / "cover.jpg")])
    if track.about.get("credit"):
        print(f"The caption or description must carry: {track.about['credit']}")
    print(f"Now look at the cover, and at every change of scene: check_video.py {out / 'video.mp4'} --looks {out / 'looks'}" if verdict.returncode == 0 else "Fix what is listed in the storyboard and run make again.")
    return min(verdict.returncode, 2)


def main(argv=None):
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("photos")
    p.add_argument("brand")
    p.add_argument("--generated", help="the folder with the pictures made for this campaign")
    p.add_argument("--out", default="photos.jpg")
    p.set_defaults(run=photos_command)
    p = commands.add_parser("clips")
    p.add_argument("clips", nargs="+", help="video files, or the brand's folder for its own videos")
    p.add_argument("--out", default="clips.jpg")
    p.set_defaults(run=clips_command)
    p = commands.add_parser("music")
    p.add_argument("mood")
    p.set_defaults(run=music_command)
    p = commands.add_parser("check")
    p.add_argument("storyboard")
    p.set_defaults(run=check_command)
    for name, command in (("draft", draft_command), ("make", make_command)):
        p = commands.add_parser(name)
        p.add_argument("storyboard")
        p.add_argument("out")
        p.set_defaults(run=command)
    args = parser.parse_args(argv)
    from sv import brand, film, sound, storyboard
    try:
        return args.run(args)
    except storyboard.Mistakes as e:
        print(f"{len(e.list)} thing{'s' if len(e.list) > 1 else ''} to fix in the storyboard:")
        for line in e.list:
            print(f"- {line}")
        return 1
    except brand.NoBrand as e:
        print(e)
        return 1
    except (film.Stop, sound.NoSound) as e:
        print(f"Stopped: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    with_pictures()
    sys.path.insert(0, str(HERE))
    sys.stdout.reconfigure(line_buffering=True)
    sys.exit(main())

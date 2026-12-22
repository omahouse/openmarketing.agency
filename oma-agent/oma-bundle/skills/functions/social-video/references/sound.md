# Sound for social videos

Every Reel, Short and YouTube video ships with sound: a music bed, plus a few effects on things that visibly happen.
The post APIs can't add a platform's music, so the sound is in the MP4 before it is saved. The words on screen still
carry the point for people who watch muted.

The tools and rules come from the `cinetic` skill. Load it with `skill_view`; below, `<cinetic>` is its folder. Read its
`references/sound-design.md` for which sounds to use and never use. This file covers only what social adds. Needs `node`
and `ffmpeg`. Run everything in `terminal` from the video's own folder, so the files land in its `public/`.

## 1. Pick the bed

Take 2 or 3 mood words from the brand's voice and this video's idea, then:

```sh
node <cinetic>/kit/scripts/sfx.mjs shortlist --mood "warm acoustic relaxed"
node <cinetic>/kit/scripts/sfx.mjs shortlist --for footwear
node <cinetic>/kit/scripts/sfx.mjs music mixkit-just-keep-walking-963 --as bed
node <cinetic>/kit/scripts/sfx.mjs fit public/music/bed.mp3 --hit 120 --len 360 --fps 30
```

| The video feels | Mood words | `--for` |
|---|---|---|
| Warm, handmade, family | `warm acoustic relaxed` | `home`, `family` |
| Calm, soft, clean | `calm lo-fi atmospheric` | `beauty`, `wellness` |
| Active, outdoors | `acoustic uplifting carefree` | `footwear`, `outdoor` |
| Fun, an offer, food | `cheerful playful funk` | `food`, `sale` |
| Tech | `minimal confident` | `ai product`, `dev tool` |

- Take the best fit that isn't the bed of the brand's last three videos or marked as a worked example's.
- Prefer a track without `CREDIT REQUIRED` on Instagram. With one, the caption must carry the credit (section 4).
- `fit` prints start times that put the main hit (frame 120 here) on a beat. Take the first that says "on the first beat
  of a bar". For a track with no steady grid, start at the `startFrom` that `music` printed.
- Mood words come from the libraries' tags. Nobody listened. Never write that you heard a track.

## 2. Place 3 or 4 effects

Put an effect only where something visibly happens: a product lands, a price appears, a box opens. At most one a second,
none on the end card. Get them with `sfx.mjs get <id> <id>`; `public/sfx/sfx.json` gives each one's `leadMs`.
`adelay` = the event's time in ms minus `leadMs`. These volumes sit 4 to 7 dB over a bed at -14 LUFS:

| What happens | Effect | `volume` | `leadMs` |
|---|---|---|---|
| A label or price appears | `mixkit-3124` | 1dB | 0 |
| A product is set down | `kenney-rpg-dropleather` | 2dB | 44 |
| A card or box lands | `kenney-interface-bong_001` | -2dB | 0 |
| Fabric or paper moves | `kenney-rpg-cloth2` | 7dB | 39 |
| A fast slide | `kenney-rpg-cloth1` | 3dB | 131 |

## 3. Mix to -14 LUFS

Aim for -14 LUFS (-15 to -13 is fine) with the true peak under -1 dBTP. First measure the part of the bed you use:

```sh
ffmpeg -hide_banner -nostats -ss 59.76 -t 12 -i public/music/bed.mp3 -af ebur128 -f null -
```

The bed's `volume` is -14 minus the `I:` it prints (it printed -14.7, so 0.7dB). Then mix. This is a 12 s video with
events at 1.5, 4.0, 6.5 and 9.0 s; the fade-out starts 1.2 s before the end:

```sh
ffmpeg -v error -y -i silent.mp4 -ss 59.76 -t 12 -i public/music/bed.mp3 \
  -i public/sfx/mixkit-3124.wav -i public/sfx/kenney-rpg-dropleather.ogg \
  -i public/sfx/kenney-rpg-cloth2.ogg -i public/sfx/kenney-rpg-cloth1.ogg -filter_complex "
  [1:a]aresample=48000,volume=0.7dB,afade=t=in:d=0.1,afade=t=out:st=10.8:d=1.2[bed];
  [2:a]aresample=48000,volume=1dB,adelay=1500:all=1[a];
  [3:a]aresample=48000,volume=2dB,adelay=3956:all=1[b];
  [4:a]aresample=48000,volume=7dB,adelay=6461:all=1[c];
  [5:a]aresample=48000,volume=3dB,adelay=8869:all=1[d];
  [bed][a][b][c][d]amix=inputs=5:duration=first:normalize=0,alimiter=limit=0.75:level=false[mix]" \
  -map 0:v -map "[mix]" -map_metadata -1 -map_chapters -1 -c:v copy -c:a aac -b:a 192k -ac 2 -movflags +faststart final.mp4
ffmpeg -hide_banner -nostats -i final.mp4 -af ebur128=peak=true -f null -
```

Read `I:` and `Peak:` in the summary. If `I:` is off, add the difference to every `volume` and mix again. `inputs` is the
bed plus the effects. Keep `-map_metadata -1 -map_chapters -1`: they keep the music file's tags out of the video.

These commands need no Python. OMA's Python has numpy, Pillow and PyAV, but no `pip` and no OpenCV, and single-query runs
block inline `python3 -c` and `node -e`. If you need a script, save it with `write_file` and run the file.

## 4. Credits

Write `CREDITS.md` beside the video from `public/music/music.json` and `public/sfx/sfx.json`, only for sounds in the mix.
`sfx.mjs credits` reads Cinetic film code, so it finds nothing for a video mixed this way.

```md
## Sound
- Music: "Rainbows" by Kevin MacLeod. File: <url>. Page: <page>. Licence: CC BY 4.0, <licenceUrl>. Fetched 2026-12-22.
- Effect: "RPG Audio: dropLeather" by Kenney. Page: <page>. Licence: CC0.
## Must be in the caption or description
Music: "Rainbows" by Kevin MacLeod (incompetech.com), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/, shortened and mixed.
```

- CC BY (Incompetech, Audionautix): the credit line is required. Give it to the writer word for word. It goes in the
  Instagram caption or the YouTube description **before** the video is posted. Kevin MacLeod's music is in YouTube's
  Content ID, and a missing credit brings a claim.
- Mixkit and Kenney: no line in the caption. Write "none" under the second heading, and keep the record.
- A Short longer than 1 minute is blocked while it has a claim. Keep Shorts to 60 seconds, or use a Mixkit bed.
- If a claim comes, tell the owner and send `CREDITS.md`. Mixkit helps at team@mixkit.co. Never promise "no claims".

## 5. When a download fails

1. Try the next track or effect on the list. Give each track its own `--as` name, or delete the old file first: `music`
   keeps a file that already exists and records the new title on the old sound.
2. Then change source: Mixkit, Audionautix, Incompetech (can be slow; allow 5 minutes). For a track outside the list, read
   its licence page, then `sfx.mjs music <file url> --as bed2 --page <page> --licence cc-by-4.0 --credit "<line>"`.
3. Then ask for a track the brand owns or licenses, and return `needs_input`. Never ship a silent video.

Never use trending or platform music, a song people know, a cover of one, or audio taken from another post. Meta's and
YouTube's own libraries need a signed-in person. Fetch only the tracks you need: Mixkit forbids bulk downloads by script.

## 6. Voiceover is optional

Add a voice when the video explains something: steps, a demo, a founder's reason. Leave it out for a product look, a mood
or an offer that fits in a few words. Use the voice in the brand's `look.json` (`brand-look` picks it). Bring the voice to
-14 LUFS and the bed to about -24, drop effects that land on a word, and caption every spoken word.

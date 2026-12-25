---
name: physical-product-video
version: 5
description: >-
  Makes a finished Reel, Short or YouTube video of a physical product from the brand's own photos, with
  generated pictures and clips around it: you pick full-screen scenes and write a few words in a storyboard,
  one command checks it, cuts the product out, sets the cuts to licensed music, renders, and writes the cover
  and credits. It does not post.
humanize: false
---

# Physical product video (v5)

You choose the scenes and the words. The program does the rest: sets, light, motion, cut-outs, music, effects, cuts on
the beat, loudness, cover, credits and checks. You write no code and no coordinates.

## When to use it

- An ad, Reel or Short (10 to 30 seconds, 9:16) or a YouTube video (30 to 180 seconds, 16:9) about a **physical product**
  that has photos in the brand record.
- For an app, files or a course use `digital-product-video`; for work done for people, `service-video`; for a launch, `short-video` or `launch-film`.
- When the idea needs a shot no scene here can show, build that video with `cinetic`.

## Video types
The type is the idea of the whole video; the scenes below are its parts. Never the same type twice in a row on a channel. Most need only photos. The `cinetic` ones are made by "Making the video types" (`references/video-types.md` in `oma-campaigns`), and pass this function's check: `scripts/check_video.py <video> --format reel|short|youtube --credits CREDITS.md --cover cover.jpg`.

| Type | Source, made with | What happens | Needs | Not for |
|---|---|---|---|---|
| `versions` | assets, scenes | The frame stays, only the product changes, one a second, on the beat. Ends on all of them: "Which one is yours?" | A clean photo of each colour or version, 3 or more | One product in one colour |
| `collage` | assets, scenes | Products fall in, stack up and burst out around one big word, then the pack shot | 3 or more clean photos | Something that needs proof |
| `hero` | assets, scenes | The whole product lands, then two or three close views that each show one detail, then the whole again | 1 clean photo, 2 or more sharp details | Plain packaging |
| `versus` | assets, scenes | Two of the brand's own products, sizes or materials, two or three rounds with one fact each | The same facts for both | Another brand, or "better quality" |
| `inside` | assets, scenes or a carousel | What fits in it, or what is in the box, one thing at a time, at its true size | Photos of the things, sizes from the record | Single things |
| `tour` | assets, `cinetic` | One camera move past the range, each product in its own colour, its name large behind it, with a different close view for each | 3 to 5 clean photos | Fewer than 3 products |
| `how-to` | clips or assets, scenes | The question, the steps in order, the right result | The steps in the record; clips or a photo of each | What nobody asks |
| `in-use` | clips, scenes | A small story: before, picking it up, using it, the good moment. The brand's own clips are at least half of it. | 3 or more clips of the product in use | Stock or generated footage alone: it becomes two different ads |
| `made` | clips or assets, scenes | Hands and tools at work, step by step, then the finished piece | Real pictures of the real steps | Guessing how it is made |
| `story-2d` | 2d, `cinetic` | A drawn scene that changes with each version or use, with the product drawn true | A drawing sheet that passes | A product people have to see to believe |
| `model-3d` | 3d, `cinetic` | The product as a model: turned, opened, taken apart or poured, in one or two camera moves | Photos from the front and the side; checked facts for every part shown | Soft, furry or very detailed products |

- `story-2d` and `model-3d` are the special ones: at most one of each a month, and never both in one week.
- A `model-3d` or `story-2d` shows the pattern and the colours of a real version. The caption never says "photo" or "real".
- 16:9 videos use `how-to`, `versus`, `hero` or `made`.

Scenes to build each type from, with no scene type twice in a row: `versions` from `swap` and `bands`; `collage` from `drop`, `pile` and `word`; `hero` from `drop`, `closeup` and `photo`; `versus` from `duo` and `split`; `inside` and `how-to` from `step`, `closeup` and `photo`; `in-use` and `made` from `clip` and `photo`, with a product scene between them. The last one is always `end`. When `check` asks for more scene types, add a `closeup`, `photo` or `word` that says something new.

## Steps

Commands run in `terminal`. `<skill>` is this skill's folder, `<brand>` the brand record's folder (the one with
`config.yaml`), `OUT` your output folder. The first run installs its tools once: give it a
`timeout` of 600.

1. **See the photos.** `python3 -I <skill>/scripts/social_video.py photos <brand> --out OUT/photos.jpg`, then open the
   picture with `vision_analyze`. The list says what each photo can do. Use only these names.
   When the script names generated pictures, add `--generated <folder>`: they are in the list too.
2. **Read the script** you were given. If there is none, write the message first: one idea, only facts from the brand
   record. Turn each beat into one scene. Keep the script's words and order; where they are too long for a scene,
   shorten them without changing what they claim.
3. **Write `OUT/storyboard.json`** (example below) and check it: `... social_video.py check OUT/storyboard.json`. Fix every
   line it prints and check again.
4. **Look before you render.** `... social_video.py draft OUT/storyboard.json OUT` writes `OUT/draft.jpg`: every scene at two
   moments. Open it with `vision_analyze`. Does each picture show what its words say? Is the right product in it?
5. **Make it.** `... social_video.py make OUT/storyboard.json OUT` takes 1 to 5 minutes (give it a
   `timeout` of 600). It writes `video.mp4`, `cover.jpg`, `CREDITS.md` and prints PASS or FAIL lines.
   For a FAIL, change the storyboard and make it again.
6. **Look at the result**: the cover, then `python3 -I <skill>/scripts/check_video.py OUT/video.mp4 --looks OUT/looks`, which writes
   `joins-*.jpg` (each change of scene, frame by frame) and `closing.jpg` (the last seconds). Open each one.
   Then hand over the files. If `CREDITS.md` names a line for the caption, pass it on word for word.

## The storyboard

| Field | What to write |
|---|---|
| `format` | `reel`, `short` or `youtube` |
| `brand` | the brand record's folder; colours, font, mark and photos come from there |
| `generated` | only when there are any: the folder with the generated pictures and clips. Use them by their file names, like the brand's own |
| `music` | 2 or 3 mood words (`"warm acoustic relaxed"`), or a track id from `social_video.py music "<mood words>"` |
| `scenes` | the scenes in order; the last one is `end` |

Every scene has `type`, `photo` (one name, or a list; a `clip` has `clip`), `words` and `seconds`. Optional: `more` (a second, smaller line) and `set`
(a brand colour name for the room; leave it out and a fitting one is picked). Put `*stars*` around one word to mark it.

| Type | What it shows | Good for | Takes |
|---|---|---|---|
| `drop` | the product falls, squashes, bounces, hops on the beat | an opening, a new product | 1 photo |
| `closeup` | the camera travels close over the product | material, texture, a detail | 1 photo, any kind |
| `slide` | the product slides in past the camera and brakes | speed, a new part of the story | 1 photo (a 2nd passes in front) |
| `swap` | product and set change colour together | colours or versions | 2 to 4 photos, `labels`, no `more` |
| `duo` | two products come in from opposite edges | a pair, two ranges | 2 photos |
| `pile` | products drop in until the frame is full | the whole range | 1 to 6 photos, no `more` |
| `photo` | a whole photo, its layers moving apart | people, places, product in use | 1 photo, any kind |
| `clip` | footage fills the frame | somebody using the product, life around it | `clip` instead of `photo`; `start`, `focus` |
| `snap` | the small parts on the product fly in and snap on | charms, buttons, add-ons | 1 photo listed with parts |
| `word` | one huge word, the product in front of it and behind it | the word to remember | `words` up to 11 letters |
| `split` | two halves, each growing in turn | this or that | 2 photos, 2 `labels`, no `more` |
| `step` | something is done to the product | how-to steps | 1 photo, `action`, `number` |
| `bands` | one band of colour per product | a list of three to five | 3 to 5 photos, `labels`, no `more` |
| `float` | the product floats between clouds | light, soft, comfortable | 1 photo |
| `end` | the product large, the brand's mark, one line | always last | 1 photo; `more` for the site's address |

`action` for a `step`: `wash` (water and foam), `brush`, `wipe` (a cloth), `dry` (air and shade), `avoid` (a hot sun crossed out),
`measure` (a ruler), `squeeze` (pressed, springs back).

```json
{
  "format": "short",
  "brand": "/path/to/oma/brand",
  "music": "warm acoustic relaxed",
  "scenes": [
    {"type": "drop", "photo": "mug-blue", "words": "Your *morning* mug.", "seconds": 2.4},
    {"type": "closeup", "photo": "mug-blue-detail", "words": "Glazed by hand", "seconds": 2.2},
    {"type": "swap", "photo": ["mug-blue", "mug-sand", "mug-moss"], "words": "Pick a glaze", "labels": ["Blue", "Sand", "Moss"], "seconds": 4.2},
    {"type": "photo", "photo": "kitchen-table", "words": "Big enough for soup", "seconds": 2.4},
    {"type": "word", "photo": "mug-sand", "words": "STURDY", "more": "Thick stoneware walls", "seconds": 2.6},
    {"type": "end", "photo": "mug-blue", "words": "Which one is yours?", "more": "yourshop.example", "seconds": 2.8}
  ]
}
```

## People in the video

An ad feels alive when somebody uses the product. `clip` puts footage in any format: ad, Reel, Short or YouTube video.

```json
{"type": "clip", "clip": "walking", "start": 3, "focus": 0.6, "words": "Out the door.", "seconds": 2.2}
```

`clip` is the name of one of the brand's own videos (its `videos` folder) or of a generated clip, or the path of a video file. `start` is the second where the
scene begins. `focus` is the part of a wide clip that stays in a tall frame: 0 left, 0.5 middle, 1 right. The clip's own sound is not used.

1. **See the clips:** `... social_video.py clips <brand> --out OUT/clips.jpg` (or give it files), then open the picture. Read what happens
   in it, not the file's name. Take the seconds where something happens and is easy to understand on a phone.
2. **Tell one small story:** before, putting it on or picking it up, using it, the feeling. Three or four words a scene. `Heels off.` `Clogs on.`
   `Out the door.` A product scene stands between two clips.

Where people come from, best first:

- **The brand's own clips and photos of somebody using the product.** Give this moment the longest scene.
- **Generated pictures and clips** of life around the product: a place, hands, somebody at work or on the way. The tool has never seen the product, so the product
  is in the scene before or after, not in these. How they are made: [Generated pictures and clips](../../oma/oma-campaigns/plays/product-social/rules.md#generated-pictures-and-clips).
- **Free stock footage** for life around the product. Fetch it with Cinetic: `node kit/scripts/assets.mjs search "<words>" --kind video --people
  --out stock.json`, then `get "#1" --from stock.json --to OUT/clips`. This keeps the licence record; without one the clip is refused.
  - Nobody in it may seem to wear, use, own or recommend the product. When you sell shoes, do not show their shoes. No claim about the
    product on their picture.
  - The licence does not clear the people, brands or landmarks in a clip. Take clips where no face, logo or famous place can be recognised:
    hands, feet, somebody from behind.
- Nobody generated, and nobody in stock footage, is called a customer.

## What makes it good

- **Open on the product and the point.** The first scene names the idea in five words or fewer; `drop`, `slide`, `word` or
  `swap` start strongest.
- **Few words.** One thought per scene, spoken language, no slogans you could put on any product.
- **Show what the words say.** Words about colour go on `swap` or `bands`, about grip on a `closeup` of the sole.
- **Change the picture.** No type twice in a row; mix one product, several, a close view, a whole photo.
- **YouTube**: 10 to 18 scenes. Say what the viewer gets, then the steps in order with something else between two `step`s
  (a `closeup` of what it is about, a `photo`), then a short recap in `bands` or `swap`, then `end`.
- **Only true words.** Every claim, name and number is in the brand record or the script you were given.

`references/sound.md` tells which music fits and what credits need. Two videos in a row never use the same track.

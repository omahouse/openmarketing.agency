# The scenes: what the viewer sees while the speaker talks

A clip with people gets a list of beats in `clip.json`. A beat starts when a phrase is said and lasts until the next beat.

```json
{"at": "the oven died", "show": "half", "scene": "photo", "args": {"file": "pics/oven-2.jpg"}}
```

- `at`: the first 2 to 5 words of the beat, copied from `units.txt` (with `fix` spellings). The first beat has `"at": 0`.
- `show`: `speaker` (the person or the people), `close` (1.3 times nearer to the one who speaks), `half` (the picture above, the speaker below), `full` (the picture alone, the voice goes on).
- Every beat changes what the viewer sees. Two `speaker` beats in a row change nothing: the plan check fails them. When nothing can be shown, go `close` at a strong sentence and back to `speaker` at the next one.
- A cue such as `"on": "email"` is a word said **while this beat is on**. The thing appears exactly then.

## Which picture

Take the first line that fits. A real picture wins over a drawing.

| The speaker talks about | Scene | `args` |
|---|---|---|
| a known person, company, place, thing, event, work of art | `photo` | `file`; `label` (2 to 5 words, optional); for a slow move over a tall picture `from` and `to`: `[x, y, zoom]`, x and y from 0 to 1 |
| two or three known things, one after the other | `photos` | `items`: `[{"file", "label", "on"}]` |
| something that the press wrote about | `article` | `source` ("TechCrunch, January 2025"), `title` (the exact headline), `url`, `mark` (the part to mark), `on` |
| an amount, a count, a record | `counter` | `to` (a number, with its decimals: 1.5 stays 1.5), `prefix` ("$"), `suffix` ("%"), `label`: what is counted ("months", "raised", "users"), never the topic; `icon: "bot"` only when an AI did it; `sec` |
| from this much to that much | `bars` | `from`: `{"value", "label"}`, `to`: `{"value", "label", "on"}`, `unit`, `title` |
| something that grew or fell, with no numbers said | `trend` | `label`: what it counts ("Users"), `from` and `to`: the ends of the time ("2015", "today"), `shape`: `even` (the default), `down`, or `faster` / `slower` with `said`: the speaker's words for it |
| a few against many | `versus` | `few` (a number), `fewLabel`, `many` (up to 240), `manyLabel`, `on` |
| what somebody and an AI assistant write to each other (its head is a robot) | `chat` with `"show": "full"` (set `"captions": false` on the beat) | `name`, `sub`, `messages`: `[{"text", "on", "me"}]`, or `{"on", "doc": {"title", "sum", "sign"}}` |
| a call or a talk with a voice assistant | `call` | `name`, `sub` |
| two to four things that a person names: steps, reasons, jobs | `list` | `title` (optional), `items`: `[{"text", "on"}]`, 1 to 4 words each |
| things that an AI or a product collects or remembers (a robot is in the picture) | `collect` | `title`, `items`: `[{"icon": "phone" or "mail" or "linkedin" or "check", "text", "on"}]`, three at most |
| raising money, or getting a yes from several people | `pitch` | `to`, `prefix`, `aside`: `{"text", "on"}`, `paper`: `{"title", "on"}` |
| many people, languages, opinions | `hello` | `title`, `items`: up to 8 short words |
| who or what this is (over the speaker) | `tag` with `"show": "speaker"` | `name`, `sub`, `icon`: `person`, `bot` or `play`; `sec`: how long it stays |
| an opinion, a joke, a feeling, a reaction | no scene: `"show": "speaker"` | |

## On a shared screen

The screen is the picture, so a screen clip has few beats. In `person` they are the clip: `"show": "person"` while the speaker gives an opinion or names a problem, `"show": "screen"` from the words where the result appears on the screen. The beat before the result ends on the speaker; the screen comes in as the result is said, never before it. `"show": "full"` with a scene (`counter`, `article`, `bars`) works on every screen layout, for a number or a headline that is said and that the screen does not show. Example (made up):

```json
"show_as": "person",
"beats": [{"at": 0, "show": "person"},
          {"at": "so I typed one sentence", "show": "screen"},
          {"at": "and honestly that surprised me", "show": "person"},
          {"at": "here are the nine slides", "show": "screen"}]
```

## Real pictures

`$KIT/run pictures "<what the speaker names>" pics` looks on Wikimedia Commons and Openverse, keeps only free licences, saves the maker's name beside each file and writes `pics/<name>.sheet.jpg`. Look at the sheet and take the picture that shows exactly the thing that is named. Use plain names ("Costco warehouse", "David and Goliath painting"), and other words when nothing fits. The brand's own photos and screens: `$KIT/run pictures --own <file> pics --by "<brand>"`.

- `NOT SEARCHED: … (too busy)` means that a library did not answer: search again later with the same words, one search at a time. It does not mean that there is no picture.
- A free licence on Flickr is only the word of the person who put the picture there. A studio portrait, a film still, an album cover or an old press photo of a known person is not theirs to give: leave it. Take the picture from Wikimedia Commons or the Wikipedia article.
- A picture shows the thing that is named at that moment. A handshake, a laptop, a city at night show nothing: take the speaker instead.
- A real person is shown only when the speaker names them, whole face, never with a joke, a price or a claim written on them. Nobody who is not a public person.
- Never a picture from a search page, a news site or another channel. Never an AI picture of a real person, place or event.
- `credits` in `clips/<id>.mp4.json` goes into the post text: "Pictures: Thorsten Behrens (CC BY 3.0)".

## Truth

A drawing says something, so it needs the same proof as a sentence. Draw only what the speaker says: they said "without the human's feedback", so "not asked yet" is right, and a founder asleep in bed is invented. A headline is copied from the page that you opened, letter for letter. A guess ("I think not even 1%") stays a guess in the caption. A number's label says what it counts: the speaker says "over the last ten years", so the label is "years", not "US population growth". A picture shows the thing that is spoken of, never one like it: while they talk about one bakery, the shop of another bakery is wrong, even with no label. Read the picture's own title before you use it. A label uses words that are said while it is on, not what you know about the subject: they said "at night", so "every night" is wrong. A drawn curve without numbers rises evenly: a steep curve says "faster and faster", and that needs the speaker's words. Draw it with `trend`, which checks that `said` is said while it is on. Write a scene of your own only when no scene here fits, and then it follows these rules too.

## Rhythm

- The first beat is the strongest picture of the clip, or the face when the line itself is the surprise. The opening picture replaces the hook text. A `tag` over the speaker does not: it goes under the caption until the hook is gone.
- A new picture every 2 to 7 seconds. The speaker comes back for opinions, jokes and the last line, and is in view for at least a third of the clip.
- Three to eight beats in 30 seconds. At least two kinds of scenes. Never the same scene twice, except `photo`.
- Never more than 12 seconds of the same face: the plan check fails it. A strong sentence, a joke or a turn is a good moment for `close`.
- Never more than 16 seconds of only the speaker, even when `speaker` and `close` take turns: the plan check fails it too. Something is said there that can be shown: a name, a number, a list (`collect`, `hello`), a rise (`trend`).
- A long answer with nothing to show is a weak clip: take a shorter stretch, or the reserve pick.
- Keep words on scenes short: a label has 2 to 5 words.
- While a page lies over the picture (the plan says when), `speaker` shows the page above and the speaker below. It is a new picture by itself: no scene is needed there, and the best is to let the viewer read it.
- The last beat is the speaker with a `tag` that names the show (`"icon": "play"`).

## A good list (made up)

The clip: a baker tells how the oven died on a Saturday and a customer repaired it. Units u88 to u93, 31 seconds.

```json
"open_with": {"from": "she never", "to": "left"},
"beats": [
  {"at": 0, "show": "speaker"},
  {"at": "it was saturday", "show": "half", "scene": "photo", "args": {"file": "pics/deck-oven-3.jpg", "label": "Saturday, 7 am"}},
  {"at": "two hundred orders", "show": "full", "scene": "counter", "args": {"to": 200, "label": "orders waiting"}},
  {"at": "and I said", "show": "full", "scene": "chat", "captions": false, "args": {"name": "Counter Talk Bakery", "messages": [{"text": "Can anybody fix an oven?", "on": "can anybody"}, {"text": "Give me ten minutes.", "on": "give me", "me": true}]}},
  {"at": "she fixed it", "show": "speaker"},
  {"at": "and she never", "show": "speaker", "scene": "tag", "args": {"name": "Counter Talk", "sub": "Full episode on YouTube", "icon": "play"}}
]
```

Why it is good: the last line opens the clip and makes a stranger ask who she is. The oven is a real oven. The number grows when it is said. The speaker tells the turn and the end with their own face.

## A bad list, and what is wrong (made up)

- `photo` of a smiling chef from a stock page while the speaker says "she fixed it": it is not her, and the viewer thinks it is.
- `counter` to 250 while the speaker says "two hundred". Or to 2 when they say "two percent": without the `suffix` it is another number.
- Eleven beats in 20 seconds: nobody can follow.
- `full` scenes from start to end: the person who tells the story is never seen.

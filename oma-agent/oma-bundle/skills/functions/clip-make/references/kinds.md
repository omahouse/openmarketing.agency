# The five kinds

`want.kind` says what to make from the recording. Steps 1 to 3 (picture, transcript, units), the look, the captions, the pictures and the checks are the same for all. Only the choice of the moments changes.

| Kind | The viewer gets | It fits | It does not fit |
|---|---|---|---|
| `clips` | the best single moments | every recording | |
| `topic` | every strong moment about one subject | a webinar, a long talk, a podcast with a subject that the brand's buyers care about | a subject that is only mentioned |
| `trailer` | 4 to 6 short moments that open questions, then where to watch | a new episode or webinar with several strong moments | a tutorial, a demo: the result is the point, so make a clip |
| `recap` | 3 to 5 complete small stories or points | a recording of 20 minutes or more that has at least three strong ones | one single story |
| `series` | one story in 2 to 5 parts, each a film of its own | a story or a lesson of 3 to 10 minutes with real steps | a talk that goes from subject to subject |

A recording that does not fit: say so in the report with the reason, and make `clips`. A weak film because somebody asked for that kind helps nobody.

## topic

1. Write down in two lines what belongs to the subject and what does not ("pricing: what it costs, why, what others charge; not: that somebody is rich").
2. Read all units. List every place that speaks of it, also with other words than the subject's name. Mark each: `strong` (a story, a claim, a number, an argument about it) or `mentioned`.
3. Pick from the `strong` ones only, with the rules for clips. Each pick gets `on_topic`: 2 to 12 words, copied from the clip, that speak of the subject. They come in the first half.
4. `$KIT/run picks_check units.json picks.json --topic "<subject>" --want <number of strong ones, at most want.count> …`.
5. The report says how many places there are and how many are strong. None is strong: make nothing, name the times where it is mentioned, and name three subjects that the recording has more of.

A name that is not said in the clip goes into the hook ("Are there 40 foot crocodiles in the Congo?"), or the clip starts earlier.

## trailer

One film of 18 to 40 seconds plus the end card. It makes people want the whole recording, so it opens questions and does not answer them.

1. Take the 8 strongest moments. From each, take the one or two sentences just before the answer: 2 to 12 seconds, whole sentences.
2. Choose 4 to 6 of them. Every speaker is heard. Different subjects, from different places of the recording.
3. Order: first the line that a stranger understands at once and wants to argue with; last the best open question or promise ("Do you know where the word comes from? It's a good one."). Its answer is not in the trailer: write its units into `open.answer`.
4. The hook is about the first line (`hook_about: "first"`), or names the show and the speakers (`"whole"`). Never about a moment that comes later: the viewer reads one thing and hears another.
5. Each part after the first gets a label of 1 to 6 words when a stranger needs it to know the subject ("Fake science papers"). A label names the subject, with the name that is said in the part or just before it ("OpenOffice downloads in Italy" over "So they quadrupled"). It never gives the answer.
6. `end_card`: `over` where all of it is, `title` the name of the recording, `sub` the episode and the guest.

## recap

One film of 35 to 80 seconds plus the end card. It gives something complete: 3 to 5 stories or points, each with its end.

1. Take the strongest complete ones, each told in 6 to 26 seconds. `skip` whole units that the story does not need, at most 40 seconds in one place. Never leave out a doubt ("I think", "they claim").
2. Keep the order of the recording. Use parts from its beginning, its middle and its end when they are equally strong.
3. The hook is about the whole film (`"whole"`): how many stories and from whom ("4 stories from Ana Ruiz and Tom Bell"). When a stranger does not know these names, take the show or what the stories are about ("3 stories from a bakery that nearly closed").
4. Each part has a label of 2 to 6 words that says what it is about, with a word that is said in it. The first label comes when the hook is gone, so the first picture comes after it.

## series

One story in 2 to 5 films of 15 to 80 seconds. Offer it only when you can say the whole story in one sentence. "He tells about a map, and later about chlorine" is two stories: make clips.

1. Write `story`. Then find its steps: each part gives one new thing (`gives`) and leaves one thing open that the next part gives (`leaves`).
2. The parts follow each other in the recording, with at most 3 minutes between two of them. Leave out what is not the story (`skip`): the search for a video, jokes about something else.
3. Each part starts on its own subject, never on the end of the one before, and ends on a sentence that lands. A question mark is not a reason to come back: `leaves` is.
4. Each part has its own hook about its first 8 seconds, the same style and the same music, `"badge": "Part 2 of 3"`, and an end card with the next question (`"over": "Next: part 3"`, `"title": "What is the lake like today?"`). The last one names the recording.
5. The parts go out one after the other, one a day, on the same account. All parts are ready before the first one goes out.

## The plan and its check

Write `<id>.film.json` (the fields are at the top of `$KIT/film_check.py`) and run `$KIT/run film_check units.json <id>.film.json`. Fix every FAIL, read every WARN. Look at one frame of each part before you write `who`: everybody who speaks in it, first the one who carries it.

`context` is the most important field. Read the 6 units before and after each part and write what they say. When a sentence there takes the part back, makes it a joke or puts a condition on it, widen the part or take another one. Two moments that stand side by side must not say something together that nobody said: a "yes" from one place never follows a question from another, and a sentence that quotes other people ("if it is free, you are the product") never follows a question that it seems to answer. Keep the words that say who said it, or leave it out.

A talk repeats wrong things too. For a story about a real event, company or person, read one good page about it (an encyclopedia, a court, a newspaper) before you choose. When the record says something else than the speaker, leave that part out, also when it is the strongest line.

Then take `clip` of each part from `<id>.film.checked.json`:

```json
{"source": "…", "words": "…", "layout": "…", "look": "…", "hook": "4 stories from Ana Ruiz and Tom Bell", "style": "brand", "fix": {}, "music": {"file": "…"},
 "parts": [{"start": 940.3, "end": 955.9, "skip": [{"after": 947.1, "before": 954.5}], "label": "The oven that died"}, …],
 "end_card": {"over": "Full episode on YouTube", "title": "Counter Talk", "sub": "Episode 12, with Tom Bell"},
 "beats": […], "out": "clips/ct12-recap.mp4"}
```

- A series writes one `clip.json` for each part, with `"parts": [<its clip>]`, `badge` and `end_card`.
- A stumble inside a part: put a `skip` with words into its clip, as in step 8. Then read `captions` once as a stranger: each sentence is whole, and no word of another person stands in it alone.
- `beats` run over the whole film. A new part is a new picture by itself, so a `speaker` beat is not needed there. A picture hides the label: start it when the label was in view.
- Joined moments work with people only. For a shared screen make `clips`.
- Look at every picture before you use it: its file name is only what somebody searched for.
- A date without a year ("December seventh") sounds like this year: put the year into the title.
- One picture for each part of a recap, and one or two in a trailer: the faces change already.
- `$KIT/run qa_clip clips/<id>.mp4 --max 84` for a recap and a series.

## A trailer plan (made up)

```json
{"kind": "trailer", "id": "ct12-trailer", "hook": "Never hire the best baker", "hook_about": "first", "title": "Counter Talk 12: the oven, the thief and the best baker",
 "retell": "A baker says why she never hires the best one, and stops just before she tells who stole the sourdough.", "speakers": ["Ana Ruiz", "Tom Bell"],
 "parts": [
  {"from": "u210", "to": "u211", "first_words": "I never hire", "last_words": "the best baker.", "who": ["Ana Ruiz"], "context": "Before: he asks how she hires. After: she explains it with teams. She means it."},
  {"from": "u88", "to": "u89", "first_words": "The oven died", "last_words": "hundred orders waiting.", "who": ["Ana Ruiz"], "label": "The Saturday oven", "context": "Before: small talk. After: a customer repairs it, which the trailer leaves out."},
  {"from": "u402", "to": "u403", "first_words": "We lost money", "last_words": "for two years.", "who": ["Tom Bell"], "label": "Two bad years", "context": "Before: she asks about the start. After: how it turned. True, and he says it without a condition."},
  {"from": "u530", "to": "u532", "first_words": "Somebody stole our", "last_words": "know who it was?", "who": ["Tom Bell"], "context": "Before: about the starter dough. After: he tells who it was."}],
 "open": {"wants": "Who stole the sourdough?", "answer": ["u533", "u540"]},
 "end_card": {"over": "Full episode on YouTube", "title": "Counter Talk", "sub": "Episode 12, with Tom Bell"}}
```

---
name: clip-make
version: 12
contract: 25
description: Make short vertical films from one long recording that the brand owns (podcast, interview, webinar, talk, demo, tutorial), with captions, ready for Shorts, Reels, TikTok and LinkedIn. Five kinds: the best 15–60 second clips, clips about one subject, a trailer, a recap, or one story in parts. A podcast clip shows what the speaker talks about: real pictures, headlines, numbers and drawings appear when they are said, and the person who speaks is in the picture. When the recording has several cameras, every camera shot gets its own view. Captions work in every language and script. A shared screen stays whole and zooms to the action, in four layouts that change from clip to clip: the screen over a large speaker, the speaker first with the screen on cue, the screen with a round picture of the speaker, or the whole screen alone. Picks moments with a turn or a visible result that stand alone, and checks every clip.
humanize: false
---

# clip-make

You turn one long video into a few short clips that a stranger scrolling a feed would stop for and understand with no context. A clip is one stretch of the source. You may play its strongest line first and leave out a stumble or a side remark. Only a trailer and a recap join distant moments. You never change what the speaker said. A person sees only the finished films and the report.

Read contract 25 first (`references/contract-25.md`): it fixes the input, the output and the gates.

**The kind comes first.** `want.kind` is `clips` (the default), `topic`, `trailer`, `recap` or `series`. For any kind other than `clips`, read `references/kinds.md` before step 4: it says how to choose the moments, and which check to run. This page describes `clips`, and everything that all kinds share.

## How the picture is shown

For people the renderer looks at the picture during the clip and chooses. For a shared screen you choose. Nothing that matters is cut at the sides.

| What the recording shows | On the phone | Name |
|---|---|---|
| One speaker, or an interview that cuts between speakers | the speaker fills the whole screen, a little closer on every second sentence | `face` |
| Several cameras, or people with drawings and wide views between them | each camera shot has its own view: one person fills the screen, two people stand one over the other, a drawing, a slide or a wide view with more people is shown whole in the middle | `shots` |
| A talk on a stage or in a room, with the speaker far away | the picture follows the speaker, from head to knees or closer; slides are shown whole | `shots` |
| An upright recording (a phone film, a phone screen) | the picture fills the screen as it is | `shots` |
| Two people side by side | the one who speaks is large, the other one small above or below; when the recording is sharp enough, the one who speaks fills the screen | `duo` |
| A shared screen with a small camera picture in a corner | one of the four layouts below, chosen by you for each clip | `show_as` |
| A screen or slides without a camera | the whole picture in the middle, over a blurred copy of itself | `center` |

**A shared screen with a camera: four layouts.** The clips of one recording use different ones (Variations).

| `show_as` | On the phone | Good for |
|---|---|---|
| `stack` | the whole screen on top; the speaker is cut out of the corner and shown large below it | a result appears while the speaker explains it |
| `person` | the speaker large, under the hook; beats bring the screen in, with the speaker in a round picture under it | an opinion, a problem or a story, and then a result on the screen: the speaker carries the clip until the screen has something to show |
| `pip` | the whole screen on top, the captions under it, the speaker in a large round picture under them | a demo where the screen carries the clip |
| `center` | the whole screen in the middle, as it was recorded (the camera picture stays in its corner), a large hook over it | slides, or a screen with much to read |

On every layout the screen starts whole, so the viewer knows where they are; when the recording's own camera picture is still in a corner and the layout shows the speaker apart, it starts on the most of the screen without that corner, so nobody is seen twice. Then it zooms to the place where something happens, and goes back when that is over. It zooms only where no word is cut. A silent wait of more than 4 seconds while the screen changes (a deck that generates, a page that loads) plays fast, in about 2.5 seconds, with a "12×" mark; a wait where nothing changes is cut. `render --plan` shows each fast wait. A camera picture that is too small to show the speaker large: `render --plan` says so, then use one of the other three.

**A slide beside the speaker.** In `shots` the picture goes to the speaker, so a slide on the wall behind them is cut. When the clip needs that slide, set `"show_as": "center"`: the whole picture stays in the middle.

**A small recording** (360p to 720p) works: a person still fills the screen, only softer. Before you start, ask the shelf or the source for the largest version of the file; do not ask the owner for it in the middle of the job.

**Beats** show what the speaker talks about. Clips with people (`face`, `duo` and `shots`) always get them: a name gets a real picture, a number grows on the screen, a headline is shown, a message appears as it is said. `references/scenes.md` has the list of scenes, the rules and an example. On a shared screen the screen is the picture, so beats are only for these:
- `person` needs them: `{"at": "<words>", "show": "screen"}` where the result appears on the screen, and `"show": "person"` for the next opinion. At most 12 seconds of the speaker at a time.
- On any screen layout, `"show": "full"` with a scene for a number or a headline that is said and that the screen does not show. On `stack` and `pip` a short `"show": "person"` can carry a strong opinion.

## What a good clip is

- **Something happens in it.** Best of all is a short story with a turn: someone wanted something, and then the unexpected came. Next: a claim that people will argue with, a price or a mistake someone admits, an answer that surprises the other person, a laugh. On a shared screen it is a result that a viewer can see: one line of text becomes a finished thing, a plain page takes the brand's look, a job of an hour ends in a minute. The clip starts just before the action and ends on the result. A calm explanation of how something works is correct, useful and boring: it is not a clip.
- **It opens on the point.** The first sentence is the claim, the surprise, the problem or the question that the rest answers. A viewer with no context knows in 2 seconds what this is about, with the sound off (the hook says it too).
- **It stands alone.** No "as I said", no "that" or "it" whose noun came earlier, no answer to a question the viewer never heard.
- **It lands.** It ends on the sentence that pays off the opening, and stops before the next thought starts. Never on a question, never mid-list.
- **It keeps the speaker's meaning.** Read the sentences before and after. A doubt stays a doubt, a joke stays a joke, and "some people say" never becomes the speaker's own view.
- **It is still true.** The video can be months old. What it says about price, plans, limits, supported tools and "coming soon" must match `brand.facts` (the brand's pages today).
- **It is about something a stranger knows.** A known person, company, place or thing with a fact that nobody expected beats everything else: "The SR-71 cannot turn around in the state of Ohio." Advice and ideas without a name, a number or a story go last.
- **It has the right length.** People who talk: 25–60 seconds, the time that the story needs. Screens: 15–30 seconds. Never under 15 or over 60.

**The retell test.** Say the clip in one sentence, as you would to a friend at lunch: "An AI raised 8 million for itself and then told its founder to sign the papers." If the sentence is worth saying, the clip is worth cutting. If it starts with "He explains how…" or "It shows that…", it is not. For a shared screen, say what changes: "One sentence goes in, and nine finished slides come out."

Not clips: greetings and intros, explanations with no tension, advice everybody gives, requests (join, subscribe, sign up), "link in the description", housekeeping about the recording itself, a list cut in half, a moment that needs the previous minute, settings and installation, waiting for something to load.

## Variations

Clips of one brand must not all look the same: a viewer who passed one by would pass the next. Three things change from clip to clip: how it looks (`style`), how it opens (`hook_type`) and, on a shared screen, how the screen is shown (`show_as`).

The style changes the words and the ground behind them. How the picture is shown stays the same.

| `style` | The words look like | Good for |
|---|---|---|
| `brand` | the hook on the brand's colour, the spoken word in a box | the brand's own people |
| `light` | the hook and the captions on white | dark pictures, calm voices |
| `glass` | no boxes: large white words, the spoken word changes colour | stories, strong faces |
| `headline` | the hook very large, captions two words at a time | a claim, a number, a surprise |

- The clips of one recording use at least three styles when there are three clips or more, and never the same style twice in a row in the order they go out.
- `recent` decides first: when a style kept clearly more viewers than the others over five clips or more, it gets every second clip. The rest still rotate, so there is always something to compare.
- When nothing is known yet, take the next style that the brand used least.
- The screen clips of one recording use at least three layouts when there are three or more (two for two clips), and never the same layout twice in a row. Choose each by its moment, with the table in "How the picture is shown". A recording without a camera picture: always `center`.
### Fonts and music (the same for every style)

- **Fonts come from a type set, not from the brand.** A brand's display font often reads badly on a phone at video sizes. The renderer uses one of four fixed sets, the same sets as the brand's tutorials: `clean` (default), `friendly`, `technical`, `editorial`. It reads `"type": {"set": …}` in the look's `look.json`. When the look has no set, pick one (the order below) and write it into `look.json` with a `why`; every clip and tutorial of the brand then uses it. The plan check fails while the look has no set. The brand's colours and logo stay. The brand's own fonts only when the owner asked for them in so many words: `"set": "brand"`, with the owner's sentence in `why`.
  Letters that a set does not have (Hindi, Arabic, Chinese, Thai and others) come from a free Noto font that the renderer fetches by itself.
  1. The buyers are developers, or the screens show code, terminals or keys: `technical`. 2. Finance, legal, research, publishing, a premium brand: `editorial`. 3. Consumer, creator, education or health, or a casual voice: `friendly`. 4. Anything else: `clean`.
- **Music: a quiet bed under every clip.** `$KIT/run music list` shows calm library tracks in five groups (`story`, `warm`, `tech`, `playful`, `tension`). Take the group that fits what the clip says, not the brand: an underdog story is `tension` or `story` also for a software brand. `$KIT/run music get <id> music` saves the track with its licence file; put `"music": {"file": "music/<id>.mp3"}` in `clip.json`. The renderer finds a steady part of the track, puts it 18 dB under the voice and lowers it more while people talk.
  - Clips of one batch get different tracks; a series may keep one track as its sound.
  - No music when the recording already has music under the speech, and none at a moment of grief or danger: there the voice alone is stronger.
  - Only tracks from `music list`, or the brand's own (`music --own <file> music --by "<owner>" --licence "<how they may use it>"`). Never a song from the radio or the charts, never a track from another video.
  - A track with a `credit` goes into `credits` in the clip's file: the post text names it.
- **Two versions of the best moment.** Only for the strongest pick, and only when two channels need different words: a second edit with another style, another `hook` and another `hook_type`. Never two versions on the same account.

## Steps

Commands start with `$KIT/run`, the tool runner that Setup makes. Work in one folder for each recording: `<campaign work folder>/clips/<recording id>/`.

**Setup**, once for each campaign and again after an OMA upgrade: `bash scripts/setup.sh <campaign work folder>/clip-kit`. `$KIT` is that folder. It ends with `READY`. A line that starts with `MISSING` means: stop, and mark the job blocked with that line. `NO SCENES` after `READY` means: no beats on this machine, so make the clips without step 8's beats and say so in the report. Never install system software yourself.

**The source.** A file from the shelf or from the owner. For the brand's own YouTube video without a file: `$KIT/run youtube here <link> source.mp4`. When it prints `REFUSED`, YouTube refuses this machine: `$KIT/run youtube cell <link>` prints code; run it with `COMPOSIO_REMOTE_WORKBENCH`, and again with the same code while it prints `RUNNING`, until it prints `DONE <link>`. Then `$KIT/run youtube join <link> source.mp4`. Both write `source.info.json` (title, date, chapters): give it to step 3 as `--info`. They also write `source.captions.json`, YouTube's own automatic transcript, for step 2. `FAILED`, a private video or a members-only video: ask the owner for the file. Only the brand's own channel; never give yt-dlp cookies, an account or a password.

1. **The picture.** `$KIT/run analyze <source> layout.json` finds one speaker, two people side by side, several cameras, shared screens with their camera picture, and shot edges. A `layout.json` of an older version of this function: make it again. Its last line says how the clips will be shown. No model runs except a very small face finder.
2. **Transcript, with word times.** First know the language: `language` in the source's info file, the title and the channel, or the owner's words. English: Deepgram through Composio's instant account is the default: no account to connect, about $0.04 for a 10-minute video.
   `$KIT/run deepgram_pieces split <source> dg` cuts the sound into pieces under 60 seconds.
   `hermes --run-module hermes_cli.oma_workspace.public_files publish dg > urls.json` gives each piece a public link.
   `$KIT/run deepgram_pieces cell dg urls.json` prints code: run it once with `COMPOSIO_REMOTE_WORKBENCH`. It prints the cost and one results link. Save the cost in the campaign's spending: `hermes --run-module hermes_cli.oma_campaigns spend-record DEEPGRAM_SPEECH_TO_TEXT_PRE_RECORDED <cost> --key <recording id> --note "Transcript of <title>"`. Download that link (`curl -sL <link> -o all.json`).
   `$KIT/run deepgram_pieces join dg words.json --results all.json`. Then take the pieces offline: `… public_files delete <id from urls.json>`.
   If the brand already has ElevenLabs connected, use `ELEVENLABS_TRANSCRIBE_AUDIO` instead (`model_id: "scribe_v2"`, `timestamps_granularity: "word"`, `diarize: true`, `tag_audio_events: true`) and `$KIT/run scribe_words scribe.json words.json`; never ask the brand to connect it for an English recording.
   **Another language, or two languages in one sentence:** the instant account hears English only and writes nonsense for the rest. Use the brand's own account in Composio, the first of these that is connected: ElevenLabs (as above), AssemblyAI (speech model with word times and language detection; its result also goes through `scribe_words`), or the brand's own Deepgram key (`deepgram_pieces cell dg urls.json --language hi`, and `--language multi` for two languages mixed; the same option on `join`). None connected: ask the owner once, before any other step, to connect ElevenLabs, and say why in one line. `WARN … of the words are unsure` after `join` means the same thing: read the text, and change the route when it makes no sense.
   **A second opinion, free.** With a `source.captions.json`: `$KIT/run second words.json source.captions.json`. It adds what the first transcript does not have: who starts to speak, laughter, and each place where the two hear other words. It changes no word.
   Never run a speech model on this machine.
3. **Units.** `$KIT/run units words.json layout.json units.json --info <source info json, if any>`. Read `units.txt`: one numbered sentence per line with its time, the pause before it (`p1.2`), a shot edge (`S`), a laugh (`LAUGH`), another person who starts to speak (`>>`), a web page or a picture that the show lays over the speaker (`PAGE`: people read something aloud, often a strong moment; the clip shows the page above and the speaker below), how much of the sentence something changes on a shared screen (`a0.6` is 60%; no `a` means that people fill the picture), a voice without words (`LOST3.4`: for 3.4 seconds somebody talks or laughs there, and the transcript has nothing) and the chapter. Then read `brand.facts`.
4. **Pass 1: candidates.** Read all of `units.txt`, to the last line. A long recording has `units.1.txt`, `units.2.txt` and so on: read one part, write down its best five stretches, then read the next part, and compare all of them at the end. Look everywhere: the best story is often a side remark between two serious answers, from the host as much as from the guest. First list every story, surprise, argument, admission and laugh. On a shared screen, list every result that appears (high `a`, words such as "it's ready", "now you can see"), with the action just before it. Then every claim that people would argue with, and every known name with a fact about it. Only then anything else. Write 8 to 12 stretches, spread over the whole recording. For each: the unit range, its length, its retell sentence, and a score 0–100 for one question: would a stranger who does not know these people send this to a friend? An explanation scores under 40, housekeeping under 10. The score is a sort key, not a forecast.
   **Another kind:** `trailer`, `recap` and `series` go on with `references/kinds.md` instead of steps 5 to 7, and come back at step 8 with a plan that `film_check` passed. `topic` does steps 5 to 7 with `--topic`.
5. **Pass 2: picks.** Drop every candidate whose retell sentence is not worth saying. For the best `want.count + 2` that are left write `picks.json` (the last two with `"reserve": true`; when no other moment is worth a clip, or the moments were given, check with `--no-reserve "<why>"` and put the reason in the report): a list of `{"id", "from", "to", "first_words", "last_words", "hook", "hook_type", "style", "show_as", "title", "fix", "still_true", "retell", "known", "why", "score"}`. `from` and `to` are unit ids. `show_as` is only for a shared screen, and follows Variations. `first_words` and `last_words` are the first three and the last three words of the clip, copied exactly from `units.txt`, fillers included. `style` follows Variations. `fix` maps each wrong word the transcript made of a name or a term to the right one, lower case on the left (`{"rota fox": "Rotafox", "air table": "Airtable"}`): read every word of the clip for this, because the captions show it. Fix only what the speaker clearly said. `retell` is the one sentence of the retell test. `known` is the person, company, place or thing in the clip that a stranger knows already, or "nothing". `still_true` is needed when the clip, hook or title has words that go out of date (a price, a limit, "coming soon", a waitlist): quote the line of `brand.facts` that proves it is true today. No proof: drop the pick. An amount in a story about the past ("we raised $4M") needs none; a price or a plan of today does. The extra two are the reserve, marked `"reserve": true`. If the video has fewer good stretches than `want.count`, return fewer and say so in the report: a weak clip costs the brand more than a missing one.
6. **Check.** `$KIT/run picks_check units.json picks.json --want <count> --min <min_s> --max <max_s> --used used.json`. Fix every FAIL by moving `from` or `to`, then run it again. Read every WARN and decide. `tells the same story as` means that the recording tells one story two times (a trailer at the start, or the speaker comes back to it): keep the fuller one. `has no words in the transcript` means that people talk there in another language or at once, and the captions would have a hole: move the edges past that place, or leave it out in step 8 as the line says. For a recording that is not in English the check cannot see back references, dated words and hype: look for them yourself.
7. **Edge review, one clip at a time.** For each pick, read the 6 units before and after its start and its end. Name the problem, if any: at the start `answers_unseen_line`, `unnamed_reference`, `continues_earlier_point`, `mid_sentence`; at the end `unanswered_question`, `missing_payoff`, `next_topic`, `fragment`. Make the smallest fix (move one edge by whole units) and run step 6 again. When no whole-unit move fixes an edge inside the length limits, drop the pick and use the reserve. Review clips one by one: a batch review waves weak edges through.
8. **Direct it** (people, and a screen in `person`). Read `references/scenes.md`. For each of the best `want.count` picks write `clip.json` (the fields are at the top of `$KIT/render.py`): `source`, `words`, `layout`, `look`, `start` (the `from` unit's start), `end` (the `to` unit's end), `hook`, `style`, `fix` (the brand's spellings plus the pick's `fix`), `music`, `out`. Then:
   - `open_with`: when the strongest line comes late, play it first (1 to 6 seconds). It must be true alone: never the half of a sentence that the other half takes back.
   - `skip`: leave out a stumble, a repeated start or a side remark. Never a condition, a doubt or a "not". `{"at": <second>}` leaves out a voice without words (`LOST`), only when the clip says the same without it. Is it only laughter: keep it, with `"no_words": "laughter"`.
   - Write down each name, number, quote and headline that is said, with its words. Get the real pictures for the names. Then write `beats`. Every beat changes the picture; never more than 12 seconds of the same face (`close` at a strong sentence when there is nothing to show), and never more than 16 seconds of only the speaker, even when `speaker` and `close` take turns.
   - `$KIT/run render clip.json --plan` prints each beat with its time and the words said in it, and checks it. It also lists every number in the captions: check each against the screen or the recording. `two transcripts differ` shows a word that one of them has wrong: read the sentence with each, and put the right one into `fix`. Fix every FAIL, read every WARN, and read the plan as a viewer: does each picture show what is said at that second?
9. **Render.** `$KIT/run render clip.json`. It prints how the picture is shown and writes `clips/<id>.sheet.jpg`. For a shared screen, write `clip.json` with the same fields, `music` and the pick's `show_as`; for `person` do step 8 first (the beats `screen` and `person`).
10. **QA.** Read `captions` in `clips/<id>.mp4.json` word by word against the sense of the sentence ("a product shop" was "a product shot", "port 5,000" was "port 5000", and an amount of money has the unit that was said); add each wrong word to `fix` and render again. Then `$KIT/run qa_clip clips/<id>.mp4`. A FAIL goes back to step 8 or 9 (or the reserve pick takes its place). The frame sheet `clips/<id>.sheet.jpg` has a picture from every beat. Look at it and answer each question with yes or no:
   - Is every face whole, with no words over the eyes?
   - Is every caption written in real letters (no empty boxes), and is it the language that is spoken?
   - On a shared screen: can you read what the speaker talks about, and is no word cut at the left or right side? If not, render again with `"show_as": "center"`, or take the reserve.
   - Is there anything private on the screen: an inbox, a chat, private shortcuts in a browser, a customer's name or data, a key, a price that is not public? Then drop the clip.
   - Does the picture show the result that the hook promises?
   - On each scene: is it the thing that is said, is every word whole, and is no caption over it? Is each real person the one who is named?
11. **Claim check.** Build one pack for all clips (`references/clip-claim-check.md` says what goes in; `captions`, `left_out`, `drawn` and `joined` are in `clips/<id>.mp4.json`) and give the pack and that file to a fresh agent with no other context. A clip with `held: false` gets the words from `use_instead` or better ones, and a new check. `meaning: false` or `today: no`: drop the clip and use the reserve. `drawn: false`: correct or remove that scene and render again. `stranger: false`: write one new hook from what the clip says and check again; when that fails too, the moment is weak, so drop it. Two strong clips are worth more than five.
12. **Report.** `clips/report.md`: for each clip the pick, the hook and title, the length, the retell sentence, the check results, and the frame sheet; then the dropped picks and why.

## Rules

- One stretch per clip; a trailer and a recap join whole sentences as `references/kinds.md` says. Long pauses are shortened and fillers removed by the renderer. `open_with` and `skip` work inside the stretch only, and what is left says the same as the whole: read it once without the skipped words.
- The hook: 3 to 9 words, sentence case, names the concrete thing in this clip, readable with the sound off. Only facts the clip says, and no stronger: "each", "every", "all", "only" and "never" need the speaker to say them. A good word from a sentence outside the clip is not in the clip. It gives a stranger a reason to stay (a result, a surprise, a problem they know, a claim they may doubt) and is never the label of a step ("Running on port 5000", "The export page"). No hashtags, no emoji, no "you won't believe", no "How to…" hook: say the result instead.
- The title: what a searcher would type, 1 to 8 words, 70 characters at most, only facts the clip says. "How to …" is good here. No question mark, and do not lead with a statistic.
- Two clips never make the same point. A trailer and a recap may use moments that are clips too. A clip shares at most a third of its length with another clip or with `used`.
- `recent` decides ties only: when a hook type kept fewer viewers at 3 seconds than the others in the last clips, prefer another type when two picks are otherwise equal.
- Speaker words stay as said, in the language they are said in: captions are never a translation. Captions fix only spellings of names (`fix`).
- The hook and the title are in the language that the brand's viewers read. For a talk that mixes two languages, use the one in which the brand writes its posts.
- The recording's own captions and the clip's captions never show together. The renderer finds captions that are part of the picture, also when only one part of the recording has them: in a wide recording it cuts them off, and in an upright one it leaves out its own. `--plan` says what it does. Look at the sheet: when two lines of words still show, set `"captions": false`.
- The brand's own videos only, or a guest who agreed (`owner: guest`). Never a video of another channel.

## A good pick (made up)

Source: "Counter Talk, episode 12", 41 minutes, two people side by side, a podcast by a maker of rota software.
```json
{"id": "ct-a", "from": "u88", "to": "u93", "first_words": "The oven died", "last_words": "she never left.",
 "hook": "She fixed the oven, then got the job", "hook_type": "story", "style": "headline",
 "title": "How a café found its best baker", "fix": {"rota fox": "Rotafox"}, "score": 84,
 "retell": "Their oven died on a Saturday, a customer fixed it, and she has run the kitchen ever since.", "known": "nothing",
 "why": "A story with a turn in 31 seconds; opens on the trouble, ends on the surprise."}
```
Nobody explains the product, and the clip is still the brand's: their guest, their show, their name on the post.

The same for a shared screen: "Rotafox tour, spring", 12 minutes, a browser with a small camera picture in the corner.
```json
{"id": "kd-c", "from": "u61", "to": "u66", "first_words": "I'll type one", "last_words": "the whole week.",
 "hook": "One sentence. A full week of shifts.", "hook_type": "contrast", "style": "brand",
 "title": "Make a staff rota from one sentence", "fix": {"rota fox": "Rotafox"}, "score": 71,
 "retell": "One typed sentence turns an empty week into a full rota with nobody booked twice.", "known": "nothing",
 "why": "The viewer sees the empty week, the sentence and the full week in 19 seconds."}
```

## A bad pick, and what is wrong (made up)

```json
{"id": "ct-b", "from": "u12", "to": "u24", "first_words": "So as I", "last_words": "set that up?",
 "hook": "You won't believe this rota hack 🤯", "hook_type": "question", "title": "Rotafox", "score": 95,
 "retell": "He explains how the weekly view is different from the monthly view."}
```
- The retell sentence starts with "He explains how": nobody would send this to a friend.
- Opens on "So as I said": it continues an earlier point (`continues_earlier_point`).
- Ends on a question that the clip never answers (`unanswered_question`), and runs 71 seconds.
- The hook is clickbait with an emoji and names nothing; the title is only the brand name.
- u15 to u20 have `a0.0`: the shared screen stands still for 40 seconds while he talks about it, so there is nothing to watch.

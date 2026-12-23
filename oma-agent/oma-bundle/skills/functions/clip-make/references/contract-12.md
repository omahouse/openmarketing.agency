# Contract 12, a new series and its screenplays

The writing function uses this contract: `show-series`. Its output is the only base for `show-draw` (contract 13). It does not draw, voice, post or approve.

## Input

```json
{"brand": {"name": "…", "what": "…", "facts": "facts.md", "colours": ["#…"]}, "customers": "…", "voices": "real moments: reviews, comments, questions",
 "existing": ["series.json files of this brand"], "genre": "only when the owner chose one", "taboo": ["…"]}
```

## Output: `series.json`

| Field | What it holds |
|---|---|
| `id`, `name` | the id has small letters, digits and `-`; the name has 4 words at most |
| `line` | the whole series in one sentence of 25 words at most: who they are to each other, and what always goes wrong between them |
| `genre` | one of the fourteen in `references/genres.md`, and `why_genre`: one sentence about what these customers feel |
| `brand` | the brand's name, as people see it |
| `brand_character` | the brand's own figure, in every series of the brand: `{"name", "is", "shape", "colours", "wants", "flaw", "talks", "voice", "sound"}`. `sound` is the name of one recorded sound on the shelf that comes with it. When an earlier series has one, it is the same, field for field |
| `setting` | where the series lives, one word: office, home, shop, street, school, outdoors, kitchen, vehicle, stage, fantasy or another one |
| `cast` | 1 to 3 characters: `{"name", "is", "shape", "colours", "wants", "flaw", "talks", "voice"}`. `wants` is a thing that can be named and filmed. `flaw` is what causes the trouble every time. `shape` says how it is drawn with simple shapes, and how anybody knows it from its outline alone |
| `place` | where they are, and what in it can move or change |
| `format` | `{"name", "why"}`: from `references/formats.md`, two of them mixed, or your own with its building plan |
| `look` | `{"style", "why", "surface", "palette": ["#…", 4 to 12 colours], "light": {"from", "color", "shade", "ground", "why"}, "rules": ["…", 5 or more]}`. `style` from `references/styles.md` or your own. `light`: where the one light of the series comes from (`upper left`, `upper right`, `left`, `right`, `above`, `behind`), its colour, the colour of shade (dark and coloured, never black or grey), `ground` the tone of the place behind the figures (`dark`, `middle` or `light`), and why it fits the genre. `rules` are the decisions that every picture keeps: how a figure is built, what a line does, how things move |
| `view` | how the camera sees this place, and what every film looks like at thumb size |
| `sound` | the sound or the silence that people know the series by |
| `episodes` | 6: `{"id", "moment", "friend", "wants", "told", "first_picture", "chain", "eye", "too_far", "turn", "product_does", "job", "end", "facts", "screenplay"}`, see below |
| `not_like` | what in other cartoons it could be confused with, and what makes it different |

### An episode

| Field | What it holds |
|---|---|
| `moment` | one sentence that begins with "You know when", without any name or thing of the series in it |
| `friend` | who gets this film from a viewer: "for the friend who always …", a habit of a person that the film shows |
| `wants` | `{"<character>": "what it wants in this film"}`, for each one who takes part; they cannot all get it |
| `told` | the film in one sentence of 25 words at most |
| `first_picture` | what is there in the first second: the thing at stake, whole, and who is in its way |
| `chain` | 4 to 6 sentences; each one after the first begins with "But" or "So" |
| `eye` | the one thing in the picture that changes from the first second to the last: a real thing with weight, not a picture, slide, screen, chart, photo or document |
| `too_far` | what goes far beyond real life, and why nobody stops it |
| `turn` | the one picture in which it turns: what large body, outline or thing changes, and how |
| `product_does` | what the product, or what it makes, does at the turn, in one sentence that names a thing we see |
| `job` | "After this film, the viewer knows that <brand> <does what>." |
| `end` | what happens last, and who got what they wanted; not the end that everybody expects |
| `facts` | only for `true_story` and `how_it_works`: `[{"says", "source"}]` with a link that you opened |
| `screenplay` | for the first film now, for each other one before it is drawn |

### A screenplay

`{"shots": [{"see": "…", "lines": [{"who", "text"}], "turn": true}], "answers": ["…", 5], "scroller": {"answer": "…", "stops": true}, "mute": [{"answers": ["…", 6], "same_story": true}], "readers": [{"answers": ["…", 10], "unclear": ["lines, word for word"], "riddles": ["things"], "same_story": true, "named_brand": true}], "guesses": ["…", 3], "guessed": false}`

One shot is one beat of about 2 s: 4 to 22 shots. Each `see` is one action in 25 words or fewer, the turn in 18 or fewer. Exactly one shot has `"turn": true`, and it is not in the last quarter of the shots. The brand character is named in the `see` of the first shot.

## The question for the one who scrolls

It gets only the `see` of the first shot. "You scroll past this on a phone and see it for one second. What is happening? Would you stop: answer 'yes' or 'no', and why, in a few words." `stops` is true for a "yes".

## The questions for the mute viewers

They get only the `see` of each shot, without any line. "This film is mute. You see it once, on a phone. Say only what the pictures show. When they do not show it, answer 'I do not see it'. Do not guess."

1. What does each of them want?
2. What gets larger or worse from picture to picture?
3. What happens at the end, and is it good or bad for whom?
4. Tell the whole film to a friend in one sentence.
5. Which picture did you not understand?
6. How sure are you of answer 4: "sure", "half" or "guess"?

## The questions for the readers

They get the shots and nothing else. "You saw this film once, on a phone. Do not help the film: when it does not show or say something, answer 'not shown'. Do not look for a deeper meaning."

1. Who are they to each other, and where are they?
2. What does each of them want? Name a thing they would get or do.
3. Why does it get worse? Name what somebody did that caused it.
4. Why does the end happen, and who got what they wanted?
5. Tell it as something that happened between ordinary people, in one sentence that begins with "You know when". Nothing left: say "nothing left".

6. Look only at the last line or the last picture. What from earlier in the film must you still know to understand it? Do not tell the film again.
7. What does somebody here do to another person that is unfair, selfish, cowardly, dishonest, stubborn or unusually kind? Name it. When everybody is only practical and polite, answer "nothing".
8. Who would you send it to? Finish "the friend who always …" with a habit that this film shows. It shows no habit of a person: answer "nobody".
9. What is the largest thing that happens? Add "ordinary" when it can happen like this in a real week, or "far too much".
10. Which business made this film, and what does it help people with? When the film does not show it, answer 'not shown'.

And: list word for word each spoken line where you did not know what the speaker means or is talking about. A lie, a joke or an excuse that you saw through is not such a line. None: an empty list.

And: name each figure, thing or event in the picture where you do not know what it is or what it has to do with the story, also when you think about the whole film. A thing that is only exaggerated, but that you understand, does not count. None: an empty list.

## The question for the one who guesses

A third fresh agent gets the shots without the end: stop before the line or the picture that turns it. "Write the three ends that you expect, the most likely one first, each in one sentence that says what happens and what is said. Do not try to be clever." Save them in `guesses`. `guessed` is true when the first guess is the real end in other words.

## Other genres

`satisfying` and `how_it_works` do not need questions 7 and 8. Question 10 is for every genre. For `satisfying` and for a narrator's film, questions 2 and 3 are: what do you want to know or see after the first shot, and which shot gives it to you?

## Gates

- `series_check.py` (program): all fields, the answers of the readers, the lengths, the colours, the chain, and no series that exists already.
- The one who scrolls (one fresh agent, first). A "no": change the first picture.
- Mute viewers (two fresh agents, before the readers). Both name the wishes, what gets worse and how it ends as in `answers`, and neither says "guess" or "half": a drawing shows less than words, so the words must be read with certainty. Ask these six questions word for word and no others. Do not ask why the end happens: when the picture shows the act at that second, the last line may say why. Otherwise the story goes out or becomes simpler. More words never repair it. Only when the joke is the word itself, and the picture shows in that second exactly what the line says, the viewers get the captions too.
- Readers (two fresh agents for each screenplay). It is out, or changed and read again, when a reader answers question 2, 3 or 4 with "not shown", says "nothing left" to question 5, or tells another story than `answers`. It is also out when a reader answers question 7 with "nothing" or question 8 with "nobody": the film is clear, and nobody needs it. It is changed when a reader answers question 10 with "not shown" or names another kind of business than `job` says (`named_brand` false): the product does not do enough at the turn. When the answer to 10 sounds like an advert, the film sells: take the pitch out. When the first guess is the real end, write another end. "Ordinary" in question 9 is a sign to let it go one step further, and a long answer to question 6 is a sign to take something out. A line that both readers call unclear is changed, except the very last one. A riddle is a hint and no fault by itself: readers also ask why a large exaggeration happens. Take out what nobody can name, and leave what is only much too large. Only words changed and the story is the same: one new reader is enough. The writer compares; the orchestrator reads the answers before the film is queued.

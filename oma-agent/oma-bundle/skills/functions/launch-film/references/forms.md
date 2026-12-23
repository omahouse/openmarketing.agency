# The form comes from the product

A launch film has no standard shape. This page is how to find the one this product needs. Read it before the
storyboard; then read only your form's worked film in `templates/films/`.

## What launch films really do

139 were studied frame by frame: 32 Product Hunt #1s of the day, 58 that spread on X, 43 from product companies
(Linear, Cursor, Notion, Raycast, Arc, Figma), and six made wholly in code for Product Hunt launches.

- **No two good ones share a format.** Linear flies a camera over dark panels. Cloudflare draws itself in orange
  construction lines. Notion's agents are ink characters on white. A LinkedIn tool opens on a handwritten list that
  the product crosses out. One maker built six in code for six products, in five different formats.
- **The common format is the weak one.** "A line of copy, then an interface card, once per feature" is a third of the
  Product Hunt #1s and 2 of the 58 films that spread. It is what a film looks like when nobody chose a form.
- **Few open on the problem** (7 % of the films that spread). Most open on something happening, and nine in ten of the
  Product Hunt #1s have something to see in the very first frame. Begin mid-action, not on an empty ground.
- **They are quick and never sit still.** The films that spread run 56 seconds in the middle (30 to 98), cut 10 times a
  minute, use 3 or 4 different grounds, and carry about 2 clear sounds a second over music. The picture is still for
  under a fifth of the time; in the Product Hunt #1s it is two fifths.

## Film the thing, not the panel

Ask what the product handles: patterns, receipts, texts, errors, ads, songs, routes, orders. **Put that in the frame,
big, and let the interface appear only where a hand changes it.** A viewer remembers receipts falling on a bench; nobody
remembers a dashboard on a white card. This one choice does more for a film than any effect.

## What separates the best from the correct

Films were made for one product from the same material, and all passed every check. One is the bar the owner set. The others
are correct and flat: each falls short in two or more of these five things.

| | The bar | The others |
|---|---|---|
| Size | one thing takes a third of the frame's height or more in half of the film | in a quarter of it |
| Ground | changes 9 times, never more than 16 s on one | 3 times, 20 s on black |
| Words | short lines whose verb the picture acts out on the same frame | silence, then what the product has, and how many |
| Picture | ten different ones; the words stand beside a thing in one scene of three | words beside a thing in nine scenes of ten, only the sides swap |
| Idea | the object hits each thing, and that is why it moves | the object is there, and nothing happens because of it |

So write five things down for every beat before you build it:

- **`big`**: the one thing that fills the frame: the loaf, the total, the van. "The page", "a grid" or "three cards" is not a
  thing, and nor is a button, a slider or a line of code: film what it does to the loaf. A wall of everything is worth one
  beat, to say how many.
- **`picture`**: how it fills the frame (the next section). Five different ones or more.
- **`ground`**: its colour. A new one every two or three beats, where the story turns.
- **`words`**, and the **`verb`** in them: what the big thing does in that second, as a person would say it: "Bread should
  *rise*." "*Gone* by Friday." Not what the product has: "Smart scheduling", "Export as PDF or CSV". The word does it with the
  picture (`<Big>` and `acts`), and the first line comes with the first thing, not after it. A word that flies off is the last
  of its line, and goes once it has been read.
- **`carries`**: what the film's object does there, and to what: "tears off the roll", "slams the oven door".

A fact that is a list ("works with A, B and C") is three quick beats, each with one of them large and doing its job, never a
row of three small ones, and never one line of words.

## Give every scene its own picture

Words on one half and a thing on the other is the first picture that comes to mind. It is a good one, three or four times in a
film. A film made of it looks like a template, whatever the things are, and swapping the sides changes nothing. The others are as
quick to build:

| `picture` | What the viewer sees | Build it with |
|---|---|---|
| `beside` | the thing on one half, its line on the other; now and then the thing larger than the frame (`fill={1.1}`) | `<Big side>`, `place: 'half-left'` |
| `around` | the thing in the middle, its line in two parts on either side of it: "Waves … fill in" | `<Big side="centre">`, `place: 'around'`, `text: 'Waves \| fill in'` |
| `under` | the thing, and its line centred under it | `<Big box={ABOVE}>`, `place: 'under'` |
| `alone` | the thing as large as the frame and no words, or several, one after another | `<Big side="centre" fill={1}>`, `<Rapid>` |
| `full` | the name, a number or two words as wide as the frame, and nothing else | `place: 'full'` |
| `row` | three to twelve of them on one line, changing one after another | `<Row>`, `place: 'top'` |
| `wall` | all of them, to say how many | `<Wall>` |
| `screen` | the product's real screen across the frame, a hand on it | `<Screen>`, `<Product>`, `<Cursor>` |
| `column` | a column of colour with the line, the product on the rest; the line's last word changes as the product does | a ground with `art: <Rest>`, `place: 'column'`, `how: 'become'` on that word, `<Screen stage={BESIDE_COLUMN}>` |
| `written` | one thing written while you watch: a command, a question, a message | `how: 'type'`, `<Ask>`, `<Type>` |
| `scene` | a place or a drawing from the product's world that fills the frame: a bench of receipts, a street, a shelf | `<Part>`, `<Sheet>` |

Pick the picture for what the thing does: something that spreads stands in the middle with its line around it, something that comes
in numbers is a row, something typed is written. `beside` in a third of the beats at most. `thread`, `flight` and `system` hold one
picture on purpose and are free of this.

## Choose the form

| The product… | Form | What carries the film | Example |
|---|---|---|---|
| makes or sells something worth looking at (design, media, templates, shops, games, ads) | `work` | the things it makes fill the frame; one of them is built in front of us | `films/work.tsx` |
| replaces a pile, a chore or a paper habit (admin, books, claims, compliance, back office) | `turn` | an object of the old way, in its own material, becomes the new way | `films/turn.tsx` |
| takes a request and does the job (assistants, agents, generators, search, analysis) | `run` | one real request, followed until it is done in the world | `films/run.tsx` |
| lives in messages or on a phone (support, booking, community, consumer apps) | `thread` | a conversation; the phone never leaves the screen, the world round it changes | `films/thread.tsx` |
| is a place its users live in all day (developer and pro tools, trackers, dense and handsome interfaces) | `flight` | the camera stays inside the interface and flies from detail to detail | `films/flight.tsx` |
| joins, moves or guards things nobody sees (APIs, infrastructure, integrations, data, security, logistics) | `system` | one drawing that builds, breaks and is mended | `films/system.tsx` |

Two often fit. Write one line for each, then take the one **a competitor could not use**. A meal planner could be a `run`
(ask for a week of dinners, get a plan), like every AI tool; as a `turn`, the notes and clippings on a fridge door become
the week's shopping, and that film is only theirs. Forms mix: a `turn` may end in a `run`, a `work` may hold one `flight`.
A founder on camera is as common among the Product Hunt #1s as the tour (a third each); only the maker can film it, so say
so in your hand-back when the product's story is the founder's.

## Find the film's idea

One sentence: **the one object that opens the film, changes, and closes it.**

- a drawn petal becomes the pattern, the goods and the logo;
- one sentence said in a meeting becomes the decision, the issue and the shipped button;
- the line between two boxes snaps, and is mended.

**The object makes things happen.** It is a thing you could point at, and the others move because of it: the petal is stamped
and the cloth fills, the sentence lands and the issue opens. If you could take it out and every scene would still run, it is
decoration. A line, a glow, a rhythm or "motion" is not a thing.

**It strikes and is gone.** It touches a thing at its edge for a few frames, on the frame the thing moves, then flies off or
waits beside it. Left lying on the thing, it looks like a mistake. Draw it solid, in the accent, whatever the logo's file does:
an outline on an outline is a tangle.

Test it by swapping: put a rival's name on your storyboard. If the film still works, the idea is not found yet. Then name
what the brand gives you that no one else has (its material, its hour of the day, its sound, its colour, a shape in its
logo) and build on that.

## Take the look from the brand

Open the brand's own site and design system and fill `Look` from what is there, never from the example's values:

| `Look` | Read it from |
|---|---|
| `ground`, and the film's other `grounds` | the site's strongest surfaces: its hero, its dark section, its brand colour, its paper. Three or four across the film. Plain white only when white is the brand |
| `accent` | the colour of its main button |
| `font`, `display` | the text family and the heading family (a serif, a mono, a condensed: use it). A site that names only system fonts has no file to load: give its stack as it is, and the kit's nearest typeface stands in |
| `weight`, `tracking`, `upper` | how its largest heading is set |
| `radius`, `depth` | its buttons and cards: square or round, shadow, hairline or flat |
| `motion` | how it speaks: `calm` (health, writing, finance), `crisp` (developer, pro), `heavy` (infrastructure, security, bold design), `springy` (consumer, food, play) |

## What the viewer leaves with

The order is the form's; the facts are not optional. By the end a stranger knows:

- **what it is**, in one plain line that names it, by 8 seconds (`role="what"`);
- **who it is for** (`role="who"`): people, by what they do ("for salons with their hands full"), never a platform or a market;
- four or more **things it does**, each seen happening and said in words (`does`);
- **what it costs** or how to start free (`role="offer"`), and the address, held 4 seconds.

## The forms

Times are for a film of 45 seconds. They are where to start, not slots to fill.

### work: what it makes
Open full-frame on the work itself, one after another, faster (`<Rapid>`, 2 to 3 s, no words). Stop on nothing but the first
mark, and make one piece from it, large, with the brand's own control in a hand (10 to 15 s). Change it three ways. Put it
where it ends up: on the shelf, on the wall, on the phone, one flat colour a cut (`<Part>`). Pull back to all of it
(`<Wall>`). End on the first mark as the logo. A new piece every time: only the one being made comes back. **Words** stand on
calm ground beside the work, never on a plate over it.
**Kills it:** a small picture in a card; more interface than work; the same piece in shot after shot.

### turn: the old way becomes the new way
Open on the old thing piling up (`<Sheet>`: receipts, forms, sticky notes, printouts), drawn in its own material with real
entries. One of them comes forward. Its own words lift off it and become the product's rows (`<Lift>`, 2 to 3 s): this is the
second the film is about. Keep the old material in every later scene (stamped, torn, filed), so the film stays in one world,
and end with the pile gone. **Words** in a voice from that world (a till's print, a form's type). **Kills it:** a mess
drawn as grey boxes; leaving the material behind after ten seconds for cards.

### run: one job, start to finish
Open on the request itself, at full size, as a person would say or type it (`<Ask>`, or spoken words landing). Then follow that
one thing: every shot is the same request in a new place, a step further on, until it is done in the world (sent, shipped,
paid, booked), not on a dashboard. Change the ground as the work changes hands. **Words** short, one a shot. **Kills it:**
a new request in every scene; stopping at the generated answer.

### thread: told in messages
The phone (`<Talk>`) is there in the first second and stays; what changes is around it: the hour, the place, the colour of
the sky. One conversation, in the way people really text. Each thing the product does is a message or a card in the thread.
Come close for the card that matters, back out for the next. Leave the phone once, for what the owner gets.
**Words** in a column beside it. **Kills it:** messages nobody would send; a phone full of small interface.

### flight: inside the interface
Lay the real screens out as panels in one dark or paper-like space (`<Flight>` `planes`, each a 2x capture) and fly: close
on one broken or glowing thing, back over all of it, then from panel to panel as the story moves. No two stops at one
angle; each keeps a side clear for words. Break it once with a full flood of the accent and a few huge words. **Words**
few, low or beside. **Kills it:** a tour of panels with no story; everything at one distance.

### system: the drawing
Two boxes and a line, and something real running along it (`<Wires>`). Break it. Let the viewer see what is lost. Put the product
in as the piece that mends it, then draw on: retries as arcs to scale, one line into five, an hour of bars played again.
One terminal or one line of code, typed, near the end. Heavy lines (8 px) and large labels: it is watched small.
**Words** as captions to the drawing. **Kills it:** a finished diagram that only fades in; icons in circles.

## What makes it feel made

- **Cut on something.** A press, a landing, a beat. Change the ground 3 or 4 times, when the story turns.
- **One loud second.** Somewhere the frame is one colour and three huge words, or one number, or the thing itself.
- **Hands and weight.** Things are pressed, dropped, torn, stamped, typed. Each has one dry sound; most things have none.
- **Real entries everywhere:** names, sums, times and places a customer would recognise, never "Item 1".
- **The product's own artwork.** When it makes or sells drawings (icons, fonts, patterns, templates), every one on screen comes from
  its own files, moving as it moves there (`<OwnMotion>`). The kit's icons are for things the product doesn't make.
- **Words are short and spoken.** "And on Friday, it ships." Not "Streamline your workflow".
- **The library is yours.** cinetic's pieces (type moves, turns, cameras, objects, interface pieces) go inside `<Part>`; take the
  one or two that suit the idea, not one of each.

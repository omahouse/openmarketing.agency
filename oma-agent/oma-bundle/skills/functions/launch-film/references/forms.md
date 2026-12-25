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
- **Few open by explaining a problem** (7 % of the films that spread). Most open on something happening, and nine in ten of the
  Product Hunt #1s have something to see in the very first frame. Begin mid-action, not on an empty ground.
- **They are quick and never sit still.** The films that spread run 56 seconds in the middle (30 to 98), cut 10 times a
  minute, use 3 or 4 different grounds, and carry about 2 clear sounds a second over music. The picture is still for
  under a fifth of the time; in the Product Hunt #1s it is two fifths.

## Write the lines first

Before the form and before any picture, write the film's words, in order, and nothing else. They are its spine: plain pictures
carry a good story, and no picture saves a list.

**Find the moment before.** What was on the viewer's screen, desk or phone one minute before they needed this? That is the film's
first picture, and its first line is what they would say about it, not an explanation of the problem.

| The moment | Seen as |
|---|---|
| something breaks | it goes wrong in front of us: the row turns red, the line snaps, the answer comes back 500 |
| something piles up | it falls, stacks, keeps coming: receipts, tabs, replies, versions of one file |
| somebody asks | the words arrive, said, typed or texted, and wait for an answer |
| something drags | the same small thing again, or the one that won't finish: a photo loading strip by strip |
| something is missing | the empty place where it should be: a blank first slide at ten to nine |
| nothing is wrong, something is wanted | the thing itself, before it is anything: "It starts with one shape" |

Show it, don't caption it. Take the line away: a stranger still sees what is going on.

**Then tell what happens next**, to one real thing, until that moment comes back changed. Here are all the lines of one film, for an
error tracker:

> Something just broke. Kestrel finds what broke production. The call that failed. The commit that did it. The person who wrote it.
> And the way back. Quiet again. For teams that ship all day. Free for three engineers.

You can follow that with your eyes closed. Here is the same product, told the way most films do:

> Kestrel is error tracking for modern teams. Traces, commits and owners. Filter by release or region. One-click rollback. Alerts in
> chat, mail or webhooks. For engineering teams. Free for three engineers.

Every word is true, every feature is there, and nothing happens. Each line is the name of a control, nobody is in it, and any of
them could go. It passes every check, and nobody remembers it.

| In order | What the lines do |
|---|---|
| **Before** (3 to 6 seconds) | The moment, in the viewer's words. Without the product's name: nobody cares yet who you are |
| **What it is** | One plain line that names the product, between 2 and 8 seconds in (`role="what"`) |
| **What happens** | Four to six things the product does, one after another to the same thing: the same error, the same order, the same brief, with its real name and numbers. Each line says what has happened now |
| **After** | The first moment again, changed: "Something just broke" ends in "Quiet again" |
| **Who, and what it costs** | `role="who"`, `role="offer"` |

- **A feature that has no part in it stays out**, however good it is. The launch page lists it.
- **What a line says has happened is seen happening:** the same thing before, and after. A setting nobody changes, a field nobody
  fills in and a result that is worse than the last one are not steps.
- **Before and after are about the viewer**, so they claim nothing: no hours saved, no percent, no rival's name, no promise. A
  number there is one the case itself has.

Then read it aloud as one paragraph. Take a line out: if nobody would miss it, it was an item on a list. Find the verb in each line,
and who does what to whom: "Alerts in chat, mail or webhooks" has neither. Mend it until a stranger could tell the story back.

## Film the thing, not the panel

Ask what the product handles: patterns, receipts, texts, errors, ads, songs, routes, orders. **Put that in the frame,
big, and let the interface appear only where a hand changes it.** A viewer remembers receipts falling on a bench; nobody
remembers a dashboard on a white card. This one choice does more for a film than any effect.

The interface goes the same way: show it where something happens. Its real page, close, with the word going into the field and the
numbers changing under it, is a product at work (`<Screen>` or `<Flight>` with `states`, `<InPage>`). One thing out of it, large and
alone, is stronger still when there is enough in it to look at: a result, a picture, a card (`<Piece>`). A camera over a page on
which nothing happens is neither, and nor are a few small parts on an empty ground: a viewer sees a page there, and loose text here.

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

Test it by swapping: put a rival's name on your storyboard. If the film still works, the idea is not found yet. Then name
what the brand gives you that no one else has (its material, its hour of the day, its sound, its colour, a shape in its
logo) and build on that.

## Take the look from the brand

Open the brand's own site and design system and fill `Look` from what is there, never from the example's values:

| `Look` | Read it from |
|---|---|
| `ground`, and the film's other `grounds` | the site's strongest surfaces: its hero, its dark section, its brand colour, its paper. Three or four across the film. A product whose own pages are white stands on one with a colour or on the dark one: white on white has no edges, and a viewer sees a blank page with loose words. White is for what brings colour and weight of its own: a photo, a drawing, huge type |
| `accent` | the colour of its main button |
| `font`, `display` | the text family and the heading family (a serif, a mono, a condensed: use it) |
| `weight`, `tracking`, `upper` | how its largest heading is set |
| `radius`, `depth` | its buttons and cards: square or round, shadow, hairline or flat |
| `motion` | how it speaks: `calm` (health, writing, finance), `crisp` (developer, pro), `heavy` (infrastructure, security, bold design), `springy` (consumer, food, play) |

## What the viewer leaves with

The order is the form's; the facts are not optional. By the end a stranger knows:

- **what it is**, in one plain line that names it, between 2 and 8 seconds (`role="what"`);
- **who it is for** (`role="who"`), four to six **things it does**, each seen happening and said in words (`does`);
- **what it costs** or how to start free (`role="offer"`), and the address, held 4 seconds.

## The forms

Times are for a film of 45 seconds. They are where to start, not slots to fill.

### work: what it makes
Open full-frame on the work itself, one after another, faster (`<Rapid>`, 2 to 3 s, no words). Stop on nothing but the first
mark, and make one piece from it, large, with the brand's own control in a hand (`<Piece>`, 10 to 15 s). Change it three ways. Put it
where it ends up: on the shelf, on the wall, on the phone, one flat colour a cut (`<Part>`). Pull back to all of it
(`<Wall>`). End on the first mark as the logo. **Words** stand on calm ground beside the work, never on a plate over it.
**Kills it:** a small picture in a card; more interface than work.

### turn: the old way becomes the new way
Open on the old thing piling up (`<Sheet>`: receipts, forms, sticky notes, printouts), drawn in its own material with real
entries. One of them comes forward. Its own words lift off it and become the product's rows (`<Lift>`, 2 to 3 s): this is the
second the film is about. Keep the old material in every later scene (stamped, torn, filed), so the film stays in one world,
and end with the pile gone. **Words** in a voice from that world (a till's print, a form's type). **Kills it:** a mess
drawn as grey boxes; leaving the material behind after ten seconds for cards.

### run: one job, start to finish
Open on the request itself, at full size, as a person would say or type it: the product's own field and the button that sends it, on
one card (`<Piece of={around(page, [field, button])}>`), `<Ask>`, or spoken words landing. Then follow that
one thing: every shot is the same request in a new place, a step further on, until it is done in the world (sent, shipped,
paid, booked), not on a dashboard. Change the ground as the work changes hands. **Words** short, one a shot. **Kills it:**
a new request in every scene; stopping at the generated answer.

### thread: told in messages
The phone (`<Talk>`) is there in the first second and stays; what changes is around it: the hour, the place, the colour of
the sky. One conversation, in the way people really text. Each thing the product does is a message or a card in the thread.
Come close for the card that matters, back out for the next. Leave the phone once, for what the owner gets.
**Words** in a column beside it. **Kills it:** messages nobody would send; a phone full of small interface.

### flight: inside the interface
Lay the real pages out as cards in one dark or paper-like space (`<Flight>` `planes`, each a 2x capture) and fly: close
on one broken or glowing thing, back over all of it, then from page to page as the story moves. Where the story turns, the page
works under the camera: its `states` change it while you are there. A stop frames whole things, its edges between them. No two stops
at one angle; each keeps a side clear for words. Break it once with a full flood of the accent and a few huge words. **Words**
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
- **Words are short and spoken.** "And on Friday, it ships." Not "Streamline your workflow".
- **The library is yours.** cinetic's pieces (type moves, turns, cameras, objects, interface pieces) go inside `<Part>`; take the
  one or two that suit the idea, not one of each.

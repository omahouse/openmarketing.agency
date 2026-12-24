# Example: Kilnwright

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Kilnwright is booking and kiln-planning software for pottery studios, $39 a month. Twice a month the founder, Maren Holt, talks with a studio owner on a live webinar, both on camera for most of it, and the webinars campaign prepares and publishes it. Maren also records a podcast with studio owners as guests. The full recordings get 60 to 200 views. The brand has YouTube, Instagram and LinkedIn accounts, and a tutorials campaign that posts one vertical video a week.

## Why this idea
Idea 88 (long video into Shorts) and idea 6 (repurpose everything). Two teams already make good recordings that few people find, and the same questions come up in each webinar.

## Campaign
```yaml
id: clips
name: Clips
description: Cuts the moments worth retelling from Kilnwright's webinars and podcast, posts them as vertical clips that lead to the full recording, and tells the webinar and tutorial teams what viewers asked.
orchestrator: clips__orchestrator
agents: [clips__orchestrator, clips__producer, clips__writer, clips__publisher]
integrations: [youtube, instagram, linkedin]
integration_categories: ["video & audio", "social media accounts"]
goals:
  - Studio owners discover Kilnwright through clips from its webinars and podcast, watch the full recordings and start a trial; track visits and trials from clip links, with targets after a 4-week baseline.
plans:
  - "Sources: the webinars campaign's recordings on the shelf, and 11 podcast episodes the owner shared; 9 of 11 guests agreed to clips."
  - "Pace: one recording at a time, up to 5 clips a week, at most one video a day on an account with the tutorials campaign counted in."
  - "Every clip leads to its full recording with a link name of its own."
  - "Hand back to the webinars and tutorials teams what viewers watched and asked."
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| orchestrator | the next recording with the reason, messages sent and answered, or the review note | file, web, skills, memory, session_search, kanban, integrations | media-shelf, analytics-and-reporting |
| producer | up to 5 clips of one recording, with the report and frame sheets | file, terminal, skills, memory, kanban, integrations | media-shelf, brand-look, clip-make |
| writer | the words for each clip and channel, claim check done | file, skills, memory, kanban | clip-make |
| publisher | each approved clip with its URL | file, web, skills, memory, kanban, integrations | – |

## First two weeks (made-up output)
- **Message in:** the webinars team lead shares "`glaze-faults-live` is on the shelf. 52 minutes, Maren and guest Odile Brandt (both agreed). Best part: the crawling fix near minute 31. Don't use the pricing part at the end."
- **Source job:** `glaze-faults-live`, because it is 2 days old and its maker named a strong part.
- **Clips:** 4 of 5 picks passed. `gf-a` "She blamed the glaze for three years" (24 s, Maren and Odile side by side; retell: "Odile threw away three years of pots before a student showed her it was dust."). The frame check stopped one clip of the slide part: a customer's name was on the slide. One pick was dropped: Odile's "I would never fire at cone 6" sounds like advice, and her next sentence takes it back.
- **A screen recording:** the owner's "Kilnwright full tour" shows a browser with Maren small in the corner. One moment of 14 minutes passed: `kt-b` "Two clicks. A full kiln." (18 s; the plan fills up on top, Maren large below; retell: "An empty kiln plan packs itself with 31 pots in two clicks."). The rest are steps, so the producer marked the tour `done`.
- **Booking:** Tuesday was refused, "tutorials at 2026-12-08T10:00:00+01:00". The clip went to Wednesday.
- **Handback:** "Your minute 31 held people: `gf-a` got 2.4 times our median and 41 visits to the full webinar. Six people asked how long to let a pot dry after wiping. Maybe a slide for the next one."
- **To tutorials:** "Nine comments ask how to log a failed firing in Kilnwright. We have no recording of it."

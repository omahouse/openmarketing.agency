# Example: Hobblestow

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Hobblestow makes one product: the Roll 18, a waxed canvas roll-top bag, 18 litres, in olive, navy, rust and sand. Two people run it. They sell at weekend markets. Online ordering is not open yet, so the site shows the range and the market dates. The brand record has 9 photos: the bag in 4 colours and from the back on a grey wall, the buckle, the seam, the bag on a bike and beside a desk. People at the market ask the same things: does it keep rain out, how do I clean it, does a laptop fit.

## Why this idea
Ideas 68 (Reels), 89 (Shorts), 84 (product close-ups), 67 (carousels), 83 (videos that answer comments) and 86 (search-first videos). Idea 79 (TikTok photo posts) starts when TikTok is on. The bag looks good up close, the questions are known, and 5 clean photos are enough for the standard tier.

## Campaign
```yaml
id: product-social
name: Product social
description: Reels, Shorts, YouTube videos, carousels and images of the Hobblestow Roll 18, made from the brand's own photos and a few generated scenes, and approved a day ahead.
orchestrator: product-social__orchestrator
agents: [product-social__orchestrator, product-social__writer, product-social__video-maker, product-social__publisher]
integrations: [instagram, youtube, gemini, google-analytics]
integration_categories: ["social media accounts", "video & audio", analytics]
goals:
  - People who cycle to work get to know the Roll 18 from its own pictures on Instagram and YouTube, and look up the next market date on the site; track views, watch time, saves and site visits, with targets after four weeks.
plans:
  - "Standard tier: 2 Reels, 2 Shorts, 1 carousel and 2 images a week, and a 16:9 video every second Thursday."
  - "Every video goes script, video, check, post. The Short is its own cut of the Reel's idea."
  - "Online ordering is not open: posts say \"See all four colours at hobblestow.example\", never buy or order."
  - "Orders, sizing and refunds go to the contact address."
  - "TikTok starts when Hobblestow adds its own TikTok app in Campaign → Tools: first a weekly photo post from the photos on hobblestow.example, and videos once the site's repository is connected."
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| orchestrator | the next 3 days reserved and the due post's cards queued in order, or the weekly verdicts | file, web, skills, memory, session_search, kanban, integrations | content-calendar, analytics-and-reporting, physical-product-video |
| writer | one script, one saved post, or the replies on the card | file, web, vision, skills, memory, kanban, integrations | physical-product-video, short-form-video-script, reels-script, carousel-writer, caption-writer, reply-and-comment-writer, humanizer |
| video-maker | one checked video, carousel or image | file, terminal, vision, skills, memory, kanban | physical-product-video, cinetic, cinetic-studio, thumbnail-design, design-and-templates |
| publisher | each approved post live with its URL | file, web, skills, memory, kanban, integrations | scheduling-and-queue, platform-specs-and-validation |

Hobblestow sells one kind of thing, so the team has one of the three functions.

One maker does the videos and the stills. Both come from the same few photos, need the same tools, and together fill less than one card a day. One person at the material list also sees when a picture was used before.

## First week
Every idea names its video type, from the table in `physical-product-video`.

| Day | Post | Topic | Video type |
|---|---|---|---|
| Monday | Facts, material list, tools checked, first posts reserved | | |
| Tuesday | Reel: "Rain? Fine." | detail | `hero` |
| Wednesday | Short: "Does waxed canvas keep rain out?" | detail | `hero`, its own cut |
| Thursday | Carousel: "What fits in 18 litres?", 5 pages. 16:9 video: "How to clean a waxed canvas bag", 62 s | guide, care | `how-to` |
| Friday | Reel: "Four colours, one bag" | colours | `versions` |
| Saturday | Short: "Which colour would you carry?" | colours | `versions`, its own cut |
| Sunday | Image: the bag on the bike | in-use | |

Later weeks take other types: `collage` for the market season, `inside` for what goes in 18 litres, a `tour` of the four colours, and once a month a `model-3d` of the roll-top closing, checked against the photos of the bag from the front and the back.

### Tuesday's script (made up)
```md
# Script: detail, `physical-product-video`, `hero`, Reel, about 17 s
Point: Rain runs off the bag, and mud wipes off.
Facts: waxed cotton canvas; rain runs off; clean with a damp cloth; 18 litres (product facts, lines 4, 5, 9, 2)
Material: roll-olive, roll-buckle, roll-navy, roll-bike, roll-rust, roll-sand
Mood: acoustic uplifting carefree
| # | Words on screen | What happens | Picture |
|---|---|---|---|
| 1 | Rain? *Fine.* | falls, lands, bounces | roll-olive |
| 2 | Waxed cotton canvas | the camera passes close over the buckle | roll-buckle |
| 3 | Mud wipes off | a cloth wipes the mud away | roll-navy |
| 4 | 18 litres on your back | in use, on the bike | roll-bike |
| 5 | Pick your colour | changes from olive to rust to sand | roll-olive, roll-rust, roll-sand |
Use: beat 4, roll-bike
Closing: Which one is yours? + hobblestow.example
```

- **Video card:** `drop`, `closeup`, `step` with `wipe`, `photo`, `swap`, `end`. Every line of the check says PASS. Opening `drop` with roll-olive; the track needs no credit line.
- **Caption:** "Rain runs off it. Mud wipes off with a damp cloth. The Roll 18 is waxed cotton canvas, in four colours. Which one would you carry? See them all: link in bio."
- **The Short on Wednesday:** the same facts, a new cut. It opens on the word WAXED with roll-rust, uses another track and shows the seam. Title: "Does waxed canvas keep rain out? The Roll 18 bag". The description names hobblestow.example in words.
- **A comment on Tuesday:** "How much and do you ship to Leeds?" Public reply: "Thanks for asking! Send us a message and we'll help you there." One private reply gives what the product facts hold. The reply log has both.
- **TikTok, from week 5:** Hobblestow connects its app with hobblestow.example verified. The site shows 6 of the photos, so the first photo post is "What fits in 18 litres?" with 4 of them by their links. The site is not on GitHub, so no TikTok videos are made, and the review note says so once.
- **Generated:** Thursday's carousel opens on a street in the rain, made with Gemini's image tool in the grey light of the brand's photos. Every page that shows the bag has the brand's own photo of it. The caption ends with "Made with AI."
- **Not made:** "How the Roll 18 is made". The record says who sews it, but has no photos of the work. The card asks for three.

## The same play for other brands
- **An app or files:** the icon family in [`digital-product-video`'s example](../../../../functions/digital-product-video/references/example.md) runs the same week, team and checks. Its videos show the real vector files and captures of the site.
- **Work done for people:** the barber's shop in [`service-video`'s example](../../../../functions/service-video/references/example.md) shows its own phone clips, and only people who said yes.
- **Both kinds:** a barber's shop that also sells its own pomade runs one campaign with `service-video` and `physical-product-video`. In a week with two video ideas, both are usually about the haircuts; the pomade gets every third idea.

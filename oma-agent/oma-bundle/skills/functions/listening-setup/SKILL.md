---
name: listening-setup
version: 8
description: >-
  The files and programs of the buying-intent-listening play: the venue table, the business-type profiles,
  apply_profile.py, discover.py, calibrate.py and drop_answers.py. Use it at kickoff (business type, profile, venue search, research, first calibration),
  at each recalibration (day 14, then every 30 days), and to take skipped and late drafts out of the daily caps.
---

# Listening setup

Paths are relative to this skill's folder. "The campaign folder" is `oma/campaigns/<campaign id>/` under the agent home (`$HERMES_HOME`). Keep the play's files there, in `listening/`:

| File | What it holds | Who writes it |
|---|---|---|
| `listening/venues.json` | the venue table, the caps and the `listen` block, with the owner's choices in `listen.owner` | this skill's programs; the learn step for venue rows |
| `listening/record.json` | `seen` thread ids, `answers` (thread, venue_key, at, mode, text, url) | the scout (seen), answer_publication.py (answers), drop_answers.py (`dropped`), the publisher (`url`) |
| `listening/threads.jsonl` | one line per thread read: id, venue, community, url, intent, action, reason | the scout |
| `listening/candidates.json` | the seeds and the candidate communities that discover.py reads | the orchestrator |
| `listening/stats.json` | the counts that calibrate.py reads | the orchestrator |

## The owner's choices
`listen.owner` holds what the owner chose: sites left out, the Facebook search plan, the number of groups, with the date and their words. It is the only source. Before each step below and before each note, run:
`python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --show-owner`
Setup notes, research notes and earlier runs are history: where they say something else, follow the owner's choices and say the note is out of date. On a setup restart, write the notes again from `venues.json`.

## Kickoff
1. Copy `data/venues.json` to `listening/venues.json` if it is not there.
2. Pick the one business type that fits best from the brand files and the site: saas, devtool, oss, b2b, ecommerce, consumer_app, creator or local. Write one line of why in the research note.
3. Apply the profile:
   `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json <type> [--leave-out x,threads] [--facebook-search auto] --out <campaign folder>/listening/venues.json`
   It takes out the starting subreddits that do not fit the type (`listen.rows_out_of_type`); step 4 finds this business's own communities.
   Then set the market from the shipping, delivery or service-area facts: the country codes when the brand sells or serves only there (a local business, a shop that delivers only inside its country), `global` when it sells worldwide. When the facts do not say, use `global`.
   `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --market ID --out <campaign folder>/listening/venues.json`
4. Find the venues ("Find the venues first" in the play's rules). Write the seeds and every candidate you checked to `listening/candidates.json` in the form at the top of `scripts/discover.py`, also the ones with nothing, so the reasons are kept. Give each Facebook group or page the `name` people know it by ("Every group and page has the name" in the play's rules; discover.py refuses an id), its `kind` (group or page), and `posts_read` and `seller_posts` from its first page or two of posts. When the market's buyers write another language, the seeds hold their words too, and the words found in the market's real posts go into `listening/queries.md` ("The market's own words" in the play's rules). Then:
   `python3 -I scripts/discover.py <campaign folder>/listening/venues.json <campaign folder>/listening/candidates.json --date <today> --out <campaign folder>/listening/venues.json`
   Use the counts from your own reads only. Do not take communities, threads or counts from notes, memory or earlier runs: the search must find them again.
5. Do the research step of the play's rules, on each site, on `listen.research_targets` and on the groups and pages in `listen.group_candidates` (the first 2 times the profile's number). Write the counts to `listening/stats.json` in the form at the top of `scripts/calibrate.py`, with the web counts even when they are 0, and the Facebook searches made as `calls`. Facebook reads stay within `listen.research_budget` (the plan's queries, the first 2 pages of each, at most 10 pages a group). Count a buyer thread only when its ask is for what this business sells.
6. Calibrate:
   `python3 -I scripts/calibrate.py <campaign folder>/listening/venues.json <campaign folder>/listening/stats.json data/profiles.json --mode research --date <today> --out <campaign folder>/listening/venues.json`
   When `listen.facebook_groups.find_more` is more than 0, find that many new groups and pages now ("Replace at once" in the play's rules): new candidates, the research read of each, their counts added to `facebook_groups` in `stats.json`, then:
   `python3 -I scripts/calibrate.py <campaign folder>/listening/venues.json <campaign folder>/listening/stats.json data/profiles.json --mode groups --date <today> --out <campaign folder>/listening/venues.json`
   It changes only the groups, and it runs once: it never asks for another search.
7. Post the research note: the communities kept and dropped (`listen.discovery`, with the reasons), what the research found, then each line of `listen.calibration.changes` (what, why), in plain words.

## Posting hours
The scout reads only in the posting hours: 08:00 to 22:00 (or the owner's `--hours`) in every time zone of the market for a local brand (all of the country's zones, so a US-only shop runs from the east coast's morning to Hawaii's evening), and in the owner's time zone for a global brand. Before each read:
`python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --hours-now --owner-zone <the owner's time zone>`
Outside: read nothing and stop with nothing to report. The program decides this; do not work it out from the clock. The owner's hours ("only 10 to 8") go in with `--hours 10:00-20:00 --date <today> --said "<the owner's words>"`; a new market ("we ship worldwide now") with `--market global`. The market is where the buyers are, never the owner's own time zone.

## Skipped and late drafts
A draft that never went out does not count for the caps. Take it out of the count:
- At the start of each listening run, before decide.py: `python3 -I scripts/drop_answers.py <campaign folder>/listening/record.json --skips <campaign folder>/skipped-publications.jsonl`. It finds the answers whose draft the owner skipped.
- In the daily review, for each draft past its deadline that the owner did not post: `python3 -I scripts/drop_answers.py <campaign folder>/listening/record.json --thread <thread id> --why late`. Use `--why skipped` for a skipped draft without a link (a pasted post), `--why rejected` for a rejected one, and `--why not_saved` when `publications save` refused the draft and it was dropped.

## Recalibration
The job runs each day. First: `python3 -I scripts/calibrate.py due <campaign folder>/listening/venues.json <campaign folder>/listening/record.json --date <today>`. "not due": stop, with nothing to report. "due": count from `threads.jsonl`, `record.json` and the cards since the last calibration (`stats.json`, with `days` and `cards`), run the venue search again (step 4: new communities are added), then step 6 with `--mode review` (and `--mode groups` when it gives `find_more`), and post the changes.

## Rules
- The programs decide intervals, groups, the Facebook search plan and the daily cap. Do not change them by hand.
- A plan the owner names in the chat ("use the full plan", "turn Facebook search off", "auto"), or "add Facebook": change only the Facebook settings, so the calibration stays, and the choice is saved in `listen.owner`:
  `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --only-facebook-search --facebook-search <plan> [--facebook-groups <N>] --date <today> --said "<the owner's words>" --out <campaign folder>/listening/venues.json`
  Say what the plan costs a month. When Facebook was not read before, do the research step for Facebook only (keyword search and the candidate groups, last 7 days), add its counts to `stats.json` and run step 6 again.
- Who posts on a site ("OMA can post on Reddit", "I'll post on Reddit myself"): `delivery` in venues.json says it (Reddit: OMA; the rest: the owner). Save the owner's change in `listen.owner`:
  `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --delivery reddit=oma --date <today> --said "<the owner's words>" --out <campaign folder>/listening/venues.json`
  OMA posts on a site only through a connection that can post there; without one the answers stay "you post".
- The owner's choice on saying the product is theirs ("you can say it's ours", "never say it's mine"): `--tie light` allows one playful aside, `--tie none` (the default) allows none. Save it the same way:
  `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --tie light --date <today> --said "<the owner's words>" --out <campaign folder>/listening/venues.json`
- The owner's choice on older posts ("answer older posts too", "up to 15 days"): `--max-age-days 15` lets OMA answer buyer posts up to that age (at most 15 days) where no reply answered them well; `--max-age-days 0` goes back to each site's own limit. Save it the same way, then do what "Older buyer posts" in the play's rules says:
  `python3 -I scripts/apply_profile.py data/profiles.json <campaign folder>/listening/venues.json --max-age-days 15 --date <today> --said "<the owner's words>" --out <campaign folder>/listening/venues.json`
- Never run step 3 again on a calibrated table: it resets the read intervals.

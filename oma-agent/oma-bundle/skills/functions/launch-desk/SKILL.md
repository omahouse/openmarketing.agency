---
name: launch-desk
version: 1
description: >-
  Runs a Product Hunt launch day and its recap with two programs: desk.py reads the launch page's
  numbers and says the pace against the first-four-hour target, featured or not, the fallback switch,
  comments waiting and when to read again; recap.py compares the result with the plan's estimate and gives
  the measured share for learnings.md. The model reads the page; the programs decide.
humanize: false
---

# Launch desk (v1)

On launch day the first four hours decide the most: featured launches are reported to get a head start of about 50
points there, and points count established members' votes far more than new accounts'. The desk keeps the team lead
honest in those hours: the numbers each hour, comments that wait for the maker, and the switch to the fallback when
the launch is not featured. None of it asks anyone for a vote.

## Reading the launch

The Product Hunt MCP has no comment tools. A read is a researcher task: open the live launch page in Camofox, logged
out, and record `{"at", "upvotes", "comments", "rank", "featured"}` plus each new comment (its URL, author and text)
for the reply notes. Keep the reads in `<saves>/launch-reads.json`, oldest first.

## desk.py

`python3 -I scripts/desk.py DESK_INPUT.json` with `launch_day`, `now`, `target`, `reads` and `answered` (comments the
maker has replied to, from the page). It returns:
- `pace`: on or behind the first-four-hour target (linear over four hours), `first_four_hours` once they are over;
- `featured` and `fallback`: not featured four hours after launch switches the fallback on: stop talking about rank,
  posts point people to the product and the offer, the goal becomes signups and a lasting page;
- `comments_waiting` and `actions`: what to do now (queue a read, make reply notes, the fallback);
- `next_read_in_hours`: every 30 minutes for the first 24 hours, every 3 hours for the next 2 days, then daily;
- `note`: the hourly line the team lead posts on the campaign on launch day.

## recap.py

`python3 -I scripts/recap.py RECAP_INPUT.json --md RECAP.md` at the end of the follow-up week, with the plan's
`estimate`, the reads, and the visits, signups and reviews from Product Hunt referrals. It reports the first four
hours against the estimate, the day, the results, and `measured_share` (supporters in the first four hours over
engaged people). Write that share into `learnings.md`: the next launch's `plan.py` uses it in place of 0.5.

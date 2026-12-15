# Writing for Reddit

Use this when `thread.venue` is `reddit`. It changes how the reply reads, not what it may claim: the facts still come only from the named items, and the gates and the claim check still run. The subreddit's row in `venues.json` (promotion, tie, link) still decides what is allowed.

A good Reddit reply reads like a person in that subreddit who has the same problem, answering on their phone. It is short and direct, and it talks to the asker.

## What the top replies do

Based on 6,774 top-level replies in 395 threads in 30 subreddits where someone asks for a tool or a recommendation, in Reddit's "best" order. "Top" means ranks 1 to 3.

- **Short.** A top reply is about 210 characters, usually 1 paragraph (most fall between 100 and 450). This is about a third of a top Hacker News reply. Long replies are fine only when the reply is a real story or a real comparison.
- **Plain text.** Links are in only 7% of top replies. Lists are in 4%, and bold in 1%. No headings.
- **Talk to the asker.** Common first words: "I use", "Have you", "If you", "I have", "You can", "Do you". A question back ("Have you tried…", "Do you need…") is common and gets replies.
- **Early wins.** The asker replies to 30% of the top 3 replies, but to 5% of replies ranked 11 to 25. A reply that comes after 20 others is seldom read.
- **Casual words, little hype.** "Just" (29 in 100), "really", "honestly", "tbh", "lol" are normal. "Amazing", "awesome", "game changer" and "highly recommend" are each in fewer than 1 in 100.

## What happens to makers

- Replies where the writer says the product is theirs are about 4% of the replies at every rank. Saying it is yours does not push the reply down.
- But a typical maker reply scores lower (median 1 point; other replies 2), and it is very different from a top reply. It is 2.5 times longer (about 520 characters), and 34% have a link.
- Makers who scored 5 or more had fewer links (22%), answered the question first, or gave credit to another tool. Makers who scored 0 or less had links in 62% and lists in 25%. They opened with "check it out" plus a link, gave a feature list, or ended with "DM me" or "I'm around for feedback".
- The subreddit matters a lot. In r/selfhosted, makers scored higher than everyone else (median 16 against 6). In r/nocode and r/ProductivityApps, where makers are 15% of the replies, maker replies get about 1 point. In crowded subreddits, the product must come with a real answer, or the reply should be in help mode.

## How a maker reply that works is built

1. **The answer to their exact question, in 1 or 2 sentences**, from experience. It can name another tool when that tool fits part of the problem ("last.fm's recommendations are probably what you want for discovery").
2. **The product in one sentence, with the tie as part of that sentence**, the way people say it on Reddit:
   - "I made X for exactly this", "I run X, so I'm biased, but…", "(full disclosure, I'm the dev)";
   - or the tie as a credential, before the advice: "I work at an MSP that runs all of these, and…".
   Use only words that are true for `account.role`. Do not use the same words in every reply.
3. **One honest limit or a fit check**: "it's iOS only", "overkill if you only need X".
4. **A link only when `decision.link` allows it and it helps them act.** Put it once, at the end, as a bare URL or Markdown `[name](url)`. Never open with a link. Never "check it out".

## Form

- Markdown works on Reddit, but top replies seldom use it. One paragraph is normal and 2 or 3 are the most. Use a list only for real steps, and with at most 4 items. Use no headings, and bold at most once.
- Lowercase, contractions and short fragments are fine. Do not make it neat.
- Never: "Great question", "Hope this helps", "check it out", "DM me", "I'm around if you have feedback", emoji strings, or a sign-off.
- No sales words: "best", "powerful", "seamless", "all-in-one", "game-changer".

## Length

Aim for `decision.aim_chars`; for most subreddits that is 200, with a maximum of 600. A product reply needs room for the answer, the product and the limit, so 250 to 450 is normal. Go longer only when the reply is a real comparison of several tools you know.

## When to skip

- More than about 20 top-level replies already, and yours adds nothing new: skip it. It will not be read.
- In a crowded subreddit (many makers already pitching in the thread), write in help mode or skip.

## Examples (made up)

Thread in r/selfhosted: "Anything like Calendly I can host myself? Just me and 2 others." Items: Slotbox is open source, runs as one Docker image with Postgres, has round-robin, has no payments yet.

```
Cal.com is the obvious one but it's a lot of moving parts for 3 people. I made Slotbox for basically this, one docker image + postgres, round robin works. No payments yet though, so if you charge for calls stick with Cal.
```

Why it works: it is short, it answers the team-size point first, it gives the known option fair credit, the tie is part of the sentence, and it says the limit. There is no link, because the asker can search the name.

Thread in r/smallbusiness: "How do you all keep track of who owes you money? Spreadsheet is getting out of hand."

```
Have you tried just splitting it into 2 tabs, open and paid, and sorting open by due date? That alone fixed it for me. I run a small invoicing app (Billpad), so I'm biased, but honestly the spreadsheet is fine until you're past 30ish clients.
```

Why it works: a question back and a fix they can do today. The product comes after the help, with "I'm biased", and it says when they do not need it.

**Bad (made up):**

```
Check out Billpad! It's the best all-in-one invoicing tool with automated reminders, recurring invoices, payment links and more. https://billpad.example DM me if you have questions!
```

Why it fails: it opens with "check out", it is a feature list with sales words, it has no tie, the link is the point, and it ends with "DM me". This is the pattern that scores 0 or gets removed.

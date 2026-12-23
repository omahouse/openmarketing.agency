# Product Hunt: channel rules

Checked 2026-12-14.

## Who launches
Product Hunt has a campaign of its own; the free launch boards campaign leaves it out. The publisher launches through the Product Hunt MCP (`product-hunt-mcp`, connected once in **Campaign → Tools**) from an approved `product-launch` publication, as described in the [product launch guide](../references/product-launches.md). A person approves every launch, in every campaign mode.

## How a launch works now
- A launch is scheduled for a day at most 30 days ahead and goes live at 12:01 a.m. Pacific for 24 hours. A scheduled launch is hidden: nobody can see or upvote it before then.
- Coming Soon pages and "Notify me" are gone (retired 28 August 2025). Build launch-day attention on the brand's own channels instead. The pre-launch dashboard gives the launch link, a website badge and a Forums thread for telling the community what's coming.
- When the launch goes live, Product Hunt emails the maker's followers. Growing the maker's followers before launch day is the one built-in way to reach people at 12:01.
- Featuring is an editorial decision. A featured launch is on the homepage leaderboard; an unfeatured one is live but reached only by its link and "See all of today's products". Only a few percent of launches are featured, so a complete, clear page from the moment it is scheduled matters more than any push: moderators can review early.
- The leaderboard ranks by points, not raw upvotes: upvotes, comments, time since launch and other signals, with votes from established, active members worth far more than votes from new accounts. Product Hunt publishes no featuring threshold. Outside observers report that featured launches get a head start of about 50 points and more visibility in the first four hours, and that the lowest featured launches have about 50 upvotes. Treat about 50 genuine supporters, mostly established members, in the first four hours as the working target, not a rule.

## Rules
- The maker's account is a personal one with a real name and photo; company accounts can't post. It must be at least a week old. Product Hunt recommends joining and taking part well before launching.
- Launch only something people can try now. Commerce sites and off-topic non-tech products don't meet the homepage criteria. A product can launch again after about six months, with a real update.
- Never ask for upvotes, in any wording, and never run anything that requires or rewards an upvote (a launch-day giveaway is fine; one tied to votes is not). Ask people to try the product, comment and share feedback, and say what feedback you want.
- Never pay for upvotes or comments, never use vote groups or extra accounts, never pay hunters. A hunter is not needed; the maker posts.
- No mass DMs, no scraped lists, no copy-paste messages to strangers, and no launch link dropped in a community the brand has never taken part in. Share where the brand is already active.
- Comments, replies and Forums posts on Product Hunt are posted by the person, never by OMA. Product Hunt's commenting guidelines ask for person-to-person conversation, and flagged comments can cost commenting access. Launch-day replies and comments on other launches are drafted for the maker in full (one for each comment or launch, about that one, in the maker's voice); the maker reads each, changes what they'd say differently, and posts it. The first comment and the Forums thread are drafted for the maker, who edits the first comment in the launch page before approving it and posts the Forums thread from a kit. Never pass any of it through a humanizer to hide that it was drafted.
- Free launches only: no paid promotion, boost or ad.

## Limits
- At most two launches a day per account, and one launch per product per campaign.
- Name up to 40 characters, tagline up to 60, description up to 500, one to three topics.
- Thumbnail 240 × 240 (an animated GIF works), gallery images 1270 × 760, up to 8. The video is a full YouTube link, not private and with embedding on, uploaded at least 12 hours before launch so it plays. It is the gallery's first tile, before every image, and the tile's picture is a copy of the video's YouTube thumbnail that Product Hunt keeps: set that thumbnail on YouTube before Product Hunt gets the link.

## Reading the launch
The Product Hunt MCP has no comment tools. Read the live launch page (comments, replies, upvotes, rank) in Camofox, logged out; it is public once live. `get_launch` reads the launch's own state, and `get_leaderboard`, `search_launches`, `get_product_profile` and `find_alternatives` read past launches for research.

## Sources to re-check
- How to promote your launch and what to avoid: https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid
- What to do during and after your launch: https://help.producthunt.com/en/articles/17734397-6-what-to-do-during-and-after-your-launch
- Launch FAQ and myths (points, featuring): https://help.producthunt.com/en/articles/17734646-8-launch-faq-and-myths
- How things end up on the homepage: https://help.producthunt.com/en/articles/484923-how-do-things-end-up-on-the-homepage
- Commenting guidelines: https://help.producthunt.com/en/articles/10030102-product-hunt-commenting-guidelines
- Coming Soon pages retired: https://www.producthunt.com/p/producthunt/changelog-august-28-no-more-coming-soon-and-a-couple-other-shiny-updates
- YouTube links in a launch: https://help.producthunt.com/en/articles/11869741-youtube-link-troubleshooting
- Measured on 51 launch pages, September 2026 (not official): https://moonjar.ai/blog/product-hunt-launch-video
- Observed featuring numbers (not official): https://trudov.com/p/product-hunt-trends-8x-the-launches and https://www.indiehackers.com/post/what-it-means-not-to-be-featured-on-product-hunt-23ad7dffe3

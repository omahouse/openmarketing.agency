# Free Launch Boards: rules

## What good looks like
The product goes live on each launch board that fits it, on a free launch day, with accurate copy and clean images. The person approves each launch draft once; OMA signs in, books the day, follows the launch and sends the launch page when it is live. Nothing is paid for, and nobody is asked for upvotes.

## Rhythm
1. Orchestrator: checks each board in the launch catalog (`hermes --run-module hermes_cli.oma_campaigns launches`) against the product and picks the ones that fit ([product launches](../../references/product-launches.md), Plan the launches).
2. Designer: makes the board's images and publishes them as a campaign preview. Launch-writer: saves one `product-launch` draft per board with every field the board asks for.
3. A person approves each launch in Approvals, in every campaign mode. That approval is the confirmation the board asks for.
4. Publisher: API boards run `launch-submit`; OMA books the free day and follows the launch. Browser boards (LaunchOnIt, DevHunt, Peerlist) need the publisher's `browser` toolset, added when the plan includes them.
5. Daily review: check `launch-list`, draft the next board once the previous launch is booked. Weekly: report each launch page's results.

## Craft
- Copy comes from verified brand facts and the saved voice: what the product does, for whom, and what is new. Nothing on the roadmap is presented as shipped.
- Each board gets its own fields and limits (tagline length, topics, categories); don't paste one blurb everywhere.
- Read each board's live options before drafting (SaaS Page's and TinyLaunch's category lists, the browser boards' own forms): see [Research the board's live options first](../../references/product-launches.md#research-the-boards-live-options-first). Never guess a value the board picks from a list.
- Images come from the brand assets or the live product, at the sizes each board asks for.

## Definition of done
- One launch per board that fits, booked on a free day, with its launch page recorded.
- The person received each live launch page.
- The weekly report names visits, signups and new backlinks per launch page.

## Non-negotiables
- Product Hunt is not a board of this campaign. It has a campaign of its own ([Product Hunt launch](../product-hunt-launch/play.yaml)), because a launch there needs weeks of preparation and a launch day of its own; `launches` lists it under `own_campaigns`, never as a board to plan. Never save a Product Hunt launch here.
- Free tiers only: never a paid tier, boost, ad or skip-the-queue option.
- Never ask for upvotes, never pay hunters, never use vote groups, never ask anyone to comment.
- One launch per board; OMA refuses a second draft for the same board.
- Clear every CAPTCHA yourself as [CAPTCHAs and bot checks](../../channels/README.md#captchas-and-bot-checks) says (in Camofox: checkbox, puzzle, a fresh tab, then one more round later); a CAPTCHA is never a reason to skip a board, and a person clears one from Approvals only when both rounds fail.
- Hacker News is not a launch board here: Show HN is written and posted by the maker (`show-hn-launch`).
- Channel rules: `channels/launch_directories.md`.

## Measuring
- Leading: launches booked, launch pages live.
- Lagging: signups and referring domains from launch pages.

## Failure modes
- Launching before anything can be tried.
- The same copy on every board.
- Launching on a board whose rules exclude the product.

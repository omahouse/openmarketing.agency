# Video Production

Load this reference when the plan includes Reels, Shorts, YouTube videos, a launch film, feature video, teaser, or recording of the actual product. Give one role the matching skills and specify its deliverable and handoff in `plans` and `SOUL.md`.

## Set Up the Video Maker

A campaign made from a play uses the roles and video functions its play names. Set up every other campaign that plans Reels, Shorts or YouTube videos like this:

- **Role:** Add a video maker ([template](../../oma-agents/references/video-maker-template.md)), or give its setup to the role that makes the media. Any role that makes video gets `cinetic`, `cinetic-studio` and `thumbnail-design` in `oma_skills`, and `terminal`. It also gets the function for what the brand sells: `physical-product-video`, `digital-product-video` or `service-video`. The last two use the check and the music of the first, so add that one too. Without them it can only make still cards.
- **Script:** Give the writer `short-form-video-script`, and `reels-script` when the plan has Reels.
- **Order:** Queue the writer's script card first. The video card has the script card in its `parents`, and the card that saves the post has the video card in its `parents`. Never queue a video without a finished script to work from.
- **Look and sound:** Both roles follow [Reels and short video](social-publishing.md#reels-and-short-video).

## Product Video: Social Video

- Use `physical-product-video` for a Reel, Short or 16:9 YouTube video of a physical product. The maker picks ready-made full-screen scenes and writes the words; one command adds the motion and licensed music, renders the film, and checks it. Good results don't depend on a large model.
- For ads with people, it takes clips of somebody using the product from the brand record's `videos` folder, and licensed stock clips for life around it.
- For an app or files use `digital-product-video`, and for work done for people `service-video`. They name the video types, what each needs, and what is never shown; the films are made with Cinetic ([Making the video types](video-types.md)).
- It works from the product photos in the brand record. Ask the owner for clear photos when there are too few; never make up a product picture.
- It needs the same prerequisites and Remotion license as Cinetic, below. Use Cinetic for a shot that none of its scenes can show.

## Designed Film: Cinetic

- Use a role that doesn't read untrusted content; feed it the saved brand, verified release, and approved copy.
- Instruct the role to load `cinetic` with `skill_view`, scaffold each film in scratch rather than the skill directory, and depict only shipped features. Hand the rendered MP4 and `CREDITS.md` to the publisher.
- Cinetic rendering needs Node 22+, ffmpeg 6+, Chromium, and network access for sounds, music, and logos. If those prerequisites or the Remotion license are unavailable, use another authorized renderer or deliver a storyboard or motion brief. Never post a silent or static sequence as a Reel, Short or YouTube video. Name what you delivered and note Remotion's company license requirement for teams above three people before using it.

## Actual Product Recording: OpenScreen

- Add `openscreen-demo` and `openscreen-capture` to the maker's `oma_skills` and `openscreen` to campaign `integrations`. The OpenScreen catalog app needs an x86_64 host and a connection in **Campaign → Tools**. Workspace exposes it through the `oma-openscreen` MCP server. A role can use both OpenScreen and Cinetic for different outputs.
- Instruct the role to load `openscreen-demo` with `skill_view` and call `capture` on `oma-openscreen`, not `scripts/capture.mjs` or `startRecording`; the managed app has no screen.
- Record shipped features only, at a public or staging URL the app can reach (not host `localhost`), with secrets and personal data out of frame.
- Keep takes, projects, and exports under `/srv/oma-media/<agent-id>/` **inside the managed app**, which removes files that nobody has used for 30 days. Use 16:9 at 30 fps unless the destination needs vertical 9:16.
- Use `uploadMedia` to bring a voiceover or logo from `saves/` into OpenScreen. Call `saveExport` on the final MP4 or GIF and hand the copy in `saves/openscreen/` to the publisher. If OpenScreen is unavailable, use an authorized recorder or existing cleared footage. If capture isn't possible, make an annotated walkthrough from cleared screenshots or deliver a script and shot list. Don't present a mockup as live footage.

## Media Rights

Use assets cleared in the brand's `design/assets.md`. The `research/own/` and competitor swipe libraries are research only, even when they contain the brand's posts. Their media must not be published, edited, or supplied to a generator; use their findings and the brand's design guidance instead.

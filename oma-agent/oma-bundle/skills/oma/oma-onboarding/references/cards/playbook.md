# Strategy: playbook and campaigns

The brand core, market research, the search foundation, and the brand's own posts are done. Load `oma-playbook` and follow its **Procedure** end to end to save `oma/playbook/config.yaml`: grounded in `knowledge-base.md`, `research/market.md`, `research/search.md` with `research/search/foundation.yaml`, and `research/own/creatives.md`. Competitor research and ads run only when the user asks for them, so note them as not run instead of looking for them; the design system comes after the user confirms. Recommend the campaigns in priority order, each with its job, prerequisites, and evidence.

Then draft the campaigns. Load `oma-campaigns` and read its plays. OMA offers eight plays: `seo-blog-engine` (blog articles from search data and buyer questions), `technical-seo-sweep` (a daily watch of every host of the site, and fixes for the faults that keep its pages out of search), `founder-posts` (the founder's posts on LinkedIn and X), `buying-intent-listening` (answers to buyers who ask in public communities, posted by the owner), `tutorials` (narrated tutorials of the product's web app for YouTube, Shorts and the docs), `product-hunt-launch` (a Product Hunt launch as a campaign of its own, aimed at being featured), `directory-listings` (the product on every free public directory that fits it, with the owner only approving) and `product-social` (Reels, Shorts, TikToks, YouTube videos, carousels and images of a physical product, made from the brand's own photos). For the SEO plays, take the hosts, property coverage, page types, keyword groups and search competitors from the search foundation instead of guessing them.

Load `references/campaign-tools.md` in `oma-campaigns`. Tie each proposal to the evidence and tools that can produce its first deliverable, even when its eventual delivery provider is unconnected. For social or community work, propose channels that fit the audience and objective. An empty account can be a growth opportunity; an available connection is not a reason to publish to it. Leave the exact destination for each post to the agent preparing it. Each campaign follows one play.

Propose a campaign for a play only when the evidence shows its channel matters for this brand: `seo-blog-engine` when buyers search for the problem, the category or alternatives; `technical-seo-sweep` when search should bring customers and the site runs on more than one system or host, or the search foundation lists a hosting, index or address gap (name that gap as the evidence, and give this play the gaps that the other plays may not fix); `founder-posts` when a named founder can post on LinkedIn or X; `buying-intent-listening` when buyers ask for this kind of product in public communities; `tutorials` when the product is a web app that a browser can open and its users ask how to do tasks in it (support questions, docs searches, forum or video comments); `product-hunt-launch` when the product (or a substantial new feature) can be tried today, it is software, a maker can post on Product Hunt in their own name, and it has not launched there in the last six months without a real update since; `directory-listings` when the product is software or an online service that is live on its own verified website, its buyers browse software, AI tool, developer or startup directories (or the site needs links from them), and it is not a local or physical business; `product-social` when the brand sells a physical product, real photos of it exist or the owner can take them, and its buyers use Instagram, TikTok or YouTube (name the photos found as the evidence). Use each play at most once. In the reviewable playbook, say why each play is proposed or left out. Lack of write access changes the first deliverable to useful research or a draft with evidence.

Choose one to six campaigns in priority order, one for each proposed play. Use the play's ID as the campaign ID, and give each a short name, a one-line job, and the play's roster. Always include `orchestrator` and `publisher`. Write the list to a YAML file in this card's workspace. Leave agent configs, personas, goals, plans, and schedules for after confirmation.

```yaml
campaigns:
  - id: <campaign-id>
    name: <Short name>
    description: <One line: the job this campaign does for the brand>
    agents: [orchestrator, <role>, <role>, publisher]
    execution:
      evidence: [<Source or saved research and the finding it supports>]
      first_deliverable: <A result this board can deliver with every other campaign paused>
      social_scope: false
      writes: []
      depends_on_campaigns: []
```

Include `execution` for every proposal. Set `social_scope: true` for the founder posts, buying-intent, Product Hunt launch and product social campaigns. Keep `writes: []` when no shared write target is known yet; it doesn't stop a campaign from publishing through its own connected accounts. When a target and the user's authority are already verified, list the exact intended write targets using the same canonical target string across campaigns, such as `github:org/repo:template:src/pages/blog` or `url:https://example.com/blog/article:title`. Use lowercase host or account identifiers, specific resources and fields, and no wildcard or parent scopes. Give each target one owner. Use an audit, draft, or patch as the first deliverable when live access is missing. Leave campaign dependencies empty and cite shared evidence that is already available or can be collected by this campaign.

Run `{python} {board} campaigns {home} <file>`. It saves each campaign as a draft in `oma/campaigns/<id>/config.yaml` with its agents named `<id>__<role>`. If validation fails, revise the proposal using the reported errors before completing the card. The execution scope informs the confirmed campaign card. Account access and approval are checked separately.

**Check:** the playbook validates with the campaign helper as `oma-playbook` describes, each proposed campaign follows one of the eight plays, and the campaigns command printed the drafts.

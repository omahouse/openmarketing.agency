# Open Marketing Agency (OMA)

![Open Marketing Agency: marketing on autopilot](docs/assets/readme/banner.webp)

**An open-source marketing agency that runs on your own server.** Give it your website or GitHub repo. It studies your product and market, plans your marketing campaigns, makes and publishes the content, and shows you the results.

This package installs `oma`, the command that installs, runs and upgrades OMA on your machine.

[Website](https://openmarketing.agency) · [Docs](https://docs.openmarketing.agency) · [Quickstart](https://docs.openmarketing.agency/docs/user/quickstart) · [GitHub](https://github.com/openmarketing-agency/openmarketing.agency) · [Releases](https://github.com/openmarketing-agency/openmarketing.agency/releases) · [Issues](https://github.com/openmarketing-agency/openmarketing.agency/issues) · [License](https://github.com/openmarketing-agency/openmarketing.agency/blob/main/LICENSE)

> Open Marketing Agency is in active development. Features and setup steps can change between releases.

## Why OMA

Building a product and marketing it are two full-time jobs. Most small teams only have people for the first one.

An agency is expensive, and you cannot see how it does the work. Marketing tools help you write a post when you ask, but you still decide what to write, where to post it, when to post it, and whether it worked.

OMA does the whole job: it studies the market, makes a plan, makes the content, publishes it, answers the replies and measures the result. A person only makes the decisions that need a person, such as an approval, a login or a payment.

It is also open. Each campaign type is a written play that you can read and change. OMA runs on your own server, with your own model key, and your data stays there. You do not need marketing experience to use it: OMA explains its plan in plain words, asks you only what it cannot do itself, and reports what each campaign did and what changed.

## How it works

| <img src="oma-console/public/design-system/objects/bottle.webp" height="88" alt=""> | <img src="oma-console/public/design-system/objects/spyglass.webp" height="88" alt=""> | <img src="oma-console/public/design-system/objects/playbook.webp" height="88" alt=""> | <img src="oma-console/public/design-system/objects/campaigns.webp" height="88" alt=""> | <img src="oma-console/public/design-system/objects/posts.webp" height="88" alt=""> |
| :---: | :---: | :---: | :---: | :---: |
| **1. Paste a link** | **2. Research** | **3. Plan** | **4. Work** | **5. Measure** |

1. **Paste a link:** your website or GitHub repo.
2. **Research:** OMA studies your brand, market, buyers and the places where they talk.
3. **Plan:** it proposes a playbook and draft campaigns for you to confirm.
4. **Work:** it makes the content and publishes it on a schedule.
5. **Measure:** it reads the results and adjusts the plan.

## Install

Use any one of these. They all install the same prebuilt `oma` binary.

```sh
# npm, pnpm, Yarn 1 or Bun (all need Node.js 18 or later)
npm install -g openmarketing.agency
pnpm add -g openmarketing.agency
yarn global add openmarketing.agency
bun add -g openmarketing.agency

# Deno (no Node.js needed)
deno install -g -A -n oma npm:openmarketing.agency

# PyPI
pipx install openmarketing.agency
uv tool install openmarketing.agency
pip install openmarketing.agency   # inside a virtual environment

oma --version
```

Supported platforms: Linux and macOS (macOS 13 or later), on x64 and arm64.

If the install fails or `oma` is not found:

- **npm as a non-admin user** fails with `EACCES`, because it writes to `/usr/local`. Don't use `sudo`. Set a user prefix with `npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to `PATH`. On Debian and Ubuntu, the `nodejs` package doesn't include npm; install the `npm` package too.
- **Yarn 1:** add the folder that `yarn global bin` prints to `PATH`.
- **pnpm and Bun** add their folder to `PATH` in `~/.bashrc` only. Open a new shell. For login shells and scripts, add the same line to `~/.profile`.
- **A release less than a day old:** pnpm 11 and later, and recent Deno, skip npm versions published in the last 24 hours. pnpm then installs the previous release; to get the new one, name it: `pnpm add -g openmarketing.agency@X.Y.Z`. Deno stops with an error; add `--minimum-dependency-age=0` to the `deno install` command.
- **Deno:** keep `deno` on `PATH`. The `oma` command runs it each time.
- **pip:** `oma` is on `PATH` only while the virtual environment is active. Add the environment's `bin` folder to `PATH`, or use pipx or uv. On Debian and Ubuntu, `python3 -m venv` needs the `python3-venv` package.
- **pipx:** after `pipx ensurepath`, open a new login shell.

## Requirements

To run OMA itself, you need:

- **Docker Engine with Compose v2**, usable by your account without `sudo`. Check with `docker info` and `docker compose version`. OMA does not install Docker for you.
- **On Linux:** Python 3.12 or later on `PATH`.
- **On macOS:** `python3` from the Xcode Command Line Tools, Docker Engine 28 or later, and a few more settings. See [macOS](https://docs.openmarketing.agency/docs/user/macos).
- **At least 10 GB of free disk space.** `oma install` downloads a stack bundle of about 2 GiB, unpacks the Agent into your OMA folder and loads the Console image into Docker.
- **An API key for a model provider**, such as OpenRouter or any OpenAI-compatible endpoint.

Docker access is root access on the host, so run OMA under a [dedicated account](https://docs.openmarketing.agency/docs/user/install#use-a-dedicated-account), not your everyday login.

## Get started

In a folder of its own:

```sh
mkdir -p ~/oma && cd ~/oma
oma install    # prepare OMA in this folder (services stay stopped)
oma start      # start the Agent and the Console
oma status     # check that everything is running
```

Then open **http://localhost:3000** and:

1. Create your account. The password needs at least 10 characters and at most 72 bytes, with an uppercase letter, a lowercase letter, a number and a symbol. You can also create it from the host with [`oma register`](https://docs.openmarketing.agency/docs/user/cli-reference#oma-register).
2. Set up the agents: your model provider, model and API key.
3. Paste your website or GitHub repo. OMA starts its research.
4. Review the plan and confirm it.

The [quickstart](https://docs.openmarketing.agency/docs/user/quickstart) walks through this first run. The [install guide](https://docs.openmarketing.agency/docs/user/install) covers a public address, and you can also [start OMA at boot](https://docs.openmarketing.agency/docs/user/auto-start).

## What it can run

Each campaign type is a **play**: a tested routine with its own roles, schedule, limits and measures. OMA chooses the plays that fit your business, and you can ask for any of them.

- **Blog articles for search.** OMA picks the next article from search data and the questions buyers ask: a new article, a fair comparison, or a refresh of an old post. It checks the facts in published articles and updates them when they change. Publishes to WordPress, Ghost or Webflow, and measures non-brand clicks and signups.
- **Technical SEO fixes.** OMA reads your site every day, the way search engines and AI crawlers do, and keeps one list of problems. It fixes each cause at its source: a pull request, a setting in a connected tool, or exact steps for you. Pull requests are yours to merge.
- **Founder posts on LinkedIn and X.** Your weekly material, such as a release, a number, a story or an opinion, becomes posts in your own voice. OMA answers comments in the first hours and passes leads to you.
- **Answers where buyers ask.** OMA finds new threads where people ask for a product like yours, on Reddit, Hacker News, X, Threads, Stack Exchange and public Facebook groups, and writes an answer that helps first. It names your product only where the community allows it.
- **Product Hunt launch.** A launch plan sized to your account and reach. OMA makes the page, gallery and launch film from real captures of your product, drafts your first comment, emails your list, and prepares a reply for each comment for you to post. It also covers other free launch boards, such as TinyLaunch, DevHunt, Peerlist, Fazier and Toolfound.
- **Directory listings.** OMA lists your product on the free directories that fit it, highest Domain Rating first. It writes each form in new words, handles sign-ups, email confirmations and CAPTCHAs, and checks every week that each listing is live and links back.
- **Product tutorials.** OMA finds the tasks people ask how to do, and records a narrated tutorial of your real app for each one: a YouTube video, a vertical Short, slides and a written guide. When your screens change, it records the tutorial again.
- **Custom campaigns.** Describe what you need in the chat. OMA designs a campaign from its catalog of marketing ideas, and uses the plays above as references.

See [campaigns](https://docs.openmarketing.agency/docs/user/campaigns) and [plays](https://docs.openmarketing.agency/docs/user/plays).

## Autopilot, your way

Each campaign has one setting for what waits for you. You can change it at any time.

| Mode | What happens |
| --- | --- |
| **Approve** | The default. Agents draft each post, email or page, and you review it before it goes out. |
| **Control** | Only what you approve goes out. Scheduled work is paused. |
| **Yolo** | Full autopilot: new drafts are approved by themselves. You can see everything in the Calendar. |

Some things wait for you in every mode: product launches, directory terms, and pull requests on your site.

The Console shows what each campaign does:

- **Approvals** shows each draft as it will look on the network. If you skip a draft, you can say why, and OMA uses the reason for the next drafts.
- **Calendar** shows every post on the day it goes live.
- **History** keeps everything that went out, and the answers people gave.
- **Results** shows what OMA did and what changed, up to 90 days back.

Home is a chat with OMA. Ask for changes in plain words, for example *"Post less on X"* or *"Write about our new pricing"*. You can also talk to OMA from **WhatsApp**, **Telegram**, **Discord** or **Slack**, and it asks for your OK there when something needs it. See [autopilot and approvals](https://docs.openmarketing.agency/docs/user/autopilot-and-approvals).

## Apps it hosts for you

OMA can install open-source apps on your server, connect them to your campaigns and use them. When a plan needs a channel that you do not have yet, such as a blog or a newsletter, OMA suggests the matching app and says why.

| | App | What OMA uses it for |
| :---: | --- | --- |
| <img src="docs/assets/readme/apps/wordpress.png" width="40" alt="WordPress logo"> | **WordPress** | Website and blog. Starts with a landing page in your brand's colors, fonts and logo. |
| <img src="docs/assets/readme/apps/ghost.png" width="40" alt="Ghost logo"> | **Ghost** | Blog with members and newsletter. |
| <img src="docs/assets/readme/apps/listmonk.png" width="40" alt="Listmonk logo"> | **Listmonk** | Newsletters and mailing lists. OMA sends approved newsletters and counts subscribers. |
| <img src="docs/assets/readme/apps/umami.png" width="40" alt="Umami logo"> | **Umami** | Privacy-friendly website analytics. |
| <img src="docs/assets/readme/apps/shlink.png" width="40" alt="Shlink logo"> | **Shlink** | Short links that count the clicks each post brings. |
| <img src="docs/assets/readme/apps/openscreen.png" width="40" alt="OpenScreen logo"> | **OpenScreen** | Product demo videos with cursor moves, zooms and callouts. |

Install them from the Console's **Apps** page or with `oma apps install wordpress`. Each app version is pinned, runs on your own domain (for example `blog.example.com`), starts again after a reboot, and can be backed up with `oma apps backup`. If you already have a blog or a newsletter, connect it instead. See [apps](https://docs.openmarketing.agency/docs/user/apps).

## Models and tools

- **Any model.** Use your own key: OpenRouter, any OpenAI-compatible endpoint, or another supported provider. Use one model for all campaigns, or a different one per campaign.
- **1,000+ apps.** Connect Gmail, Search Console, LinkedIn, X, Reddit, YouTube and more through Composio. You can also add your own MCP servers.
- **A real browser.** For sites with no API, OMA can use a full browser (optional Camofox) to sign in, fill in forms and read pages.

OMA does not connect a tool by itself. If an account is already connected in another campaign, OMA offers to reuse it, and you confirm. See [models and tools](https://docs.openmarketing.agency/docs/user/models-and-tools).

## How it is built

Each campaign runs as a small team of AI agents: a team lead, a researcher, a writer, and social, SEO, video, publisher and outreach specialists. The team lead splits the work into cards on the campaign's task board, and the specialists do the cards. An analyst reads the campaign's numbers every six hours.

| <img src="docs/assets/readme/agents/blob.webp" width="56" alt=""> | <img src="docs/assets/readme/agents/stone.webp" width="56" alt=""> | <img src="docs/assets/readme/agents/cloud.webp" width="56" alt=""> | <img src="docs/assets/readme/agents/ball.webp" width="56" alt=""> | <img src="docs/assets/readme/agents/clover.webp" width="56" alt=""> | <img src="docs/assets/readme/agents/flower.webp" width="56" alt=""> |
| :---: | :---: | :---: | :---: | :---: | :---: |
| Team lead | Researcher | Writer | Publisher | SEO | Social, video and outreach |

- **Console:** a Next.js app in Docker, on port 3000, for chat, approvals, calendar and results. It has no Docker socket and no model keys.
- **OMA Agent:** builds on [Hermes Agent](https://github.com/NousResearch/hermes-agent) and runs as a native process under the `oma` command's supervisor, with one profile per role.
- **Publications:** each post, email or page is a record with a revision. An approval applies to the exact revision you saw. After publishing, the publisher reads the item back and saves its URL.
- **Written methods:** 30+ content skills with worked samples and checks, platform rules for 25 channels, and your brand facts, voice, palette, logos and fonts in every asset.

## Common commands

| Command | What it does |
| --- | --- |
| `oma install` | Prepare OMA in the current folder |
| `oma start` / `oma stop` / `oma restart` | Control the Agent, Console or browser |
| `oma status` / `oma doctor` | Inspect the installed stack |
| `oma logs <target> --follow` | Follow service logs (`agent`, `console`, ...) |
| `oma updates` / `oma upgrade` | Check for and install a newer OMA release |
| `oma apps --help` | Install and manage hosted apps |
| `oma service enable` | Start OMA automatically at boot |
| `oma uninstall` | Remove OMA's containers and keep its data |

Run `oma --help` for every command, or read the [CLI reference](https://docs.openmarketing.agency/docs/user/cli-reference).

## Upgrading

- **The `oma` command:** upgrade it with the package manager you installed it with, for example `npm install -g openmarketing.agency@latest`, `pnpm add -g openmarketing.agency@latest`, `pipx upgrade openmarketing.agency` or `uv tool upgrade openmarketing.agency`. See [upgrade the CLI](https://docs.openmarketing.agency/docs/user/upgrade#upgrade-the-cli) for every package manager. (`oma cli upgrade` only manages standalone installs in `~/.local/bin`.)
- **OMA itself:** run `oma upgrade` from your OMA folder. See [upgrade](https://docs.openmarketing.agency/docs/user/upgrade).

## Your data stays yours

- **Self-hosted.** OMA runs on your server. Your brand, campaigns and drafts stay in your install folder.
- **Your keys.** Model and tool keys are stored in the agent's profile credential files. The web app does not hold them.
- **Open source.** OMA is licensed under Apache 2.0.

## Links

- Documentation: https://docs.openmarketing.agency
- Website: https://openmarketing.agency
- Source code: https://github.com/openmarketing-agency/openmarketing.agency
- Release notes: https://github.com/openmarketing-agency/openmarketing.agency/releases
- Bug reports and questions: https://github.com/openmarketing-agency/openmarketing.agency/issues
- Troubleshooting: https://docs.openmarketing.agency/docs/user/troubleshooting

## License

Open Marketing Agency is open source under the [Apache License 2.0](https://github.com/openmarketing-agency/openmarketing.agency/blob/main/LICENSE). Some bundled components carry their own license notices.

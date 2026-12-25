<p align="center">
  <img src="docs/assets/readme/banner.webp" alt="OMA: marketing on autopilot. An open source marketing agency that runs on your server" width="100%">
</p>

<h1 align="center">Open Marketing Agency</h1>

<p align="center">
  An open-source marketing agency that runs on your own server.<br>
  Give it your website. It plans and runs your marketing campaigns, and shows you the results.
</p>

<p align="center">
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-what-it-can-run">Campaigns</a> ·
  <a href="#-autopilot-your-way">Autopilot</a> ·
  <a href="#-apps-it-hosts-for-you">Apps</a> ·
  <a href="#-how-it-is-built">How it is built</a> ·
  <a href="docs/self-hosting.md">Self-hosting guide</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-276392?style=flat-square" alt="License: Apache 2.0"></a>
  <a href="https://github.com/useoma/openmarketing.agency/releases"><img src="https://img.shields.io/github/v/release/useoma/openmarketing.agency?filter=v*&style=flat-square&color=59b7d0&label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/self--hosted-yes-009c3e?style=flat-square" alt="Self-hosted">
  <img src="https://img.shields.io/badge/model-bring%20your%20own-a37605?style=flat-square" alt="Bring your own model">
</p>

> [!NOTE]
> Open Marketing Agency is in active development. Features and setup steps can change between releases.

> [!WARNING]
> Security improvements are in progress. OMA's agents can run commands with the permissions of the account that runs OMA. Until this work ships, use OMA with care: run it under a [dedicated account](oma-cli/README.md#run-oma-under-a-dedicated-account) or on a separate server, and connect only the accounts it needs.

<br>

## 💡 Why we built Open Marketing Agency

Building a product and marketing it are two full-time jobs. Most small teams and solopreneurs only have time and resource for the first one.

The usual options did not fit us. An agency is expensive, and you cannot see how it does the work. Marketing tools help you write a post when you ask, but you still decide what to write, where to post it, when to post it, and whether it worked.

We wanted software that does the whole job: study the market, make a plan, make the content, publish it, answer the replies and measure the result. A person should only make the decisions that need a person, such as an approval, a login or a payment.

We also wanted it to be open. Each campaign type is a written play that you can read and change. It runs on your own server, with your own model key, and your data stays there.

<br>

## 🤝 How it helps

You give OMA your website or your GitHub repo. It studies your product, your market and the places where your buyers talk. Then it proposes a plan, and after you confirm it, it runs the work as campaigns:

- articles that bring search traffic, and fixes for the pages search engines cannot read
- posts on LinkedIn and X from your own weekly material
- answers to people who ask for a product like yours
- a Product Hunt launch and listings on free directories
- narrated tutorials of your product

You do not need marketing experience to use it. OMA explains its plan in plain words, asks you only what it cannot do itself, and reports what each campaign did and what changed.

<br>

## 🧭 How it works

<table>
  <tr>
    <td align="center" width="20%"><img src="oma-console/public/design-system/objects/bottle.webp" height="88" alt=""><br><b>1. Paste a link</b><br><sub>Your website or GitHub repo</sub></td>
    <td align="center" width="20%"><img src="oma-console/public/design-system/objects/spyglass.webp" height="88" alt=""><br><b>2. Research</b><br><sub>Brand, market, buyers and channels</sub></td>
    <td align="center" width="20%"><img src="oma-console/public/design-system/objects/playbook.webp" height="88" alt=""><br><b>3. Plan</b><br><sub>A playbook and draft campaigns for you to confirm</sub></td>
    <td align="center" width="20%"><img src="oma-console/public/design-system/objects/campaigns.webp" height="88" alt=""><br><b>4. Work</b><br><sub>Content made and published on a schedule</sub></td>
    <td align="center" width="20%"><img src="oma-console/public/design-system/objects/posts.webp" height="88" alt=""><br><b>5. Measure</b><br><sub>Results read, and the plan adjusted</sub></td>
  </tr>
</table>

<br>

## 🎯 What it can run

Each campaign type is a **play**: a tested routine with its own roles, schedule, limits and measures. OMA chooses the plays that fit your business, and you can ask for any of them.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>📝 Blog articles for search</h3>
      <sub><code>seo-blog-engine</code></sub><br><br>
      OMA picks the next article from search data and the questions buyers ask: a new article, a fair comparison, or a refresh of an old post. It checks the facts in published articles and updates them when they change.<br><br>
      <sub><b>Publishes to</b> WordPress, Ghost or Webflow · <b>Measures</b> non-brand clicks and signups</sub>
    </td>
    <td width="50%" valign="top">
      <h3>🛠️ Technical SEO fixes</h3>
      <sub><code>technical-seo-sweep</code></sub><br><br>
      OMA reads your site every day, the way search engines and AI crawlers do, and keeps one list of problems. It fixes each cause at its source: a pull request, a setting in a connected tool, or exact steps for you. A fix counts only when the live page is right and Google agrees.<br><br>
      <sub><b>Pull requests</b> are yours to merge</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎙️ Founder posts on LinkedIn and X</h3>
      <sub><code>founder-posts</code></sub><br><br>
      Your weekly material, such as a release, a number, a story or an opinion, becomes posts in your own voice. OMA answers comments in the first hours and passes leads to you.<br><br>
      <sub><b>Measures</b> signups every week</sub>
    </td>
    <td width="50%" valign="top">
      <h3>👂 Answers where buyers ask</h3>
      <sub><code>buying-intent-listening</code></sub><br><br>
      OMA finds new threads where people ask for a product like yours, and writes an answer that helps first. It names your product only where the community allows it. Where there is no posting API, you post the finished answer from your own account.<br><br>
      <sub><b>Sites</b> Reddit, Hacker News, X, Threads, Stack Exchange, public Facebook groups</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🚀 Product Hunt launch</h3>
      <sub><code>product-hunt-launch</code></sub><br><br>
      A launch plan sized to your account and reach. OMA makes the page, gallery and launch film from real captures of your product, puts the film on your YouTube channel, drafts your first comment, emails your list, and prepares a reply for each comment for you to post.<br><br>
      <sub><b>Other free launch boards</b> TinyLaunch, DevHunt, Peerlist, Fazier, Toolfound and more</sub>
    </td>
    <td width="50%" valign="top">
      <h3>📇 Directory listings</h3>
      <sub><code>directory-listings</code></sub><br><br>
      OMA lists your product on the free directories that fit it, highest Domain Rating first. It writes each form in new words, handles sign-ups, email confirmations and CAPTCHAs, and checks every week that each listing is live and links back.<br><br>
      <sub><b>Pace</b> five listings on day one, then three a day</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 Product tutorials</h3>
      <sub><code>tutorials</code></sub><br><br>
      OMA finds the tasks people ask how to do, and records a narrated tutorial of your real app for each one. When your screens change, it records the tutorial again.<br><br>
      <sub><b>Formats</b> a YouTube video, a vertical Short, slides and a written guide</sub>
    </td>
    <td width="50%" valign="top">
      <h3>📸 Product and service social</h3>
      <sub><code>product-social</code></sub><br><br>
      For a product, an app or a service. OMA turns your own photos, files, screens and phone clips, and pictures it generates, into videos, carousels and images for Instagram, TikTok and YouTube. Each video is a different type from the last, has licensed music, and is checked against your own pictures before you see it.<br><br>
      <sub><b>Formats</b> Reels, Shorts, TikToks, 16:9 videos, carousels and single images</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <h3>🧪 Custom campaigns</h3>
      <sub>designed for your business</sub><br><br>
      Describe what you need in the chat. OMA designs a campaign from its catalog of marketing ideas, and uses the plays above as references.<br><br>
      <sub><b>In development</b> social posts for every network, newsletters, AI-answer visibility, short video series</sub>
    </td>
  </tr>
</table>

<br>

## 🛫 Autopilot, your way

<img src="oma-console/public/design-system/objects/wheel.webp" height="96" align="right" alt="">

Each campaign has one setting for what waits for you. Set it to **Yolo**, and the campaign runs on full autopilot. You can change the setting at any time.

| Mode | What happens |
|---|---|
| **Approve** | The default. Agents draft each post, email or page, and you review it before it goes out. Turn on **Send replies without review** to let replies go out by themselves. |
| **Control** | Only what you approve goes out. Scheduled work is paused. |
| **Yolo** | New drafts are approved by themselves. You can see everything in the Calendar. |

Some things wait for you in every mode: product launches, directory terms, and pull requests on your site.

The Console shows what each campaign does:

- **Approvals** shows each draft as it will look on the network. If you skip a draft, you can say why, and OMA uses the reason for the next drafts.
- **Calendar** shows every post on the day it goes live.
- **History** keeps everything that went out, and the answers people gave.
- **Results** shows what OMA did and what changed, up to 90 days back.
- **Pull requests** on your site are never merged by OMA. Only you merge them.

<br>

## 💬 Talk to OMA

<img src="oma-console/public/design-system/objects/ask-oma.webp" height="80" align="right" alt="">

Home is a chat with OMA. You can ask for changes in plain words, for example *"Post less on X"* or *"Write about our new pricing"*. OMA updates the campaign and tells you what it changed.

You can also talk to OMA from **WhatsApp**, **Telegram**, **Discord** or **Slack**. OMA asks for your OK there when something needs it.

<br>

## 📦 Apps it hosts for you

OMA can install these open-source apps on your server, connect them to your campaigns and use them. When a plan needs a channel that you do not have yet, such as a blog or a newsletter, OMA suggests the matching app and says why.

<table>
  <tr>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/wordpress.png" width="72" alt="WordPress logo"><br>
      <b>WordPress</b><br>
      <sub>Website and blog</sub>
      <p align="left">Starts with a landing page in your brand's colors, fonts and logo. OMA publishes your articles here.</p>
    </td>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/ghost.png" width="72" alt="Ghost logo"><br>
      <b>Ghost</b><br>
      <sub>Blog with members and newsletter</sub>
      <p align="left">An alternative to WordPress. OMA publishes through its own Ghost integration.</p>
    </td>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/listmonk.png" width="72" alt="Listmonk logo"><br>
      <b>Listmonk</b><br>
      <sub>Newsletters and mailing lists</sub>
      <p align="left">OMA sends approved newsletters and counts subscribers. You add your mail provider once.</p>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/umami.png" width="72" alt="Umami logo"><br>
      <b>Umami</b><br>
      <sub>Website analytics</sub>
      <p align="left">Privacy-friendly analytics for a site that has none yet: visits, pages and where people come from.</p>
    </td>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/shlink.png" width="72" alt="Shlink logo"><br>
      <b>Shlink</b><br>
      <sub>Short links with click counts</sub>
      <p align="left">OMA can use short links in the posts it shares, to count the clicks that each post brings.</p>
    </td>
    <td width="33%" valign="top" align="center">
      <img src="docs/assets/readme/apps/openscreen.png" width="72" alt="OpenScreen logo"><br>
      <b>OpenScreen</b><br>
      <sub>Product demo videos</sub>
      <p align="left">OMA records your web app with cursor moves, zooms and callouts, for product demos and launch films.</p>
    </td>
  </tr>
</table>

- **Install** from the Console's **Apps** page, or with `oma apps install wordpress`. Listmonk can also install itself when a campaign needs a mailing list.
- **Pinned versions.** Each app version is fixed in the catalog, and a check runs after each install.
- **Your own domain**, for example `blog.example.com`.
- **Backups** of app data with `oma apps backup`.
- **Restarts.** Apps start again with OMA after a reboot, and Docker restarts an app that crashes. When an app keeps failing, OMA opens an incident; the optional Maintenance agent can try to fix it.

If you already have a blog or a newsletter, connect it in the campaign's **Setup → Connections**, and OMA uses it.

<br>

## 🔌 Models and tools

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🧠 Any model</h3>
      Use your own key: OpenRouter, any OpenAI-compatible endpoint, or another provider that OMA supports. Use one model for all campaigns, or a different one per campaign.
    </td>
    <td width="33%" valign="top">
      <h3>🔗 1,000+ apps</h3>
      Connect Gmail, Search Console, LinkedIn, X, Reddit, YouTube and more through Composio. You can also add your own MCP servers.
    </td>
    <td width="33%" valign="top">
      <h3>🌐 A real browser</h3>
      For sites with no API, OMA can use a full browser (optional Camofox) to sign in, fill in forms and read pages.
    </td>
  </tr>
</table>

OMA does not connect a tool by itself. If an account is already connected in another campaign, OMA offers to reuse it, and you confirm.

<br>

## 🔧 How it is built

Each campaign runs as a small team of AI agents. Each agent has a role, its own model settings, tools and skills. The team lead splits the work into cards on the campaign's task board, and the specialists do the cards. An analyst reads the campaign's numbers every six hours.

<p align="center">
  <img src="docs/assets/readme/agents/blob.webp" width="64" alt="">&nbsp;&nbsp;
  <img src="docs/assets/readme/agents/stone.webp" width="64" alt="">&nbsp;&nbsp;
  <img src="docs/assets/readme/agents/cloud.webp" width="64" alt="">&nbsp;&nbsp;
  <img src="docs/assets/readme/agents/ball.webp" width="64" alt="">&nbsp;&nbsp;
  <img src="docs/assets/readme/agents/clover.webp" width="64" alt="">&nbsp;&nbsp;
  <img src="docs/assets/readme/agents/flower.webp" width="64" alt="">
</p>

**How a piece of work flows**

1. **You** ask in the Console or a chat app: WhatsApp, Telegram, Discord or Slack.
2. The **Console** passes it to the **OMA Agent** over the Workspace API.
3. The **team lead** puts cards on the campaign's task board. The **specialists** do them with your **model** and **tools**: Composio, MCP, hosted apps and a browser.
4. Each draft is a **publication** with one revision, and **you approve** it.
5. The publisher posts that exact revision to **your channels** and saves its URL.

| Part | What it does |
|---|---|
| **Console** | A Next.js app in Docker, on port 3000: chat, approvals, calendar, results. It keeps only account data in SQLite. It has no Docker socket and no model keys. |
| **OMA Agent** | Builds on [Hermes Agent](https://github.com/NousResearch/hermes-agent). It runs as a native process under the `oma` CLI's supervisor, with one profile per role. |
| **Workspace API** | A private API on loopback. It holds the brand, the playbook, campaigns, tool connections and approvals. |
| **Plays** | YAML and Markdown files: the roles, deliverables, schedule and limits of each campaign type. Each play pins the versions of the content skills it uses. |
| **Publications** | Each post, email or page is a record with a revision. An approval applies to the exact revision you saw. After publishing, the publisher reads the item back and saves its URL. |
| **Apps** | `oma apps` installs pinned apps behind a Traefik ingress. Only the host touches Docker. |
| **Data** | Everything is in the `.oma/` folder of your install: agent state, campaigns as YAML, the Console database and app data. |

The quality of the work comes from written methods in the agent:

- **30+ content skills.** Each skill makes one kind of asset, such as an article, a LinkedIn carousel, an X thread, a launch film, a screen tutorial, a short video or a social visual. Each skill has worked samples and checks that every draft must pass.
- **Platform rules for 25 channels.** Limits, formats and community rules, from LinkedIn and Reddit to Product Hunt and YouTube.
- **Your brand in every asset.** OMA keeps your brand facts, voice, palette, logos, screenshots and fonts in one place, and uses them for every asset.
- **Marketing references.** Libraries for SEO, ads, cold email, app store optimization, churn, social media and more.

For the full flows, see the [architecture guide](docs/architecture.md).

<br>

## 🔒 Your data stays yours

<img src="oma-console/public/design-system/objects/lighthouse.webp" height="96" align="right" alt="">

- **Self-hosted.** OMA runs on your server. Your brand, campaigns and drafts stay in your install folder.
- **Your keys.** Model and tool keys are stored in the agent's profile credential files. The web app does not hold them.
- **Open source.** OMA is licensed under Apache 2.0.

<br>

## ⚡ Quick start

You need a Linux or macOS machine (amd64 or arm64) with **Docker Engine** and **Compose v2**, at least 10 GB of free disk space, and an API key for a model.

### 1. Get the OMA CLI

Use any one of these. They all install the same `oma` binary.

**From npm.** The `oma` command these install is a small Node.js launcher, so npm, pnpm, Yarn and Bun all need Node.js 18 or later on `PATH`. Deno doesn't need Node.js.

npm

```sh
npm install -g openmarketing.agency
```

pnpm

```sh
pnpm add -g openmarketing.agency
```

Yarn 1 (classic)

```sh
yarn global add openmarketing.agency
```

Bun

```sh
bun add -g openmarketing.agency
```

Deno

```sh
deno install -g -A -n oma npm:openmarketing.agency
```

**From PyPI.**

pipx

```sh
pipx install openmarketing.agency
```

uv

```sh
uv tool install openmarketing.agency
```

pip, inside a virtual environment

```sh
pip install openmarketing.agency
```

**As a standalone download.** Pick the newest version for your platform from the [release index](oma-cli/README.md#install-and-manage), download the archive for your OS and its `SHA256SUMS`, check the checksum, extract it, then run:

```sh
./oma cli install
```

<details>
<summary>If the install fails or <code>oma</code> is not found</summary>

- **npm as a non-admin user** fails with `EACCES`, because it writes to `/usr/local`. Don't use `sudo`. Set a user prefix with `npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to `PATH`. On Debian and Ubuntu, the `nodejs` package doesn't include npm; install the `npm` package too.
- **Yarn 1:** add the folder that `yarn global bin` prints to `PATH`.
- **pnpm and Bun** add their folder to `PATH` in `~/.bashrc` only. Open a new shell. For login shells and scripts, add the same line to `~/.profile`.
- **A release less than a day old:** pnpm 11 and later, and recent Deno, skip npm versions published in the last 24 hours. pnpm then installs the previous release; to get the new one, name it: `pnpm add -g openmarketing.agency@X.Y.Z`. Deno stops with an error; add `--minimum-dependency-age=0` to the `deno install` command.
- **Deno:** keep `deno` on `PATH`. The `oma` command runs it each time.
- **pip:** `oma` is on `PATH` only while the virtual environment is active. Add the environment's `bin` folder to `PATH`, or use pipx or uv. On Debian and Ubuntu, `python3 -m venv` needs the `python3-venv` package.
- **pipx and the standalone download:** after `pipx ensurepath` or `./oma cli install`, open a new login shell so `~/.local/bin` is on `PATH`.
- **The release index:** `versions` lists releases for every platform, and `versionsByPlatform` lists releases published for only some. Take the newest version from either list that covers your platform. Once you have a CLI, `oma cli versions` shows the combined list.

</details>

### 2. Install and start OMA

In a folder of its own:

```sh
mkdir -p ~/oma && cd ~/oma
oma install
oma start
```

`oma install` downloads a stack bundle of about 2 GiB, unpacks the Agent into this folder and loads the Console image into Docker. Keep at least 10 GB free for it.

### 3. Open the Console

Open **http://localhost:3000**:

1. Create your account. The password needs at least 10 characters and at most 72 bytes, with an uppercase letter, a lowercase letter, a number and a symbol. You can also create the account from the host with `oma register --email you@example.com` ([hosting modes](docs/hosting-modes.md)).
2. Set up the agents: your model provider, model and API key.
3. Paste your website or GitHub repo. OMA starts its research.
4. Review the plan and confirm it.

> [!IMPORTANT]
> Docker access is root access on the host. Run OMA under a [dedicated account](oma-cli/README.md#run-oma-under-a-dedicated-account), not your everyday login.

To upgrade the `oma` command, use the package manager you installed it with, for example `npm install -g openmarketing.agency@latest` or `pipx upgrade openmarketing.agency`. `oma cli upgrade` upgrades only the standalone download. To upgrade OMA itself, run `oma upgrade` from your OMA folder.

macOS settings, upgrades, a public address and build-from-source steps are in the **[self-hosting guide](docs/self-hosting.md)**.

<br>

## 📚 Docs

The full documentation is the docs site in [`oma-docs/`](oma-docs/): a **user guide** (install, public access, campaigns, apps, every `oma` command and setting) and a **contributor guide** (your first contribution, how OMA works inside, recipes, dev setup, tests, plays and releases). To read it locally, run `make docs-dev` and open http://localhost:3100.

These guides are also in the repository as Markdown:

| Guide | What is in it |
|---|---|
| [Self-hosting guide](docs/self-hosting.md) | Install, upgrade, data, auto-start, build from source |
| [OMA CLI](oma-cli/README.md) | Every `oma` command, releases, offline bundles |
| [Hosting modes](docs/hosting-modes.md) | Put the Console on a public address |
| [Ingress](docs/ingress.md) | Domains for the hosted apps |
| [Architecture](docs/architecture.md) | How the Console, the agents and the task board fit together |
| [Environment variables](docs/environment-variables.md) | Every setting, in one place |
| [Plays](oma-agent/oma-bundle/skills/oma/oma-campaigns/plays/README.md) | Each campaign type, with a worked example |

<br>

## 📄 License

Open Marketing Agency is open source under the [Apache License 2.0](LICENSE). Some bundled skills carry their own license notices.

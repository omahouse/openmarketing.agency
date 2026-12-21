import Link from 'next/link';
import { CopyCommand } from '@/components/home/copy-command';
import { HarborSea } from '@/components/home/harbor-sea';

// The five steps of docs/user (How it works), each a stop on the crossing, in a Console harbor tint.
const stops = [
  { image: 'bottle', tint: 'sky', title: 'Paste a link', text: 'Give OMA your website or GitHub repo.' },
  { image: 'spyglass', tint: 'peach', title: 'Research', text: 'OMA studies your brand, your market, your buyers and their channels.' },
  { image: 'playbook', tint: 'lemon', title: 'Plan', text: 'OMA writes a playbook and draft campaigns. You review and confirm them.', yours: true },
  { image: 'campaigns', tint: 'mint', title: 'Work', text: 'OMA makes the content and publishes it on a schedule.' },
  { image: 'posts', tint: 'lilac', title: 'Measure', text: 'OMA reads the results and adjusts the plan.' },
];

// The publishing modes, from docs/user/autopilot-and-approvals.
const modes = [
  { name: 'Approve', text: 'Agents draft publications and you review each one before it is queued.', note: 'The default' },
  { name: 'Control', text: 'Only publications you explicitly approve run. Scheduled work is paused.' },
  { name: 'Yolo', text: 'Automation runs and new drafts are approved automatically. Full autopilot.' },
];

// Each link's line is the page's own description (content/docs).
const guides = [
  {
    title: 'User guide',
    href: '/docs/user',
    image: 'lighthouse',
    lead: 'Install OMA, put it on a public address, run campaigns and keep it healthy.',
    links: [
      { label: 'Quickstart', href: '/docs/user/quickstart', text: 'From a fresh server to a running Console and your first plan.' },
      { label: 'Install', href: '/docs/user/install', text: 'Host requirements, ways to get the oma CLI, and a dedicated account.' },
      { label: 'Plays', href: '/docs/user/plays', text: 'The tested campaign types OMA can run, and what each one measures.' },
      { label: 'CLI reference', href: '/docs/user/cli-reference', text: 'Every oma command, subcommand and flag.' },
      { label: 'Troubleshooting', href: '/docs/user/troubleshooting', text: 'Check health, read logs and fix common failures.' },
    ],
  },
  {
    title: 'Developer guide',
    href: '/docs/developer',
    image: 'connect',
    lead: 'Work on the OMA source: the CLI, the Console, the Agent, plays and releases.',
    links: [
      { label: 'Architecture', href: '/docs/developer/architecture', text: 'How the CLI, Console and Agent fit together at run time.' },
      { label: 'Dev environment', href: '/docs/developer/dev-environment', text: 'Run the full OMA stack locally with live reload.' },
      { label: 'Writing plays', href: '/docs/developer/writing-plays', text: 'How a bundled play is laid out, and how to add one.' },
      { label: 'Testing', href: '/docs/developer/testing', text: 'The tests and checks for each part, and what CI runs.' },
      { label: 'Releases', href: '/docs/developer/releases', text: 'How the stack and the CLI are versioned and published.' },
    ],
  },
];

/**
 * The docs home page (harbor hero, how it works, publishing modes, guides). Hidden for now: the site root
 * (app/(home)/page.tsx) shows the user guide's first page instead. To show this again, render <HomePage /> there and
 * switch app/(home)/layout.tsx back to HomeLayout.
 */
export function HomePage() {
  return (
    <main className="home flex flex-1 flex-col">
      {/* The hero fills the first screen: open sky, the one command to start, then the Console's sea filling the rest
          of the screen, with the boat heading for the lighthouse. */}
      <section className="home-hero">
        <div className="home-wrap home-hero-copy">
          <h1 className="home-title">
            Give it your website.
            <br /> It plans and runs the campaigns.
          </h1>
          <div className="home-hero-side">
            <p className="home-lede">
              Open Marketing Agency is an open-source marketing agency that runs on your own server, with your own
              model key. It studies your product and market, proposes a plan, and runs the work as campaigns.
            </p>
            <CopyCommand command="npm install -g openmarketing.agency" />
            <p className="home-note">
              Then <code>oma install</code> and <code>oma start</code> in a folder of its own. You need Docker Engine
              with Compose v2 and a model API key.{' '}
              <Link href="/docs/user/quickstart" className="home-quiet-link">
                Quickstart
              </Link>
            </p>
          </div>
        </div>
        <HarborSea />
      </section>

      {/* How it works: five stops along a wave line, each a Console trail stop in its own tint. */}
      <section className="home-wrap home-section" aria-labelledby="crossing">
        <header className="home-head">
          <p className="home-kicker">How it works</p>
          <h2 id="crossing" className="home-h2">
            Five stops from a link to results.
          </h2>
          <p className="home-head-text">
            Each campaign type is a play: a written routine with its own roles, schedule, limits and measures. OMA
            picks the plays that fit your business.{' '}
            <Link href="/docs/user/plays" className="home-quiet-link">
              Plays
            </Link>
          </p>
        </header>
        <ol className="home-route">
          {stops.map((stop, i) => (
            <li key={stop.title} className="home-stop" data-tint={stop.tint}>
              <img src={`/images/${stop.image}.webp`} alt="" className="home-stop-art" />
              <span className="home-stop-mark" aria-hidden="true">
                {i + 1}
              </span>
              <div className="home-stop-copy">
                <h3 className="home-stop-title">
                  <span className="sr-only">Step {i + 1}: </span>
                  {stop.title}
                </h3>
                <p>{stop.text}</p>
                {stop.yours ? <p className="home-stop-yours">Your OK</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Publishing modes, drawn as the Console's pressed well with the default raised out of it. */}
      <section className="home-wrap home-section home-modes" aria-labelledby="modes">
        <header className="home-head">
          <img src="/images/wheel.webp" alt="" className="home-modes-wheel" />
          <p className="home-kicker">Autopilot and approvals</p>
          <h2 id="modes" className="home-h2">
            Each campaign has one setting for what waits for you.
          </h2>
          <p className="home-head-text">
            Product launches, directory terms and pull requests wait for a person in every mode. OMA opens pull
            requests and stops; only you merge them.{' '}
            <Link href="/docs/user/autopilot-and-approvals" className="home-quiet-link">
              Autopilot and approvals
            </Link>
          </p>
        </header>
        <ul className="home-well">
          {modes.map((mode) => (
            <li key={mode.name} className="home-mode" data-default={mode.note ? '' : undefined}>
              <p className="home-mode-name">
                {mode.name}
                {mode.note ? <span className="home-mode-note">{mode.note}</span> : null}
              </p>
              <p className="home-mode-text">{mode.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* The two guides as ruled indexes, not cards: a picture, the guide and its most used pages. */}
      <section className="home-wrap home-section home-guides" aria-label="Guides">
        {guides.map((guide) => (
          <nav key={guide.title} className="home-guide" aria-labelledby={`guide-${guide.image}`}>
            <div className="home-guide-head">
              <img src={`/images/${guide.image}.webp`} alt="" className="home-guide-art" />
              <div>
                <h2 id={`guide-${guide.image}`} className="home-guide-title">
                  <Link href={guide.href}>{guide.title}</Link>
                </h2>
                <p className="home-guide-lead">{guide.lead}</p>
              </div>
            </div>
            <ul className="home-index">
              {guide.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="home-index-row">
                    <span className="home-index-label">{link.label}</span>
                    <span className="home-index-text">{link.text}</span>
                    <span className="home-index-arrow" aria-hidden="true">
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </section>

      <footer className="home-wrap home-foot">
        <p>
          OMA is open source under the Apache License 2.0. It is in active development: features and setup steps can
          change between releases.
        </p>
      </footer>
    </main>
  );
}

/**
 * Drafts that are pages more than posts: a newsletter in an inbox, an article on the blog or a guide in the docs, a
 * pin, a reply to a review, a directory listing, and the plain card for any other platform. A pull request has its own
 * look in ./pull-request.
 */

"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, Check, ChevronDown, Clock, Copy, EllipsisVertical, Menu, Monitor, RotateCw, Smartphone, Sparkles, Square, Star } from "lucide-react";

import { useBrandMark } from "@/components/brand-mark";
import { SiteCode } from "@/components/code-block";
import { HtmlArticle } from "@/components/html-article";
import { MarkdownImages, type FindImage } from "@/components/markdown-image";
import { useNow } from "@/components/use-now";
import { MarkdownContent } from "@/components/workspace-document";
import { articlePage, filePath, findPicture, picturesInText, type PageField } from "@/lib/article-page";
import { missedTime } from "@/lib/campaign-overview";
import { docsPage, draftShape, personName } from "@/lib/draft-identity";
import { emailDocument, isHtmlArticle, isHtmlEmail, plainWords } from "@/lib/email-html";
import { listingCard } from "@/lib/listing-card";
import { platformName } from "@/lib/publication-labels";
import { PlatformMark } from "./mark";
import { Face, Folded, Media, OtherFace, Rich, Slides, Visual, Words, address, host, images, useAgo, usePictureSize, who, type DraftEdit, type Item } from "./parts";

const markdown = (text: string) => <MarkdownContent className="np-prose" text={text} />;
/** An article body as its site draws it: HTML from the CMS as formatted prose, or Markdown. */
const article = (text: string) => isHtmlArticle(text) ? <HtmlArticle className="np-prose" html={text} /> : markdown(text);

/**
 * An HTML email, drawn as a mail app draws it and grown to its full height. Nothing in it runs: the sandbox allows no
 * scripts. It keeps the same origin only so its height can be read; clicks pass through to the editor around it.
 */
function EmailFrame({ html, phone }: { html: string; phone: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);
  const fit = useCallback(() => {
    const page = frame.current?.contentDocument?.documentElement;
    if (page) setHeight(Math.max(160, Math.ceil(page.getBoundingClientRect().height)));
  }, []);
  // A phone's narrow width makes the email longer.
  useEffect(() => { fit(); }, [phone, fit]);
  return <iframe ref={frame} className="np-email-html" title="The email" sandbox="allow-same-origin" referrerPolicy="no-referrer"
    srcDoc={emailDocument(html)} onLoad={fit} style={{ height }} />;
}

/** When it goes out: its time, or null when it goes out once approved. One whose time passed while it waited goes then. */
function sendAt(item: Item, now: number | null) {
  const at = item.scheduledAt ? new Date(item.scheduledAt) : null;
  return !at || Number.isNaN(at.getTime()) || (now !== null && missedTime(item, now) !== null) ? null : at;
}

/** When it goes out, as the newsletter's chips say it. */
function sendTime(item: Item, now: number | null) {
  const at = sendAt(item, now);
  return at ? at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "When you approve it";
}

/** The time Gmail lists it at on the day it arrives, such as 10:24. */
function inboxTime(item: Item, now: number | null) {
  const at = sendAt(item, now) ?? (now === null ? null : new Date(now));
  return at ? at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
}

/**
 * The newsletter in a Gmail inbox, as its readers see it before they open it: unread and bold between two read
 * emails, as a row in Gmail on the web or in the Gmail app on a phone.
 */
function Inbox({ item, phone }: { item: Item; phone: boolean }) {
  const now = useNow();
  const { name } = who(item);
  const subject = item.content.title?.trim() || "(no subject)";
  const snippet = plainWords(item.content.text).slice(0, 200);
  const time = inboxTime(item, now);
  const caption = <span className="np-inbox-caption">How it shows up in Gmail</span>;
  if (phone) return <div className="np-inbox" data-phone="" aria-label="How it shows up in the Gmail app">
    <div className="np-inbox-search" aria-hidden="true"><Menu size={20} /><span>Search in mail</span><i /></div>
    <div className="np-inbox-head"><span>Inbox</span>{caption}</div>
    <div className="np-inbox-row" data-ours="">
      <Face item={item} size={40} />
      <span className="np-inbox-from">{name}</span>
      <span className="np-inbox-time" suppressHydrationWarning>{time}</span>
      <b className="np-inbox-subject">{subject}</b>
      <span className="np-inbox-snippet">{snippet}</span>
      <Star className="np-inbox-star" size={20} aria-hidden="true" />
    </div>
    {[0, 1].map((key) => <div key={key} className="np-inbox-row" aria-hidden="true"><i /><i /><i /><i /></div>)}
  </div>;
  return <div className="np-inbox" aria-label="How it shows up in Gmail">
    <div className="np-inbox-head">
      <span className="np-inbox-tools" aria-hidden="true"><Square size={18} /><ChevronDown size={14} /><RotateCw size={18} />
        <EllipsisVertical size={18} /></span>
      {caption}
    </div>
    <div className="np-inbox-row" data-ours="">
      <Square size={18} aria-hidden="true" /><Star size={18} aria-hidden="true" />
      <span className="np-inbox-from">{name}</span>
      <span className="np-inbox-subject"><b>{subject}</b><span className="np-inbox-snippet"> - {snippet}</span></span>
      <span className="np-inbox-time" suppressHydrationWarning>{time}</span>
    </div>
    {[0, 1].map((key) => <div key={key} className="np-inbox-row" aria-hidden="true">
      <Square size={18} /><Star size={18} /><i /><i /><i /></div>)}
  </div>;
}

export function EmailLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const [phone, setPhone] = useState(false);
  const now = useNow();
  const { name } = who(item);
  const list = item.account.displayName || item.account.id;
  const html = isHtmlEmail(item.content.text);
  return <div className="np-mail-wrap">
    <div className="np-mail-chips">
      <span className="np-chip"><Clock size={14} aria-hidden="true" /><span suppressHydrationWarning>{sendTime(item, now)}</span></span>
      <span className="np-chip"><PlatformMark platform={item.platform} size={16} />via {platformName(item.platform)}</span>
      <span className="np-seg" role="group" aria-label="Preview size">
        <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}><Monitor size={14} aria-hidden="true" />Desktop</button>
        <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}><Smartphone size={14} aria-hidden="true" />Phone</button>
      </span>
    </div>
    <Inbox item={item} phone={phone} />
    <article className="np np-email" data-phone={phone || undefined} aria-label="Preview as an email">
      <div className="np-email-frame">
        <header className="np-email-head">
          <Words className="np-email-subject" field="title" single value={item.content.title ?? ""} edit={edit} label="the subject"
            show={(title) => title} placeholder="Add a subject" />
          <span className="np-email-from"><Face item={item} size={20} /> {name}{list ? ` · to ${list}` : ""}</span>
        </header>
        <Words className={"np-email-body" + (html ? " np-email-body-html" : "")} value={item.content.text} edit={edit} label="the email"
          show={(text) => isHtmlEmail(text) ? <EmailFrame html={text} phone={phone} /> : markdown(text)} />
        <footer className="np-email-foot">You get this because you subscribed to {name}. <u>Unsubscribe</u></footer>
      </div>
    </article>
  </div>;
}

/** A newsletter as a card on a board: the email opened in an inbox, without the inbox itself and the phone view. */
export function EmailTile({ item }: { item: Item }) {
  const now = useNow();
  const { name } = who(item);
  const from = [item.account.handle, item.account.id].find((value) => /^[^@\s]+@[^@\s]+$/.test(value ?? ""));
  const list = item.account.displayName || item.account.id;
  const at = sendAt(item, now);
  const text = item.content.text;
  return (
    <article className="np np-mt" aria-label="Preview as an email">
      <header className="np-mt-subject"><h3>{item.content.title?.trim() || "(no subject)"}</h3><span aria-hidden="true">Inbox</span></header>
      <div className="np-mt-from">
        <Face item={item} size={32} />
        <p><b>{name}</b>{from && <span> &lt;{from}&gt;</span>}<br /><span>to {list && list !== name ? list : "your subscribers"}</span></p>
        {at && <time dateTime={at.toISOString()} suppressHydrationWarning>
          {at.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "")}</time>}
      </div>
      <div className="np-mt-body" data-html={isHtmlEmail(text) || undefined}>
        {isHtmlEmail(text) ? <EmailFrame html={text} phone={false} /> : markdown(text)}</div>
    </article>
  );
}

/** A blog article's page fields (slug, description, byline…): the publisher sets them on the post, so they show
 * beside the article, never inside it. A live page's field shows its value now when it changes. */
function PageDetails({ fields }: { fields: PageField[] }) {
  if (!fields?.length) return null;
  return <dl className="np-blog-fields" aria-label="Page details">
    {fields.map((field) => <div key={field.label}>
      <dt>{field.label}</dt>
      <dd>{field.value}{field.current != null && field.current !== field.value
        && <small>Now: {field.current || "empty"}</small>}</dd>
    </div>)}
  </dl>;
}

export function BlogLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const page = articlePage(item.content.text, item.content.title);
  const pictures = images(item);
  const placed = picturesInText(page.body);
  // The cover is the first picture the text does not place itself, so no picture shows twice.
  // A thumbnail saved as the cover shows first; else the first picture the text does not place itself.
  const thumbnail = item.content.media.find(({ kind, url, role }) => kind === "image" && url && role === "cover");
  const cover = thumbnail ?? pictures.find(({ assetId, url }) => !placed.has(filePath(assetId)) && !placed.has(url));
  const findImage: FindImage = (src) => findPicture(pictures, src);
  const words = plainWords(page.body).split(" ").filter(Boolean).length;
  const site = address(item.result?.url) || address(item.target?.url) || platformName(item.platform);
  const { name } = who(item);
  const own = item.content.fields ?? [];
  const fields = [...own, ...page.fields.filter(({ label }) => !own.some((field) => field.label === label))];
  const body = (text: string) =>
    <MarkdownImages.Provider value={findImage}>{article(articlePage(text, item.content.title).body)}</MarkdownImages.Provider>;
  return (
    <article className="np np-blog" aria-label={docsPage(item) ? "Preview as a docs page" : "Preview as a blog article"}>
      <div className="np-blog-bar" aria-hidden="true"><i /><i /><i /><span>{site}</span></div>
      <div className="np-blog-site" aria-hidden="true"><strong>{host(item.target?.url) || name}</strong></div>
      <div className="np-blog-page">
        <Words className="np-blog-title" field="title" single value={item.content.title || (edit ? "" : page.title)} edit={edit}
          label="the title" show={(title) => title} placeholder="Add a title" />
        <span className="np-blog-byline"><Face item={item} size={32} /><span><b>{name}</b>
          {Math.max(1, Math.round(words / 230))} min read · {new Intl.NumberFormat("en").format(words)} words</span></span>
        <PageDetails fields={fields} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cover && <img className="np-blog-cover" src={cover.url} alt={cover.alt} referrerPolicy="no-referrer" />}
        <Words className="np-blog-body" value={item.content.text} edit={edit} label="the article"
          show={(text) => edit ? body(text) : <Folded lines={9} label="Read the whole article">{body(text)}</Folded>} />
      </div>
    </article>
  );
}

export function ReviewReplyLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const { target, content } = item;
  const { name } = who(item);
  const ago = useAgo(target?.postedAt, "long");
  const reviewer = target ? personName(item.platform, target) || "A customer" : "A customer";
  const stars = Math.min(5, Math.max(0, target?.stats?.score ?? 5));
  return <article className="np np-review" aria-label={`Preview on ${platformName(item.platform)}`}>
    {target && <div className="np-review-card">
      <span className="np-review-who"><OtherFace name={reviewer} avatar={target.avatar} size={36} /><strong>{reviewer}</strong></span>
      <span className="np-review-stars" aria-label={`${stars} of 5 stars`}>{Array.from({ length: 5 }, (_, index) =>
        <Star key={index} size={15} fill={index < stars ? "currentColor" : "none"} aria-hidden="true" />)}<span>{ago}</span></span>
      {target.text && <p className="np-review-text"><Rich text={target.text} mentions={false} /></p>}
    </div>}
    <div className="np-review-answer">
      <strong>Response from the owner</strong> <span>· {name}</span>
      <Words className="np-review-text" value={content.text} edit={edit} label="the reply" />
    </div>
  </article>;
}

/**
 * A pin as its page shows it: every picture whole, one at a time, beside the title and the description. The feed may
 * cut a pin taller than 2:3, so the preview says so.
 */
export function PinterestLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const { name } = who(item);
  const size = usePictureSize(images(item)[0]?.url);
  const tall = size !== undefined && size[1] / size[0] > 1.5 * 1.01;
  return <article className="np np-pin" aria-label="Preview on Pinterest">
    {images(item).length ? <Slides item={item} className="np-pin-image" />
      : <div className="np-pin-image np-pin-empty">Pins need an image</div>}
    <div className="np-pin-side">
      <Words className="np-pin-title" field="title" single value={item.content.title ?? ""} edit={edit} label="the title"
        show={(title) => title} placeholder="Add a title" />
      <Words className="np-pin-text" value={item.content.text} edit={edit} label="the description" />
      {tall && <p className="np-pin-note">Pinterest may cut a pin taller than 2:3 in the feed.</p>}
      <span className="np-pin-who"><Face item={item} size={32} /><b>{name}</b></span>
    </div>
  </article>;
}

export function GenericLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const { name, handle } = who(item);
  const shape = draftShape(item);
  const them = item.target ? personName(item.platform, item.target) : "";
  return (
    <article className="np np-fd np-generic" aria-label={`Preview on ${platformName(item.platform)}`}>
      {item.target?.text && <div className="np-generic-them">
        <OtherFace name={them || "?"} avatar={item.target.avatar} size={32} />
        <div><strong>{them || "Original post"}</strong><p><Rich text={item.target.text} /></p></div>
      </div>}
      <div className="np-fd-post">
        <header className="np-fd-head">
          <Face item={item} size={40} />
          <div><strong>{name}</strong><span>{handle ? "@" + handle + " · " : ""}{platformName(item.platform)}</span></div>
          <Sparkles size={16} aria-hidden="true" className="np-fd-more" />
        </header>
        {(item.content.title || (edit && shape === "post")) && <Words className="np-fd-title" field="title" single
          value={item.content.title ?? ""} edit={edit} label="the title" show={(title) => title} placeholder="Add a title" />}
        <Words className="np-fd-text" value={item.content.text} edit={edit} label={item.target ? "the reply" : "the post"}
          show={(text) => <Folded lines={8}>{isHtmlArticle(text) ? article(text) : <Rich text={text} />}</Folded>} />
        <Media item={item} className="np-fd-media" />
      </div>
    </article>
  );
}

/** A listing's logo tile, coloured from its name so each product keeps its own. */
const logoTints = [["#4f46e5", "#7c3aed"], ["#0ea5e9", "#2563eb"], ["#10b981", "#0d9488"], ["#f59e0b", "#ea580c"], ["#ec4899", "#db2777"],
  ["#334155", "#0f172a"]];
const tintOf = (name: string) => logoTints[[...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7) % logoTints.length];
/** The listing's own logo among its pictures: one marked or named as a logo or icon. */
const logoOf = (item: Item) => images(item).find(({ role, alt, title, url }) => /logo|icon/i.test([role, alt, title, url.split("?")[0].split("/").pop()].join(" ")));
/** The picture for a listing's logo tile: the listing's own logo, else the brand's saved mark; none leaves the letter. */
export function useListingLogo(item: Item) {
  const mark = useBrandMark();
  return logoOf(item)?.url ?? mark;
}

export function ListingLook({ item }: { item: Item }) {
  const directory = platformName(item.platform);
  const card = item.kind === "directory-listing" ? listingCard(item.content.text) : null;
  const name = item.content.title || card?.name || host(item.target?.url) || "Your product";
  const site = card?.website ?? item.target?.url;
  if (!card) return <PlainListing item={item} name={name} site={site} directory={directory} />;
  return <ListingPage item={item} card={card} name={name} site={site} directory={directory} />;
}

function ListingPage({ item, card, name, site, directory }: {
  item: Item; card: NonNullable<ReturnType<typeof listingCard>>; name: string; site?: string; directory: string;
}) {
  const own = logoOf(item);
  const logo = useListingLogo(item);
  const [from, to] = tintOf(name);
  const [lead, ...rest] = card.pitch;
  // A short first line reads as the tagline under the name; a long one opens the description.
  const tagline = lead && lead.length <= 90 ? lead : undefined;
  const about = tagline ? rest : card.pitch;
  const chips = [...new Map(card.groups.flatMap(({ values }) => values).map((value) => [value.toLowerCase(), value])).values()];
  const shots = images(item).filter((picture) => picture !== own);
  return (<>
    <article className="np np-listing np-listing-page" aria-label={`Preview on ${directory}`}>
      <div className="np-blog-bar" aria-hidden="true"><i /><i /><i /><span>{directory}</span></div>
      <div className="np-listing-band" style={{ "--np-listing-from": from, "--np-listing-to": to } as CSSProperties} aria-hidden="true" />
      <header className="np-listing-hero">
        <span className="np-listing-logo" style={{ background: logo ? "#fff" : `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" /> : name.slice(0, 1).toUpperCase()}
        </span>
        <div className="np-listing-name">
          <h3>{name}</h3>
          {tagline && <p>{tagline}</p>}
          {site && <span>{host(site)}</span>}
        </div>
        {site && <a className="np-listing-visit" href={site} target="_blank" rel="noreferrer">
          Visit<ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" /></a>}
      </header>
      {chips.length > 0 && <ul className="np-listing-chips" aria-label="Categories">{chips.map((chip) => <li key={chip}>{chip}</li>)}</ul>}
      {about.length > 0 && <section className="np-listing-section">
        <h4>About</h4>
        <Folded lines={4} label="Read more" className="np-listing-pitch">{about.map((text, index) => <p key={index}>{text}</p>)}</Folded>
      </section>}
      {shots.length > 0 && <div className="np-listing-shots">{shots.slice(0, 3).map((shot) =>
        <Visual key={shot.assetId + shot.url} media={shot} className="np-listing-shot" />)}</div>}
      {(card.facts.length > 0 || card.more.length > 0) && <section className="np-listing-section">
        <h4>Details</h4>
        <dl className="np-listing-facts">
          {card.facts.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {card.more.map(({ label, value }) => <div key={label} data-long=""><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>}
      <footer className="np-listing-foot"><span>Listing on <b>{directory}</b></span><span className="np-listing-tag">Listing</span></footer>
    </article>
    {item.content.code && <SiteCode code={item.content.code} />}
  </>);
}

/** A field that hands over a picture. Its link says nothing on a card: the logo shows, and the open view has the rest. */
const pictureField = /logo|icon|image|screenshot|banner|thumbnail|media/i;

/**
 * A listing as a card on a board: the product, then every field the directory's form gets, in its order. Short ones sit
 * in two columns, and each longer one reads as a question with its answer. The directory's full page is its open view.
 */
export function ListingTile({ item }: { item: Item }) {
  const card = item.kind === "directory-listing" ? listingCard(item.content.text) : null;
  const name = item.content.title || card?.name || host(item.target?.url) || "Your product";
  // The product's own site: a website field, or any field that is one link; the directory's page only as a last resort.
  const site = card?.website ?? card?.facts.find(({ value }) => /^https?:\/\/\S+$/.test(value))?.value ?? item.target?.url;
  const logo = useListingLogo(item);
  const [from, to] = tintOf(name);
  const isShort = ({ value }: { value: string }) => value.length <= 40 && !value.includes("\n");
  const isPicture = ({ label, value }: { label: string; value: string }) => pictureField.test(label) && (/^https?:\/\/\S+$/.test(value) || isShort({ value }));
  const fields = card?.fields.filter((field) => field.value !== site && !isPicture(field)) ?? [];
  const facts = fields.filter(isShort);
  const answers = fields.filter((field) => !isShort(field));
  return (
    <article className="np np-lt" aria-label={`Listing on ${platformName(item.platform)}`}>
      <header className="np-lt-head">
        <span className="np-lt-logo" style={{ background: logo ? "#f3f7ff" : `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" /> : name.slice(0, 1).toUpperCase()}
        </span>
        <div className="np-lt-name"><strong>{name}</strong>{site && <span>{host(site)}</span>}</div>
      </header>
      {facts.length > 0 && <dl className="np-lt-facts">
        {facts.map(({ label, value }, index) => <div key={`${index}-${label}`}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {answers.length > 0 && <dl className="np-lt-answers">
        {answers.map(({ label, value }, index) => <div key={`${index}-${label}`}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {!card && item.content.text && <p className="np-lt-text">{item.content.text}</p>}
    </article>
  );
}

/** A listing or launch whose copy has no fields: its name, then everything sent, as written. */
function PlainListing({ item, name, site, directory }: { item: Item; name: string; site?: string; directory: string }) {
  const logo = useListingLogo(item);
  return (<>
    <article className="np np-listing" aria-label={`Preview on ${directory}`}>
      <div className="np-blog-bar" aria-hidden="true"><i /><i /><i /><span>{directory}</span></div>
      <div className="np-listing-card">
        <span className="np-listing-logo" style={logo ? { background: "#fff" } : undefined} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" referrerPolicy="no-referrer" /> : name.slice(0, 1).toUpperCase()}
        </span>
        <div className="np-listing-copy">
          <strong>{name}</strong>
          {site && <span>{host(site)}</span>}
        </div>
        <span className="np-listing-tag">{item.kind === "product-launch" ? (item.launchDate ? `Launches ${item.launchDate}` : "Launch") : "Listing"}</span>
      </div>
      <Folded lines={6} label="Show everything sent" className="np-listing-text"><pre>{item.content.text}</pre></Folded>
      <Media item={item} />
    </article>
    {item.content.code && <SiteCode code={item.content.code} />}
  </>);
}

/** A profile change: why, then the profile as it will look, with each field's new value beside the current one. */
/** Copies one new profile value, so the owner can paste it into the platform's edit page. */
function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }
  return <button type="button" className="np-profile-copy" onClick={copy} aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}>
    {copied ? <Check size={14} strokeWidth={2.8} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    {copied ? "Copied" : "Copy"}</button>;
}

export function ProfileLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const platform = platformName(item.platform);
  const picture = (role: "avatar" | "banner") => item.content.media.find((media) => media.role === role && media.url);
  const avatar = picture("avatar"), banner = picture("banner");
  const fields = item.content.fields ?? [];
  const handle = item.account?.handle ? `@${item.account.handle.replace(/^@/, "")}` : item.account?.displayName ?? "";
  return (
    <article className="np np-profile" aria-label={`Preview of the ${platform} profile`}>
      {/* The agent's steps for the owner, in Markdown: numbered steps, links and bold, not raw syntax. */}
      {edit ? <Words className="np-profile-why" value={item.content.text} edit={edit} label="the steps"
        show={(text) => <MarkdownContent text={text} />} />
        : item.content.text && <MarkdownContent className="np-profile-why" text={item.content.text} />}
      {/* No new header image: show no empty header, only the parts that change. */}
      <div className="np-profile-card" data-banner={banner ? "" : undefined}>
        {banner && <div className="np-profile-banner" data-platform={item.platform}><Visual media={{ ...banner, alt: banner.alt || `${platform} header` }} /></div>}
        <div className="np-profile-head">
          <span className="np-profile-avatar">{avatar
            ? <Visual media={{ ...avatar, alt: avatar.alt || `${platform} profile picture` }} />
            : <PlatformMark platform={item.platform} size={28} />}</span>
          {handle && <span className="np-profile-handle">{handle}</span>}
        </div>
        <dl className="np-profile-fields">
          {fields.map((field) => <div key={field.label}>
            <dt>{field.label}</dt>
            <dd><span className="np-profile-value"><span>{field.value}</span><CopyValue label={field.label} value={field.value} /></span>
              {field.current !== null && field.current !== field.value
              && <small>Now: {field.current || "empty"}</small>}</dd>
          </div>)}
        </dl>
      </div>
    </article>
  );
}


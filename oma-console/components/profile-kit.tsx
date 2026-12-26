/**
 * A profile change the owner makes themselves, drawn as their profile will look on its platform: Instagram, LinkedIn,
 * X, Reddit, YouTube and Product Hunt each their own way, any other platform as a plain profile. Every part of it can be
 * copied with a click (a blue ring and "Copy" on hover, "Copied" after), and each picture has a button that downloads
 * it. On a card it is the same drawing, smaller and still: the open view is where the owner copies and downloads.
 * It draws a profile change waiting in Approvals, and each platform of the profile kit a task hands over.
 */

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download, Info, Link2, MapPin } from "lucide-react";

import { PlatformMark } from "@/components/native/mark";
import { Visual, type Item } from "@/components/native/parts";
import { platformName, platformSlug } from "@/lib/publication-labels";
import { profileChange } from "@/lib/you-post";

type Field = { label: string; value: string; current: string | null };
type Picture = Item["content"]["media"][number];

/** What a profile is drawn from: a profile change in Approvals, or one platform of the kit a task hands over. */
export type ProfileItem = {
  platform: string;
  account: Pick<Item["account"], "displayName" | "handle">;
  content: Pick<Item["content"], "fields" | "media">;
};

/** A change to the owner's own profile: they make it, OMA can't. */
export const isProfileKit = profileChange;

/** The parts of a profile, picked from the fields OMA wrote by what each is called. What nobody can paste in, such as a
 * photo to add or a phone check to pass, is in `steps`; anything else stays in `rest`. */
export type Kit = {
  name?: Field; username?: Field; headline?: Field; bio?: Field; category?: Field; location?: Field;
  links: Field[]; rest: Field[]; steps: Field[]; avatar?: Picture; banner?: Picture;
};

const kinds: [keyof Omit<Kit, "links" | "rest" | "steps" | "avatar" | "banner">, RegExp][] = [
  ["username", /\b(user ?name|handle)\b/i],
  ["name", /^(display |page |company |channel |profile |brand )?name$/i],
  ["headline", /\b(headline|tagline|tag line)\b/i],
  ["bio", /\b(bio|about|description|overview|summary|intro)\b/i],
  ["category", /\b(category|industry)\b/i],
  ["location", /\b(location|city|based in)\b/i],
];
const linkLabel = /\b(website|link|url|site)\b/i;
const linkValue = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i;
/** "Photo", "Cover image" or "Phone verification", but not words to paste beside one, such as "Banner alt text". */
const stepLabel = /^verify\b|\b(photo|picture|image|avatar|logo|banner|header|cover|verification)s?$/i;

export function profileKit(item: ProfileItem): Kit {
  const kit: Kit = { links: [], rest: [], steps: [] };
  for (const field of item.content.fields ?? []) {
    const value = { ...field, value: field.value.trim() };
    if (!value.value) continue;
    const kind = kinds.find(([key, pattern]) => !kit[key] && pattern.test(field.label));
    if (kind) kit[kind[0]] = value;
    else if (linkLabel.test(field.label)) kit.links.push(value);
    else if (stepLabel.test(field.label) && !linkValue.test(value.value)) kit.steps.push(value);
    else kit.rest.push(value);
  }
  const picture = (role: string) => item.content.media.find((media) => media.role === role && media.url);
  kit.avatar = picture("avatar");
  kit.banner = picture("banner");
  return kit;
}

/** Whether it holds any part of a profile itself; other words, such as a comment to post, make no profile. */
export function hasProfile(item: ProfileItem) {
  const kit = profileKit(item);
  return Boolean(kit.name || kit.username || kit.headline || kit.bio || kit.avatar || kit.banner);
}

/** What the owner copies in, as a list for the card's note: "photo, banner, name, bio and link". */
export function kitParts(item: ProfileItem) {
  const kit = profileKit(item);
  const parts = [kit.avatar && "photo", kit.banner && "banner", kit.name && "name", kit.username && "username",
    kit.headline && "headline", kit.bio && "bio", kit.category && "category", kit.location && "location",
    kit.links.length === 1 ? "link" : kit.links.length > 1 ? `${kit.links.length} links` : "",
    ...kit.rest.map((field) => field.label.toLowerCase())].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
}

/** How long making the change takes, roughly: a minute a part, between two and ten. */
export function kitMinutes(item: ProfileItem) {
  const kit = profileKit(item);
  const parts = [kit.avatar, kit.banner, kit.name, kit.username, kit.headline, kit.bio, kit.category, kit.location].filter(Boolean).length
    + kit.links.length + kit.rest.length + kit.steps.length;
  return Math.max(2, Math.min(10, parts));
}

/** The words a platform uses for its profile: "Instagram profile", "LinkedIn page", "YouTube channel". */
export function profileNoun(platform: string) {
  if (platform === "linkedin") return "LinkedIn page";
  if (platform === "youtube") return "YouTube channel";
  return `${platformName(platform)} profile`;
}

/** The note on top of the open view: what the owner does, and that OMA can't. */
export function kitHowTo(item: ProfileItem) {
  const kit = profileKit(item);
  const pictures = [kit.avatar, kit.banner].filter(Boolean).length;
  const download = pictures === 0 ? "" : pictures === 1 ? (kit.avatar ? "Download the photo, then c" : "Download the image, then c") : "Download the images, then c";
  return `OMA can’t edit your ${profileNoun(item.platform)}. ${download || "C"}lick any part to copy it.`;
}

/** The note above an open profile: the owner makes the change, and how. `where` is the way to the page they edit. */
export function KitNote({ item, where }: { item: ProfileItem; where?: string }) {
  return <p className="pkr-note"><Info size={18} strokeWidth={1.8} aria-hidden="true" />
    <span><b>Set this up yourself</b>{kitHowTo(item)}{where && <small>{where}</small>}</span></p>;
}

/** Says a copy or a download happened, for the open view's note at the top. */
export type KitSay = (words: string) => void;

/** What was just saved, as a note that drops in over the open view for a moment. */
export function useKitSay(): { say: KitSay; said: ReactNode } {
  const [toast, setToast] = useState<{ words: string; at: number }>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function say(words: string) {
    setToast({ words, at: Date.now() });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(undefined), 2600);
  }
  return { say, said: toast && <p key={toast.at} className="ds-notice pkr-toast" role="status">
    <Check size={16} strokeWidth={2.6} aria-hidden="true" />{toast.words}</p> };
}

const linkText = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** A part of the profile that copies itself: a ring and "Copy" on hover, "Copied" for a moment after a click. */
function Copyable({ value, label, live, className, children, as = "div" }: {
  value: string; label: string; live: boolean; className?: string; children?: ReactNode; as?: "div" | "span";
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const shown = children ?? value;
  if (!live) return as === "span" ? <span className={className}>{shown}</span> : <div className={className}>{shown}</div>;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  }
  return <button type="button" className={"pk-copy" + (className ? " " + className : "")} data-copied={copied || undefined}
    data-long={value.length > 60 || value.includes("\n") || undefined}
    aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`} onClick={copy}>
    <span className="pk-copy-words">{shown}</span>
    <span className="pk-copy-tag" aria-hidden="true">
      <span className="pk-tag-copy"><Copy size={12} strokeWidth={2} />Copy</span>
      <span className="pk-tag-done"><Check size={12} strokeWidth={2.6} />Copied</span>
    </span>
  </button>;
}

/** The file name a picture downloads as: "missas-shop-photo.png". */
function fileName(item: ProfileItem, picture: Picture, role: string) {
  const base = (item.account.handle || item.account.displayName || platformName(item.platform)).replace(/^@/, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile";
  const ext = /\.(png|jpe?g|webp|gif|svg)(?:$|\?)/i.exec(picture.url)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png";
  return `${base}-${role}.${ext}`;
}

/** Saves a picture under its file name; where the browser can't fetch it, it opens in a new tab to save from there. */
async function download(url: string, name: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const blob = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement("a"), { href: blob, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blob), 4000);
    return true;
  } catch {
    window.open(url, "_blank", "noopener");
    return false;
  }
}

/** The round button on a picture that downloads it, a green tick for a moment once it has. */
function Save({ item, picture, role, live, say, className }: {
  item: ProfileItem; picture: Picture; role: "photo" | "banner"; live: boolean; say?: KitSay; className?: string;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!live) return <span className={"pk-save" + (className ? " " + className : "")} aria-hidden="true"><Download size={15} strokeWidth={2} /></span>;
  const name = fileName(item, picture, role);
  return <button type="button" className={"pk-save" + (className ? " " + className : "")} data-done={done || undefined}
    aria-label={`Download the ${role === "photo" ? "profile photo" : "banner"}`} title={`Download ${name}`}
    onClick={async () => {
      const saved = await download(picture.url, name);
      if (!saved) return say?.(`Opened the ${role} in a new tab. Save it from there.`);
      setDone(true);
      say?.(`${role === "photo" ? "Photo" : "Banner"} downloaded · ${name}`);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(false), 2400);
    }}>
    <Download className="pk-save-down" size={15} strokeWidth={2} aria-hidden="true" />
    <Check className="pk-save-tick" size={15} strokeWidth={2.6} aria-hidden="true" />
  </button>;
}

/** The profile photo: the new one, or the brand's first letter on a warm disc where there is none yet. */
function Photo({ kit, item, live, say, className }: { kit: Kit; item: ProfileItem; live: boolean; say?: KitSay; className: string }) {
  const name = kit.name?.value || item.account.displayName || item.account.handle || platformName(item.platform);
  return <div className={"pk-photo " + className}>
    <span className="pk-photo-face">{kit.avatar ? <Visual media={{ ...kit.avatar, alt: kit.avatar.alt || "New profile photo" }} />
      : <b aria-hidden="true">{name.replace(/^@/, "").slice(0, 1).toUpperCase()}</b>}</span>
    {kit.avatar && <Save item={item} picture={kit.avatar} role="photo" live={live} say={say} />}
  </div>;
}

function Banner({ kit, item, live, say, className, children }: { kit: Kit; item: ProfileItem; live: boolean; say?: KitSay; className: string; children?: ReactNode }) {
  if (!kit.banner) return children ? <div className={"pk-banner pk-banner-empty " + className}>{children}</div> : null;
  return <div className={"pk-banner " + className}>
    <Visual media={{ ...kit.banner, alt: kit.banner.alt || "New banner" }} />
    {children}
    <Save item={item} picture={kit.banner} role="banner" live={live} say={say} className="pk-save-banner" />
  </div>;
}

type LookProps = { item: ProfileItem; kit: Kit; live: boolean; say?: KitSay };

const handleOf = (kit: Kit, item: ProfileItem) => (kit.username?.value || item.account.handle || "").replace(/^@/, "");
const nameOf = (kit: Kit, item: ProfileItem) => kit.name?.value || item.account.displayName || handleOf(kit, item) || platformName(item.platform);

/** A copyable part when OMA wrote it, or the account's own words as plain text when it didn't. `prefix` ("@") shows
 * before it without being copied. */
function Part({ field, fallback, label, live, className, as, prefix = "" }: {
  field?: Field; fallback?: string; label: string; live: boolean; className?: string; as?: "div" | "span"; prefix?: string;
}) {
  if (field) {
    const value = prefix ? field.value.replace(new RegExp("^" + prefix), "") : field.value;
    return <Copyable value={value} label={label} live={live} className={className} as={as}>{prefix ? prefix + value : undefined}</Copyable>;
  }
  return fallback ? (as === "span" ? <span className={className}>{fallback}</span> : <div className={className}>{fallback}</div>) : null;
}

function Links({ kit, live, className }: { kit: Kit; live: boolean; className?: string }) {
  return <>{kit.links.map((link) => <Copyable key={link.label + link.value} value={link.value} label={link.label} live={live}
    className={"pk-link" + (className ? " " + className : "")}>{linkText(link.value)}</Copyable>)}</>;
}

/** What the platform's look has no place for, under its own label: the parts to copy, then the steps, to read. */
function Rest({ kit, live }: { kit: Kit; live: boolean }) {
  if (!kit.rest.length && !kit.steps.length) return null;
  return <dl className="pk-rest">{[...kit.rest, ...kit.steps].map((field) => <div key={field.label}>
    <dt>{field.label}</dt><dd>{kit.steps.includes(field) ? field.value : <Copyable value={field.value} label={field.label} live={live} />}
      {field.current !== null && field.current !== field.value && <small>Now: {field.current || "empty"}</small>}</dd>
  </div>)}</dl>;
}

function InstagramKit({ item, kit, live, say }: LookProps) {
  return <div className="pk pk-ig">
    <div className="pk-ig-top">
      <Photo kit={kit} item={item} live={live} say={say} className="pk-ig-photo" />
      <Part field={kit.username} fallback={handleOf(kit, item)} label="Username" live={live} className="pk-ig-user" />
    </div>
    <div className="pk-ig-about">
      <Part field={kit.name} fallback={nameOf(kit, item)} label="Name" live={live} className="pk-ig-name" />
      <Part field={kit.category} label="Category" live={live} className="pk-ig-cat" />
      <Part field={kit.bio ?? kit.headline} label="Bio" live={live} className="pk-ig-bio" />
      <Links kit={kit} live={live} className="pk-ig-link" />
    </div>
    <Rest kit={kit} live={live} />
  </div>;
}

function LinkedInKit({ item, kit, live, say }: LookProps) {
  return <div className="pk pk-li">
    <Banner kit={kit} item={item} live={live} say={say} className="pk-li-banner" />
    <div className="pk-li-head" data-banner={kit.banner ? "" : undefined}>
      <Photo kit={kit} item={item} live={live} say={say} className="pk-li-logo" />
      <Part field={kit.name} fallback={nameOf(kit, item)} label="Name" live={live} className="pk-li-name" />
      <Part field={kit.headline} label="Tagline" live={live} className="pk-li-tagline" />
      <p className="pk-li-meta">{[kit.category?.value, kit.location?.value].filter(Boolean).join(" · ")}</p>
      <div className="pk-li-acts" aria-hidden="true"><span className="pk-li-follow">+ Follow</span>
        {kit.links[0] && <span className="pk-li-visit">Visit website ↗</span>}</div>
    </div>
    <nav className="pk-tabs" aria-hidden="true"><b>Home</b><span>About</span><span>Posts</span><span>Jobs</span><span>People</span></nav>
    {(kit.bio || kit.links.length > 0) && <section className="pk-li-about">
      <h4>Overview</h4>
      <Part field={kit.bio} label="About" live={live} className="pk-li-bio" />
      <Links kit={kit} live={live} />
    </section>}
    <Rest kit={kit} live={live} />
  </div>;
}

function XKit({ item, kit, live, say }: LookProps) {
  return <div className="pk pk-x">
    <Banner kit={kit} item={item} live={live} say={say} className="pk-x-banner" />
    <Photo kit={kit} item={item} live={live} say={say} className="pk-x-photo" />
    <div className="pk-x-text">
      <Part field={kit.name} fallback={nameOf(kit, item)} label="Name" live={live} className="pk-x-name" />
      <Part field={kit.username} fallback={handleOf(kit, item) && "@" + handleOf(kit, item)} label="Username" live={live} className="pk-x-handle" prefix="@" />
      <Part field={kit.bio ?? kit.headline} label="Bio" live={live} className="pk-x-bio" />
      <div className="pk-x-meta">
        {kit.location && <span><MapPin size={14} aria-hidden="true" /><Copyable as="span" value={kit.location.value} label="Location" live={live} /></span>}
        {kit.links.map((link) => <span key={link.value}><Link2 size={14} aria-hidden="true" />
          <Copyable as="span" value={link.value} label={link.label} live={live} className="pk-link">{linkText(link.value)}</Copyable></span>)}
      </div>
    </div>
    <Rest kit={kit} live={live} />
  </div>;
}

function RedditKit({ item, kit, live, say }: LookProps) {
  const handle = handleOf(kit, item);
  return <div className="pk pk-rd">
    <Banner kit={kit} item={item} live={live} say={say} className="pk-rd-banner" />
    <div className="pk-rd-head">
      <Photo kit={kit} item={item} live={live} say={say} className="pk-rd-photo" />
      <div className="pk-rd-names">
        <Part field={kit.name} fallback={nameOf(kit, item)} label="Display name" live={live} className="pk-rd-name" />
        {handle && <span className="pk-rd-user">u/{handle}</span>}
      </div>
      <span className="pk-rd-acts" aria-hidden="true"><span className="pk-rd-follow">Follow</span><span className="pk-rd-chat">Chat</span></span>
    </div>
    {(kit.bio || kit.headline || kit.links.length > 0) && <section className="pk-rd-about">
      <h4>About</h4>
      <Part field={kit.bio ?? kit.headline} label="About" live={live} className="pk-rd-bio" />
      {kit.links.length > 0 && <div className="pk-rd-links">{kit.links.map((link) => <Copyable key={link.label + link.value} value={link.value}
        label={link.label} live={live} className="pk-rd-chip"><Link2 size={13} aria-hidden="true" />{linkText(link.value)}</Copyable>)}</div>}
    </section>}
    <Rest kit={kit} live={live} />
  </div>;
}

function YouTubeKit({ item, kit, live, say }: LookProps) {
  const handle = handleOf(kit, item);
  return <div className="pk pk-yt">
    <Banner kit={kit} item={item} live={live} say={say} className="pk-yt-banner" />
    <div className="pk-yt-head">
      <Photo kit={kit} item={item} live={live} say={say} className="pk-yt-photo" />
      <div className="pk-yt-text">
        <Part field={kit.name} fallback={nameOf(kit, item)} label="Channel name" live={live} className="pk-yt-name" />
        <Part field={kit.username} fallback={handle && "@" + handle.replace(/^@/, "")} label="Handle" live={live} className="pk-yt-handle" prefix="@" />
        <Part field={kit.bio ?? kit.headline} label="Description" live={live} className="pk-yt-bio" />
        {kit.links.length > 0 && <div className="pk-yt-links"><Links kit={kit} live={live} /></div>}
        <span className="pk-yt-sub" aria-hidden="true">Subscribe</span>
      </div>
    </div>
    <nav className="pk-tabs" aria-hidden="true"><b>Home</b><span>Videos</span><span>Shorts</span><span>Playlists</span><span>Posts</span></nav>
    <Rest kit={kit} live={live} />
  </div>;
}

function ProductHuntKit({ item, kit, live, say }: LookProps) {
  const handle = handleOf(kit, item);
  // Its links stand beside their site's mark and name, so a field named after its site ("X", "LinkedIn") is one of them.
  const sites = kit.rest.filter((field) => linkValue.test(field.value) && !stepLabel.test(field.label));
  const links = [...kit.links, ...sites];
  return <div className="pk pk-ph">
    <div className="pk-ph-head">
      <Photo kit={kit} item={item} live={live} say={say} className="pk-ph-photo" />
      <div className="pk-ph-text">
        <Part field={kit.name} fallback={nameOf(kit, item)} label="Name" live={live} className="pk-ph-name" />
        <Part field={kit.headline} label="Headline" live={live} className="pk-ph-headline" />
        {handle && <Part field={kit.username} fallback={"@" + handle} label="Username" live={live} className="pk-ph-handle" prefix="@" />}
      </div>
    </div>
    <nav className="pk-tabs pk-ph-tabs" aria-hidden="true"><b>About</b><span>Forums</span><span>Activity</span><span>Upvotes</span><span>Collections</span><span>Reviews</span></nav>
    {kit.bio && <section className="pk-ph-section"><h4>About</h4><Part field={kit.bio} label="About" live={live} className="pk-ph-bio" /></section>}
    {links.length > 0 && <section className="pk-ph-section"><h4>Links</h4>
      <ul className="pk-ph-links">{links.map((link) => <li key={link.label + link.value}>
        <PlatformMark platform={platformSlug(link.label.replace(linkLabel, ""))} size={16} /><span className="pk-ph-site">{link.label}</span>
        <Copyable as="span" value={link.value} label={link.label} live={live}>{linkText(link.value)}</Copyable></li>)}</ul></section>}
    <Rest kit={{ ...kit, rest: kit.rest.filter((field) => !sites.includes(field)) }} live={live} />
  </div>;
}

/** Any other platform: the photo and banner, the name and handle, then every other part under its own label. */
function PlainKit({ item, kit, live, say }: LookProps) {
  return <div className="pk pk-plain">
    <Banner kit={kit} item={item} live={live} say={say} className="pk-plain-banner" />
    <div className="pk-plain-head">
      <Photo kit={kit} item={item} live={live} say={say} className="pk-plain-photo" />
      <div>
        <Part field={kit.name} fallback={nameOf(kit, item)} label="Name" live={live} className="pk-plain-name" />
        <Part field={kit.username} fallback={handleOf(kit, item) && "@" + handleOf(kit, item)} label="Username" live={live} className="pk-plain-handle" prefix="@" />
      </div>
    </div>
    <Part field={kit.headline} label="Headline" live={live} className="pk-plain-headline" />
    <Part field={kit.bio} label="Bio" live={live} className="pk-plain-bio" />
    {kit.links.length > 0 && <div className="pk-plain-links"><Links kit={kit} live={live} /></div>}
    {(kit.category || kit.location) && <dl className="pk-rest">
      {kit.category && <div><dt>Category</dt><dd><Copyable value={kit.category.value} label="Category" live={live} /></dd></div>}
      {kit.location && <div><dt>Location</dt><dd><Copyable value={kit.location.value} label="Location" live={live} /></dd></div>}
    </dl>}
    <Rest kit={kit} live={live} />
  </div>;
}

const looks: Record<string, (props: LookProps) => ReactNode> = {
  instagram: InstagramKit, linkedin: LinkedInKit, x: XKit, twitter: XKit, reddit: RedditKit, youtube: YouTubeKit,
  "product-hunt": ProductHuntKit, producthunt: ProductHuntKit,
};

/**
 * The profile as its platform will show it. `live` makes every part copyable and every picture downloadable, as the
 * open view does; without it, as on a card, it is only a picture of the profile.
 */
export function ProfileKit({ item, live = false, say }: { item: ProfileItem; live?: boolean; say?: KitSay }) {
  const kit = profileKit(item);
  const Look = looks[item.platform] ?? PlainKit;
  return <div className="pk-wrap" data-live={live || undefined} aria-label={`Your ${profileNoun(item.platform)}, as it will look`}>
    <Look item={item} kit={kit} live={live} say={say} />
  </div>;
}

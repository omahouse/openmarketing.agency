/**
 * A change to a page that is already live: a title fix, a refresh, a rewrite, a new thumbnail or a technical fix. It
 * shows the change, not a new article: where a person sees it (search results, a shared link, the page, search
 * engines only), the page now beside the page after, what stays, and what could hurt the page.
 */

"use client";

import type { ReactNode } from "react";
import { AlertTriangle, ExternalLink, PenLine } from "lucide-react";

import { HtmlArticle } from "@/components/html-article";
import { MarkdownContent } from "@/components/workspace-document";
import { isHtmlArticle, plainWords } from "@/lib/email-html";
import {
  SEARCH_LIMITS, cutAt, editKind, editKindLabel, editRisks, fieldChanges, hidesFromSearch, searchAddress, type FieldChange,
} from "@/lib/page-edit";
import { Folded, Words, type DraftEdit, type Item } from "./parts";

const prose = (text: string) => isHtmlArticle(text)
  ? <HtmlArticle className="np-prose" html={text} /> : <MarkdownContent className="np-prose" text={text} />;

const lower = (label: string) => label.trim().toLowerCase();
const isLink = (value: string) => /^https?:\/\//i.test(value.trim());

function SearchResult({ when, address, title, description, editTitle }: {
  when: "Now" | "After"; address: string; title: string; description: string; editTitle?: ReactNode;
}) {
  const shownTitle = cutAt(title, SEARCH_LIMITS.title);
  const shownText = cutAt(description, SEARCH_LIMITS.description);
  return <div className="np-pe-serp" data-when={when}>
    <span className="np-pe-when">{when}</span>
    <span className="np-pe-serp-address">{address}</span>
    <span className="np-pe-serp-title">{editTitle ?? shownTitle.shown}</span>
    {description && <span className="np-pe-serp-text">{shownText.shown}</span>}
    <span className="np-pe-serp-count">
      <span data-over={title.length > SEARCH_LIMITS.title || undefined}>Title {title.length}/{SEARCH_LIMITS.title}</span>
      {description && <span data-over={description.length > SEARCH_LIMITS.description || undefined}>
        Description {description.length}/{SEARCH_LIMITS.description}</span>}
    </span>
  </div>;
}

function Picture({ src, alt }: { src: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="np-pe-picture" src={src} alt={alt} referrerPolicy="no-referrer" />;
}

/** One changed field: the value now, crossed out, then the new one. A field the page did not have shows as added. */
function ChangeRow({ change }: { change: FieldChange }) {
  const show = (value: string, alt: string) => isLink(value) && /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(value)
    ? <Picture src={value} alt={alt} /> : value;
  return <div className="np-pe-row">
    <dt>{change.label.replace(/^(section|body)\s*:\s*/i, "")}{change.section && <small>Section</small>}</dt>
    <dd>
      {change.added ? <span className="np-pe-added">Added</span>
        : <del className="np-pe-old">{show(change.current || "", `${change.label} now`) || "empty"}</del>}
      {change.value.trim() ? <ins className="np-pe-new">{show(change.value, `New ${change.label}`)}</ins>
        : <span className="np-pe-removed">Removed</span>}
    </dd>
  </div>;
}

export function PageEditLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const changes = fieldChanges(item.content.fields ?? []);
  const field = (label: string) => changes.find((change) => lower(change.label) === label);
  const newCover = item.content.media.find(({ kind, url, role }) => kind === "image" && url && role === "cover")
    ?? item.content.media.find(({ kind, url }) => kind === "image" && url);
  const text = item.content.text ?? "";
  const kind = editKind(changes, text, Boolean(newCover));
  const risks = editRisks(changes);
  const url = field("url")?.current || field("url")?.value || item.target?.url || "";
  const title = field("title");
  const description = field("description") ?? field("meta description");
  const pageName = title?.current || field("h1")?.current || item.content.title || url;
  const changed = changes.filter((change) => change.changed);
  const kept = changes.filter((change) => !change.changed && !change.section).map((change) => change.label);
  const searchChanged = changed.some((change) => change.place === "search" || change.place === "address");
  const socialChanged = changed.filter((change) => change.place === "social");
  const onPage = changed.filter((change) => change.place === "page" || change.place === "behind" || change.place === "address");
  const wordCount = plainWords(text).split(" ").filter(Boolean).length;
  const bodyChanges = kind === "rewrite" || changed.some((change) => change.section);
  const changedNames = [...changed.map((change) => change.label.replace(/^(section|body)\s*:\s*/i, "")),
    ...(newCover && !field("thumbnail")?.changed ? ["Thumbnail"] : []), ...(kind === "rewrite" ? ["Text"] : [])];
  const keptNames = [...kept, ...(!bodyChanges ? ["Text"] : []), ...(!newCover && !field("thumbnail")?.changed ? ["Thumbnail"] : [])];

  return (
    <article className="np np-pe" aria-label={`${editKindLabel[kind]} of a live page`}>
      <header className="np-pe-head">
        <span className="np-pe-badge"><PenLine size={14} aria-hidden="true" /> {editKindLabel[kind]} · live page</span>
        <span className="np-pe-page">{pageName}</span>
        {url && <a className="np-pe-open" href={url} target="_blank" rel="noreferrer">Open live page <ExternalLink size={13} aria-hidden="true" /></a>}
      </header>

      <div className="np-pe-summary">
        {changedNames.length > 0 && <p><b>Changes</b> {changedNames.map((name) => <span key={name} className="np-pe-chip" data-tone="change">{name}</span>)}</p>}
        {keptNames.length > 0 && <p><b>Keeps</b> {keptNames.map((name) => <span key={name} className="np-pe-chip">{name}</span>)}</p>}
      </div>

      {risks.length > 0 && <ul className="np-pe-risks">
        {risks.map((risk) => <li key={risk.text} data-level={risk.level}><AlertTriangle size={15} aria-hidden="true" /> {risk.text}</li>)}
      </ul>}

      {searchChanged && (title || description) && <section className="np-pe-part" aria-label="In search results">
        <h4>In Google</h4>
        <div className="np-pe-pair">
          <SearchResult when="Now" address={searchAddress(field("url")?.current || url)}
            title={title?.current ?? title?.value ?? ""} description={description?.current ?? description?.value ?? ""} />
          {hidesFromSearch(changes)
            ? <div className="np-pe-serp np-pe-gone" data-when="After"><span className="np-pe-when">After</span>
              <span className="np-pe-serp-text">Not shown in Google after this change.</span></div>
            : <SearchResult when="After" address={searchAddress(field("url")?.value || url)}
              title={item.content.title || title?.value || ""} description={description?.value ?? ""}
              editTitle={edit ? <Words field="title" single value={item.content.title ?? ""} edit={edit} label="the title"
                show={(value) => cutAt(value, SEARCH_LIMITS.title).shown} /> : undefined} />}
        </div>
      </section>}

      {socialChanged.length > 0 && <section className="np-pe-part" aria-label="When the link is shared">
        <h4>When shared</h4>
        <dl className="np-pe-rows">{socialChanged.map((change) => <ChangeRow key={change.label} change={change} />)}</dl>
      </section>}

      {(onPage.length > 0 || newCover) && <section className="np-pe-part" aria-label="On the page">
        <h4>On the page</h4>
        <dl className="np-pe-rows">
          {onPage.map((change) => <ChangeRow key={change.label} change={change} />)}
          {newCover && !field("thumbnail") && <div className="np-pe-row">
            <dt>Thumbnail</dt>
            <dd><span className="np-pe-added">Added</span><ins className="np-pe-new"><Picture src={newCover.url} alt={newCover.alt || "New thumbnail"} /></ins></dd>
          </div>}
        </dl>
      </section>}

      {kind === "rewrite" ? <section className="np-pe-part" aria-label="The new text">
        <h4>The whole text is rewritten <small>{new Intl.NumberFormat("en").format(wordCount)} words</small></h4>
        <Words className="np-blog-body" value={text} edit={edit} label="the article"
          show={(value) => edit ? prose(value) : <Folded lines={8} label="Read the new text">{prose(value)}</Folded>} />
        {url && <p className="np-pe-note">The text it replaces is on the <a href={url} target="_blank" rel="noreferrer">live page</a>.</p>}
      </section> : text.trim() && <section className="np-pe-part np-pe-why" aria-label="What this change does">
        <Words value={text} edit={edit} label="the note" show={(value) => <p className="np-pe-note">{value}</p>} />
      </section>}
    </article>
  );
}

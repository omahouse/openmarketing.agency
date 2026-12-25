/**
 * A directory listing or a product launch in the draft editor, drawn as the page it becomes and changed in place, field
 * by field: the name, tagline and topics in the header, the board's short answers side by side, the long ones as
 * question and answer, and for Product Hunt the gallery, description and the maker's first comment. Every change goes
 * back into the same JSON the board's form gets, leaving the fields it doesn't show exactly as drafted.
 */

"use client";

import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ImageIcon, Play, Plus, Triangle, X } from "lucide-react";

import { launchFormFields, youtubeId } from "@/components/launch-preview";
import { useListingLogo } from "@/components/native/pages";
import { Words, type DraftEdit, type Item, type WordsTools } from "@/components/native/parts";
import { platformName } from "@/lib/publication-labels";
import { labelledFields, listingCard, withLabelledValue, type ListingFact } from "@/lib/listing-card";
import { fieldCount, nameKey, submissionData, submissionFields, submissionText, submissionValues, type EditField } from "@/lib/submission-fields";

/** Fields that hand over a picture or a film: shown as pictures and changed under "Pictures and video". */
const pictureKey = /logo|icon|image|thumbnail|screenshot|gallery|banner|media|video/i;
const httpsImage = (value: string) => URL.parse(value)?.protocol === "https:" ? value : "";

type Change = { title: string; text: string };

export function SubmissionCanvas({ item, title, text, onChange, tools, focus, pickLink }: {
  item: Item;
  title: string;
  text: string;
  onChange: (next: Change) => void;
  tools?: (words: WordsTools) => ReactNode;
  focus?: (label: string) => void;
  /** Opens the picker and gives the picture chosen as a public link. */
  pickLink?: PickLink;
}) {
  const launch = item.kind === "product-launch";
  // The fields stay the ones the draft opened with, so clearing one doesn't make it vanish while it is being changed.
  const fields = useMemo(() => submissionFields(item.content.title, item.content.text, launch ? launchFormFields(item.platform) : undefined),
    [item.content.title, item.content.text, item.platform, launch]);
  if (!fields) {
    const lines = item.kind === "directory-listing" ? labelledFields(item.content.text) : null;
    return lines ? <LabelledListing item={item} title={title} text={text} lines={lines} onChange={onChange} tools={tools} focus={focus} />
      : <PlainSubmission item={item} title={title} text={text} onChange={onChange} tools={tools} focus={focus} />;
  }
  const values = submissionValues(fields, title, text);
  const set = (key: string, value: string) => {
    const next = { ...values, [key]: value };
    onChange({ title: next[nameKey] ?? "", text: submissionText(text, fields, next, true) });
  };
  const edit = (key: string): DraftEdit => ({ setText: (value) => set(key, value), tools, focus });
  const props = { fields, values, set, edit, pickLink };
  return item.platform === "product-hunt" ? <ProductHunt item={item} text={text} {...props} /> : <Listing item={item} text={text} {...props} />;
}

type FieldProps = {
  fields: EditField[];
  values: Record<string, string>;
  set: (key: string, value: string) => void;
  edit: (key: string) => DraftEdit;
  pickLink?: PickLink;
};
type PickLink = (title: string, set: (url: string) => void) => void;

const labelOf = (field: EditField) => `the ${field.label.toLowerCase()}`;
const isPicture = (field: EditField) => pictureKey.test(field.key);
const isShort = (field: EditField, value: string) => field.kind === "choice" || (field.kind === "line" && value.length <= 60 && !value.includes("\n"));

function Count({ field, value }: { field: EditField; value: string }) {
  const counted = fieldCount(field, value);
  return counted ? <span className="sc-count" data-over={counted.bad || undefined}>{counted.used}/{counted.max}</span> : null;
}

/** One field's value, changed where it shows: words, a choice from the board's options, or chips. */
function Value({ field, value, set, edit, className }: { field: EditField; value: string; set: FieldProps["set"]; edit: DraftEdit; className?: string }) {
  if (field.kind === "choice") {
    return <select className={"sc-choice" + (className ? " " + className : "")} aria-label={field.label} value={value}
      onChange={(event) => set(field.key, event.target.value)}>
      {(!value || !field.required) && <option value="" disabled={field.required}>{field.required ? "Choose one" : "Not set"}</option>}
      {field.options?.map(([option, label]) => <option key={option} value={option}>{label}</option>)}
    </select>;
  }
  if (field.kind === "list") return <Chips field={field} value={value} set={set} />;
  return <Words className={className} value={value} edit={edit} label={labelOf(field)} single={field.kind === "line"}
    show={(words) => words} placeholder={field.required ? `Write ${labelOf(field)}` : `Add ${labelOf(field)}`} />;
}

/** A list field as chips: each one comes off with its ×, and "+ Add" takes a new one. */
function Chips({ field, value, set }: { field: EditField; value: string; set: FieldProps["set"] }) {
  const [typed, setTyped] = useState<string>();
  const items = value.split(/\r?\n/).map((part) => part.trim()).filter(Boolean);
  const noun = field.label.toLowerCase().replace(/s$/, "").replace(/ links?$/, " link");
  const add = () => {
    const word = typed?.trim();
    setTyped(undefined);
    if (word && !items.some((known) => known.toLowerCase() === word.toLowerCase())) set(field.key, [...items, word].join("\n"));
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    } else if (event.key === "Escape") setTyped(undefined);
  };
  return <ul className="sc-chips" aria-label={field.label}>
    {items.map((chip, index) => <li key={chip + index} className="sc-chip">{chip}
      <button type="button" aria-label={`Remove ${chip}`} onClick={() => set(field.key, items.filter((_, at) => at !== index).join("\n"))}>
        <X size={11} strokeWidth={2.4} aria-hidden="true" /></button></li>)}
    <li>{typed !== undefined
      ? <input className="sc-chip-input" aria-label={`New ${noun}`} autoFocus value={typed} placeholder={noun}
        onChange={(event) => setTyped(event.target.value)} onKeyDown={key} onBlur={add} />
      : <button type="button" className="sc-chip-add" onClick={() => setTyped("")}>+ Add {noun}</button>}</li>
  </ul>;
}

/** The listing's logo tile: the form's own picture (`src`), else the listing's or the brand's logo, else the name's
 * first letter. */
function Logo({ src, name, item }: { src?: string; name: string; item: Item }) {
  const logo = useListingLogo(item);
  const shown = src ?? logo;
  return <span className="sc-logo" data-picture={shown ? "" : undefined} data-mark={!src && logo ? "" : undefined} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {shown ? <img src={shown} alt="" referrerPolicy="no-referrer" /> : name.slice(0, 1).toUpperCase() || <ImageIcon size={20} />}
  </span>;
}

/** The pictures a field hands over, as the board's page shows them. */
function pictures(fields: EditField[], values: Record<string, string>, skip: string[] = []) {
  return fields.filter((field) => isPicture(field) && !skip.includes(field.key))
    .flatMap((field) => values[field.key].split(/\r?\n/).map((url) => httpsImage(url.trim())).filter(Boolean));
}

/** The form's pictures and film, field by field: each picture can be replaced or taken out, a gallery takes more, and
 * a video is the link the board plays it from. */
function Media({ fields, values, set, edit, pickLink }: FieldProps) {
  const media = fields.filter(isPicture);
  if (!media.length) return null;
  return <section className="sc-media" aria-label="Pictures and video">
    <h4>Pictures and video</h4>
    {media.map((field) => {
      const { key, label } = field;
      const noun = label.toLowerCase();
      if (/video|film/i.test(key)) {
        return <div key={key} className="sc-media-field"><span>{label}</span>
          <Words value={values[key]} edit={edit(key)} label={labelOf(field)} single show={(words) => words} placeholder="Add the video’s link" /></div>;
      }
      const urls = values[key].split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
      const many = field.kind === "list";
      const put = (next: string[]) => set(key, next.join("\n"));
      return <div key={key} className="sc-media-field"><span>{label}{field.required && <span className="sc-required" aria-hidden="true"> *</span>}</span>
        <ul>
          {urls.map((url, index) => <li key={url + index}>
            <span className="de-thumb">{httpsImage(url) ? /* eslint-disable-next-line @next/next/no-img-element */
              <img src={url} alt={many ? `${label} ${index + 1}` : label} referrerPolicy="no-referrer" /> : <ImageIcon size={20} aria-hidden="true" />}</span>
            <span className="de-media-acts">
              {pickLink && <button type="button" aria-label={`Replace ${noun}${many ? ` picture ${index + 1}` : ""}`}
                onClick={() => pickLink(`Replace the ${many ? `${noun} picture` : noun}`, (next) => put(urls.map((old, at) => at === index ? next : old)))}>Replace</button>}
              {(many || !field.required) && <button type="button" aria-label={`Remove ${noun}${many ? ` picture ${index + 1}` : ""}`}
                onClick={() => put(urls.filter((_, at) => at !== index))}>Remove</button>}
            </span></li>)}
          {pickLink && (many || !urls.length) && <li><button type="button" className="de-tile de-tile-add" aria-label={`Add a ${many ? `${noun} picture` : noun}`}
            onClick={() => pickLink(`Add a ${many ? `${noun} picture` : noun}`, (next) => put([...urls, next]))}>
            <span className="de-thumb"><Plus size={18} strokeWidth={1.6} aria-hidden="true" /></span><span className="de-num">Add</span></button></li>}
        </ul></div>;
    })}
  </section>;
}

/** The rest of the form, side by side when short and as question and answer when long. */
function Details({ fields, values, set, edit, title }: FieldProps & { title?: string }) {
  if (!fields.length) return null;
  const short = fields.filter((field) => isShort(field, values[field.key]));
  const long = fields.filter((field) => !short.includes(field));
  return <>
    {short.length > 0 && <dl className="sc-facts" aria-label={title}>
      {short.map((field) => <div key={field.key}>
        <dt>{field.label}{field.required && <span className="sc-required" aria-hidden="true"> *</span>}<Count field={field} value={values[field.key]} /></dt>
        <dd><Value field={field} value={values[field.key]} set={set} edit={edit(field.key)} /></dd>
      </div>)}
    </dl>}
    {long.map((field) => <section key={field.key} className="sc-answer">
      <h4>{field.label}{field.required && <span className="sc-required" aria-hidden="true"> *</span>}<Count field={field} value={values[field.key]} /></h4>
      <Value field={field} value={values[field.key]} set={set} edit={edit(field.key)} className="sc-answer-words" />
    </section>)}
  </>;
}

function Listing({ item, text, fields, values, set, edit, pickLink }: FieldProps & { item: Item; text: string }) {
  const name = values[nameKey] ?? "";
  const data = submissionData(text) ?? {};
  const site = typeof data.website === "string" ? data.website : typeof data.url === "string" ? data.url : item.target?.url;
  const logo = fields.find((field) => isPicture(field) && /logo|icon|thumbnail/i.test(field.key));
  const rest = fields.filter((field) => field.key !== nameKey && !isPicture(field));
  return <article className="sc" aria-label={`${item.kind === "product-launch" ? "Launch" : "Listing"} on ${platformName(item.platform)}`}>
    <header className="sc-head">
      <Logo src={logo ? httpsImage(values[logo.key]) : undefined} name={name} item={item} />
      <div className="sc-name-block">
        <Words className="sc-name" single value={name} edit={edit(nameKey)} label="the name" show={(words) => words} placeholder="Add the name" />
        {site && <span className="sc-site">{site}</span>}
      </div>
    </header>
    <Details fields={rest} values={values} set={set} edit={edit} title="The form's answers" />
    <Media fields={fields} values={values} set={set} edit={edit} pickLink={pickLink} />
  </article>;
}

const productHuntOwn = new Set([nameKey, "tagline", "topics", "description", "first_comment"]);

function ProductHunt({ item, text, fields, values, set, edit, pickLink }: FieldProps & { item: Item; text: string }) {
  const byKey = (key: string) => fields.find((field) => field.key === key);
  const name = values[nameKey] ?? "";
  const data = submissionData(text) ?? {};
  const film = youtubeId(data.video_url);
  const gallery = pictures(fields, values, ["thumbnail_url"]);
  const maker = item.account.displayName || item.account.handle || "You";
  const own = (key: string, className: string, single?: boolean) => {
    const field = byKey(key);
    return field && <Words className={className} single={single} value={values[key]} edit={edit(key)} label={labelOf(field)}
      show={(words) => words} placeholder={`Add ${labelOf(field)}`} />;
  };
  const topics = byKey("topics");
  return <article className="sc sc-ph" aria-label="Product Hunt launch page, as it will look">
    <header className="sc-ph-head">
      <Logo src={values.thumbnail_url ? httpsImage(values.thumbnail_url) : undefined} name={name} item={item} />
      <div className="sc-name-block">
        <Words className="sc-name" single value={name} edit={edit(nameKey)} label="the name" show={(words) => words} placeholder="Add the name" />
        {own("tagline", "sc-tagline", true)}
        {topics && <Chips field={topics} value={values.topics} set={set} />}
      </div>
      <div className="sc-ph-acts" aria-hidden="true">
        <span className="sc-visit">Visit website</span>
        <span className="sc-upvote"><Triangle size={10} fill="currentColor" />Upvote</span>
      </div>
    </header>
    {(film || gallery.length > 0) && <ul className="sc-gallery" aria-label="Gallery">
      {film && <li data-film="">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://i.ytimg.com/vi/${film}/hqdefault.jpg`} alt={`${name} launch film`} referrerPolicy="no-referrer" />
        <span aria-hidden="true"><Play size={16} fill="currentColor" /></span></li>}
      {gallery.slice(0, film ? 2 : 3).map((src, index) => <li key={src + index}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`Gallery image ${index + 1}`} referrerPolicy="no-referrer" /></li>)}
    </ul>}
    <Media fields={fields} values={values} set={set} edit={edit} pickLink={pickLink} />
    {own("description", "sc-text")}
    {byKey("first_comment") && <section className="sc-maker" aria-label="Your first comment">
      <p className="sc-maker-who"><b>{maker} · Maker</b><span>First comment</span></p>
      {own("first_comment", "sc-text")}
    </section>}
    <Details fields={fields.filter((field) => !productHuntOwn.has(field.key) && !isPicture(field))} values={values} set={set} edit={edit}
      title="The rest of the launch form" />
  </article>;
}

/** A listing written as "Label: value" lines: the name on top, then each line's answer changed in place, the short ones
 * side by side and the long ones as question and answer, the way the directory's form asks them. */
function LabelledListing({ item, title, text, lines, onChange, tools, focus }: {
  item: Item; title: string; text: string; lines: ListingFact[]; onChange: (next: Change) => void;
  tools?: (words: WordsTools) => ReactNode; focus?: (label: string) => void;
}) {
  const now = labelledFields(text) ?? lines;
  const card = listingCard(text);
  const fields = lines.map(({ label }, index) => ({ label, index, value: now[index]?.value ?? "" }));
  const edit = (index: number): DraftEdit => ({ setText: (value) => onChange({ title, text: withLabelledValue(text, index, value) }), tools, focus });
  // A "Name:" line is the name the directory gets, so the header changes that line rather than the draft's own title.
  const named = fields.find(({ label }) => /^(product |tool |app |company )?name$/i.test(label));
  const rest = fields.filter((field) => field !== named);
  const short = rest.filter(({ value, label }) => value.length <= 60 && !/description|about|why|what|how|tell/i.test(label));
  const long = rest.filter((field) => !short.includes(field));
  const words = (field: (typeof fields)[number], className?: string, single?: boolean) => <Words className={className} single={single}
    value={field.value} edit={edit(field.index)} label={`the ${field.label.toLowerCase()}`} show={(value) => value}
    placeholder={`Add the ${field.label.toLowerCase()}`} />;
  return <article className="sc" aria-label={`Listing on ${platformName(item.platform)}`}>
    <header className="sc-head">
      <Logo name={named?.value || title || card?.name || ""} item={item} />
      <div className="sc-name-block">
        {named ? words(named, "sc-name", true)
          : <Words className="sc-name" single field="title" value={title} label="the name" show={(value) => value} placeholder="Add the name"
            edit={{ setText: (value) => onChange({ title, text: value }), setTitle: (value) => onChange({ title: value, text }), focus }} />}
        {card?.website && <span className="sc-site">{card.website}</span>}
      </div>
    </header>
    {short.length > 0 && <dl className="sc-facts" aria-label="The form's answers">
      {short.map((field) => <div key={field.index}><dt>{field.label}</dt><dd>{words(field, undefined, true)}</dd></div>)}
    </dl>}
    {long.map((field) => <section key={field.index} className="sc-answer"><h4>{field.label}</h4>{words(field, "sc-answer-words")}</section>)}
  </article>;
}

/** A listing or launch whose copy is plain text: its name, then everything sent, changed as one block. */
function PlainSubmission({ item, title, text, onChange, tools, focus }: {
  item: Item; title: string; text: string; onChange: (next: Change) => void; tools?: (words: WordsTools) => ReactNode; focus?: (label: string) => void;
}) {
  const site = item.target?.url;
  return <article className="sc" aria-label={`Preview on ${platformName(item.platform)}`}>
    <header className="sc-head">
      <Logo name={title} item={item} />
      <div className="sc-name-block">
        <Words className="sc-name" single field="title" value={title} label="the name" show={(words) => words} placeholder="Add the name"
          edit={{ setText: (value) => onChange({ title, text: value }), setTitle: (value) => onChange({ title: value, text }), tools, focus }} />
        {site && <span className="sc-site">{site}</span>}
      </div>
    </header>
    <Words className="sc-text sc-plain" value={text} label="everything sent" show={(words) => words}
      edit={{ setText: (value) => onChange({ title, text: value }), tools, focus }} />
  </article>;
}

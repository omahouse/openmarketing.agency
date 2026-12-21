/**
 * A draft's own editor, beside the campaign's chat: on the left its words (or, for a carousel, its slides) with OMA's
 * rewrite requests; on the right the draft the way its platform shows it, and when it goes out. Saving makes the words
 * the next revision, still waiting for approval, so the Approve that follows covers exactly these words.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowUp, AtSign, BadgeCheck, Check, Clock, Hash, Plus, Smile, X } from "lucide-react";

import { publicationWhen } from "@/app/(console)/(workspace)/approvals/queue";
import { YouPost } from "@/app/(console)/(workspace)/approvals/you-post";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { useAskOma, useChatEditing, useChatScope } from "@/components/ask-oma";
import { NativePreview, PlatformMark, characterBudget, titleBudget } from "@/components/native-preview";
import { Visual, visuals } from "@/components/native/parts";
import { PublicationEditor, canEditCopy } from "@/components/publication-editor";
import { useNow } from "@/components/use-now";
import { cleanTag, hashtagCount, hashtagLimits, joinTags, splitTags } from "@/lib/caption-tags";
import { campaignTone } from "@/lib/campaign-tone";
import { approvalsPath, campaignPath } from "@/lib/console-links";
import { draftAboutPrefix } from "@/lib/draft-chat";
import { draftShape, shapeLabel, shapeWord, type DraftShape } from "@/lib/draft-identity";
import { platformName, sentListing } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import { personPosts, readyToPost, youPostStatus, youPostWhy, youPosted } from "@/lib/you-post";

const numbers = new Intl.NumberFormat("en");
const statusLabels: Partial<Record<string, string>> = {
  pending_approval: "Waiting for you", approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out",
};

/** The pill beside the headline. One the owner posts is never "Approved" to go out on its own. A directory listing OMA
 * sent is only sent until a check finds it live. */
export const statusLabel = (item: Pick<CampaignPublication, "status" | "delivery" | "listingState">) =>
  (personPosts(item) && youPostStatus(item.status)) || (sentListing(item) && "Sent · in review")
  || (statusLabels[item.status] ?? item.status);

/** Rewrites OMA can make to the words, as short chips and the request each one sends. */
type Request = { label: string; ask: string };
const rewritesFor: Partial<Record<DraftShape, Request[]>> = {
  comment: [{ label: "Shorter", ask: "Make it shorter" }, { label: "More casual", ask: "Make it more casual" }, { label: "Leave out the link", ask: "Leave out the link" }],
  reply: [{ label: "Shorter", ask: "Make it shorter" }, { label: "More casual", ask: "Make it more casual" }, { label: "Leave out the link", ask: "Leave out the link" }],
  message: [{ label: "Shorter", ask: "Make it shorter" }, { label: "Friendlier", ask: "Make it friendlier" }],
  "review-reply": [{ label: "Warmer", ask: "Make it warmer" }, { label: "Shorter", ask: "Make it shorter" }],
  thread: [{ label: "Fewer posts", ask: "Use fewer posts" }, { label: "Punchier opener", ask: "Make the first post punchier" }, { label: "Add a call to action", ask: "Add a call to action" }],
  newsletter: [{ label: "Better subject line", ask: "Write a better subject line" }, { label: "Shorter", ask: "Make it shorter" }],
  article: [{ label: "Tighter intro", ask: "Tighten the intro" }, { label: "Add a summary", ask: "Add a summary at the top" }],
  video: [{ label: "Better title", ask: "Write a better title" }, { label: "Shorter description", ask: "Shorten the description" }],
};
const postRewrites: Request[] = [{ label: "Shorter", ask: "Make it shorter" }, { label: "Warmer tone", ask: "Make the tone warmer" },
  { label: "Add a call to action", ask: "Add a call to action" }, { label: "End with a question", ask: "End it with a question" }];
/** Changes OMA can make to one slide's graphic; `{slide}` is the slide's name, such as "slide 2". */
const slideRequests: Request[] = [{ label: "New colors", ask: "Try new colors on {slide}" }, { label: "Swap photo", ask: "Swap the photo on {slide}" },
  { label: "Bigger headline", ask: "Make the headline on {slide} bigger" }, { label: "On brand", ask: "Make {slide} more on brand" }];

/** Platforms whose posts carry hashtags at the end of their words, shown as chips. */
const tagged = new Set(["instagram", "tiktok", "x", "twitter", "threads", "linkedin", "facebook", "pinterest", "bluesky", "mastodon", "youtube"]);
const emoji = ["✨", "👇", "🔥", "💛", "🙌", "👀", "🎉", "📍", "✅", "💬", "🧵", "👗"];

/** "Caption" on the platforms that call a post's words that; otherwise what the draft is: "Post", "Reply", "Thread". */
function wordsName(item: CampaignPublication, shape: DraftShape) {
  if ((shape === "post" || shape === "carousel" || shape === "video") && ["instagram", "tiktok", "pinterest", "facebook"].includes(item.platform)) return "Caption";
  const word = shape === "carousel" ? "post" : shapeWord(item);
  return word[0].toUpperCase() + word.slice(1);
}

/** The first sentence of OMA's reason, for the note under the box. */
const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();

/** Old names some systems still give a zone, as the city is called now. */
const renamed: Record<string, string> = { Katmandu: "Kathmandu", Calcutta: "Kolkata", Saigon: "Ho Chi Minh City", Kiev: "Kyiv", Rangoon: "Yangon" };

/** "Kathmandu time": the reader's own time zone, by its city. */
function zoneName() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const city = zone?.split("/").pop()?.replace(/_/g, " ");
  return city && city !== "UTC" ? `${renamed[city] ?? city} time` : "";
}

export function DraftEditor({ campaign, item, from, author }: {
  campaign: { id: string; name: string };
  item: CampaignPublication;
  /** Where the back button returns to. */
  from: "approvals" | "overview";
  /** The agent that wrote the draft, by name and role. */
  author: { name: string; role: string };
}) {
  const router = useRouter();
  const ask = useAskOma();
  const shape = draftShape(item);
  // The words as two parts: what is written, and the run of hashtags at the end, which shows as chips.
  const [parts, setParts] = useState(() => splitTags(item.content.text));
  const text = joinTags(parts.body, parts.tags, parts.joiner);
  const setText = (next: string) => setParts(splitTags(next));
  const [title, setTitle] = useState(item.content.title ?? "");
  const [tab, setTab] = useState<"words" | "media">("words");
  const [slide, setSlide] = useState(0);
  const [request, setRequest] = useState("");
  const [adding, setAdding] = useState<string>();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // A listing or launch is changed field by field, in its own form.
  const [fields, setFields] = useState(false);
  // A new revision comes from the reviewer's own save or from the agents; the words on the page become it.
  const [seen, setSeen] = useState(item.revision);
  const [saving, setSaving] = useState(false);
  if (seen !== item.revision) {
    setSeen(item.revision);
    setParts(splitTags(item.content.text));
    setTitle(item.content.title ?? "");
    setFields(false);
    if (!saving) setNotice(`${author.name} wrote a new version.`);
    setSaving(false);
  }
  const box = useRef<HTMLTextAreaElement>(null);
  const tagInput = useRef<HTMLInputElement>(null);
  const ids = { tabs: useId(), title: useId(), words: useId() };
  const pending = item.status === "pending_approval";
  const person = personPosts(item);
  const ready = readyToPost(item);
  const now = useNow();
  const editable = canEditCopy(item);
  const submission = item.kind === "directory-listing" || item.kind === "product-launch";
  const dirty = text !== item.content.text || title !== (item.content.title ?? "");
  const shown = useMemo(() => ({ ...item, content: { ...item.content, text, ...(title || item.content.title ? { title } : {}) } }), [item, text, title]);
  const budget = characterBudget(shown);
  const titles = titleBudget(shown);
  const slides = visuals(item);
  const media = slides.length > 0 && !submission;
  const name = wordsName(item, shape);
  const tagLimit = hashtagLimits[item.platform];
  const tags = hashtagCount(text);
  const showTags = tagged.has(item.platform) && !submission && ["post", "carousel", "thread", "video"].includes(shape);
  const picking = tab === "media" && media;
  const slideName = slides.length > 1 ? `slide ${slide + 1}` : "the image";
  const back = from === "approvals" ? { href: approvalsPath(), label: "Approvals" } : { href: campaignPath(campaign.id), label: campaign.name };
  const verb = shape === "carousel" ? "post" : shapeWord(item);
  const when = now === null ? "" : publicationWhen(item, now);
  const zone = useMemo(() => (now === null ? "" : zoneName()), [now]);

  // The chat beside the editor works on what the left side shows: the words, or the slide picked.
  const about = draftAboutPrefix(item);
  const prefix = picking ? about.replace(/\nWhat should change:\]$/, `\n(Only ${slideName} of the post’s media.)\nWhat should change:]`) : about;
  const label = picking ? (slides.length > 1 ? `Slide ${slide + 1}` : "Image") : name;
  useChatScope(campaign.name);
  useChatEditing(editable && !fields ? {
    line: `Editing ${label.toLowerCase()} · ${shapeLabel(item)} on ${platformName(item.platform)}`, label, prefix,
  } : undefined);

  // Leaving with changed words asks first, as any editor does.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** "I posted it" or a skip, from the steps to post it. A skipped draft is gone, so the page goes back. */
  function tell(sent: Record<string, string>) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ revision: String(item.revision), schedule_version: String(item.scheduleVersion),
      status: item.status, ...sent })) form.set(key, value);
    setError("");
    setNotice("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaign.id, item.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return setError(outcome.error);
      if (sent.operation === "delete") return router.push(back.href);
      setNotice(`${youPosted()} ${(outcome.message ?? "").replace(/^Thanks\. /, "")}`.trim());
      router.refresh();
    });
  }

  /** Save changes: the words become the next revision, and the page goes back to where it came from. */
  function save() {
    const form = new FormData();
    const sent: Record<string, string> = { operation: "edit", revision: String(item.revision), schedule_version: String(item.scheduleVersion),
      status: item.status, text, ...(title || item.content.title ? { title } : {}) };
    for (const [key, value] of Object.entries(sent)) form.set(key, value);
    setError("");
    setNotice("");
    setSaving(true);
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaign.id, item.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) {
        setSaving(false);
        return setError(outcome.error);
      }
      router.push(back.href);
      router.refresh();
    });
  }

  /** Hands a request to the chat beside the page, which sends it at once about what the left side shows. */
  function send(words: string) {
    const said = words.trim();
    if (!said || !ask) return;
    ask({ label, prefix, text: said, send: true });
  }

  function submitRequest(event: FormEvent) {
    event.preventDefault();
    send(request);
    setRequest("");
  }

  /** Puts words where the cursor is in the box, and keeps the cursor after them. */
  function insert(words: string) {
    const field = box.current;
    const at = field ? [field.selectionStart, field.selectionEnd] : [parts.body.length, parts.body.length];
    const body = parts.body.slice(0, at[0]) + words + parts.body.slice(at[1]);
    setParts({ ...parts, body });
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(at[0] + words.length, at[0] + words.length);
    });
  }

  function addTag() {
    const tag = cleanTag(adding ?? "");
    setAdding(undefined);
    if (!tag || parts.tags.some((known) => known.toLowerCase() === tag.toLowerCase())) return;
    setParts({ ...parts, tags: [...parts.tags, tag], joiner: parts.tags.length ? parts.joiner : "\n\n" });
  }

  function tagKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === " " || event.key === ",") {
      event.preventDefault();
      addTag();
    } else if (event.key === "Escape") setAdding(undefined);
  }

  function startTag() {
    setAdding("");
    requestAnimationFrame(() => tagInput.current?.focus());
  }

  const atLimit = tagLimit !== undefined && tags >= tagLimit;
  const tabbed = media && editable && !fields;
  const subtitle = !editable ? `${statusLabel(item)}. ${shapeLabel(item)} on ${platformName(item.platform)}.`
    : picking ? "Type changes to the caption, or ask OMA to redo the graphics. Nothing posts until you approve it."
      : ready ? "Change the words before you post it from your account."
        : pending ? "Change the words before it goes out. Nothing posts until you approve it."
          : "Change the words before it goes out.";

  return (
    <div className="de">
      <header className="de-top">
        <nav className="de-crumbs" aria-label="Breadcrumb">
          <Link className="de-back" href={back.href} aria-label={`Back to ${back.label}`}><ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" /></Link>
          <Link href={back.href}>{back.label}</Link><span aria-hidden="true">/</span>
          <span aria-current="page">{editable ? "Edit" : "View"} {verb}</span>
        </nav>
        {editable && !fields && <div className="de-acts">
          <Link className="de-cancel" href={back.href}>Cancel</Link>
          <button type="button" className="de-save" disabled={busy || !dirty || !text.trim() || budget?.over || titles?.over} onClick={save}>
            {saving ? "Saving…" : "Save changes"}</button>
        </div>}
      </header>

      <div className="de-intro">
        <p className="de-where">
          <PlatformMark platform={item.platform} size={14} /><strong>{platformName(item.platform)}</strong>
          <i className="de-dot" data-tint={campaignTone(campaign)} aria-hidden="true" /><span>{campaign.name}</span>
          {!pending && <span className="de-pill" data-status={item.status}>{statusLabel(item)}</span>}
        </p>
        <h1>{editable ? "Edit" : "View"} {verb}</h1>
        <p className="de-lede">{subtitle}</p>
      </div>

      {error && <p className="ds-problem" role="alert">{error}</p>}
      {notice && <p className="flash" role="status"><Check size={18} strokeWidth={2.6} aria-hidden="true" />{notice}</p>}
      {pending && person && <p className="ap-note">{youPostWhy(item)}</p>}

      <div className="de-body" data-solo={!editable || undefined}>
        {editable && <section className="de-card" aria-label={fields ? "Fields" : name}>
          {fields || submission ? (fields
            ? <PublicationEditor key={item.revision} campaignId={campaign.id} item={item} update={updateCampaignPublicationAction}
              onSaved={(message) => { setSaving(true); setFields(false); setNotice(message); router.refresh(); }} onCancel={() => setFields(false)} />
            : <div className="de-fields">
              <p>A {shape === "launch" ? "launch" : "listing"} is changed field by field, the way its form asks for it.</p>
              <button type="button" className="de-chip" disabled={busy} onClick={() => { setNotice(""); setFields(true); }}>
                Change the {shape === "launch" ? "launch" : "listing"}’s fields</button>
            </div>) : <>
            {tabbed && <div className="de-tabs" role="tablist" aria-label="What to change">
              <button type="button" role="tab" id={`${ids.tabs}-words`} aria-selected={tab === "words"} onClick={() => setTab("words")}>{name}</button>
              <button type="button" role="tab" id={`${ids.tabs}-media`} aria-selected={tab === "media"} onClick={() => setTab("media")}>Media</button>
            </div>}

            {tab === "words" || !media ? <div className="de-panel" role={tabbed ? "tabpanel" : undefined} aria-labelledby={tabbed ? `${ids.tabs}-words` : undefined}>
              <div className="de-label">
                <label htmlFor={ids.words}>{name}</label>
                <button type="button" className="de-restore" disabled={!dirty || busy}
                  onClick={() => { setParts(splitTags(item.content.text)); setTitle(item.content.title ?? ""); }}>Restore OMA’s version</button>
              </div>
              {(titles || item.content.title) && <input id={ids.title} className="de-title-input" aria-label="Title" value={title}
                placeholder="Title" onChange={(event) => setTitle(event.target.value)} />}
              <div className="de-box">
                <textarea id={ids.words} ref={box} value={parts.body} rows={5}
                  onChange={(event) => setParts({ ...parts, body: event.target.value })} />
                {showTags && <div className="de-tags">
                  {parts.tags.map((tag, index) => <span key={tag + index} className="de-tag">{tag}
                    <button type="button" aria-label={`Remove ${tag}`}
                      onClick={() => setParts({ ...parts, tags: parts.tags.filter((_, at) => at !== index) })}><X size={12} strokeWidth={2.4} aria-hidden="true" /></button>
                  </span>)}
                  {adding !== undefined
                    ? <input ref={tagInput} className="de-tag-input" aria-label="New hashtag" value={adding} placeholder="#hashtag"
                      onChange={(event) => setAdding(event.target.value)} onKeyDown={tagKey} onBlur={addTag} />
                    : <button type="button" className="de-tag-add" disabled={atLimit} onClick={startTag}>+ Add hashtag</button>}
                </div>}
                <div className="de-tools">
                  <span className="de-emoji">
                    <button type="button" aria-label="Add an emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(!emojiOpen)}>
                      <Smile size={17} strokeWidth={1.8} aria-hidden="true" /></button>
                    {emojiOpen && <span className="de-emoji-list" role="group" aria-label="Emoji">
                      {emoji.map((mark) => <button key={mark} type="button" onClick={() => { insert(mark); setEmojiOpen(false); }}>{mark}</button>)}
                    </span>}
                  </span>
                  {showTags && <button type="button" aria-label="Add a hashtag" disabled={atLimit} onClick={startTag}>
                    <Hash size={17} strokeWidth={1.8} aria-hidden="true" /></button>}
                  <button type="button" aria-label="Mention someone" onClick={() => insert("@")}><AtSign size={17} strokeWidth={1.8} aria-hidden="true" /></button>
                  <span className="de-counts">
                    {showTags && tagLimit !== undefined && <span data-over={tags > tagLimit || undefined}>{tags} of {tagLimit} hashtags</span>}
                    {showTags && tagLimit !== undefined && budget && <i aria-hidden="true">•</i>}
                    {budget && <span data-over={budget.over || undefined}>{numbers.format(budget.used)} / {numbers.format(budget.limit)}</span>}
                    {titles && <span data-over={titles.over || undefined}>Title {titles.used} / {titles.limit}</span>}
                  </span>
                </div>
              </div>
              {ask && <Requests title="Ask OMA to rewrite" requests={rewritesFor[shape] ?? postRewrites} send={send} slideName={slideName} />}
            </div>

              : <div className="de-panel" role="tabpanel" aria-labelledby={`${ids.tabs}-media`}>
                <div className="de-label">
                  <span>{slides.length > 1 ? "Slides" : "Image"}{slides.length > 1 && <small> · pick one to change</small>}</span>
                </div>
                <div className="de-slides" role="radiogroup" aria-label="Slides">
                  {slides.map((picture, index) => <button key={picture.assetId + picture.url} type="button" role="radio" aria-checked={slide === index}
                    className="de-slide" onClick={() => setSlide(index)} aria-label={`Slide ${index + 1}`}>
                    <span className="de-thumb"><Visual media={picture} /></span><span className="de-num">{index + 1}</span>
                  </button>)}
                  {ask && <button type="button" className="de-slide de-slide-add" onClick={() => send("Add one more slide to the carousel")}>
                    <span className="de-thumb"><Plus size={20} strokeWidth={1.6} aria-hidden="true" /></span><span className="de-num">Add</span></button>}
                </div>
                {ask && <Requests title={`Ask OMA to change ${slideName}`} requests={slideRequests} send={send} slideName={slideName} />}
              </div>}

            {ask && <form className="de-ask" onSubmit={submitRequest}>
              <input aria-label={picking ? `Tell OMA how ${slideName} should look` : "Tell OMA what to change"} value={request}
                placeholder={picking ? `Tell OMA how ${slideName} should look…` : "Tell OMA what to change…"} onChange={(event) => setRequest(event.target.value)} />
              <button type="submit" aria-label="Send to OMA" disabled={!request.trim()}><ArrowUp size={17} strokeWidth={2.2} aria-hidden="true" /></button>
            </form>}
            {item.rationale && tab === "words" && <p className="de-why"><BadgeCheck size={14} strokeWidth={1.8} aria-hidden="true" /><span>{firstSentence(item.rationale)}</span></p>}
          </>}
        </section>}

        <div className="de-stage" data-shape={shape} data-picking={picking || undefined}>
          <NativePreview item={shown} full edit={editable && !fields ? { setText, setTitle } : undefined}
            slide={media ? { index: slide, pick: (index) => { setSlide(index); if (editable) setTab("media"); } } : undefined} />
          {(when || zone) && <p className="de-when" suppressHydrationWarning><Clock size={13} strokeWidth={1.8} aria-hidden="true" />
            {[when, when && zone].filter(Boolean).join(" · ")}</p>}
          {!dirty && item.checks.length > 0 && <div className="de-checks" aria-label="Checks">
            {item.checks.map((check) => <span className="nck" key={check}><Check size={13} strokeWidth={3} aria-hidden="true" />{check}</span>)}
          </div>}
          {ready && <YouPost item={item} text={text} busy={busy} dirty={dirty} now={now} run={tell} />}
        </div>
      </div>
    </div>
  );
}

function Requests({ title, requests, send, slideName }: { title: string; requests: Request[]; send: (words: string) => void; slideName: string }) {
  return <div className="de-requests">
    <p>{title}</p>
    <div>{requests.map(({ label, ask }) => <button key={label} type="button" className="de-chip"
      onClick={() => send(ask.replace("{slide}", slideName))}>{label}</button>)}</div>
  </div>;
}

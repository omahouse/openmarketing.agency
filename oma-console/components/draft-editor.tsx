/**
 * A draft's own editor, beside the campaign's chat: the draft drawn the way its platform shows it, changed in place.
 * Across the top: back, undo and redo, what the draft is, then Save, Approve and Delete. A click on any words opens them
 * with the platform's writing tools under them (hashtags, mentions, emoji, Ask OMA); a post's pictures sit in a strip
 * under it, and a reply is written in an open box under the comment it answers. Along the bottom: where it goes, its
 * campaign and when it goes out. Saving makes the words the next revision, still waiting for approval; Approve sends the
 * yes for exactly the words on the page, saving them first when they changed.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { BadgeCheck, Check, ChevronLeft, Clock, Plus, Redo2, Undo2 } from "lucide-react";

import { approvedLine, approvesOnCard, publicationWhen } from "@/app/(console)/(workspace)/approvals/queue";
import { DeletePublication } from "@/app/(console)/(workspace)/approvals/delete-publication";
import { YouPost } from "@/app/(console)/(workspace)/approvals/you-post";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { useAskOma, useChatEditing, useChatScope } from "@/components/ask-oma";
import { WritingTools, withTag, type TagOffer } from "@/components/draft-tools";
import { EditGuide } from "@/components/edit-guide";
import { NativePreview, PlatformMark, characterBudget, titleBudget, type WordsTools } from "@/components/native-preview";
import { Visual, visuals } from "@/components/native/parts";
import { canEditCopy } from "@/components/publication-editor";
import { ReplyCanvas } from "@/components/reply-canvas";
import { SubmissionCanvas } from "@/components/submission-canvas";
import { useNow } from "@/components/use-now";
import { cleanTag, hashtagLimits } from "@/lib/caption-tags";
import { campaignTone } from "@/lib/campaign-tone";
import { approvalPath, approvalsPath, campaignPath } from "@/lib/console-links";
import { draftAboutPrefix } from "@/lib/draft-chat";
import { answersSomeone, communityName, draftHeadline, draftShape, shapeLabel, shapeWord, shortText, type DraftShape } from "@/lib/draft-identity";
import { filmYes, isLaunchFilm } from "@/lib/launch-film";
import { plainWords } from "@/lib/email-html";
import { platformName, sentListing } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import { tidySubmission } from "@/lib/submission-fields";
import { personPosts, readyToPost, youPostStatus, youPostWhy, youPosted } from "@/lib/you-post";

const statusLabels: Partial<Record<string, string>> = {
  pending_approval: "Waiting for you", approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out",
};

/** The pill beside the headline. One the owner posts is never "Approved" to go out on its own. A directory listing OMA
 * sent is only sent until a check finds it live. */
export const statusLabel = (item: Pick<CampaignPublication, "status" | "delivery" | "listingState">) =>
  (personPosts(item) && youPostStatus(item.status)) || (sentListing(item) && "Sent · in review")
  || (statusLabels[item.status] ?? item.status);

/** OMA's quick rewrites of a reply, as short chips and the request each one sends. */
type Request = { label: string; ask: string };
const replyRequests: Request[] = [{ label: "Shorter", ask: "Make it shorter" }, { label: "More casual", ask: "Make it more casual" },
  { label: "Leave out the link", ask: "Leave out the link" }];
const requestsFor: Partial<Record<DraftShape, Request[]>> = {
  comment: replyRequests, reply: replyRequests,
  message: [{ label: "Shorter", ask: "Make it shorter" }, { label: "Friendlier", ask: "Make it friendlier" }],
};

/** Platforms whose posts carry hashtags, offered by the writing tools. */
const tagged = new Set(["instagram", "tiktok", "x", "twitter", "threads", "linkedin", "facebook", "pinterest", "bluesky", "mastodon", "youtube"]);
/** Platforms where a post may carry several pictures, so its strip offers one more. */
const pictured = new Set(["instagram", "linkedin", "facebook", "x", "twitter", "threads", "bluesky", "mastodon", "tiktok", "pinterest"]);
/** How wide each look sits on the page, as the boards draw it. */
const lookWidths: Record<string, number> = {
  instagram: 484, x: 580, twitter: 580, threads: 580, bluesky: 580, mastodon: 580, linkedin: 560, facebook: 560, reddit: 692,
  youtube: 830, tiktok: 420, pinterest: 760, email: 664, blog: 704, listing: 784, launch: 784, "pull-request": 778, reply: 740,
};

/** "Caption" on the platforms that call a post's words that; otherwise what the draft is: "Post", "Reply", "Thread". */
function wordsName(item: CampaignPublication, shape: DraftShape) {
  if ((shape === "post" || shape === "carousel" || shape === "video") && ["instagram", "tiktok", "pinterest", "facebook"].includes(item.platform)) return "Caption";
  const word = shape === "carousel" ? "post" : shapeWord(item);
  return word[0].toUpperCase() + word.slice(1);
}

/** What the draft is, after its name in the bar: "Instagram post", "Blog post", "Product listing · AI tool directory". */
function kindLine(item: CampaignPublication, shape: DraftShape) {
  const platform = platformName(item.platform);
  switch (shape) {
    case "listing": return `Product listing · ${platform}`;
    case "launch": return `${platform} launch`;
    case "pull-request": return "Pull request";
    case "article": return "Blog post";
    case "newsletter": return "Email newsletter";
    case "video": return `${platform} video`;
    case "profile": return `${platform} profile`;
    case "comment": case "reply": return `${platform} ${item.platform === "x" || item.platform === "twitter" ? "reply" : "comment"}`;
    case "message": return `${platform} message`;
    case "review-reply": return "Reply to a review";
    default: return `${platform} ${shape === "carousel" ? "post" : shapeWord(item)}`;
  }
}

/** The draft's name in the bar: its title, the place a Reddit post goes, who a reply answers, or its first words. */
function nameOf(item: CampaignPublication, shape: DraftShape) {
  if (answersSomeone(shape)) return draftHeadline(item);
  const title = item.content.title?.trim() ?? "";
  if (item.platform === "reddit" && shape === "post") return communityName(item) || title || "Reddit post";
  return title || shortText(plainWords(item.content.text), 44) || draftHeadline(item);
}

/** Old names some systems still give a zone, as the city is called now. */
const renamed: Record<string, string> = { Katmandu: "Kathmandu", Calcutta: "Kolkata", Saigon: "Ho Chi Minh City", Kiev: "Kyiv", Rangoon: "Yangon" };

/** "Kathmandu time": the reader's own time zone, by its city. */
function zoneName() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const city = zone?.split("/").pop()?.replace(/_/g, " ");
  return city && city !== "UTC" ? `${renamed[city] ?? city} time` : "";
}

const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "Tue 16 Dec · 10:00", as the editor's foot says when a draft goes out. */
const footTime = (at: Date) => `${day.format(at).replace(",", "")} · ${clock.format(at)}`;

/** The first sentence of OMA's reason, for the line under the draft. */
const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();

type Draft = { text: string; title: string };

/**
 * The words on the page with their undo and redo. Typing in one go (changes less than a moment apart) is one step, so
 * Undo takes back a phrase rather than a letter.
 */
function useHistory(first: Draft) {
  const [state, setState] = useState({ past: [] as Draft[], now: first, future: [] as Draft[], at: 0 });
  const change = useCallback((next: Draft) => setState((current) => {
    if (next.text === current.now.text && next.title === current.now.title) return current;
    const at = Date.now();
    const past = at - current.at < 900 && current.past.length ? current.past : [...current.past, current.now].slice(-80);
    return { past, now: next, future: [], at };
  }), []);
  const undo = useCallback(() => setState((current) => current.past.length
    ? { past: current.past.slice(0, -1), now: current.past[current.past.length - 1], future: [current.now, ...current.future], at: 0 } : current), []);
  const redo = useCallback(() => setState((current) => current.future.length
    ? { past: [...current.past, current.now], now: current.future[0], future: current.future.slice(1), at: 0 } : current), []);
  /** Words that come from outside (a new revision): the page shows them, and Undo can still go back. */
  const replace = useCallback((next: Draft) => setState((current) => next.text === current.now.text && next.title === current.now.title
    ? current : { past: [...current.past, current.now].slice(-80), now: next, future: [], at: 0 }), []);
  return { ...state, change, undo, redo, replace };
}

export function DraftEditor({ campaign, item, from, author, hashtags = [] }: {
  campaign: { id: string; name: string };
  item: CampaignPublication;
  /** Where the back button returns to. */
  from: "approvals" | "overview";
  /** The agent that wrote the draft, by name and role. */
  author: { name: string; role: string };
  /** Hashtags the campaign's other drafts use, offered under a caption. */
  hashtags?: string[];
}) {
  const router = useRouter();
  const ask = useAskOma();
  const shape = draftShape(item);
  const history = useHistory({ text: item.content.text, title: item.content.title ?? "" });
  const { text, title } = history.now;
  const [slide, setSlide] = useState(0);
  const [picking, setPicking] = useState(false);
  // The words the reviewer opened last ("the caption", "the title"), so the chat beside the page works on those.
  const [opened, setOpened] = useState<string>();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ words: string; done?: boolean; at: number }>();
  // While the show-how plays, the words it types and the versions it picks show on the page for a moment: never in the
  // history, never saved, and gone when it ends.
  const [demo, setDemo] = useState<string>();
  // A new revision comes from the reviewer's own save or from the agents; the words on the page become it.
  const [seen, setSeen] = useState(item.revision);
  const [saving, setSaving] = useState(false);
  if (seen !== item.revision) {
    setSeen(item.revision);
    history.replace({ text: item.content.text, title: item.content.title ?? "" });
    if (!saving) setToast({ words: `${author.name} wrote a new version.`, at: item.revision });
    setSaving(false);
  }
  const pending = item.status === "pending_approval";
  const person = personPosts(item);
  const ready = readyToPost(item);
  const now = useNow();
  const editable = canEditCopy(item);
  const submission = item.kind === "directory-listing" || item.kind === "product-launch";
  const dirty = text !== item.content.text || title !== (item.content.title ?? "");
  const shown = useMemo(() => ({ ...item, content: { ...item.content, text: demo ?? text, ...(title || item.content.title ? { title } : {}) } }),
    [item, text, title, demo]);
  const budget = characterBudget(shown);
  const titles = titleBudget(shown);
  const slides = visuals(item);
  const media = slides.length > 0 && !submission && shape !== "pull-request";
  const reply = editable && answersSomeone(shape) && shape !== "review-reply" && Boolean(item.target);
  const name = wordsName(item, shape);
  const back = from === "approvals" ? { href: approvalsPath(), label: "Approvals" } : { href: campaignPath(campaign.id), label: campaign.name };
  const when = now === null ? "" : publicationWhen(item, now, false, footTime);
  const zone = useMemo(() => (now === null ? "" : zoneName()), [now]);
  const slideName = (index: number) => slides.length > 1 ? `slide ${index + 1}` : "the image";
  const tags: TagOffer | undefined = tagged.has(item.platform) && !submission && !reply ? { suggested: hashtags, limit: hashtagLimits[item.platform] } : undefined;

  // The chat beside the editor works on what the page has open: the words, a reply, or the slide picked.
  const about = draftAboutPrefix(item);
  const only = (part: string) => about.replace(/\nWhat should change:\]$/, `\n(Only ${part}.)\nWhat should change:]`);
  const whole = !opened || opened === `the ${name.toLowerCase()}` || opened === "the post";
  const label = picking ? (slides.length > 1 ? `Slide ${slide + 1}` : "Image") : reply ? "Reply"
    : whole ? name : opened.replace(/^the /, "").replace(/^./, (letter) => letter.toUpperCase());
  const prefix = picking ? only(`${slideName(slide)} of the post’s media`) : reply || whole ? about : only(opened);
  useChatScope(campaign.name);
  useChatEditing(editable ? {
    line: reply ? `Replying · ${kindLine(item, shape)}` : `Editing ${label.toLowerCase()} · ${shapeLabel(item)} on ${platformName(item.platform)}`,
    label, prefix,
  } : undefined);

  // Leaving with changed words asks first, as any editor does.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ⌘Z and ⇧⌘Z undo and redo the page's changes; inside a box the box's own undo goes first.
  const { undo, redo } = history;
  useEffect(() => {
    if (!editable) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      if ((event.target as HTMLElement | null)?.closest("textarea, input, select, [contenteditable]")) return;
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [editable, undo, redo]);

  // A note fades after a few seconds.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const say = (words: string, done = true) => setToast({ words, done, at: Date.now() });
  const form = (sent: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ revision: String(item.revision), schedule_version: String(item.scheduleVersion),
      status: item.status, ...sent })) data.set(key, value);
    return data;
  };
  const changed = () => ({ text: submission ? tidySubmission(text) : text, ...(title || item.content.title ? { title } : {}) });
  const reach = (data: FormData) => updateCampaignPublicationAction(campaign.id, item.id, {}, data)
    .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));

  /** "I posted it" or a skip, from the steps to post it. A skipped draft is gone, so the page goes back. */
  function tell(sent: Record<string, string>) {
    setError("");
    start(async () => {
      const outcome = await reach(form(sent));
      if (outcome.error) return setError(outcome.error);
      if (sent.operation === "delete") return router.push(back.href);
      say(`${youPosted()} ${(outcome.message ?? "").replace(/^Thanks\. /, "")}`.trim());
      router.refresh();
    });
  }

  /** Save: the words become the next revision, still waiting for approval, and the page stays open on them. */
  function save() {
    setError("");
    setSaving(true);
    start(async () => {
      const outcome = await reach(form({ operation: "edit", ...changed() }));
      if (outcome.error) {
        setSaving(false);
        return setError(outcome.error);
      }
      say(pending ? "Saved. It waits for your approval." : "Saved.");
      router.refresh();
    });
  }

  /** Approve: the yes for the words on the page. Changed words are saved first, in the same step. Then back to the list. */
  function approve() {
    setError("");
    setSaving(true);
    start(async () => {
      const outcome = await reach(form(dirty ? { operation: "edit-approve", ...changed() } : { operation: "approve" }));
      if (outcome.error) {
        setSaving(false);
        return setError(outcome.error);
      }
      say(approvedLine(shown, Date.now()).replace(/^Approved\. /, "Approved · "));
      window.setTimeout(() => {
        router.push(back.href);
        router.refresh();
      }, 1800);
    });
  }

  /** Hands a request to the chat beside the page, which sends it at once about what the page has open. */
  function send(request: string, topic?: { label: string; prefix: string }) {
    ask?.({ ...(topic ?? { label, prefix }), text: request, send: true });
  }
  /** Opens the chat on what the page has open, ready for the reviewer's own words. */
  const askAbout = (topic?: { label: string; prefix: string }) => ask?.(topic ?? { label, prefix });
  const slideTopic = (index: number) => ({ label: slides.length > 1 ? `Slide ${index + 1}` : "Image", prefix: only(`${slideName(index)} of the post’s media`) });
  const wordsTopic = (words: string) => ({ label: words === `the ${name.toLowerCase()}` ? name : words.replace(/^the /, "").replace(/^./, (letter) => letter.toUpperCase()),
    prefix: words === `the ${name.toLowerCase()}` ? about : only(words) });

  const tools = (words: WordsTools) => <WritingTools words={words} tags={tags} onAsk={ask ? () => askAbout(wordsTopic(words.label)) : undefined} />;
  const focus = (words: string) => {
    setPicking(false);
    setOpened(words);
  };
  const setText = (next: string) => history.change({ text: next, title });
  const setTitle = (next: string) => history.change({ text, title: next });
  const pick = (index: number) => {
    setSlide(index);
    setPicking(true);
  };

  const direct = now === null || approvesOnCard(shown, now);
  const blocked = busy || Boolean(budget?.over || titles?.over) || (!text.trim() && !slides.length);
  const look = reply ? "reply" : item.kind === "product-launch" ? "launch" : submission ? "listing" : shape === "pull-request" ? "pull-request"
    : shape === "newsletter" ? "email" : shape === "article" ? "blog" : item.platform;
  const account = submission || shape === "pull-request" ? platformName(item.platform)
    : item.account.displayName || item.account.handle || platformName(item.platform);

  let canvas: ReactNode;
  if (reply) {
    const requests = requestsFor[shape] ?? replyRequests;
    canvas = <ReplyCanvas item={shown} text={text} setText={setText} budget={budget} onAsk={ask ? () => askAbout() : undefined}
      onFocus={() => focus("the reply")}
      chips={ask && requests.map((request) => <button key={request.label} type="button" className="rc-hint" onClick={() => send(request.ask)}>
        {request.label}</button>)} />;
  } else if (submission && editable) {
    canvas = <SubmissionCanvas item={item} title={title} text={text} onChange={history.change} tools={tools} focus={focus} />;
  } else {
    const overlay = editable && ask ? (index: number) => <div className="de-photo-acts">
      <button type="button" className="de-photo-replace" onClick={() => send(`Replace the photo on ${slideName(index)} with a new one`, slideTopic(index))}>
        Replace photo</button>
      <button type="button" className="de-photo-ask" onClick={() => { pick(index); askAbout(slideTopic(index)); }}>Edit with OMA</button>
    </div> : undefined;
    canvas = <NativePreview item={shown} full edit={editable ? { setText, setTitle, tools, focus } : undefined}
      slide={media ? { index: slide, pick, overlay } : undefined} />;
  }

  const headline = nameOf(shown, shape);
  return (
    <div className="de" data-editable={editable || undefined}>
      <header className="de-bar">
        <Link className="de-icon" href={back.href} aria-label={`Back to ${back.label}`} title={`Back to ${back.label}`}>
          <ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></Link>
        {editable && <>
          <button type="button" className="de-icon" aria-label="Undo" title="Undo" disabled={!history.past.length || busy}
            onClick={history.undo}><Undo2 size={18} strokeWidth={1.8} aria-hidden="true" /></button>
          <button type="button" className="de-icon" aria-label="Redo" title="Redo" disabled={!history.future.length || busy}
            onClick={history.redo}><Redo2 size={18} strokeWidth={1.8} aria-hidden="true" /></button>
        </>}
        <p className="de-title" title={`${headline} · ${kindLine(item, shape)}`}>
          <span className="de-title-name">{headline}</span>
          <span className="de-title-kind">{kindLine(item, shape)}</span>
          {!pending && <span className="de-pill" data-status={item.status}>{statusLabel(item)}</span>}
        </p>
        {editable && <button type="button" className="de-save" disabled={blocked || !dirty} onClick={save}>
          {busy && saving ? "Saving…" : "Save"}</button>}
        {pending && (direct
          ? <button type="button" className="de-approve" disabled={blocked} onClick={approve}>{isLaunchFilm(item) ? filmYes : "Approve"}</button>
          : <Link className="de-approve" href={approvalPath(campaign.id, item.id)} title="It has a question left: answer it in Approvals">Approve</Link>)}
        <DeletePublication campaignId={campaign.id} publication={item} verb={pending ? "Delete" : "Cancel"} icon className="de-icon de-delete"
          onDone={() => router.push(back.href)} onError={setError} />
      </header>

      {error && <p className="ds-problem de-problem" role="alert">{error}</p>}
      {pending && person && <p className="ap-note de-note">{youPostWhy(item)}</p>}

      <div className="de-canvas" data-look={look} data-shape={shape} data-picking={picking || undefined}
        style={{ "--de-width": `${lookWidths[look] ?? 600}px` } as CSSProperties}>
        <div className="de-sheet">{canvas}</div>
        {editable && !reply && <Adds item={item} shape={shape} media={media} tags={tags} text={text} setText={setText}
          onAsk={ask ? (request) => send(request) : undefined} />}
        {media && <Strip item={item} slide={slide} picking={picking} pick={pick}
          onAdd={editable && ask && pictured.has(item.platform) ? () => send(slides.length > 1 ? "Add one more slide to the carousel" : "Add one more picture to the post") : undefined} />}
        {item.rationale && editable && !reply && <p className="de-why"><BadgeCheck size={14} strokeWidth={1.8} aria-hidden="true" /><span>{firstSentence(item.rationale)}</span></p>}
        {ready && <YouPost item={item} text={text} busy={busy} dirty={dirty} now={now} run={tell} />}
      </div>

      <footer className="de-foot">
        <span className="de-where">
          <PlatformMark platform={item.platform} size={14} /><strong>{account}</strong>
          <i className="de-dot" data-tint={campaignTone(campaign)} aria-hidden="true" /><span>{campaign.name}</span>
        </span>
        {when && <span className="de-when" title={zone || undefined} suppressHydrationWarning>
          <Clock size={14} strokeWidth={1.8} aria-hidden="true" />{when}</span>}
        {editable && <EditGuide ready demo={!reply && !submission && shape !== "pull-request" ? { words: text, show: setDemo } : undefined} />}
      </footer>

      {toast && <p key={toast.at} className="ds-notice de-toast" role="status">
        {toast.done && <Check size={16} strokeWidth={2.4} aria-hidden="true" />}{toast.words}</p>}
    </div>
  );
}

/** The small dashed buttons a platform's composer has under a post: add a hashtag, or ask OMA for a picture. */
function Adds({ item, shape, media, tags, text, setText, onAsk }: {
  item: CampaignPublication; shape: DraftShape; media: boolean; tags?: TagOffer; text: string; setText: (text: string) => void;
  onAsk?: (request: string) => void;
}) {
  const [adding, setAdding] = useState<string>();
  const picture = !media && onAsk && pictured.has(item.platform) && (shape === "post" || shape === "thread");
  const hashtag = tags && item.platform !== "instagram" && (shape === "post" || shape === "thread" || shape === "video");
  if (!picture && !hashtag) return null;
  const lower = text.toLowerCase();
  const offered = (tags?.suggested ?? []).filter((tag) => !lower.includes(tag.toLowerCase())).slice(0, 3);
  const add = (typed: string) => {
    const tag = cleanTag(typed);
    if (tag) setText(withTag(text, tag));
    setAdding(undefined);
  };
  return <div className="de-adds">
    {hashtag && (adding !== undefined
      ? <input className="de-add-input" aria-label="New hashtag" autoFocus value={adding} placeholder="#hashtag"
        onChange={(event) => setAdding(event.target.value)} onBlur={() => add(adding)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(adding);
          } else if (event.key === "Escape") setAdding(undefined);
        }} />
      : <button type="button" className="de-add" onClick={() => setAdding("")}>+ Add hashtag</button>)}
    {hashtag && adding === undefined && offered.map((tag) => <button key={tag} type="button" className="de-add de-add-tag"
      onClick={() => setText(withTag(text, tag))}>{tag}</button>)}
    {picture && <button type="button" className="de-add" onClick={() => onAsk?.("Make an image for this post")}>+ Add image</button>}
  </div>;
}

/** The post's pictures in a strip under it, the one shown ringed; a click shows that one, and the last tile asks for one more. */
function Strip({ item, slide, picking, pick, onAdd }: {
  item: CampaignPublication; slide: number; picking: boolean; pick: (index: number) => void; onAdd?: () => void;
}) {
  const slides = visuals(item);
  const keys = slides.map((picture) => picture.assetId + picture.url);
  // A picture that arrives with a new revision grows into its place; the ones already there stay still.
  const [known] = useState(() => new Set(keys));
  if (slides.length < 2 && !onAdd) return null;
  return <div className="de-strip" role="radiogroup" aria-label={slides.length > 1 ? "Slides" : "Pictures"} data-picking={picking || undefined}>
    {slides.map((picture, index) => <button key={keys[index]} type="button" role="radio" aria-checked={slide === index}
      className="de-tile" data-new={known.has(keys[index]) ? undefined : ""} aria-label={`Slide ${index + 1}`} onClick={() => pick(index)}>
      <span className="de-thumb"><Visual media={picture} /></span><span className="de-num">{index + 1}</span>
    </button>)}
    {onAdd && <button type="button" className="de-tile de-tile-add" onClick={onAdd}>
      <span className="de-thumb"><Plus size={18} strokeWidth={1.6} aria-hidden="true" /></span><span className="de-num">Add</span></button>}
  </div>;
}

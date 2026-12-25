/**
 * A draft's own editor, beside the campaign's chat: the draft drawn the way its platform shows it, changed in place.
 * Across the top: back, undo and redo, what the draft is, then Save, Approve and Delete. A click on any words opens them
 * with the platform's writing tools under them (hashtags, mentions, emoji, Ask OMA); a post's pictures and videos sit in
 * a strip under it, where each can be replaced, moved, taken out or added to from the campaign's files or the owner's
 * computer; and a reply is written in an open box under the comment it answers. Along the bottom: where it goes, its
 * campaign and when it goes out. Saving makes the page the next revision, still waiting for approval; Approve sends the
 * yes for exactly what is on it, saving first when it changed.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { BadgeCheck, Check, ChevronLeft, Clock, Redo2, Undo2 } from "lucide-react";

import { approvedLine, approvesOnCard, publicationWhen } from "@/app/(console)/(workspace)/approvals/queue";
import { DeletePublication } from "@/app/(console)/(workspace)/approvals/delete-publication";
import { YouPost } from "@/app/(console)/(workspace)/approvals/you-post";
import { linkPostFileAction } from "@/app/actions/post-media";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { useAskOma, useChatEditing, useChatScope } from "@/components/ask-oma";
import { WritingTools, withTag, type TagOffer } from "@/components/draft-tools";
import { EditGuide } from "@/components/edit-guide";
import { MediaPicker, type MediaPick } from "@/components/media-picker";
import { MediaStrip } from "@/components/media-strip";
import { NativePreview, PlatformMark, characterBudget, titleBudget, type WordsTools } from "@/components/native-preview";
import { visuals } from "@/components/native/parts";
import { canEditCopy } from "@/components/publication-editor";
import { ReplyCanvas } from "@/components/reply-canvas";
import { SubmissionCanvas } from "@/components/submission-canvas";
import { useNow } from "@/components/use-now";
import { cleanTag, hashtagLimits } from "@/lib/caption-tags";
import { campaignTone } from "@/lib/campaign-tone";
import { approvalPath, approvalsPath, campaignPath } from "@/lib/console-links";
import { draftAboutPrefix } from "@/lib/draft-chat";
import { answersSomeone, communityName, draftHeadline, draftShape, shapeLabel, shapeWord, shortText, type DraftShape } from "@/lib/draft-identity";
import { filmSaveYes, filmYes, isLaunchFilm } from "@/lib/launch-film";
import { plainWords } from "@/lib/email-html";
import { lookOf, lookWidth } from "@/lib/look-width";
import {
  addMedia, kindsLine, mediaNoun, mediaRoom, mediaRule, mediaToSave, moveMedia, ownMedia, removeMedia, replaceMedia, ruleLine, sameMedia, setCover, type LinkedFile,
  type PostMedia,
} from "@/lib/post-media";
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

type Draft = { text: string; title: string; media: PostMedia[] };
const sameDraft = (left: Draft, right: Draft) => left.text === right.text && left.title === right.title && sameMedia(left.media, right.media);

/**
 * The words and media on the page with their undo and redo. Typing in one go (changes less than a moment apart) is one step, so
 * Undo takes back a phrase rather than a letter.
 */
function useHistory(first: Draft) {
  const [state, setState] = useState({ past: [] as Draft[], now: first, future: [] as Draft[], at: 0 });
  const change = useCallback((how: (now: Draft) => Draft) => setState((current) => {
    const next = how(current.now);
    if (sameDraft(next, current.now)) return current;
    // A picture put in or taken out is a step of its own.
    const typing = sameMedia(next.media, current.now.media);
    const at = typing ? Date.now() : 0;
    const past = typing && at - current.at < 900 && current.past.length ? current.past : [...current.past, current.now].slice(-80);
    return { past, now: next, future: [], at };
  }), []);
  const undo = useCallback(() => setState((current) => current.past.length
    ? { past: current.past.slice(0, -1), now: current.past[current.past.length - 1], future: [current.now, ...current.future], at: 0 } : current), []);
  const redo = useCallback(() => setState((current) => current.future.length
    ? { past: [...current.past, current.now], now: current.future[0], future: current.future.slice(1), at: 0 } : current), []);
  /** Words that come from outside (a new revision): the page shows them, and Undo can still go back. */
  const replace = useCallback((next: Draft) => setState((current) => sameDraft(next, current.now)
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
  const history = useHistory({ text: item.content.text, title: item.content.title ?? "", media: item.content.media });
  const { text, title } = history.now;
  // The links to the post's own files are signed and run out, so each refresh of the page brings new ones.
  const media = useMemo(() => history.now.media.map((each) => item.content.media.find(({ assetId }) => assetId === each.assetId) ?? each),
    [history.now.media, item.content.media]);
  const [picker, setPicker] = useState<MediaPick>();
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
    history.replace({ text: item.content.text, title: item.content.title ?? "", media: item.content.media });
    // What was being picked was for the version before this one.
    setPicker(undefined);
    if (!saving) setToast({ words: `${author.name} wrote a new version.`, at: item.revision });
    setSaving(false);
  }
  const pending = item.status === "pending_approval";
  const person = personPosts(item);
  const ready = readyToPost(item);
  const now = useNow();
  const editable = canEditCopy(item);
  const submission = item.kind === "directory-listing" || item.kind === "product-launch";
  const mediaChanged = !sameMedia(media, item.content.media);
  const dirty = text !== item.content.text || title !== (item.content.title ?? "") || mediaChanged;
  const shown = useMemo(() => ({ ...item, content: { ...item.content, media, text: demo ?? text, ...(title || item.content.title ? { title } : {}) } }),
    [item, text, title, media, demo]);
  const budget = characterBudget(shown);
  const titles = titleBudget(shown);
  const slides = visuals(shown);
  const rule = editable ? mediaRule(item) : undefined;
  const room = mediaRoom(rule, media);
  const showsMedia = ownMedia(media).length > 0 && !submission && shape !== "pull-request" && shape !== "profile";
  const reply = editable && answersSomeone(shape) && shape !== "review-reply" && Boolean(item.target);
  const name = wordsName(item, shape);
  const back = from === "approvals" ? { href: approvalsPath(), label: "Approvals" } : { href: campaignPath(campaign.id), label: campaign.name };
  const when = now === null ? "" : publicationWhen(item, now, false, footTime);
  const zone = useMemo(() => (now === null ? "" : zoneName()), [now]);
  const slideName = (index: number) => slides.length > 1 ? `slide ${index + 1}` : slides[0]?.kind === "video" ? "the video" : "the image";
  const tags: TagOffer | undefined = tagged.has(item.platform) && !submission && !reply ? { suggested: hashtags, limit: hashtagLimits[item.platform] } : undefined;

  // The chat beside the editor works on what the page has open: the words, a reply, or the slide picked.
  const about = draftAboutPrefix(item);
  const only = (part: string) => about.replace(/\nWhat should change:\]$/, `\n(Only ${part}.)\nWhat should change:]`);
  const whole = !opened || opened === `the ${name.toLowerCase()}` || opened === "the post";
  const alone = slides[0]?.kind === "video" ? "Video" : "Image";
  const label = picking ? (slides.length > 1 ? `Slide ${slide + 1}` : alone) : reply ? "Reply"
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
  const changed = () => ({ text: submission ? tidySubmission(text) : text, ...(title || item.content.title ? { title } : {}),
    ...(mediaChanged && { media: JSON.stringify(mediaToSave(media)) }) });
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
  const slideTopic = (index: number) => ({ label: slides.length > 1 ? `Slide ${index + 1}` : alone, prefix: only(`${slideName(index)} of the post’s media`) });
  const wordsTopic = (words: string) => ({ label: words === `the ${name.toLowerCase()}` ? name : words.replace(/^the /, "").replace(/^./, (letter) => letter.toUpperCase()),
    prefix: words === `the ${name.toLowerCase()}` ? about : only(words) });

  const tools = (words: WordsTools) => <WritingTools words={words} tags={tags} onAsk={ask ? () => askAbout(wordsTopic(words.label)) : undefined} />;
  const focus = (words: string) => {
    setPicking(false);
    setOpened(words);
  };
  const change = (next: Partial<Draft>) => history.change((now) => ({ ...now, ...next }));
  const setText = (next: string) => change({ text: next });
  const setTitle = (next: string) => change({ title: next });
  const pick = (index: number) => {
    setSlide(index);
    setPicking(true);
  };
  // Made on what the page has when it happens: an upload can take a while, and the page may have changed since.
  const put = (how: (now: PostMedia[]) => PostMedia[], at?: number) => {
    history.change((now) => ({ ...now, media: how(now.media) }));
    if (at !== undefined) setSlide(Math.max(0, at));
    return undefined;
  };
  const takes = rule && ruleLine(item.platform, rule);
  const linked = (use: (file: LinkedFile) => void) => rule?.link && { link: { use,
    hint: `${platformName(item.platform)} only fetches files from the website you verified in its app, so put the file there first.` } };
  /** Opens the picker for one more item, for one in another's place, or for the video's cover. */
  const addOne = () => setPicker({ title: `Add ${kindsLine(room)}`, line: takes, kinds: room, use: (file) => put((now) => addMedia(now, file), ownMedia(media).length),
    ...linked((file) => put((now) => addMedia(now, file), ownMedia(media).length)),
    ...(ask && { ask: () => send(slides.length > 1 ? "Add one more slide to the carousel" : slides.length ? "Add one more picture to the post"
      : room.includes("image") ? "Make an image for this post" : "Make a video for this post") }) });
  const replaceOne = (one: PostMedia) => {
    const index = Math.max(0, slides.findIndex(({ assetId }) => assetId === one.assetId));
    setPicker({ title: `Replace the ${mediaNoun(one.kind)}`, line: takes, kinds: mediaRoom(rule, media, one.assetId), use: (file) => put((now) => replaceMedia(now, one.assetId, file)),
      ...linked((file) => put((now) => replaceMedia(now, one.assetId, file))),
      ...(ask && { ask: () => one.kind === "document" ? send("Replace the document with a new one", { label: "Document", prefix: only("the post’s document") })
        : send(`Replace ${slides.length > 1 ? `the ${mediaNoun(one.kind)} on ${slideName(index)}` : slideName(index)} with a new one`, slideTopic(index)) }) });
  };
  const changeCover = (what: "pick" | "remove") => what === "remove" ? put((now) => setCover(now)) : setPicker({ title: "Pick a cover",
    line: `The picture ${platformName(item.platform)} shows before the video plays.`, kinds: ["image"], use: (file) => put((now) => setCover(now, file)),
    ...(ask && { ask: () => send("Make a cover for the video", { label: "Cover", prefix: only("the video’s cover") }) }) });
  /** A launch or listing form takes a picture as a public link, so the one picked gets one. */
  const pickLink = (name: string, set: (url: string) => void) => setPicker({ title: name, line: "The form takes a link, so the picture goes online when you pick it.",
    kinds: ["image"], use: async (file) => {
      const link = await linkPostFileAction(campaign.id, { name: file.name, version: file.version, file: file.file }).catch(() => ({ ok: false as const, message: "Couldn’t reach OMA. Try again." }));
      if (!link.ok) return link.message;
      set(link.data);
      return undefined;
    } });

  const direct = now === null || approvesOnCard(shown, now);
  const blocked = busy || Boolean(budget?.over || titles?.over) || (!text.trim() && !slides.length);
  const look = reply ? "reply" : lookOf(item);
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
    canvas = <SubmissionCanvas item={item} title={title} text={text} onChange={change} tools={tools} focus={focus} pickLink={pickLink} />;
  } else {
    const overlay = rule ? (index: number) => <div className="de-photo-acts">
      <button type="button" className="de-photo-replace" onClick={() => { pick(index); replaceOne(slides[index]); }}>
        Replace {slides[index]?.kind === "video" ? "video" : "photo"}</button>
      {ask && <button type="button" className="de-photo-ask" onClick={() => { pick(index); askAbout(slideTopic(index)); }}>Edit with OMA</button>}
    </div> : undefined;
    canvas = <NativePreview item={shown} full edit={editable ? { setText, setTitle, tools, focus } : undefined}
      slide={showsMedia ? { index: slide, pick, overlay } : undefined} />;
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
          ? <button type="button" className="de-approve" disabled={blocked} onClick={approve}>{!isLaunchFilm(item) ? "Approve" : dirty ? filmSaveYes : filmYes}</button>
          : <Link className="de-approve" href={approvalPath(campaign.id, item.id)} title="It has a question left: answer it in Approvals">Approve</Link>)}
        <DeletePublication campaignId={campaign.id} publication={item} verb={pending ? "Delete" : "Cancel"} icon className="de-icon de-delete"
          onDone={() => router.push(back.href)} onError={setError} />
      </header>

      {error && <p className="ds-problem de-problem" role="alert">{error}</p>}
      {pending && person && <p className="ap-note de-note">{youPostWhy(item)}</p>}

      <div className="de-canvas" data-look={look} data-shape={shape} data-picking={picking || undefined}
        style={{ "--de-width": `${lookWidth(look)}px` } as CSSProperties}>
        <div className="de-sheet">{canvas}</div>
        {(showsMedia || room.length > 0) && <MediaStrip media={media} slides={slides} slide={slide} picking={picking} pick={pick} room={room} cover={Boolean(rule?.cover)}
          {...(rule && { onAdd: addOne, onReplace: replaceOne, onCover: changeCover, onMove: (one, by) => put((now) => moveMedia(now, one.assetId, by), slide + by),
            onRemove: (one) => put((now) => removeMedia(now, one.assetId), Math.min(slide, ownMedia(media).length - 2)),
            ...(ask && { onAsk: (index: number) => { pick(index); askAbout(slides.length ? slideTopic(index) : undefined); } }) })} />}
        {editable && !reply && <Adds item={item} shape={shape} tags={tags} text={text} setText={setText} />}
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

      {picker && <MediaPicker campaign={campaign.id} post={item.id} pick={picker} media={media} onClose={() => setPicker(undefined)} />}

      {toast && <p key={toast.at} className="ds-notice de-toast" role="status">
        {toast.done && <Check size={16} strokeWidth={2.4} aria-hidden="true" />}{toast.words}</p>}
    </div>
  );
}

/** The small dashed buttons a platform's composer has under a post, which add a hashtag. */
function Adds({ item, shape, tags, text, setText }: {
  item: CampaignPublication; shape: DraftShape; tags?: TagOffer; text: string; setText: (text: string) => void;
}) {
  const [adding, setAdding] = useState<string>();
  const hashtag = tags && item.platform !== "instagram" && (shape === "post" || shape === "thread" || shape === "video");
  if (!hashtag) return null;
  const lower = text.toLowerCase();
  const offered = (tags?.suggested ?? []).filter((tag) => !lower.includes(tag.toLowerCase())).slice(0, 3);
  const add = (typed: string) => {
    const tag = cleanTag(typed);
    if (tag) setText(withTag(text, tag));
    setAdding(undefined);
  };
  return <div className="de-adds">
    {adding !== undefined
      ? <input className="de-add-input" aria-label="New hashtag" autoFocus value={adding} placeholder="#hashtag"
        onChange={(event) => setAdding(event.target.value)} onBlur={() => add(adding)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(adding);
          } else if (event.key === "Escape") setAdding(undefined);
        }} />
      : <button type="button" className="de-add" onClick={() => setAdding("")}>+ Add hashtag</button>}
    {adding === undefined && offered.map((tag) => <button key={tag} type="button" className="de-add de-add-tag"
      onClick={() => setText(withTag(text, tag))}>{tag}</button>)}
  </div>;
}

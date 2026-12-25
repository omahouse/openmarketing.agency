/**
 * A draft drawn the way its platform shows it: a post, a thread or a video; a comment under the post it answers or a
 * reply under the comment it answers; a message in its channel; an email, a blog article or docs page, a directory
 * listing, or a product launch drawn as its board's own submission form. In the draft editor the words can be changed
 * in place.
 */

"use client";

import type { ReactNode } from "react";

import { LaunchPreview, ProductHuntTile } from "@/components/launch-preview";
import { blogs, docsPage, draftShape, firstComment, newsletters, threadParts } from "@/lib/draft-identity";
import { FeedLook } from "./native/feeds";
import { InstagramLook } from "./native/instagram";
import { MicroblogLook } from "./native/microblog";
import { PageEditLook } from "./native/page-edit";
import { livePageEdit } from "@/lib/page-edit";
import { BlogLook, EmailLook, EmailTile, GenericLook, ListingLook, ListingTile, PinterestLook, ProfileLook, ReviewReplyLook } from "./native/pages";
import { PullRequestLook, PullRequestTile } from "./native/pull-request";
import { Whole, linkPattern, type DraftEdit, type Item, type PickedSlide } from "./native/parts";
import { RedditLook } from "./native/reddit";
import { ChatLook, HackerNewsLook } from "./native/talk";
import { VideoLook } from "./native/video";

export { PlatformMark } from "./native/mark";
export type { DraftEdit, PickedSlide, WordsTools } from "./native/parts";

const submissions = new Set(["directory-listing", "product-launch"]);

/** How long a post may be on its platform (schemas/platform-rules.json in oma-agent); X's 280 is its free limit. */
const postLimits: Record<string, number> = { x: 280, twitter: 280, linkedin: 3000, instagram: 2200, threads: 500, bluesky: 300,
  discord: 2000, reddit: 40000, facebook: 63206, tiktok: 2200, youtube: 5000, pinterest: 500, telegram: 4096, whatsapp: 4096,
  "google-business-profile": 1500 };
const replyLimits: Record<string, number> = { ...postLimits, linkedin: 1250, facebook: 8000, reddit: 10000, youtube: 10000,
  "google-business-profile": 4096 };
const titleLimits: Record<string, number> = { reddit: 300, youtube: 100, pinterest: 100 };

/** Characters as the platform counts them; X counts every link as 23. */
function counted(platform: string, text: string) {
  return platform === "x" || platform === "twitter"
    ? [...text.replace(linkPattern, "")].length + (text.match(linkPattern)?.length ?? 0) * 23
    : [...text].length;
}

/**
 * How much of its platform's limit a draft uses. A thread counts post by post, against the limit for one post. A post
 * with a first comment counts by itself, until the comment is over its own limit.
 */
export function characterBudget({ platform, kind, content }: Pick<Item, "platform" | "kind" | "content">) {
  const limit = submissions.has(kind) ? undefined : (kind === "reply" ? replyLimits : postLimits)[platform];
  if (!limit) return undefined;
  const own = firstComment({ platform, kind, content });
  if (own) {
    const [post, comment] = [own.post, own.comment].map((part) => counted(platform, part.trim()));
    const most = replyLimits[platform];
    return comment > most && post <= limit ? { used: comment, limit: most, over: true, parts: [post, comment] }
      : { used: post, limit, over: post > limit, parts: [post, comment] };
  }
  const parts = threadParts(content.text).map((part) => counted(platform, part.trim()));
  const used = Math.max(...parts);
  return { used, limit, over: parts.some((part) => part > limit), parts };
}

/** How much of its platform's title limit a draft's title uses, where the platform has titles. */
export function titleBudget({ platform, kind, content }: Pick<Item, "platform" | "kind" | "content">) {
  const limit = kind === "post" ? titleLimits[platform] : undefined;
  if (!limit) return undefined;
  const used = [...(content.title ?? "")].length;
  return { used, limit, over: used > limit };
}

const looks: Record<string, (props: { item: Item; edit?: DraftEdit; full?: boolean; slide?: PickedSlide }) => ReactNode> = {
  x: MicroblogLook, twitter: MicroblogLook, threads: MicroblogLook, bluesky: MicroblogLook, mastodon: MicroblogLook,
  reddit: RedditLook,
  linkedin: (props) => <FeedLook {...props} app="linkedin" />, facebook: (props) => <FeedLook {...props} app="facebook" />,
  instagram: InstagramLook, youtube: VideoLook, tiktok: VideoLook,
  "hacker-news": HackerNewsLook, hackernews: HackerNewsLook, hn: HackerNewsLook,
  discord: ChatLook, slack: ChatLook, telegram: ChatLook, whatsapp: ChatLook,
  pinterest: PinterestLook, "google-business-profile": ReviewReplyLook,
};

/** Which look a draft gets, so a page can say "Preview on LinkedIn" or fall back to the exact text. */
export function previewKind({ platform, kind }: Pick<Item, "platform" | "kind">) {
  if (submissions.has(kind)) return "listing";
  if (kind === "pull-request") return "pull-request";
  if (kind === "profile-update") return "profile";
  if (newsletters.has(platform)) return "email";
  if (blogs.has(platform) || docsPage({ platform, kind })) return "blog";
  return looks[platform] ? platform : "generic";
}

/** Whether the draft editor can change this draft's words in place, inside its platform's look. */
export function editsInPlace(item: Pick<Item, "platform" | "kind">) {
  const kind = previewKind(item);
  return kind !== "listing" && kind !== "pull-request" && kind !== "profile";
}

/**
 * The draft the way it will look where it goes out. With `edit`, its words can be clicked and changed; `full` draws
 * the platform's own bars around it, as the draft editor does; `slide` opens a carousel on the slide the editor picked.
 * `tile` is for a card on a board: a page of its own (a listing, an email, a pull request, a Product Hunt launch) is
 * drawn there as its short version, not whole. `whole` is for reading it in full: nothing of its own copy is folded.
 */
export function NativePreview({ whole = false, ...look }: LookProps & { whole?: boolean }) {
  return <Whole value={whole}><DraftLook {...look} /></Whole>;
}

type LookProps = { item: Item; edit?: DraftEdit; full?: boolean; slide?: PickedSlide; tile?: boolean };

function DraftLook({ item, edit, full, slide, tile }: LookProps) {
  const kind = previewKind(item);
  if (tile) {
    if (item.kind === "product-launch" && item.platform === "product-hunt") return <ProductHuntTile item={item} />;
    if (kind === "listing" && item.kind !== "product-launch") return <ListingTile item={item} />;
    if (kind === "pull-request") return <PullRequestTile item={item} />;
    if (kind === "email") return <EmailTile item={item} />;
  }
  if (item.kind === "product-launch") return <LaunchPreview item={item} />;
  if (kind === "listing") return <ListingLook item={item} />;
  if (kind === "pull-request") return <PullRequestLook item={item} edit={edit} />;
  if (kind === "profile") return <ProfileLook item={item} edit={edit} />;
  if (kind === "email") return <EmailLook item={item} edit={edit} />;
  if (kind === "blog") return livePageEdit(item) ? <PageEditLook item={item} edit={edit} /> : <BlogLook item={item} edit={edit} />;
  if (draftShape(item) === "review-reply") return <ReviewReplyLook item={item} edit={edit} />;
  const Look = looks[kind] ?? GenericLook;
  return <Look item={item} edit={edit} full={full} slide={slide} />;
}

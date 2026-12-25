/**
 * LinkedIn and Facebook: a feed card for a post, with the first comment OMA adds under it; for a comment, the post it
 * answers with the comment under it; for a reply, the comment it answers with the reply nested under that.
 */

"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Earth, FileText, Maximize, MessageCircle, MoreHorizontal, Plus, Repeat2, Send, Share2, ThumbsUp } from "lucide-react";

import { communityName, draftShape, firstComment, personName, threadBreak, withFirstComment } from "@/lib/draft-identity";
import { documentPost, pageCount, type DocumentPost } from "@/lib/document-pages";
import { feedLayout } from "@/lib/picture-frame";
import { Face, Folded, Icon, Media, OtherFace, Rich, Slides, Visual, Words, count, useAgo, visuals, who, type DraftEdit, type Item, type Target, type TheirPost } from "./parts";

type App = "linkedin" | "facebook";

function Acts({ app }: { app: App }) {
  return <footer className="np-fd-acts" aria-hidden="true">
    <Icon label="Like"><ThumbsUp size={17} /></Icon><Icon label="Comment"><MessageCircle size={17} /></Icon>
    {app === "linkedin" ? <><Icon label="Repost"><Repeat2 size={17} /></Icon><Icon label="Send"><Send size={17} /></Icon></>
      : <Icon label="Share"><Share2 size={17} /></Icon>}
  </footer>;
}

function Counts({ app, stats }: { app: App; stats?: Target["stats"] }) {
  if (!stats || (stats.score === undefined && stats.comments === undefined && stats.shares === undefined)) return null;
  const parts = [stats.comments !== undefined && `${count(stats.comments)} comments`,
    stats.shares !== undefined && `${count(stats.shares)} ${app === "linkedin" ? "reposts" : "shares"}`].filter(Boolean);
  return <div className="np-fd-counts" aria-hidden="true">
    {stats.score !== undefined && <span className="np-fd-reacts"><i data-r="like" /><i data-r="love" />{app === "linkedin" && <i data-r="clap" />}{count(stats.score)}</span>}
    <span>{parts.join(app === "linkedin" ? " • " : " · ")}</span>
  </div>;
}

/** Someone else's post, as the feed shows it. */
function Post({ app, post, platform, community }: {
  app: App; platform: string; community: string;
  post: TheirPost;
}) {
  const ago = useAgo(post.postedAt);
  const name = personName(platform, post) || "Original post";
  return <div className="np-fd-post">
    <header className="np-fd-head">
      <OtherFace name={name} avatar={post.avatar} size={app === "linkedin" ? 48 : 40} />
      <div>
        <strong>{name}{app === "facebook" && community && <span className="np-fd-in"> ▸ {community}</span>}</strong>
        <span>{ago || "Earlier"} · <Earth size={12} aria-hidden="true" /></span>
      </div>
      {app === "linkedin" ? <span className="np-fd-follow" aria-hidden="true"><Plus size={15} />Follow</span>
        : <MoreHorizontal size={18} aria-hidden="true" className="np-fd-more" />}
    </header>
    {post.title && <p className="np-fd-title">{post.title}</p>}
    {post.text && <Folded theirs lines={4} label={app === "linkedin" ? "…more" : "See more"} className="np-fd-text"><Rich text={post.text} /></Folded>}
    <Counts app={app} stats={post.stats} />
    <Acts app={app} />
  </div>;
}

/**
 * A Facebook post with several pictures, such as a maker's set of slides. The reviewer steps through each one whole,
 * in order. The feed itself draws them as a grid; a tap opens them one by one.
 */
function FacebookSlides({ item }: { item: Item }) {
  return <>
    <Slides item={item} className="np-fd-slide" />
    <p className="np-fd-note">In the feed, Facebook shows these as a grid. A tap opens them one by one, in this order.</p>
  </>;
}

/**
 * A LinkedIn document post (a PDF carousel) as LinkedIn's viewer shows it: the title on top, one whole page at a time,
 * arrows, and "1 / 7" with a full-screen button under the page. Without pictures of its pages it shows as a file with
 * its title.
 */
function DocumentPages({ post }: { post: DocumentPost<Item["content"]["media"][number]> }) {
  const [at, setAt] = useState(0);
  const viewer = useRef<HTMLDivElement>(null);
  const { title, pages, shown } = post;
  const index = Math.min(at, Math.max(0, shown.length - 1));
  const page = shown[index];
  if (!page) {
    return <div className="np-doc np-doc-file"><FileText size={26} aria-hidden="true" />
      <span><strong>{title}</strong>{pages.length > 0 ? pageCount(pages.length) : "PDF document"}</span></div>;
  }
  return <div className="np-doc" ref={viewer}>
    <div className="np-doc-title"><strong>{title}</strong><span>{pageCount(pages.length)}</span></div>
    <div className="np-doc-page">
      <Visual key={page.assetId + page.url} media={page} className="np-doc-picture" />
      {index > 0 && <button type="button" className="np-slides-step" data-side="left" aria-label="Previous page" onClick={() => setAt(index - 1)}>
        <ChevronLeft size={16} /></button>}
      {index < shown.length - 1 && <button type="button" className="np-slides-step" data-side="right" aria-label="Next page" onClick={() => setAt(index + 1)}>
        <ChevronRight size={16} /></button>}
    </div>
    <div className="np-doc-count">{index + 1} / {shown.length}
      <button type="button" className="np-doc-full" aria-label="Full screen" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void viewer.current?.requestFullscreen?.();
      }}><Maximize size={15} aria-hidden="true" /></button></div>
  </div>;
}

/** The post's pictures, a video or a document, the way the network's feed shows them. */
function FeedMedia({ item, app }: { item: Item; app: App }) {
  const document = documentPost(item.platform, item.content.media);
  if (document) return <DocumentPages post={document} />;
  if (feedLayout(app, visuals(item).length) === "slides") return <FacebookSlides item={item} />;
  return <Media item={item} className="np-fd-media" />;
}

/** LinkedIn shows a company page's logo square and a member's photo round, whatever the picture. */
const companyPage = (item: Item) => /^urn:li:organi[sz]ation/i.test(item.account.id);

function Comment({ app, face, name, when, children, ours, author }: {
  app: App; face: ReactNode; name: string; when: string; children: ReactNode; ours?: boolean;
  /** The one who wrote the post also wrote this comment, which LinkedIn tags. */
  author?: boolean;
}) {
  return <div className="np-fd-comment" data-ours={ours || undefined}>
    {face}
    <div className="np-fd-cbody">
      <div className="np-fd-bubble">
        <span className="np-fd-cwho"><strong>{name}{author && <em className="np-fd-author">Author</em>}</strong>
          {app === "linkedin" && <MoreHorizontal size={16} aria-hidden="true" />}</span>
        {app === "linkedin" && when && <span className="np-fd-cwhen">{when}</span>}
        {children}
      </div>
      <span className="np-fd-cacts" aria-hidden="true">
        {app === "linkedin" ? <><ThumbsUp size={16} /><MessageCircle size={16} /></> : <>{when && <span>{when}</span>}Like · Reply</>}
      </span>
    </div>
  </div>;
}

export function FeedLook({ item, edit, app }: { item: Item; edit?: DraftEdit; app: App }) {
  const { target, content } = item;
  const shape = draftShape(item);
  const { name } = who(item);
  const theirAgo = useAgo(target?.postedAt);
  const community = communityName(item);
  const label = app === "linkedin" ? "LinkedIn" : "Facebook";
  const square = app === "linkedin" && companyPage(item);
  const smallFace = <Face item={item} size={app === "linkedin" ? 40 : 32} square={square} />;
  const ours = (text: string, words: string, change = edit, author = false) => <Comment app={app} name={name} author={author} ours
    when={app === "linkedin" ? "now" : "Just now"} face={smallFace}>
    <Words className="np-fd-ctext" value={text} edit={change} label={words}
      show={app === "linkedin" ? (value) => <Rich text={value} whole /> : undefined} />
  </Comment>;
  const compose = <>
    <div className="np-fd-compose" aria-hidden="true">{smallFace}
      <span>{app === "linkedin" ? "Add a comment…" : `Comment as ${name}`}</span></div>
    <span className="np-fd-sort" aria-hidden="true">Most relevant <ChevronDown size={13} /></span>
  </>;
  if (!target || shape === "post") {
    const own = firstComment(item);
    // Each is changed on its own, and a break typed into one never splits it again.
    const plain = (text: string) => text.replace(threadBreak, "\n");
    const editPost = own && edit ? { ...edit, setText: (text: string) => edit.setText(withFirstComment(plain(text), own.comment)) } : edit;
    const editComment = own && edit ? { ...edit, setText: (text: string) => edit.setText(withFirstComment(own.post, plain(text))) } : edit;
    return <article className={"np np-fd np-" + app} data-commented={own ? "" : undefined} aria-label={`Preview on ${label}`}>
      <div className="np-fd-post">
        <header className="np-fd-head">
          <Face item={item} size={app === "linkedin" ? 48 : 40} square={square} />
          <div><strong>{name}</strong><span>{app === "linkedin" ? "Now" : "Just now"} · <Earth size={12} aria-hidden="true" /></span></div>
          {app === "linkedin" ? <span className="np-fd-follow" aria-hidden="true"><Plus size={15} />Follow</span>
            : <MoreHorizontal size={18} aria-hidden="true" className="np-fd-more" />}
        </header>
        <Words className="np-fd-text" value={own ? own.post : content.text} edit={editPost} label="the post"
          show={(text) => <Folded lines={app === "linkedin" ? 3 : 5} label={app === "linkedin" ? "…more" : "See more"}><Rich text={text} /></Folded>} />
        <FeedMedia item={item} app={app} />
        <Acts app={app} />
      </div>
      {own && <div className="np-fd-comments" aria-label="First comment">
        {compose}
        {ours(own.comment, "the first comment", editComment, true)}
      </div>}
    </article>;
  }
  const answer = ours(content.text, shape === "reply" ? "the reply" : "the comment");
  const post = shape === "reply" ? target.parent : target;
  return <article className={"np np-fd np-" + app} aria-label={`Preview on ${label}`}>
    {post && <Post app={app} post={post} platform={item.platform} community={community} />}
    <div className="np-fd-comments">
      {compose}
      {shape === "reply"
        ? <Comment app={app} face={<OtherFace name={personName(item.platform, target) || "?"} avatar={target.avatar} size={app === "linkedin" ? 40 : 32} />}
          name={personName(item.platform, target) || "Comment"} when={theirAgo}>
          <p className="np-fd-ctext"><Rich text={target.text} /></p>
        </Comment>
        : null}
      {shape === "reply" ? <div className="np-fd-nested">{answer}</div> : answer}
    </div>
  </article>;
}

/**
 * A reply in the draft editor, the way the comment-reply boards draw it for every platform: the post it is under in a
 * warm card, the comment it answers, then the brand's reply in an open box with OMA's quick rewrites above it and the
 * writing tools and the platform's count below it.
 */

"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowBigUp } from "lucide-react";

import { WritingTools } from "@/components/draft-tools";
import { Face, OtherFace, Rich, count, useAgo, type Item, type TheirPost } from "@/components/native/parts";
import { useNow } from "@/components/use-now";
import { communityName, draftShape, personName } from "@/lib/draft-identity";

const microblogs = new Set(["x", "twitter", "threads", "bluesky", "mastodon"]);
const posted = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "Posted Dec 11 · 12:18 PM", in the reader's own zone once the page is alive. */
function usePosted(at: string | null | undefined) {
  const now = useNow();
  const time = at ? Date.parse(at) : NaN;
  if (now === null || !Number.isFinite(time)) return "";
  return posted.format(new Date(time)).replace(/, (?=\d{1,2}:)/, " · ");
}

function PostCard({ item, post }: { item: Item; post: TheirPost }) {
  const reddit = item.platform === "reddit";
  const community = communityName(item);
  const ago = useAgo(post.postedAt, "long");
  const when = usePosted(post.postedAt);
  const author = personName(item.platform, post);
  const meta = reddit ? [community || "Reddit", ago && `posted ${ago}`].filter(Boolean).join(" · ") : when && `Posted ${when}`;
  return <section className="rc-post" aria-label="The post it is under">
    {reddit ? <span className="rc-sub" aria-hidden="true">r/</span> : <OtherFace name={author || "Post"} avatar={post.avatar} size={36} />}
    <div className="rc-post-text">
      {meta && <p className="rc-meta">{meta}</p>}
      {post.title && <p className="rc-post-title">{post.title}</p>}
      {post.text && !(reddit && post.title) && <p className="rc-post-words"><Rich text={post.text} mentions={!reddit} /></p>}
    </div>
  </section>;
}

function Comment({ item, comment }: { item: Item; comment: NonNullable<Item["target"]> }) {
  const name = personName(item.platform, comment) || "Someone";
  const ago = useAgo(comment.postedAt, "long");
  const score = comment.stats?.score;
  return <div className="rc-row">
    <OtherFace name={name} avatar={comment.avatar} size={36} square />
    <div className="rc-comment">
      <p className="rc-who"><b>{name}</b>{ago && <span>{ago}</span>}
        {item.platform === "reddit" && score !== undefined && <span className="rc-score"><ArrowBigUp size={13} aria-hidden="true" />{count(score)}</span>}</p>
      <p className="rc-words"><Rich text={comment.text} mentions={item.platform !== "reddit"} /></p>
    </div>
  </div>;
}

export function ReplyCanvas({ item, text, setText, chips, onFocus, onAsk, budget }: {
  item: Item;
  text: string;
  setText: (text: string) => void;
  /** OMA's quick rewrites of the reply, shown beside "Replying to …". */
  chips: ReactNode;
  /** The reply box took the cursor: the chat beside the page works on the reply. */
  onFocus: () => void;
  onAsk?: () => void;
  budget?: { used: number; limit: number; over: boolean };
}) {
  const shape = draftShape(item);
  const target = item.target!;
  const comment = shape === "reply" ? target : null;
  const post = shape === "reply" ? target.parent : target;
  const them = personName(item.platform, comment ?? target) || "the post";
  const box = useRef<HTMLTextAreaElement>(null);
  const comments = post?.stats?.comments;
  // The box grows with the reply, so the whole of it is always in view.
  useLayoutEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = "0px";
    field.style.height = Math.max(field.scrollHeight, 82) + "px";
  }, [text]);

  function insert(words: string) {
    const field = box.current;
    const [from, to] = field ? [field.selectionStart, field.selectionEnd] : [text.length, text.length];
    setText(text.slice(0, from) + words + text.slice(to));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(from + words.length, from + words.length);
    });
  }

  return <div className="rc">
    {post && <PostCard item={item} post={post} />}
    {comments !== undefined && <p className="rc-count">{count(comments)} {microblogs.has(item.platform)
      ? comments === 1 ? "reply" : "replies" : comments === 1 ? "comment" : "comments"}</p>}
    <div className="rc-thread">
      {comment && <Comment item={item} comment={comment} />}
      <div className="rc-row" data-ours="">
        <Face item={item} size={36} square />
        <div className="rc-reply">
          <div className="rc-hints"><span>Replying to {them}</span>{chips}</div>
          <div className="rc-box">
            <textarea ref={box} className="rc-text" aria-label="Change the reply" value={text} rows={3} spellCheck
              onFocus={onFocus} onChange={(event) => setText(event.target.value)} />
            <WritingTools variant="bar" words={{ label: "the reply", value: text, insert, set: setText }} onAsk={onAsk}
              end={budget && <span className="rc-budget" data-over={budget.over || undefined}>{budget.used} / {budget.limit}</span>} />
          </div>
        </div>
      </div>
    </div>
  </div>;
}

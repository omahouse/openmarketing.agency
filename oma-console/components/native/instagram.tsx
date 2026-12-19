/**
 * Instagram: a photo or a carousel with its caption; a comment under the post it answers; a reply nested under the
 * comment it answers.
 */

"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Bookmark, Camera, Heart, MessageCircle, MoreHorizontal, Send } from "lucide-react";

import { draftShape, personName } from "@/lib/draft-identity";
import { instagramFrame } from "@/lib/instagram-frame";
import { Face, OtherFace, Rich, Slides, Words, count, useAgo, visuals, who, type DraftEdit, type Item, type TheirPost } from "./parts";

/**
 * The post's pictures in Instagram's frame: the first picture's own shape, kept between 4:5 and 1.91:1, which the other
 * slides take too. Until the first picture is measured, each one shows at its own shape.
 */
function Photos({ item }: { item: Item }) {
  const shown = visuals(item);
  const first = shown[0]?.kind === "image" ? shown[0].url : undefined;
  const [frame, setFrame] = useState<{ url: string; ratio: number }>();
  useEffect(() => {
    if (!first) return;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.onload = () => {
      const ratio = instagramFrame(probe.naturalWidth, probe.naturalHeight);
      if (ratio) setFrame({ url: first, ratio });
    };
    probe.src = first;
    return () => { probe.onload = null; };
  }, [first]);
  const ratio = frame && frame.url === first ? frame.ratio : undefined;
  if (!shown.length) {
    return <div className="np-ig-photo np-ig-empty"><Camera size={28} aria-hidden="true" /><span>
      {item.content.media.length ? "The media has no preview yet" : "Instagram posts need an image or a video"}</span></div>;
  }
  return <Slides item={item} className="np-ig-photo" style={ratio ? { "--np-ig-ratio": ratio } as CSSProperties : undefined}>
    {shown.length === 1 && shown[0].kind === "video" && <span className="np-slides-count" aria-hidden="true">Reel</span>}
  </Slides>;
}

function Acts({ dots, at = 0 }: { dots: number; at?: number }) {
  return <div className="np-ig-acts" aria-hidden="true">
    <Heart size={23} /><MessageCircle size={23} /><Send size={23} />
    {dots > 1 && <span className="np-ig-dots">{Array.from({ length: Math.min(dots, 10) }, (_, index) => <i key={index} data-on={index === at || undefined} />)}</span>}
    <Bookmark size={23} className="np-ig-save" />
  </div>;
}

/** Someone else's post, with its likes and caption. */
function Theirs({ post, platform }: { post: TheirPost; platform: string }) {
  const name = personName(platform, post).replace(/^@/, "") || "post";
  return <>
    <header className="np-ig-head">
      <span className="np-ig-ring"><OtherFace name={name} avatar={post.avatar} size={32} /></span>
      <strong>{name}</strong><MoreHorizontal size={18} aria-hidden="true" className="np-ig-more" />
    </header>
    <div className="np-ig-photo np-ig-theirs" aria-hidden="true" />
    <Acts dots={0} />
    {post.stats?.score !== undefined && <p className="np-ig-likes">{count(post.stats.score)} likes</p>}
    {post.text && <p className="np-ig-caption"><strong>{name}</strong> <Rich text={post.text} /></p>}
    {post.stats?.comments !== undefined && <p className="np-ig-all">View all {count(post.stats.comments)} comments</p>}
  </>;
}

function Comment({ face, name, when, children, ours }: { face: ReactNode; name: string; when: string; children: ReactNode; ours?: boolean }) {
  return <div className="np-ig-comment" data-ours={ours || undefined}>
    {face}
    <div className="np-ig-cbody">
      <div className="np-ig-cline"><strong>{name}</strong> {children}</div>
      <span className="np-ig-cacts" aria-hidden="true">{when && <span>{when}</span>}<span>Reply</span></span>
    </div>
    <Heart size={12} aria-hidden="true" className="np-ig-cheart" />
  </div>;
}

export function InstagramLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const { target, content } = item;
  const shape = draftShape(item);
  const { name, handle } = who(item);
  const user = handle || name;
  const theirAgo = useAgo(target?.postedAt);
  if (!target || shape === "post" || shape === "carousel") {
    return <article className="np np-ig" aria-label="Preview on Instagram">
      <header className="np-ig-head">
        <span className="np-ig-ring"><Face item={item} size={32} /></span>
        <strong>{user}</strong><MoreHorizontal size={18} aria-hidden="true" className="np-ig-more" />
      </header>
      <Photos item={item} />
      <Acts dots={visuals(item).length} />
      <div className="np-ig-caption">
        <strong>{user}</strong>{" "}
        <Words className="np-ig-words" value={content.text} edit={edit} label="the caption" />
      </div>
    </article>;
  }
  const words = <Words className="np-ig-words" value={content.text} edit={edit} label={shape === "reply" ? "the reply" : "the comment"} />;
  const post = shape === "reply" ? target.parent : target;
  return <article className="np np-ig" aria-label="Preview on Instagram">
    {post && <Theirs post={post} platform="instagram" />}
    <div className="np-ig-comments">
      {shape === "reply" && <Comment face={<OtherFace name={personName("instagram", target) || "?"} avatar={target.avatar} size={30} />}
        name={personName("instagram", target).replace(/^@/, "") || "comment"} when={theirAgo}><Rich text={target.text} /></Comment>}
      <div className={shape === "reply" ? "np-ig-nested" : undefined}>
        <Comment face={<Face item={item} size={30} />} name={user} when="now" ours>
          {words}
        </Comment>
      </div>
    </div>
  </article>;
}

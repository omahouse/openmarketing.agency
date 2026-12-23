/**
 * The tools under words being changed in the draft editor, as the platform's own composer offers them: a hashtag
 * picker with the campaign's own hashtags, a mention, an emoji, and Ask OMA, which hands those words to the chat beside
 * the page. Under a caption they float as a small bar; under a reply they are the reply box's own bottom bar.
 */

"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { AtSign, Hash, Smile } from "lucide-react";

import type { WordsTools } from "@/components/native-preview";
import { cleanTag, hashtagsIn, joinTags, splitTags } from "@/lib/caption-tags";

const emoji = ["✨", "👇", "🔥", "💛", "🙌", "👀", "🎉", "📍", "✅", "💬", "🧵", "👗", "💌", "🤍", "🙏", "😊", "📸", "🛍️"];

/** Hashtags offered to a caption, and how many its platform allows. */
export type TagOffer = { suggested: string[]; limit?: number };

/** The words with one more hashtag in the run at their end, the way the caption keeps its hashtags. */
export function withTag(text: string, tag: string) {
  if (hashtagsIn(text).some((known) => known.toLowerCase() === tag.toLowerCase())) return text;
  const parts = splitTags(text);
  return joinTags(parts.body, [...parts.tags, tag], parts.tags.length ? parts.joiner : "\n\n");
}

/** Keeps the box being typed in focused while a tool is pressed, so the cursor stays where it was. */
const keep = (event: MouseEvent) => event.preventDefault();

export function WritingTools({ words, tags, onAsk, variant = "float", end }: {
  words: WordsTools;
  /** Where the platform takes hashtags: the campaign's own to offer, and its limit. */
  tags?: TagOffer;
  /** Hands these words to the chat beside the page. */
  onAsk?: () => void;
  /** `float`: a small bar under the words; `bar`: a reply box's bottom bar, with `end` (its count) at the right. */
  variant?: "float" | "bar";
  end?: ReactNode;
}) {
  const [open, setOpen] = useState<"tags" | "emoji">();
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const used = hashtagsIn(words.value).length;
  const full = tags?.limit !== undefined && used >= tags.limit;
  const offered = (tags?.suggested ?? []).filter((tag) => !hashtagsIn(words.value).some((known) => known.toLowerCase() === tag.toLowerCase()));

  function add(tag: string) {
    const clean = cleanTag(tag);
    if (!clean || full) return;
    words.set(withTag(words.value, clean));
    setTyped("");
  }

  function typedKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === "," || event.key === " ") {
      event.preventDefault();
      add(typed);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(undefined);
    }
  }

  const toggle = (which: "tags" | "emoji") => {
    setOpen((current) => current === which ? undefined : which);
    if (which === "tags") requestAnimationFrame(() => field.current?.focus());
  };

  return <div className="dt" data-variant={variant} role="toolbar" aria-label={`Tools for ${words.label}`}>
    {tags && <button type="button" className="dt-tool" aria-label="Add a hashtag" title="Add a hashtag" aria-expanded={open === "tags"}
      onMouseDown={keep} onClick={() => toggle("tags")}><Hash size={17} strokeWidth={1.8} aria-hidden="true" /></button>}
    <button type="button" className="dt-tool" aria-label="Mention someone" title="Mention someone" onMouseDown={keep}
      onClick={() => words.insert("@")}><AtSign size={17} strokeWidth={1.8} aria-hidden="true" /></button>
    <button type="button" className="dt-tool" aria-label="Add an emoji" title="Add an emoji" aria-expanded={open === "emoji"}
      onMouseDown={keep} onClick={() => toggle("emoji")}><Smile size={17} strokeWidth={1.8} aria-hidden="true" /></button>
    {onAsk && <><i className="dt-rule" aria-hidden="true" />
      <button type="button" className="dt-ask" onMouseDown={keep} onClick={onAsk}>Ask OMA</button></>}
    {end && <span className="dt-end">{end}</span>}

    {open === "emoji" && <div className="dt-pop dt-emoji" role="group" aria-label="Emoji">
      {emoji.map((mark) => <button key={mark} type="button" onMouseDown={keep} onClick={() => { words.insert(mark); setOpen(undefined); }}>{mark}</button>)}
    </div>}

    {open === "tags" && tags && <div className="dt-pop dt-tags" role="group" aria-label="Hashtags">
      <p className="dt-tags-head"><b>{offered.length ? "Suggested hashtags" : "Add a hashtag"}</b>
        {tags.limit !== undefined && <span data-over={used > tags.limit || undefined}> · {used} of {tags.limit}</span>}</p>
      {offered.length > 0 && <div className="dt-chips">
        {offered.slice(0, 8).map((tag) => <button key={tag} type="button" className="dt-chip" disabled={full} onMouseDown={keep}
          onClick={() => add(tag)}>{tag}</button>)}
      </div>}
      <input ref={field} className="dt-input" aria-label="New hashtag" placeholder={full ? "No room for more hashtags" : "#hashtag, then Enter"}
        value={typed} disabled={full} onChange={(event) => setTyped(event.target.value)} onKeyDown={typedKey} />
    </div>}
  </div>;
}

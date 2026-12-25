/**
 * A pull request draft drawn as GitHub draws a pull request: the title and state, the Conversation with the
 * description as its first comment, and Files changed with each file's diff, line numbers and colours.
 */

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileDiff, FileText, GitPullRequest, GitPullRequestDraft, MessageSquare } from "lucide-react";

import { MarkdownContent } from "@/components/workspace-document";
import { changedFiles, diffBlocks, splitDescription, type DiffFile } from "@/lib/pull-request";
import { PlatformMark } from "./mark";
import { Words, type DraftEdit, type Item } from "./parts";

/** Long content stays short until the person asks for all of it, as GitHub's "Load diff" does. */
function Fold({ children, label }: { children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current;
    if (!element || open) return;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, children]);
  return <div className="np-gh-fold">
    <div ref={box} className="np-gh-fold-box" data-open={open || undefined} data-cut={(!open && cut) || undefined}>{children}</div>
    {!open && cut && <button type="button" className="np-gh-more" onClick={() => setOpen(true)}>{label}</button>}
  </div>;
}

function Blocks({ additions, deletions }: { additions: number; deletions: number }) {
  return <span className="np-gh-blocks" aria-hidden="true">
    {diffBlocks(additions, deletions).map((kind, index) => <i key={index} data-kind={kind} />)}
  </span>;
}

/** A ```diff block in the description, coloured as GitHub colours diff code in Markdown. */
function DiffCode({ text }: { text: string }) {
  const kind = (line: string) => /^(\+\+\+ |--- |diff --git |index )/.test(line) ? "header" : line.startsWith("@@") ? "range"
    : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : undefined;
  return <pre className="np-gh-code"><code>{text.split("\n").map((line, index) =>
    <span key={index} data-kind={kind(line)}>{line}{"\n"}</span>)}</code></pre>;
}

/** Files changed: one box per file, with its diffstat and path, then its lines with both line numbers. */
export function ChangedFiles({ files }: { files: DiffFile[] }) {
  return <div className="np-gh-files">
    {files.map((file, index) => <section key={file.path || index} className="np-gh-file">
      <header>
        <ChevronDown size={16} aria-hidden="true" />
        <span className="np-gh-filestat">{file.additions + file.deletions}<Blocks additions={file.additions} deletions={file.deletions} /></span>
        <code>{file.from ? `${file.from} → ${file.path}` : file.path || "The change"}</code>
      </header>
      <table className="np-gh-diff">
        <tbody>{file.lines.map((line, row) => line.kind === "hunk"
          ? <tr key={row} data-kind="hunk"><td className="np-gh-num" colSpan={2} /><td className="np-gh-line">{line.text}</td></tr>
          : <tr key={row} data-kind={line.kind}>
            <td className="np-gh-num">{line.old}</td><td className="np-gh-num">{line.new}</td>
            <td className="np-gh-line"><span className="np-gh-sign" aria-hidden="true">
              {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</span>{line.text}</td>
          </tr>)}</tbody>
      </table>
    </section>)}
  </div>;
}

/** What a pull request draft says about itself: whose it is, where it merges, its number once open, and its changes. */
function pullRequest(item: Item) {
  const repository = item.account?.id || "repository";
  const [owner, name] = repository.includes("/") ? repository.split("/", 2) : ["", repository];
  const parts = splitDescription(item.content.text ?? "");
  return {
    owner, name, parts, files: changedFiles(parts),
    author: item.account?.handle?.replace(/^@/, "") || owner || "you",
    base: item.target?.providerId || "main",
    // OMA opens it after approval; until then it is a draft with no number.
    number: item.result?.providerId?.replace(/^#/, ""),
    opened: Boolean(item.result?.providerId || item.result?.url),
  };
}

function State({ opened, size }: { opened: boolean; size: number }) {
  const Mark = opened ? GitPullRequest : GitPullRequestDraft;
  return <span className="np-gh-pill" data-state={opened ? "open" : "draft"}><Mark size={size} aria-hidden="true" />{opened ? "Open" : "Draft"}</span>;
}

/** How many of its files, and lines of each, a pull request's card shows. */
const tileFiles = 2, tileLines = 10;

/**
 * A pull request as a card on a board: what it does for the owner (or its title) and its state, then the first files it changes with their first lines, or
 * its description when it brings no diff. The Conversation and every file are in its open view.
 */
export function PullRequestTile({ item }: { item: Item }) {
  const { author, base, number, opened, parts, files } = pullRequest(item);
  const more = files.length - tileFiles;
  return (
    <article className="np np-gh np-ght" aria-label="Preview as a GitHub pull request">
      <header className="np-ght-head">
        <h3>{item.outcome || <>{item.content.title}{number && <span> #{number}</span>}</>}</h3>
        <div><State opened={opened} size={12} />
          <p>{author} wants to merge into <code>{base}</code> from a new branch</p></div>
      </header>
      {files.slice(0, tileFiles).map((file, index) => <section key={file.path || index} className="np-ght-file">
        <header><FileText size={13} strokeWidth={1.7} aria-hidden="true" /><code>{file.path || "The change"}</code>
          <span data-kind="add">+{file.additions}</span><span data-kind="del">−{file.deletions}</span>
          <Blocks additions={file.additions} deletions={file.deletions} /></header>
        <div className="np-ght-lines">{file.lines.filter(({ kind }) => kind !== "hunk" && kind !== "note").slice(0, tileLines).map((line, row) =>
          <code key={row} data-kind={line.kind}><i aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}</i>{line.text}</code>)}</div>
      </section>)}
      {more > 0 && <p className="np-ght-more">{more} more {more === 1 ? "file" : "files"}</p>}
      {!files.length && <div className="np-ght-text">{parts.map((part, index) => <MarkdownContent key={index} plain className="np-gh-md" text={part.text} />)}</div>}
    </article>
  );
}

export function PullRequestLook({ item, edit }: { item: Item; edit?: DraftEdit }) {
  const [tab, setTab] = useState<"conversation" | "files">("conversation");
  const { owner, name, author, base, parts, files, number, opened } = pullRequest(item);
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  const avatar = item.account?.avatar;
  const tabButton = (value: typeof tab, icon: ReactNode, label: string, count?: number) =>
    <button type="button" role="tab" aria-selected={tab === value} className="np-gh-tab" onClick={() => setTab(value)}>
      {icon}{label}{count !== undefined && <span className="np-gh-count">{count}</span>}</button>;
  const description = (text: string) => {
    const blocks = splitDescription(text);
    return blocks.length ? blocks.map((part, index) => part.type === "diff" ? <DiffCode key={index} text={part.text} />
      : <MarkdownContent key={index} plain className="np-gh-md" text={part.text} />)
      : <p className="np-gh-empty">No description provided.</p>;
  };

  return (
    <article className="np np-gh" aria-label="Preview as a GitHub pull request">
      <div className="np-gh-repo"><PlatformMark platform="github" size={18} />
        <span>{owner && <>{owner} / </>}<b>{name}</b></span></div>
      <header className="np-gh-head">
        <h3 className="np-gh-title">{edit
          ? <Words className="np-gh-title-words" field="title" single value={item.content.title ?? ""} edit={edit} label="the title"
            show={(title) => title} placeholder="Add a title" />
          : item.content.title}{number && <span> #{number}</span>}</h3>
        <div className="np-gh-state">
          <State opened={opened} size={16} />
          <span><b>{author}</b> wants to merge into <code className="np-gh-ref">{base}</code> from a new branch</span>
        </div>
      </header>
      <div className="np-gh-tabs" role="tablist" aria-label="Pull request">
        {tabButton("conversation", <MessageSquare size={16} aria-hidden="true" />, "Conversation")}
        {files.length > 0 && tabButton("files", <FileDiff size={16} aria-hidden="true" />, "Files changed", files.length)}
        {files.length > 0 && <span className="np-gh-stat"><span data-kind="add">+{additions}</span>
          <span data-kind="del">−{deletions}</span><Blocks additions={additions} deletions={deletions} /></span>}
      </div>
      {/* In the editor the description opens whole, so the words being changed are never folded away. */}
      {tab === "files" ? <Fold key={tab} label="Show the whole change"><ChangedFiles files={files} /></Fold>
        : edit ? <Timeline author={author} avatar={avatar}>
          <Words className="np-gh-body" value={item.content.text} edit={edit} label="the description" show={description} />
        </Timeline>
          : <Fold key={tab} label="Show the whole description"><Timeline author={author} avatar={avatar}>
            <div className="np-gh-body">{parts.length ? description(item.content.text) : <p className="np-gh-empty">No description provided.</p>}</div>
          </Timeline></Fold>}
    </article>
  );
}

/** The Conversation: the author's face, then their first comment, the description. */
function Timeline({ author, avatar, children }: { author: string; avatar?: string; children: ReactNode }) {
  return <div className="np-gh-timeline">
    <span className="np-gh-avatar">{avatar
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={avatar} alt="" /> : <PlatformMark platform="github" size={20} />}</span>
    <div className="np-gh-comment">
      <div className="np-gh-comment-head"><b>{author}</b> commented</div>
      {children}
    </div>
  </div>;
}

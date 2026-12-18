/**
 * A pull request draft drawn as GitHub draws a pull request: the title and state, the Conversation with the
 * description as its first comment, and Files changed with each file's diff, line numbers and colours.
 */

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileDiff, GitPullRequest, GitPullRequestDraft, MessageSquare } from "lucide-react";

import { MarkdownContent } from "@/components/workspace-document";
import { changedFiles, diffBlocks, splitDescription, type DiffFile } from "@/lib/pull-request";
import { PlatformMark } from "./mark";
import type { Item } from "./parts";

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

export function PullRequestLook({ item }: { item: Item }) {
  const [tab, setTab] = useState<"conversation" | "files">("conversation");
  const repository = item.account?.id || "repository";
  const [owner, name] = repository.includes("/") ? repository.split("/", 2) : ["", repository];
  const author = item.account?.handle?.replace(/^@/, "") || owner || "you";
  const base = item.target?.providerId || "main";
  const parts = splitDescription(item.content.text ?? "");
  const files = changedFiles(parts);
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  // OMA opens it after approval; until then it is a draft with no number.
  const number = item.result?.providerId?.replace(/^#/, "");
  const opened = Boolean(item.result?.providerId || item.result?.url);
  const avatar = item.account?.avatar;
  const tabButton = (value: typeof tab, icon: ReactNode, label: string, count?: number) =>
    <button type="button" role="tab" aria-selected={tab === value} className="np-gh-tab" onClick={() => setTab(value)}>
      {icon}{label}{count !== undefined && <span className="np-gh-count">{count}</span>}</button>;

  return (
    <article className="np np-gh" aria-label="Preview as a GitHub pull request">
      <div className="np-gh-repo"><PlatformMark platform="github" size={18} />
        <span>{owner && <>{owner} / </>}<b>{name}</b></span></div>
      <header className="np-gh-head">
        <h3 className="np-gh-title">{item.content.title}{number && <span> #{number}</span>}</h3>
        <div className="np-gh-state">
          <span className="np-gh-pill" data-state={opened ? "open" : "draft"}>
            {opened ? <GitPullRequest size={16} aria-hidden="true" /> : <GitPullRequestDraft size={16} aria-hidden="true" />}
            {opened ? "Open" : "Draft"}</span>
          <span><b>{author}</b> wants to merge into <code className="np-gh-ref">{base}</code> from a new branch</span>
        </div>
      </header>
      <div className="np-gh-tabs" role="tablist" aria-label="Pull request">
        {tabButton("conversation", <MessageSquare size={16} aria-hidden="true" />, "Conversation")}
        {files.length > 0 && tabButton("files", <FileDiff size={16} aria-hidden="true" />, "Files changed", files.length)}
        {files.length > 0 && <span className="np-gh-stat"><span data-kind="add">+{additions}</span>
          <span data-kind="del">−{deletions}</span><Blocks additions={additions} deletions={deletions} /></span>}
      </div>
      <Fold key={tab} label={tab === "files" ? "Show the whole change" : "Show the whole description"}>
        {tab === "files" ? <ChangedFiles files={files} /> : <div className="np-gh-timeline">
          <span className="np-gh-avatar">{avatar
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={avatar} alt="" /> : <PlatformMark platform="github" size={20} />}</span>
          <div className="np-gh-comment">
            <div className="np-gh-comment-head"><b>{author}</b> commented</div>
            <div className="np-gh-body">
              {parts.length ? parts.map((part, index) => part.type === "diff" ? <DiffCode key={index} text={part.text} />
                : <MarkdownContent key={index} plain className="np-gh-md" text={part.text} />)
                : <p className="np-gh-empty">No description provided.</p>}
            </div>
          </div>
        </div>}
      </Fold>
    </article>
  );
}

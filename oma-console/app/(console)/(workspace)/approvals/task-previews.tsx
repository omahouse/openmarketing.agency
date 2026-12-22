/**
 * The finished work a blocked task hands the reviewer, on its card: a profile kit per platform, each field with a
 * Copy button and each picture with a download, or another preview's pictures and files.
 */

"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy, Download, FileText, Maximize2 } from "lucide-react";

import { HarborDialog } from "@/components/design-system/dialog";
import { PlatformMark } from "@/components/native-preview";
import { MarkdownContent } from "@/components/workspace-document";
import { platformName } from "@/lib/publication-labels";
import type { BlockedTask } from "@/lib/server/blocked-tasks";
import type { KitPlatform, PreviewFile, TaskPreview } from "@/lib/server/task-previews";

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="kit-copy" aria-label={`Copy ${label}`} onClick={() => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  }}>{copied ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{copied ? "Copied" : "Copy"}</button>;
}

function Picture({ file, label, wide }: { file: PreviewFile; label: string; wide?: boolean }) {
  return <figure className="kit-pic" data-wide={wide || undefined}>
    {/* A signed preview file at its own size. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={file.url} alt={label} />
    <figcaption>{label}<a href={file.url} download={file.name}><Download size={13} aria-hidden="true" />Download</a></figcaption>
  </figure>;
}

function KitCard({ item, profile }: { item: KitPlatform; profile: boolean }) {
  const name = platformName(item.platform);
  return <section className="kit-card" aria-label={profile ? `${name} profile` : [name, item.account].filter(Boolean).join(" · ")}>
    <header>
      <PlatformMark platform={item.platform} size={20} />
      <strong>{name}</strong>{item.account && <span>{item.account}</span>}
      {item.url && <a className="kit-open" href={item.url} target="_blank" rel="noopener noreferrer">Open on {name} <ArrowUpRight size={13} aria-hidden="true" /></a>}
    </header>
    {item.where && <p className="kit-where">{item.where}</p>}
    {(item.avatar || item.banner) && <div className="kit-pics">
      {item.avatar && <Picture file={item.avatar} label="Profile picture" />}
      {item.banner && <Picture file={item.banner} label="Banner" wide />}
    </div>}
    <dl className="kit-fields">
      {item.fields.map(({ label, value }) => <div key={label}>
        <dt>{label}<CopyButton value={value} label={`${name} ${label.toLowerCase()}`} /></dt>
        <dd>{value}</dd>
      </div>)}
    </dl>
  </section>;
}

/** Every file a task's previews hand over, each once: a kit's pictures, then the other pictures, then the other files. */
export function previewDownloads(previews: TaskPreview[]) {
  const seen = new Set<string>();
  return previews.flatMap((preview) => [
    ...(preview.kit ?? []).flatMap((item) => [item.avatar, item.banner].filter((file): file is PreviewFile => Boolean(file))
      .map((file) => ({ ...file, picture: true }))),
    ...preview.pictures.map((file) => ({ ...file, picture: true })),
    ...preview.files.map((file) => ({ ...file, picture: false })),
  ]).filter(({ url }) => !seen.has(url) && Boolean(seen.add(url)));
}

/** A kit's words as plain text, one block per item: where it goes, then each field under its label, ready to paste. */
export function kitText(preview: TaskPreview) {
  const heading = preview.kitTitle ?? "Profile kit";
  const items = (preview.kit ?? []).map((item) => [
    [platformName(item.platform), item.account].filter(Boolean).join(" · "),
    item.where, item.url,
    ...item.fields.map(({ label, value }) => `${label}:\n${value}`),
  ].filter(Boolean).join("\n\n"));
  return `${heading}\n\n${items.join("\n\n---\n\n")}\n`;
}

/** A text file per kit a task hands over, so its words download beside its pictures. */
export function previewTexts(previews: TaskPreview[]): PreviewFile[] {
  return previews.filter((preview) => preview.kit?.length).map((preview) => ({
    name: `${preview.name}.txt`,
    url: `data:text/plain;charset=utf-8,${encodeURIComponent(kitText(preview))}`,
  }));
}

/** Everything a blocked task asks, whole: its instructions, then the kit to copy and every file it hands over. */
export function TaskFull({ task }: { task: BlockedTask }) {
  return <div className="apx-full">
    <div className="apx-full-ask">
      <b>{task.stopped ? "WHY IT STOPPED" : "WAITING ON YOU"}</b>
      <MarkdownContent text={task.summary || task.reason || task.title} />
      {task.details && <MarkdownContent text={task.details} />}
    </div>
    {task.previews?.length ? <TaskPreviews previews={task.previews} /> : null}
  </div>;
}

/** A blocked task in full, in a dialog over the board. */
function TaskContent({ task, onClose }: { task: BlockedTask; onClose: () => void }) {
  const texts = previewTexts(task.previews ?? []);
  // The dialog renders in a portal, but React still bubbles its clicks to the card, which would open the drawer too.
  return <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <HarborDialog title={task.title} width="wide" onClose={onClose}>
      <TaskFull task={task} />
      <div className="ds-dialog-foot">
        {texts.map((file) => <a key={file.name} className="ds-cushion apx-full-text" href={file.url} download={file.name}>
          <Download size={14} aria-hidden="true" />Download {texts.length > 1 ? file.name : "text"}</a>)}
        <button type="button" className="ds-cushion" onClick={onClose}>Close</button>
      </div>
    </HarborDialog>
  </div>;
}

/**
 * On a blocked task's card: a button that opens everything it asks in a dialog, its kit's words as a text file, and
 * the files it hands over, each with a download, so the reviewer needn't open the task.
 */
export function CardDownloads({ task }: { task: BlockedTask }) {
  const [open, setOpen] = useState(false);
  const previews = task.previews ?? [];
  const files = [...previewTexts(previews).map((file) => ({ ...file, picture: false })), ...previewDownloads(previews)];
  if (!files.length && !task.details) return null;
  return <>
    <ul className="apx-files" aria-label="Files to download">
      <li><button type="button" className="apx-files-open" onClick={() => setOpen(true)}>
        <Maximize2 size={14} aria-hidden="true" /><span>{previews.some((preview) => preview.kit?.length) ? "View all text" : "View in full"}</span>
      </button></li>
      {files.map((file) => <li key={file.url}>
        <a href={file.url} download={file.name} title={`Download ${file.name}`}>
          {/* A signed preview file, shown small. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {file.picture ? <img src={file.url} alt="" /> : <FileText size={14} aria-hidden="true" />}
          <span>{file.name}</span><Download size={13} aria-hidden="true" /></a>
      </li>)}
    </ul>
    {open && <TaskContent task={task} onClose={() => setOpen(false)} />}
  </>;
}

export function TaskPreviews({ previews }: { previews: TaskPreview[] }) {
  return <>{previews.map((preview) => {
    const heading = preview.kit ? preview.kitTitle ?? "Profile kit" : preview.title;
    return <div key={`${preview.campaign}/${preview.name}`} className="kit" aria-label={heading}>
      <div className="kit-head">
        <strong>{heading}</strong>
        <a href={preview.open} target="_blank" rel="noopener noreferrer">Open v{preview.version} <ArrowUpRight size={13} aria-hidden="true" /></a>
      </div>
      {preview.kit?.map((item, index) => <KitCard key={`${index}-${item.platform}-${item.account}`} item={item} profile={!preview.kitTitle} />)}
      {preview.pictures.length > 0 && <div className="kit-pics">
        {preview.pictures.map((file) => <Picture key={file.url} file={file} label={file.name} />)}
      </div>}
      {preview.files.length > 0 && <ul className="kit-files">
        {preview.files.map((file) => <li key={file.url}><a href={file.url} download={file.name}><Download size={13} aria-hidden="true" />{file.name}</a></li>)}
      </ul>}
    </div>;
  })}</>;
}

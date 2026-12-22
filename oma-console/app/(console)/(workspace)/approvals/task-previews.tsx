/**
 * The finished work a blocked task hands the reviewer: on its card, the first few files to download and what else its
 * open view holds; in that view, a profile kit per platform, each field with a Copy button and each picture with a
 * download, or another preview's pictures and files.
 */

"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy, Download, FileText, Maximize2 } from "lucide-react";

import { PlatformMark } from "@/components/native-preview";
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
  return previews.filter((preview) => preview.kit?.length).map(textFile);
}

const textFile = (preview: TaskPreview): PreviewFile => ({
  name: `${preview.name}.txt`,
  url: `data:text/plain;charset=utf-8,${encodeURIComponent(kitText(preview))}`,
});

/** How many files a card shows before "+N" points at the rest in its open view. */
export const cardFiles = 3;

/** What a task's card leaves for its open view, in a few words each: "Full text", "Profile kit", "8 files". */
export function hiddenParts(task: BlockedTask, clipped: boolean) {
  const previews = task.previews ?? [];
  const kit = previews.find((preview) => preview.kit?.length);
  const files = previewDownloads(previews).length;
  return [
    clipped && "Full text",
    task.details && "Details",
    kit && (kit.kitTitle ?? "Profile kit"),
    files > 0 && `${files} ${files === 1 ? "file" : "files"}`,
  ].filter((part): part is string => Boolean(part));
}

/** Under a task's words on its card: "View all", and what it shows that the card leaves out. */
export function CardMore({ task, clipped, onOpen }: { task: BlockedTask; clipped: boolean; onOpen: () => void }) {
  const parts = hiddenParts(task, clipped);
  if (!parts.length) return null;
  return <button type="button" className="apx-viewall" onClick={onOpen}>
    <Maximize2 size={13} strokeWidth={2.2} aria-hidden="true" />View all<small>{parts.join(" · ")}</small></button>;
}

/**
 * On a task's card: the first few files it hands over (its kit's words as a text file first), each a download, and
 * "+N" for the rest, which opens the task where every file is.
 */
export function CardDownloads({ task, onOpen }: { task: BlockedTask; onOpen: () => void }) {
  const previews = task.previews ?? [];
  const files = [...previewTexts(previews).map((file) => ({ ...file, picture: false })), ...previewDownloads(previews)];
  if (!files.length) return null;
  const rest = files.length - cardFiles;
  return <ul className="apx-files" aria-label="Files to download">
    {files.slice(0, cardFiles).map((file) => <li key={file.url}>
      <a href={file.url} download={file.name} title={`Download ${file.name}`}>
        {/* A signed preview file, shown small. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {file.picture ? <img src={file.url} alt="" /> : <FileText size={14} aria-hidden="true" />}
        <span>{file.name}</span><Download size={13} aria-hidden="true" /></a>
    </li>)}
    {rest > 0 && <li><button type="button" className="apx-files-more" onClick={onOpen} aria-label={`See all ${files.length} files`}>
      +{rest}</button></li>}
  </ul>;
}

export function TaskPreviews({ previews }: { previews: TaskPreview[] }) {
  return <>{previews.map((preview) => {
    const heading = preview.kit ? preview.kitTitle ?? "Profile kit" : preview.title;
    const text = preview.kit?.length ? textFile(preview) : null;
    return <div key={`${preview.campaign}/${preview.name}`} className="kit" aria-label={heading}>
      <div className="kit-head">
        <strong>{heading}</strong>
        <span className="kit-acts">
          {text && <a href={text.url} download={text.name}><Download size={13} aria-hidden="true" />Download text</a>}
          <a href={preview.open} target="_blank" rel="noopener noreferrer">Open v{preview.version} <ArrowUpRight size={13} aria-hidden="true" /></a>
        </span>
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

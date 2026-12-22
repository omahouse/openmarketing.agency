/**
 * The finished work a blocked task hands the reviewer, on its card: a profile kit per platform, each field with a
 * Copy button and each picture with a download, or another preview's pictures and files.
 */

"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy, Download, FileText } from "lucide-react";

import { PlatformMark } from "@/components/native-preview";
import { platformName } from "@/lib/publication-labels";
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

/** On a blocked task's card: the files it hands over, each with a download, so the reviewer needn't open the task. */
export function CardDownloads({ previews }: { previews: TaskPreview[] }) {
  const files = previewDownloads(previews);
  if (!files.length) return null;
  return <ul className="apx-files" aria-label="Files to download">
    {files.map((file) => <li key={file.url}>
      <a href={file.url} download={file.name} title={`Download ${file.name}`}>
        {/* A signed preview file, shown small. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {file.picture ? <img src={file.url} alt="" /> : <FileText size={14} aria-hidden="true" />}
        <span>{file.name}</span><Download size={13} aria-hidden="true" /></a>
    </li>)}
  </ul>;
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

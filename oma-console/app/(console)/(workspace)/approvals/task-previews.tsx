/**
 * The finished work a blocked task hands the reviewer: on its card, only what there is ("Profile kit · 8 files"); in its
 * open view, a profile kit drawn as the profile on each platform, the way a profile change is, any other kit's words per
 * item, each with a Copy button, a kit's words as a text file and each picture with a download, or another preview's
 * pictures and files.
 */

"use client";

import { useState } from "react";
import { ArrowUpRight, Check, Copy, Download } from "lucide-react";

import { PlatformMark } from "@/components/native-preview";
import { hasProfile, KitNote, ProfileKit, profileKit, profileNoun, useKitSay, type KitSay, type ProfileItem } from "@/components/profile-kit";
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

/** Where an item goes: its platform, whose it is, and a link to the exact place to act. */
function KitHead({ item, account }: { item: KitPlatform; account: string }) {
  const name = platformName(item.platform);
  return <header>
    <PlatformMark platform={item.platform} size={20} />
    <strong>{name}</strong>{account && <span>{account}</span>}
    {item.url && <a className="kit-open" href={item.url} target="_blank" rel="noopener noreferrer">Open on {name} <ArrowUpRight size={13} aria-hidden="true" /></a>}
  </header>;
}

function KitCard({ item }: { item: KitPlatform }) {
  const name = platformName(item.platform);
  return <section className="kit-card" aria-label={[name, item.account].filter(Boolean).join(" · ")}>
    <KitHead item={item} account={item.account} />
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

/** A kit's platform as the profile it sets up. Its account is written "Ana Costa (@ana)", "@ana" or "Ana Costa". */
function profileOf({ platform, account, fields, avatar, banner }: KitPlatform): ProfileItem {
  const handle = /(?:^|[\s(])(?:@|u\/)([\w.-]+)/.exec(account);
  const picture = (file: PreviewFile | undefined, role: "avatar" | "banner") =>
    file ? [{ assetId: file.url, kind: "image" as const, url: file.url, alt: "", role }] : [];
  return {
    platform,
    account: { displayName: (handle ? account.slice(0, handle.index) : account).trim(), handle: handle?.[1] ?? "" },
    content: { fields: fields.map((field) => ({ ...field, current: null })), media: [...picture(avatar, "avatar"), ...picture(banner, "banner")] },
  };
}

/** One platform of a profile kit: the profile as it will look there, each part to copy and each picture to download. */
function ProfileCard({ item, say }: { item: KitPlatform; say: KitSay }) {
  const profile = profileOf(item);
  const { name, username } = profileKit(profile);
  const { displayName, handle } = profile.account;
  // The profile shows its own name and handle, so the head says whose it is only when the kit changes them.
  const renamed = Boolean(name && displayName && name.value !== displayName)
    || Boolean(username && handle && username.value.replace(/^@/, "") !== handle);
  return <section className="kit-card" data-profile="" aria-label={profileNoun(item.platform)}>
    <KitHead item={item} account={renamed ? item.account : ""} />
    <KitNote item={profile} where={item.where} />
    <ProfileKit item={profile} live say={say} />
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

/** What a task's card leaves for its open view that the card can't hint at itself: "Profile kit", "8 files". */
export function hiddenParts(task: BlockedTask) {
  const previews = task.previews ?? [];
  const kit = previews.find((preview) => preview.kit?.length);
  const files = previewDownloads(previews).length;
  return [
    kit && (kit.kitTitle ?? "Profile kit"),
    files > 0 && `${files} ${files === 1 ? "file" : "files"}`,
  ].filter((part): part is string => Boolean(part));
}

function Preview({ preview }: { preview: TaskPreview }) {
  const { say, said } = useKitSay();
  const heading = preview.kit ? preview.kitTitle ?? "Profile kit" : preview.title;
  const text = preview.kit?.length ? textFile(preview) : null;
  // A kit that names itself holds words to post. One without a name is a profile kit, unless no item has any of a profile.
  const profile = !preview.kitTitle && Boolean(preview.kit?.some((item) => hasProfile(profileOf(item))));
  return <div className="kit" data-profile={profile || undefined} aria-label={heading}>
    <div className="kit-head">
      <strong>{heading}</strong>
      <span className="kit-acts">
        {text && <a href={text.url} download={text.name}><Download size={13} aria-hidden="true" />Download text</a>}
        <a href={preview.open} target="_blank" rel="noopener noreferrer">Open v{preview.version} <ArrowUpRight size={13} aria-hidden="true" /></a>
      </span>
    </div>
    {preview.kit?.map((item, index) => {
      const key = `${index}-${item.platform}-${item.account}`;
      return profile ? <ProfileCard key={key} item={item} say={say} /> : <KitCard key={key} item={item} />;
    })}
    {preview.pictures.length > 0 && <div className="kit-pics">
      {preview.pictures.map((file) => <Picture key={file.url} file={file} label={file.name} />)}
    </div>}
    {preview.files.length > 0 && <ul className="kit-files">
      {preview.files.map((file) => <li key={file.url}><a href={file.url} download={file.name}><Download size={13} aria-hidden="true" />{file.name}</a></li>)}
    </ul>}
    {/* In the kit, not after it: the sheet centres its first and last child, so a note of its own would move the kit. */}
    {said}
  </div>;
}

export function TaskPreviews({ previews }: { previews: TaskPreview[] }) {
  return <>{previews.map((preview) => <Preview key={`${preview.campaign}/${preview.name}`} preview={preview} />)}</>;
}

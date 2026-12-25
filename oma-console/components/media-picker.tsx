/**
 * Picks a picture, a video or a PDF for a post: from the campaign's own files, from the owner's computer, or one OMA is
 * asked to make. An uploaded file joins the campaign's assets, so other posts can use it too.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, Upload } from "lucide-react";

import { addPostFileAction, postFilesAction } from "@/app/actions/post-media";
import { HarborDialog } from "@/components/design-system/dialog";
import { MediaThumb } from "@/components/media-strip";
import { uploadChatFile } from "@/lib/chat-attachments";
import { kindsLine, linkedFile, refKey, type LinkedFile, type MediaKind, type PostFile, type PostMedia } from "@/lib/post-media";

const accepts: Record<MediaKind, string> = {
  image: "image/png,image/jpeg,image/gif,image/webp", video: "video/mp4,video/quicktime,video/webm,.m4v", document: "application/pdf",
};
const kindOf = ({ type, name }: File): MediaKind | undefined => /^image\/(?:png|jpeg|gif|webp)$/.test(type) ? "image"
  : /^video\//.test(type) || /\.(?:mp4|m4v|mov|webm)$/i.test(name) ? "video" : type === "application/pdf" ? "document" : undefined;
const maxBytes = 100 * 1024 ** 2;
const tabs: Record<MediaKind, string> = { image: "Pictures", video: "Videos", document: "PDFs" };

export type MediaPick = {
  title: string;
  /** What the platform takes, under the title. */
  line?: string;
  kinds: MediaKind[];
  /** Uses the file. A message says why it couldn't, and the picker stays open. */
  use: (file: PostFile) => Promise<string | undefined> | undefined;
  /** Asks OMA in the chat to make one instead. */
  ask?: () => void;
  /** The platform takes only a link to a file on the brand's own site: the picker asks for that link and offers no files. */
  link?: { hint: string; use: (file: LinkedFile) => void };
};

/** Hands it to OMA in the chat beside the page. */
function AskButton({ ask, disabled, onClose }: { ask: () => void; disabled?: boolean; onClose: () => void }) {
  return <button type="button" className="cb wh" disabled={disabled} onClick={() => { onClose(); ask(); }}>
    <Sparkles size={15} strokeWidth={2} aria-hidden="true" />Ask OMA to make one</button>;
}

function LinkForm({ kinds, link, ask, onClose }: { kinds: MediaKind[]; link: NonNullable<MediaPick["link"]>; ask?: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  return <form className="mp mp-link" onSubmit={(event) => {
    event.preventDefault();
    const file = linkedFile(typed, kinds);
    if (!file) return setProblem(`Paste the full link to ${kindsLine(kinds)}, starting with https://.`);
    link.use(file);
    onClose();
  }}>
    <label htmlFor="mp-link">Link to the file</label>
    <input id="mp-link" className="ds-input" type="url" inputMode="url" autoFocus placeholder="https://your-site.com/video.mp4" value={typed}
      onChange={(event) => { setTyped(event.target.value); setProblem(""); }} />
    <p>{link.hint}</p>
    {problem && <p className="ds-problem" role="alert">{problem}</p>}
    <div className="mp-ways"><button type="submit" className="cb pri" disabled={!typed.trim()}>Use this file</button>
      {ask && <AskButton ask={ask} onClose={onClose} />}</div>
  </form>;
}

type PickerProps = {
  campaign: string; post: string; pick: MediaPick;
  /** What the post already carries: those files can't be picked a second time. */
  media: PostMedia[];
  onClose: () => void;
};

export function MediaPicker(props: PickerProps) {
  const { pick, onClose } = props;
  return pick.link ? <HarborDialog title={pick.title} description={pick.line} onClose={onClose}>
    <LinkForm kinds={pick.kinds} link={pick.link} ask={pick.ask} onClose={onClose} /></HarborDialog> : <FilePicker {...props} />;
}

function FilePicker({ campaign, post, pick, media, onClose }: PickerProps) {
  const [files, setFiles] = useState<PostFile[]>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const [kind, setKind] = useState<MediaKind>();
  const chooser = useRef<HTMLInputElement>(null);
  // An upload that ends after the picker closed only joins the campaign's files.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  useEffect(() => {
    let current = true;
    postFilesAction(campaign, post).catch(() => ({ ok: false as const, message: "Couldn’t reach OMA. Try again." })).then((found) => {
      if (!current) return;
      setFiles(found.ok ? found.data : []);
      if (!found.ok) setProblem(found.message);
    });
    return () => { current = false; };
  }, [campaign, post]);

  const offered = (files ?? []).filter((file) => pick.kinds.includes(file.kind));
  const shown = kind ? offered.filter((file) => file.kind === kind) : offered;
  const present = pick.kinds.filter((each) => offered.some((file) => file.kind === each));
  const inPost = new Set(media.flatMap(({ preview }) => preview ? [refKey(preview)] : []));

  async function choose(file: PostFile) {
    setProblem("");
    setBusy("Adding it…");
    const refused = await pick.use(file);
    setBusy("");
    if (refused) setProblem(refused);
    else onClose();
  }

  async function upload(file: File) {
    const what = kindOf(file);
    if (!what || !pick.kinds.includes(what)) return setProblem(`Choose ${kindsLine(pick.kinds)}.`);
    if (file.size > maxBytes) return setProblem("This file is larger than 100 MB, the most OMA can post.");
    setProblem("");
    setBusy("Uploading…");
    try {
      const saved = await uploadChatFile(file, { onProgress: (received) => setBusy(`Uploading… ${Math.round(received / file.size * 100)}%`) });
      const added = await addPostFileAction(campaign, saved.id ?? "");
      if (!added.ok) throw new Error(added.message);
      if (!open.current) return;
      await choose(added.data);
    } catch (error) {
      setBusy("");
      setProblem(error instanceof Error && error.message ? error.message : "Couldn’t add this file. Try again.");
    }
  }

  return <HarborDialog title={pick.title} description={pick.line} width="wide" busy={Boolean(busy)} onClose={onClose}>
    <div className="mp">
      <div className="mp-ways">
        <input ref={chooser} type="file" hidden accept={pick.kinds.map((each) => accepts[each]).join(",")} aria-label="File from your computer"
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            event.target.value = "";
            if (file) void upload(file);
          }} />
        <button type="button" className="cb pri" disabled={Boolean(busy)} onClick={() => chooser.current?.click()}>
          <Upload size={15} strokeWidth={2.2} aria-hidden="true" />{busy || "Upload from your computer"}</button>
        {pick.ask && <AskButton ask={pick.ask} disabled={Boolean(busy)} onClose={onClose} />}
      </div>
      {problem && <p className="ds-problem" role="alert">{problem}</p>}
      <div className="mp-head">
        <h3>From this campaign</h3>
        {present.length > 1 && <div className="mp-tabs" role="group" aria-label="Show">
          {[undefined, ...present].map((each) => <button key={each ?? "all"} type="button" aria-pressed={kind === each} onClick={() => setKind(each)}>
            {each ? tabs[each] : "All"}</button>)}
        </div>}
      </div>
      {!files ? <p className="mp-none" role="status">Loading the campaign’s files…</p>
        : !shown.length ? <p className="mp-none">Nothing here yet that fits. Upload one{pick.ask ? ", or ask OMA to make one" : ""}.</p>
          : <ul className="mp-grid">{shown.map((file) => {
            const here = inPost.has(refKey(file));
            const name = file.file.replace(/^.*\//, "");
            return <li key={refKey(file)}><button type="button" className="mp-file" disabled={here || Boolean(busy)} title={name} onClick={() => void choose(file)}>
              <span className="mp-thumb"><MediaThumb kind={file.kind} url={file.url} /></span>
              <strong>{file.title || name}</strong>
              <span>{here ? "In this post" : file.used ? `Also in a post on ${file.used}` : name}</span>
            </button></li>;
          })}</ul>}
    </div>
  </HarborDialog>;
}

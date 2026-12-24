/** Shows the publisher's open tab while it waits for a person, and passes the person's clicks and typing to it. */

"use client";

import { startTransition, useActionState, useCallback, useEffect, useId, useState, type FormEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { answerBlockedTask } from "@/app/actions/tasks";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import type { LiveBrowserAction, LiveBrowserPicture } from "@/lib/server/agent-live-browser";
import type { TaskActionResult } from "@/lib/tasks";
import { Cushion } from "@/components/design-system";
import { MarkdownInline } from "@/components/workspace-document";
import { Bone, Busy } from "@/components/skeleton-parts";

const REFRESH_MS = 1500;
// How often an open real screen checks that the asked tab is still there.
const SCREEN_CHECK_MS = 5000;
// While OMA opens a closed page again: how often its card is looked for, and when that takes longer than it should.
const REOPEN_CHECK_MS = 10_000;
const REOPEN_SLOW_MS = 15 * 60_000;
// The publisher's tab closed (OMA's browser restarted, or it sat idle too long).
const GONE = 410;
// Screen pixels a press must travel before it counts as a drag rather than a click.
const DRAG_MIN_PX = 8;

/** A blocked publisher card the step belongs to (no listing yet): Done answers its question so its next run carries on. */
export type LiveBrowserTask = { board: string; id: string; event: number };

/** Stands in an open card's window while OMA opens its closed page again, and looks for the card until it is back. */
export function PageReopening({ title }: { title: string }) {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (slow) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > REOPEN_SLOW_MS) setSlow(true);
      else if (!document.hidden) router.refresh();
    }, REOPEN_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [router, slow]);
  return <>
    <h2 className="q-h">{title}</h2>
    <div className="ap-waiting" role="status">
      <b>{slow ? "STILL WORKING" : "PLEASE WAIT"}</b>
      <p className="q-p">{slow ? "This takes longer than it should. You can close this. The card comes back to your list if OMA needs you."
        : "The page was closed. OMA is opening it again. It shows here in a few minutes."}</p>
      {!slow && <p className="q-details">You can also close this. The card comes back to your list.</p>}
    </div>
    {!slow && <Busy as="span" label="Opening the page…" className="sk-section-bare"><Bone h={320} r={12} /></Busy>}
  </>;
}

export function LiveBrowser({ campaignId, publicationId, revision, reason, url, task, onReopening }: {
  campaignId: string;
  /** The listing the step belongs to; unused when `task` is given. */
  publicationId: string;
  revision: number;
  reason: string;
  url: string;
  task?: LiveBrowserTask;
  /** The page had closed and OMA opens it again: the card leaves the list until OMA asks again. */
  onReopening?: () => void;
}) {
  const key = task ? task.id : publicationId;
  const path = `/api/campaigns/${campaignId}/${task ? "tasks" : "publications"}/${key}/browser`;
  // The publisher's real browser screen when OMA's browser can show it; else the picture below.
  const [screen, setScreen] = useState<string | null>();
  const [picture, setPicture] = useState<LiveBrowserPicture>();
  const [problem, setProblem] = useState("");
  const [gone, setGone] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const router = useRouter();
  const [result, action, pending] = useActionState(task
    ? async (): Promise<{ message?: string; error?: string }> => {
      const answered: TaskActionResult = await answerBlockedTask(task.board, task.id, task.event,
        { body: "Done in the browser: the check is solved. Carry on from the page as it is now." })
        .catch((): TaskActionResult => ({ error: "Couldn’t reach OMA. Try again." }));
      if (answered.message) router.refresh();
      return answered.message ? { message: "Done. The publisher carries on from here." } : { error: answered.error };
    }
    : updateCampaignPublicationAction.bind(null, campaignId, publicationId), {},
  );
  const [reopened, reopen, reopening] = useActionState(async (): Promise<{ message?: string; error?: string }> => {
    if (!task) return {};
    const answered: TaskActionResult = await answerBlockedTask(task.board, task.id, task.event, { body: "The tab closed "
      + "before I got to it. Open the page again, fill it up to the check, and ask me again with browser-step." })
      .catch((): TaskActionResult => ({ error: "Couldn’t reach OMA. Try again." }));
    if (answered.message) {
      onReopening?.();
      router.refresh();
    }
    return answered.message ? { message: "OMA opens the page again and asks you here in a minute or two." } : { error: answered.error };
  }, {});
  const textId = useId();
  const finished = !!result.message || !!reopened.message;

  // A card whose tab closed asks the publisher to open it again by itself, once: the person never has to notice.
  useEffect(() => {
    if (gone && task && !finished && !reopening && !reopened.error) startTransition(() => reopen());
  }, [gone, task, finished, reopening, reopened.error, reopen]);

  useEffect(() => {
    let stopped = false;
    fetch(`${path}/screen`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (stopped) return;
      if (response.status === GONE) setGone(true);
      if (!response.ok || typeof body.password !== "string") return setScreen(null);
      const base = `browser-screen/${campaignId}/${key}`;
      const settings = new URLSearchParams({ autoconnect: "true", reconnect: "true", resize: "scale", show_dot: "true",
        path: `${base}/websockify`, password: body.password });
      setScreen(`/${base}/vnc.html#${settings}`);
    }, () => { if (!stopped) setScreen(null); });
    return () => { stopped = true; };
  }, [path, campaignId, key]);

  // While the real screen shows, notice when its tab goes away (the screen itself would just show another page).
  useEffect(() => {
    if (!screen || finished) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      fetch(`${path}/screen`, { cache: "no-store" }).then((response) => {
        if (response.status === GONE) setGone(true);
      }, () => undefined);
    }, SCREEN_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [path, screen, finished]);

  const show = useCallback(async (response: Response) => {
    const body = await response.json().catch(() => ({ error: "Couldn’t reach the publisher’s browser." }));
    if (!response.ok) {
      if (response.status === GONE) setGone(true);
      setProblem(body.error ?? "Couldn’t reach the publisher’s browser.");
      return;
    }
    setProblem("");
    setPicture(body as LiveBrowserPicture);
  }, []);

  useEffect(() => {
    if (finished || screen !== null) return;
    let stopped = false;
    async function refresh() {
      if (stopped || document.hidden) return;
      try {
        await show(await fetch(path, { cache: "no-store" }));
      } catch {
        setProblem("Couldn’t reach the publisher’s browser.");
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [path, finished, screen, show]);

  async function send(step: LiveBrowserAction) {
    setSending(true);
    try {
      await show(await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(step) }));
    } catch {
      setProblem("Couldn’t reach the publisher’s browser.");
    } finally {
      setSending(false);
    }
  }

  // Press, move and let go on the picture to drag (a slider or a drag-to-match puzzle); a press that barely moves is a click.
  const [pressed, setPressed] = useState<{ screenX: number; screenY: number; x: number; y: number }>();

  function onPage(event: PointerEvent<HTMLImageElement>, shown: LiveBrowserPicture) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - box.left) * shown.width / box.width,
      y: (event.clientY - box.top) * shown.height / box.height };
  }

  function press(event: PointerEvent<HTMLImageElement>) {
    if (!picture || sending || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPressed({ screenX: event.clientX, screenY: event.clientY, ...onPage(event, picture) });
  }

  function release(event: PointerEvent<HTMLImageElement>) {
    if (!picture || !pressed) return;
    const travel = Math.hypot(event.clientX - pressed.screenX, event.clientY - pressed.screenY);
    const end = onPage(event, picture);
    setPressed(undefined);
    void send(travel < DRAG_MIN_PX ? { type: "click", x: pressed.x, y: pressed.y }
      : { type: "drag", x: pressed.x, y: pressed.y, toX: end.x, toY: end.y });
  }

  function type(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text) return;
    void send({ type: "text", text });
    setText("");
  }

  return <section className="live-browser" aria-label="Publisher browser">
    {/* The publisher's words may be Markdown: a link or bold step reads as such. */}
    <div role="status"><strong>Needs you:</strong> <MarkdownInline text={reason} /></div>
    {screen && !finished && !gone && <>
      <p className="live-browser-hint">This is the publisher&rsquo;s real browser, on {url}. Use it as you would your
        own: click, drag and type in it. When the check is done, press Done and the publisher carries on from there.</p>
      <iframe className="live-browser-screen" src={screen} title={`The publisher’s browser at ${url}`}
        allow="clipboard-read; clipboard-write" />
    </>}
    {screen === undefined && !finished && <Busy as="span" label="Loading the browser…" className="sk-section-bare"><Bone h={320} r={12} /></Busy>}
    {screen === null && <>
    <p className="live-browser-hint">This is the publisher&rsquo;s tab on {url}. Click in the picture as you would on
      the page, or press, move and let go to drag. When the check is done, press Done and the publisher carries on
      from there.</p>
    {/* eslint-disable-next-line @next/next/no-img-element -- a live screenshot data URL; nothing to optimise. */}
    {picture && !finished && <img src={picture.image} alt={`The publisher’s browser at ${picture.url}`}
      width={picture.width} height={picture.height} draggable={false} onPointerDown={press} onPointerUp={release}
      onPointerCancel={() => setPressed(undefined)} data-busy={sending || undefined} />}
    {!picture && !problem && !finished && <Busy as="span" label="Loading the browser…" className="sk-section-bare"><Bone h={320} r={12} /></Busy>}
    {problem && !finished && !gone && <p role="alert" className="ds-problem">{problem}</p>}
    {!finished && <div className="live-browser-controls">
      <form onSubmit={type}>
        <label htmlFor={textId}>Type into the page</label>
        <input className="ds-input" id={textId} value={text} maxLength={500} onChange={(event) => setText(event.target.value)} disabled={sending} />
        <Cushion size="control" type="submit" disabled={sending || !text}>Type</Cushion>
      </form>
      {(["Enter", "Tab", "Backspace"] as const).map((key) =>
        <Cushion size="control" key={key} type="button" disabled={sending} onClick={() => send({ type: "key", key })}>{key}</Cushion>)}
      <Cushion size="control" type="button" disabled={sending} onClick={() => send({ type: "scroll", dy: -400 })}>Scroll up</Cushion>
      <Cushion size="control" type="button" disabled={sending} onClick={() => send({ type: "scroll", dy: 400 })}>Scroll down</Cushion>
    </div>}
    </>}
    {/* A card's tab can close while it waits for the person (OMA's browser restarted): OMA opens the page again and
        asks once more, by itself; the button is there if that didn't go through. */}
    {gone && !finished && <p role="status">{task ? "The page closed before you got to it. OMA is opening it again."
      : "The page closed before you got to it. OMA opens it again on its next try and asks you here."}</p>}
    {(gone || problem) && !finished && task && <form action={reopen}>
      <Cushion size="control" type="submit" disabled={reopening}>{reopening ? "Asking…" : "Open it again"}</Cushion>
    </form>}
    <form action={action}>
      <input type="hidden" name="operation" value="person-done" />
      <input type="hidden" name="revision" value={revision} />
      <Cushion tone="navy" size="control" type="submit" disabled={pending || finished}>Done</Cushion>
    </form>
    {result.error && <p role="alert" className="ds-problem">{result.error}</p>}
    {result.message && <p role="status">{result.message}</p>}
    {reopened.error && <p role="alert" className="ds-problem">{reopened.error}</p>}
    {reopened.message && <p role="status">{reopened.message}</p>}
  </section>;
}

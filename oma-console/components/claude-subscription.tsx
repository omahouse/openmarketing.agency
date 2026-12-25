/** Uses a Claude Pro or Max plan as the model key. The agent installs Claude Code if it needs to and runs
 *  `claude setup-token`; the owner only signs in on Claude's page. The terminal steps stay as a fallback. */

"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { claudeKeyReference, claudeSignInUrl, onAgentComputer, type ClaudeSignIn } from "@/lib/claude-sign-in";

/** Claude Code's documented installers. */
const INSTALLERS = [
  { label: "macOS, Linux, or WSL", command: "curl -fsSL https://claude.ai/install.sh | bash" },
  { label: "Windows PowerShell", command: "irm https://claude.ai/install.ps1 | iex" },
] as const;

/** Anthropic setup-tokens; Hermes sends these as subscription OAuth rather than as an API key. */
export const CLAUDE_TOKEN_PREFIX = "sk-ant-oat";

const FAILED = "Claude sign-in failed. Try again.";
/** What the dialog says while there is nothing for the owner to do. */
const PROGRESS: Partial<Record<ClaudeSignIn["status"], { title: string; detail: string }>> = {
  starting: { title: "Getting the Claude sign-in ready…", detail: "This takes a few seconds." },
  installing: { title: "Installing Claude Code…", detail: "OMA signs in with it on your agent’s computer. It’s only needed the first time, and can take a minute." },
  finishing: { title: "Finishing the sign-in…", detail: "This takes a few seconds." },
};

async function claudeAuth(body: object): Promise<ClaudeSignIn> {
  const response = await fetch("/api/agent/claude-sign-in", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : FAILED);
  return data as ClaudeSignIn;
}

/** Opens Claude's page once it is ready. False when the browser blocks it, which it does some seconds after the click. */
function openClaude(url: string) {
  const tab = window.open(url, "_blank");
  if (tab) tab.opener = null;
  return Boolean(tab);
}

export function ClaudeSubscriptionGuide({ id, keyField = "below", intro = true, claudeKey, onClaudeKey }: {
  id: string;
  /** Where the key field sits, for the terminal steps' wording. */
  keyField?: "above" | "below";
  /** `false` when a callout above already says what the plan needs. */
  intro?: boolean;
  /** The reference a finished sign-in left for the form to save; blank before one. */
  claudeKey: string;
  onClaudeKey: (reference: string) => void;
}) {
  const [session, setSession] = useState<ClaudeSignIn>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [wantsCode, setWantsCode] = useState(false);
  const [opened, setOpened] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  // Each sign-in gets a ticket; cancelling or unmounting retires it so a late poll result is ignored.
  const ticket = useRef(0);
  useEffect(() => () => { ticket.current += 1; }, []);

  async function signIn() {
    const mine = ++ticket.current;
    let offered = false;
    if (!dialog.current?.open) dialog.current?.showModal();
    setBusy(true);
    setOpened(false);
    setMessage("");
    setCode("");
    setWantsCode(false);
    try {
      let state = await claudeAuth({ action: "start" });
      for (;;) {
        if (ticket.current !== mine) {
          // Cancelled while this answer was on its way, maybe before the sign-in had an ID to cancel.
          claudeAuth({ action: "cancel", sessionId: state.sessionId }).catch(() => undefined);
          return;
        }
        setSession(state);
        if (state.status === "approved") {
          dialog.current?.close();
          onClaudeKey(claudeKeyReference(state.sessionId));
          break;
        }
        if (["expired", "cancelled", "error"].includes(state.status)) throw new Error(state.message || FAILED);
        const url = claudeSignInUrl(state, onAgentComputer(window.location.hostname));
        if (url && !offered) {
          offered = true;
          setOpened(openClaude(url));
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (ticket.current === mine) state = await claudeAuth({ action: "poll", sessionId: state.sessionId });
      }
    } catch (error) {
      if (ticket.current === mine) setMessage(error instanceof Error ? error.message : FAILED);
    }
    if (ticket.current !== mine) return;
    setSession(undefined);
    setBusy(false);
  }

  function cancel() {
    ticket.current += 1;
    if (session) claudeAuth({ action: "cancel", sessionId: session.sessionId }).catch(() => undefined);
    setSession(undefined);
    setBusy(false);
    dialog.current?.close();
  }

  async function submitCode() {
    if (!session || !code.trim()) return;
    setMessage("");
    try {
      await claudeAuth({ action: "submit", sessionId: session.sessionId, code: code.trim() });
      setCode("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : FAILED);
    }
  }

  if (claudeKey) {
    return (
      <div className="claude-guide" id={id} role="status">
        <p><strong>Signed in with Claude.</strong> Save to start using your plan.</p>
        <div className="claude-guide-choice">
          <Button type="button" size="sm" variant="outline" onClick={() => onClaudeKey("")}>Use an API key instead</Button>
        </div>
      </div>
    );
  }
  const local = typeof window !== "undefined" && onAgentComputer(window.location.hostname);
  const url = session && claudeSignInUrl(session, local);
  const ready = Boolean(url) && session?.status === "waiting";
  const asksCode = ready && (wantsCode || url === session?.codeUrl);
  const page = asksCode ? session?.codeUrl : url;
  const progress = PROGRESS[session?.status ?? "starting"] ?? PROGRESS.starting;
  return (
    <div className="claude-guide" id={id}>
      {intro && <p>Use your Claude Pro or Max plan instead of an API key. This needs extra usage credits on your Claude plan.</p>}
      <div className="claude-guide-choice">
        <Button type="button" size="sm" onClick={signIn} disabled={busy}>Sign in with Claude</Button>
      </div>
      {/* Escape cancels the sign-in too, so nothing keeps running behind a closed dialog. */}
      <dialog ref={dialog} className="claude-dialog" aria-labelledby={`${id}-title`} onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}>
        <div className="claude-dialog-status" aria-live="polite">
          {busy && !ready && <span className="claude-dialog-spinner" aria-hidden="true" />}
          <div>
            <h2 id={`${id}-title`}>{!busy ? "Claude sign-in stopped" : ready ? "Sign in with Claude" : progress?.title}</h2>
            {busy && <p>{!ready ? progress?.detail : opened ? "Sign in on the Claude page that opened. This page updates by itself."
              : "Claude is ready. Its page opens in a new tab."}</p>}
          </div>
        </div>
        {message && <p className="form-error" role="alert">{message}</p>}
        {ready && <ClaudePageLink url={page} />}
        {asksCode && (
          <div className="claude-guide-code">
            <label htmlFor={`${id}-code`}>{wantsCode ? "Open the Claude page again, then paste the code it shows" : "Paste the code Claude shows after you sign in"}</label>
            <div>
              {/* The guide sits inside the settings form, so Enter must not submit that form. */}
              <Input id={`${id}-code`} value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false}
                maxLength={512} onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  void submitCode();
                }} />
              <Button type="button" size="sm" onClick={submitCode} disabled={!code.trim()}>Continue</Button>
            </div>
          </div>
        )}
        <div className="claude-guide-choice">
          {ready && (
            <Button asChild size="sm" variant={opened ? "outline" : "default"}>
              <a href={page} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
                {opened ? "Open the Claude page again" : "Continue to Claude"}
              </a>
            </Button>
          )}
          {ready && !asksCode && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setWantsCode(true)}>Use a code instead</Button>
          )}
          {!busy && <Button type="button" size="sm" onClick={signIn}>Try again</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={cancel}>{busy ? "Cancel" : "Close"}</Button>
        </div>
      </dialog>
      <details>
        <summary>Use a terminal instead</summary>
        <ol>
          <li>Install Claude Code on your computer, if you don’t have it:
            {INSTALLERS.map((installer) => <Command key={installer.label} label={installer.label} command={installer.command} />)}
          </li>
          <li>Run this and sign in with your Claude account in the browser that opens:
            <Command label="Sign in" command="claude setup-token" />
          </li>
          <li>Copy the long-lived token it prints. It starts with <code>{CLAUDE_TOKEN_PREFIX}</code>.</li>
          <li>Paste it into the key field {keyField}, then save.</li>
        </ol>
      </details>
    </div>
  );
}

/** Claude's page as text. A tab can open and still not load, which Console can't see, so the link always shows. */
export function ClaudePageLink({ url }: { url?: string }) {
  if (!url) return null;
  return (
    <div className="claude-guide-link">
      <p>If the page doesn’t open, copy this link into your browser:</p>
      <Command label="Link" command={url} name="the Claude link" />
    </div>
  );
}

function Command({ label, command, name = command }: { label: string; command: string; /** What the copy button calls it. */ name?: string }) {
  const [copied, setCopied] = useState(false);
  const text = useRef<HTMLElement>(null);
  async function copy() {
    let done = true;
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      // Browsers have no clipboard on plain http. The older way copies the selected text, or at least leaves it selected.
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      done = document.execCommand("copy");
    }
    setCopied(done);
    if (done) setTimeout(() => setCopied(false), 2000);
  }
  return (
    <span className="claude-command">
      <span className="claude-command-label">{label}</span>
      <code ref={text}>{command}</code>
      <Button type="button" size="sm" variant="ghost" onClick={copy} aria-label={`Copy ${name}`}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </span>
  );
}

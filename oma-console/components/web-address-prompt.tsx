/**
 * After onboarding, Home asks once for a lasting web address when OMA has none: readers must open the newsletter's
 * links, sign-up pages and the blog. The steps send the owner to the server's terminal, never to a form here.
 * Settings → Hosting shows the same steps.
 */

"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";

import { HarborDialog } from "@/components/design-system/dialog";
import { Button } from "@/components/ui/button";
import { CLOUDFLARE_TOKENS_URL, TUNNEL_COMMAND, WEB_ADDRESS_PROMPT_CLOSED, needsWebAddress, unencryptedPage } from "@/lib/web-address";
import "./web-address-prompt.css";

export function WebAddressSteps({ unencrypted }: { unencrypted: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(TUNNEL_COMMAND);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* The command stays on screen to copy by hand. */ }
  }
  return <div className="web-address">
    {unencrypted && <p className="form-warning web-address-warning" role="note">
      <TriangleAlert aria-hidden size={16} />
      <span>This page is not encrypted (http). Do not paste a token here. Use the terminal on your server.</span>
    </p>}
    <ol>
      <li>Your domain must be in Cloudflare (the free plan is enough). Create an API token with{" "}
        <strong>Cloudflare Tunnel: Edit</strong> on your account, and <strong>DNS: Edit</strong> and{" "}
        <strong>Zone: Read</strong> on your domain.{" "}
        <a href={CLOUDFLARE_TOKENS_URL} target="_blank" rel="noreferrer">Open Cloudflare API tokens</a></li>
      <li>On your server, run:
        <span className="claude-command">
          <span className="claude-command-label">Terminal</span>
          <code>{TUNNEL_COMMAND}</code>
          <Button type="button" size="sm" variant="ghost" onClick={copy} aria-label={`Copy ${TUNNEL_COMMAND}`}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </span>
      </li>
      <li>Paste the token when it asks (it stays hidden), pick your domain and answer yes.</li>
    </ol>
    <p>OMA then opens at <strong>https://oma.your-domain</strong>, and each app gets its own address, such as{" "}
      <strong>news.your-domain</strong>.</p>
  </div>;
}

/** Calls back once the host says OMA has no lasting web address; nothing when hosting can't be read. */
function useNeedsWebAddress(skip: () => boolean, found: () => void) {
  useEffect(() => {
    if (skip()) return;
    const controller = new AbortController();
    fetch("/api/settings/hosting", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((status: { mode?: unknown } | null) => { if (status && needsWebAddress(status.mode)) found(); })
      .catch(() => {});
    return () => controller.abort();
    // Runs once per page: the hosting mode changes only through a restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Settings → Hosting: the same steps, while OMA has no lasting web address. */
export function WebAddressSection() {
  const [shown, setShown] = useState(false);
  const [unencrypted, setUnencrypted] = useState(false);
  useNeedsWebAddress(() => false, () => { setUnencrypted(unencryptedPage(window.location)); setShown(true); });
  if (!shown) return null;
  return <section className="ds-group" aria-label="Lasting web address">
    <h2 className="ds-group-title">Quickest lasting web address</h2>
    <WebAddressSteps unencrypted={unencrypted} />
  </section>;
}

export function WebAddressPrompt() {
  const [open, setOpen] = useState(false);
  const [unencrypted, setUnencrypted] = useState(false);
  useNeedsWebAddress(() => Boolean(window.localStorage.getItem(WEB_ADDRESS_PROMPT_CLOSED)),
    () => { setUnencrypted(unencryptedPage(window.location)); setOpen(true); });

  function close() {
    window.localStorage.setItem(WEB_ADDRESS_PROMPT_CLOSED, "1");
    setOpen(false);
  }

  if (!open) return null;
  return <HarborDialog title="Give OMA a lasting web address" onClose={close}
    description="People open the links in your emails, your sign-up pages and your blog. These need an HTTPS address on your own domain.">
    <WebAddressSteps unencrypted={unencrypted} />
    <div className="ds-dialog-foot">
      <p className="ds-note">Not now? A newsletter list gets a temporary address that changes when the server restarts.
        These steps stay in Settings → Hosting.</p>
      <Button type="button" onClick={close}>Close</Button>
    </div>
  </HarborDialog>;
}

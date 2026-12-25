/**
 * Opening a tool's Composio sign-in from a click. Browser-only: kept out of campaign-tools-view, which server code and
 * the owner bootstrap (compiled without the DOM types) import.
 */

import { composioConnectUrl, composioSignInLink, type ComposioSignIn } from "./campaign-tools-view";

/**
 * Opens a tool's sign-in in a new tab: the link OMA made with its own Composio key, so the account lands where OMA
 * checks, whichever Composio account the browser has open. The tab opens during the click, so no pop-up blocker stops
 * it, and goes to Composio's Apps page when there is no link. Already signed in, it closes again. With `hostKeys` it
 * closes without a link too: the Apps page would connect the person's own Composio account, not the host's.
 */
export async function openComposioSignIn(signIn: () => Promise<ComposioSignIn>, hostKeys = false): Promise<ComposioSignIn> {
  const tab = window.open("about:blank", "_blank");
  const result: ComposioSignIn = await signIn().catch(() => ({ error: "Couldn’t reach OMA." }));
  if (result.signedIn) {
    tab?.close();
    return result;
  }
  const link = result.url && composioSignInLink(result.url) ? result.url : undefined;
  if (!link && hostKeys) {
    tab?.close();
    return { error: result.error };
  }
  const url = link ?? composioConnectUrl();
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
  } else window.open(url, "_blank", "noopener,noreferrer");
  return result;
}

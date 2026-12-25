import type { AppInventory } from "./apps";
import type { CampaignToolConnections, ElsewhereTool, IntegrationBinding, ToolIntegration } from "./server/agent-workspace";

type Source = IntegrationBinding["source"] | "none";
export type ToolSourceSelection = { source: "" | Exclude<Source, "external-mcp"> }
  | { source: "external-mcp"; endpointId?: string };

export const toolSourceLabels = {
  "oma-managed": "OMA-managed (Local)", composio: "Composio", "external-mcp": "External MCP", none: "No connection",
} as const;

export function toolSourceOptions(row: ToolIntegration): { source: Source; enabled: boolean }[] {
  return [
    { source: "oma-managed", enabled: row.local && row.local_status !== "unsupported" },
    { source: "composio", enabled: Boolean(row.composio) },
    { source: "external-mcp", enabled: true },
    { source: "none", enabled: !row.explicit || row.binding !== null },
  ];
}

/** Show the registered name, but identify the choice by its existing ID. */
export function externalMcpChoices(row: ToolIntegration) {
  return row.external_endpoints.map(({ id, name }) => ({
    value: `external-mcp:${id}`, label: name, selection: { source: "external-mcp", endpointId: id } as const,
  }));
}

export const localReadiness = {
  unsupported: "No local connector available",
  unavailable: "Couldn’t verify the local app. Refresh connections or check Apps.",
  uninitialized: "Set up the apps runtime in Apps",
  missing: "Not installed",
  stopped: "Stopped",
  starting: "Starting · Refresh in a moment",
  unhealthy: "Unhealthy · Check the app in Apps",
  "no-url": "No reachable site URL · Check the app in Apps",
  replaced: "Saved installation is missing or replaced",
  "needs-setup": "Connection setup required",
  ready: "Ready to connect",
  connected: "Connected",
} as const;

type LocalBinding = Extract<IntegrationBinding, { source: "oma-managed" }>;
type LocalPreview = { state: keyof typeof localReadiness; replaced: boolean; url?: string; binding?: LocalBinding };

/** Workspace reports at most one installation for this catalog row. Fail closed on ambiguous inventory. */
export function localAppPreview(row: ToolIntegration): LocalPreview {
  const reported = row.local_status;
  const saved = row.binding?.source === "oma-managed" ? row.binding : undefined;
  const wasReplaced = Boolean(saved && reported === "replaced");
  const [app] = row.deployments;
  if (!row.local || reported === "unsupported") return { state: "unsupported", replaced: wasReplaced };
  if (row.deployments.length > 1 || (app && app.app_id !== row.id) || reported === "unavailable") {
    return { state: "unavailable", replaced: wasReplaced };
  }
  if (reported === "uninitialized") return { state: "uninitialized", replaced: wasReplaced };
  if (!app) {
    const missing = reported === "missing" || reported === "not-installed";
    const replaced = wasReplaced || Boolean(saved && missing);
    return { state: wasReplaced ? "replaced" : missing ? "missing" : "unavailable", replaced };
  }
  const { instance_id, app_id, deployment_id } = app;
  const same = saved?.instance_id === instance_id && saved.app_id === app_id && saved.deployment_id === deployment_id;
  const replaced = wasReplaced || Boolean(saved && !same);
  const candidate = URL.parse(app.url ?? "");
  const url = candidate && ["http:", "https:"].includes(candidate.protocol) && !candidate.username && !candidate.password
    && !candidate.search && !candidate.hash ? candidate.href : undefined;
  const preview = { replaced, url };
  switch (app.state) {
    case "stopped": case "starting": case "unhealthy": case "unavailable": return { ...preview, state: app.state };
    case "needs-setup": return { ...preview, state: "needs-setup" };
    case "running": break;
    default: return { ...preview, state: "unavailable" };
  }
  if (reported === "missing" || reported === "not-installed" || (wasReplaced && same)) return { ...preview, state: "unavailable" };
  if (reported === "stopped" || reported === "starting" || reported === "unhealthy") return { ...preview, state: reported };
  if (!url) return { ...preview, state: "no-url" };
  if (!replaced && same && (reported === "connected" || reported === "ready")) return { ...preview, state: "connected" };
  return {
    ...preview,
    state: !replaced && same && reported === "needs-setup" ? "needs-setup" : "ready",
    binding: { source: "oma-managed", instance_id, app_id, deployment_id },
  };
}

export function campaignAppMissing(row: ToolIntegration) {
  const local = localAppPreview(row);
  return local.state === "missing" && !local.replaced;
}

/** A campaign readiness check is not enough to identify an installable host catalog entry. */
export function campaignInstallCandidate(row: ToolIntegration, inventory: AppInventory) {
  if (!campaignAppMissing(row) || !inventory.initialized || !inventory.instance_id) return;
  const matches = inventory.apps.filter(({ app_id }) => app_id === row.id);
  const [app] = matches;
  if (matches.length === 1 && app.installable === true && app.deployment === null) return app;
}

/** Resolve a new choice: null clears the source, while undefined means there is nothing to save. */
export function connectionForSource(
  row: ToolIntegration, status: CampaignToolConnections, local: LocalPreview, selection: ToolSourceSelection,
): IntegrationBinding | null | undefined {
  switch (selection.source) {
    case "none": return row.explicit && row.binding === null ? undefined : null;
    case "oma-managed": return local.binding;
    case "external-mcp": {
      const endpoint = row.external_endpoints.find(({ id }) => id === selection.endpointId);
      if (row.binding?.source === "external-mcp" && row.binding.endpoint_id === endpoint?.id) return;
      return endpoint ? { source: "external-mcp", endpoint_id: endpoint.id } : undefined;
    }
    case "composio":
      return row.binding?.source !== "composio" && row.composio && status.configured
        && (row.composio_status === "not-selected" || status.connections[row.composio] === true || row.composio_instant === true)
        ? { source: "composio" } : undefined;
  }
}

/**
 * Whether a campaign tool is ready for the agents: it has a saved source, and that source works now. A campaign needs
 * every one of its tools connected before it starts.
 */
export function toolConnected(row: ToolIntegration, status: Pick<CampaignToolConnections, "configured" | "connections">) {
  const binding = row.binding;
  if (!binding) return false;
  switch (binding.source) {
    case "oma-managed":
      return row.deployments.some((deployment) => deployment.instance_id === binding.instance_id
        && deployment.app_id === binding.app_id && deployment.deployment_id === binding.deployment_id
        && deployment.state === "running" && Boolean(deployment.url))
        && (!row.local_status || ["ready", "running", "connected"].includes(row.local_status));
    case "composio":
      return Boolean(row.composio && status.configured && !row.account_missing
        && (status.connections[row.composio] === true || row.composio_instant));
    case "external-mcp":
      return row.external_endpoints.some(({ id }) => id === binding.endpoint_id);
  }
}

/** The campaign's tools that still need connecting, in their saved order. */
export function unconnectedTools(status: CampaignToolConnections) {
  return (status.integrations ?? []).filter((row) => !toolConnected(row, status));
}

/**
 * Whether opening the campaign goes through its connect step first: only before it has ever started, while a tool is
 * unconnected and the person hasn't chosen to continue without it. A started campaign, running or paused, opens
 * straight away; its Overview says what isn't connected and its Setup tab connects it.
 */
export function needsConnectStep({ started, later, unconnected, appLogin = false, badges = false }: {
  started: boolean; later: boolean; unconnected: number;
  /** The campaign opens the product and has no test account for it yet. */
  appLogin?: boolean;
  /** The campaign lists on badge directories and the owner hasn't said how badges go. */
  badges?: boolean;
}) {
  return !started && !later && (unconnected > 0 || appLogin || badges);
}

/** Whether the owner still has to say how badge directories go: asked once, before the first start. */
export function needsBadgeChoice(configuration: { asksBadges?: boolean; badges?: string | null } | undefined) {
  return Boolean(configuration?.asksBadges && !configuration.badges);
}

/** Whether the owner still has to say how the campaign signs in to their product. */
export function needsAppLogin(login: { noSignIn: boolean; saved: object | null } | undefined) {
  return Boolean(login && !login.saved && !login.noSignIn);
}

/** The title OMA gives the card that tries a saved account; blocked, it means the sign-in failed. */
export const appLoginCheckTitle = "Check the app sign-in";

/** What the owner must still do about the product's sign-in: add an account, or replace one that failed. */
export function appLoginProblem(login: { noSignIn: boolean; saved: { state: string } | null } | undefined) {
  return needsAppLogin(login) ? "missing" as const : login?.saved?.state === "failed" ? "failed" as const : undefined;
}

/** The product's address as a person says it. */
export function appHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** What a task that waits for the product's test account asks, in OMA's words. */
export function appLoginAsk(login: { url: string; saved: { note?: string } | null }) {
  const host = appHost(login.url);
  return login.saved ? `OMA couldn’t sign in to ${host}. ${login.saved.note ?? ""}`.trim() + "\n\nSave another test account."
    : `OMA needs a test account for ${host}.\n\nUse one with sample data, not your own.`;
}

/** An account signed in to a tool's app, with the label its owner tells it from the others by. */
export type ToolAccount = NonNullable<ToolIntegration["accounts"]>[number] & { label: string };

/** The apps whose accounts people know by their @handle. */
const byHandle = new Set(["instagram", "threads", "x"]);

/**
 * The accounts signed in to a tool's app, each by a name its owner can tell from the others: what the app calls it, with
 * Composio's words for it (blue-fox in instagram_blue-fox) when the app gives no name, or gives two accounts the same one.
 */
export function toolAccounts({ id: tool, accounts = [] }: Pick<ToolIntegration, "id" | "accounts">): ToolAccount[] {
  return accounts.map((account) => {
    const { id, name } = account;
    const called = name && byHandle.has(tool) && /^[\w.]+$/.test(name) ? `@${name}` : name;
    const alone = accounts.filter((other) => other.name === name).length === 1;
    return { ...account, label: called && alone ? called : `${called || "Account"} · ${id.slice(id.lastIndexOf("_") + 1)}` };
  });
}

/** The account a tool works on, when that is known: the one chosen, or the only one signed in. */
export function accountInUse(row: ToolIntegration, chosen?: string) {
  const { binding } = row;
  if (binding && binding.source !== "composio") return;
  const accounts = toolAccounts(row), id = chosen ?? binding?.account;
  return id ? accounts.find((account) => account.id === id) : accounts.length === 1 ? accounts[0] : undefined;
}

/** Whether the owner has an account to choose: several are signed in, or the chosen one isn't any more while another is. */
export function choosesAccount({ binding, accounts = [], account_missing }: ToolIntegration) {
  return binding?.source === "composio" && accounts.length > (account_missing ? 0 : 1);
}

/** How a tool can be connected: through Composio, or on the user's own server. */
export type ToolWay = "connect" | "self";

/** The way a tool starts on: its own server when it's saved there or Composio can't connect it, else Composio. */
export function toolWay(row: ToolIntegration): ToolWay {
  return row.binding?.source === "oma-managed" || !row.composio ? "self" : "connect";
}

/**
 * The next step to connect a tool one way: what to tell the user, the button's label, and what it does. A step either
 * goes somewhere (`href`), saves a source (`binding`), opens Composio to sign in (`composio`, after saving Composio as
 * the source when it can be), or checks again (`check`). `unavailable`: nothing the person can do connects it this way,
 * so the note stands alone, with no button.
 */
export type ToolStep = {
  note: string; label?: string; href?: string; binding?: IntegrationBinding; composio?: boolean; check?: boolean; unavailable?: boolean;
};

/** Composio's guide to connecting a toolkit it has no managed sign-in for, with the person's own credentials. */
export const customAuthGuide = "https://docs.composio.dev/docs/custom-auth-configs";

/** Composio's page for one toolkit, which walks through creating the developer app and auth config for it. */
export function toolkitAuthGuide(slug: string | null | undefined) {
  return slug && /^[a-z0-9_]+$/.test(slug) ? `https://docs.composio.dev/toolkits/${slug}` : customAuthGuide;
}

export function toolStep(row: ToolIntegration, status: CampaignToolConnections, campaignId: string, way: ToolWay): ToolStep {
  const name = row.name;
  if (way === "connect") {
    if (status.hostKeys && !status.configured) return { note: `${name} can’t be connected yet: your hosting service hasn’t turned on app sign-ins.`, label: "Check again", check: true };
    if (!status.configured) return { note: `Add your Composio key in Settings to connect ${name}.`, label: "Open Settings", href: "/settings#composio-url" };
    const signedIn = row.composio ? status.connections[row.composio] === true && !row.account_missing : false;
    const binding = connectionForSource(row, status, localAppPreview(row), { source: "composio" }) ?? undefined;
    if (signedIn || (row.composio_instant && !row.account_missing)) {
      return { note: signedIn ? `Your ${name} account is signed in. Use it for this campaign.`
        : status.hostKeys ? `${name} needs no account.`
          : `${name} runs on Composio Instant: no account needed, each call is paid from your Composio wallet.`,
        label: `Use ${name}`, binding };
    }
    if (row.connectable === false) {
      // The credentials would go in the host's Composio project, which the owner can't open.
      if (status.hostKeys) return { note: `${name} can’t be connected here yet. Remove it to run this campaign without it.`, unavailable: true };
      return { note: `Composio has no one-click sign-in for ${name}. Add your own ${name} credentials as a custom auth config in Composio, or remove ${name} from this campaign.`,
        label: "Add your own credentials", href: toolkitAuthGuide(row.composio) };
    }
    if (row.account_missing) {
      return { note: `The ${name} account this campaign uses isn’t signed in any more. ${row.accounts?.length ? "Choose another one, or sign in again" : "Sign in again"}.`,
        label: `Sign in with ${name}`, composio: true };
    }
    return { note: `Composio opens the ${name} sign-in. Sign in to the account OMA should use, then come back here.`, label: `Sign in with ${name}`, binding, composio: true };
  }
  const local = localAppPreview(row);
  const apps = (intent: string) => `/apps?${new URLSearchParams({ app: row.id, intent, campaign: campaignId })}`;
  switch (local.state) {
    case "ready": return { note: `${name} is running on your server. Use it for this campaign.`, label: `Use your ${name}`, binding: local.binding };
    case "missing": return { note: `We set up ${name} on your own server.`, label: `Install ${name}`, href: apps("install") };
    case "stopped": return { note: `Your ${name} is stopped. Start it, then come back here.`, label: `Start ${name}`, href: apps("start") };
    case "starting": return { note: `${name} is starting. Check again in a moment.`, label: "Check again", check: true };
    default: return { note: `${localReadiness[local.state]}.`, label: "Open Apps", href: "/apps" };
  }
}

/** Whether people outside the server can open an address, today and later: not a local name or a temporary tunnel. */
const lastingAddress = ({ protocol, hostname }: URL) => protocol === "https:" && !/(^|\.)(localhost|trycloudflare\.com)$/.test(hostname);

/** How a connected tool is connected, in a few words: with the account it works on, when the app names it. */
export function toolVia(row: ToolIntegration, status: CampaignToolConnections) {
  const binding = row.binding;
  if (binding?.source === "oma-managed") {
    const url = URL.parse(localAppPreview(row).url ?? "");
    if (row.id === "shlink" && url && !lastingAddress(url)) return "Runs on your server · readers can’t open its links until it has a web address";
    return url ? `Runs on your server · ${url.host}${url.pathname.replace(/\/$/, "")}` : "Runs on your server";
  }
  if (binding?.source === "external-mcp") {
    return `Connected through ${row.external_endpoints.find(({ id }) => id === binding.endpoint_id)?.name ?? "an External MCP"}`;
  }
  if (!row.composio_instant || status.connections[row.composio ?? ""] === true) {
    const account = accountInUse(row), count = row.accounts?.length ?? 0;
    if (account?.name) return `${account.label} · through Composio`;
    return !account && count > 1 ? `${count} accounts signed in · the agents pick one` : "Connected through Composio";
  }
  return status.hostKeys ? "No account needed" : "Runs on Composio Instant · paid from your Composio wallet";
}

/**
 * Where a campaign tool stands: connected, saved but not working (it needs attention), not connected yet, or `off`
 * when the user chose no connection for it. Whether the agents have picked up a change is the campaign's sync, not
 * the tool's connection, so it isn't part of this.
 */
export function toolState(row: ToolIntegration, status: CampaignToolConnections) {
  if (toolConnected(row, status)) return "connected";
  return row.binding ? "attention" : row.explicit ? "off" : "missing";
}

/** Syncs in a row that leave changes still waiting before the automatic sync gives way to the person's retry. */
export const maxAutoSyncs = 2;

/** The automatic sync on the Setup tab: the revision it last synced, whether it's running, its error, and its run count. */
export type ToolsApply = { revision?: string; applying: boolean; error?: string; syncs: number };

/**
 * Whether to sync a campaign's saved tool changes now: it has started (before that, Start applies them), the agents
 * haven't picked up a change, every tool is connected (until then the change waits for the person), nothing else is
 * busy, and this revision hasn't been synced already.
 */
export function autoSyncDue({ started, waiting, connected, revision, busy, apply }: {
  started: boolean; waiting: boolean; connected: boolean; revision?: string; busy: boolean; apply: ToolsApply;
}) {
  return started && waiting && connected && Boolean(revision) && !busy && !apply.applying && apply.revision !== revision
    && apply.syncs < maxAutoSyncs;
}

const names = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** What a started campaign says about its saved tool changes. */
export type ToolSyncNotice = { kind: "applying" | "failed" | "waiting"; title: string; text: string; sync: boolean };

/**
 * What a started campaign says about its saved tool changes: they're syncing (or about to), the sync failed, or they
 * wait because a tool isn't connected. Nothing once the agents have them, or before the first start.
 */
export function toolSyncNotice({ started, waiting, connected, due, apply, running, missing }: {
  started: boolean; waiting: boolean; connected: boolean; due: boolean; apply: ToolsApply; running: boolean; missing: string[];
}): ToolSyncNotice | undefined {
  if (!started || !waiting) return;
  if (apply.applying || due) {
    return { kind: "applying", title: "Syncing tool changes", sync: false,
      text: `Applying your tool changes to the agents…${running ? " Work that is running now continues. New tasks use the new tools." : ""}` };
  }
  if (apply.error || apply.syncs >= maxAutoSyncs) {
    return { kind: "failed", title: "Tool changes didn’t reach the agents", sync: true,
      text: `${apply.error ?? "Some saved tool changes still haven’t reached the agents."} Sync to try again.` };
  }
  if (!connected) {
    const one = missing.length === 1;
    return { kind: "waiting", title: "Tool changes are waiting to sync", sync: true,
      text: `${names.format(missing)} ${one ? "isn’t" : "aren’t"} connected yet. Connect ${one ? "it" : "them"} and the `
        + "changes sync by themselves, or sync now." };
  }
  return { kind: "applying", title: "Syncing tool changes", sync: false, text: "Your tool changes sync in a moment." };
}

/**
 * The campaign header's one-line account of its tools: syncing, a failed sync, how many aren't connected, or all
 * connected. Nothing before the first check answers, or for a campaign without tools.
 */
export function toolsSummary({ checked, total, missing, notice }: {
  checked: boolean; total: number; missing: number; notice?: ToolSyncNotice;
}): { tone: "sky" | "peach" | "mint"; label: string } | undefined {
  if (!checked || !total) return;
  if (notice?.kind === "applying") return { tone: "sky", label: "Syncing tools…" };
  if (notice?.kind === "failed") return { tone: "peach", label: "Tool sync failed" };
  if (missing) return { tone: "peach", label: missing === 1 ? "1 tool not connected" : `${missing} tools not connected` };
  return { tone: "mint", label: total === 1 ? "Tool connected" : "Tools connected" };
}

/**
 * The Composio dashboard. OMA doesn't know the person's organization or project, so links use Composio's `~` paths,
 * which open the page in whichever organization and project the person has open (Composio's own docs link this way).
 * The org-less `/~/connect/apps` answers 404, so Connect pages go through `/~/org/connect`.
 */
export const composioDashboard = "https://dashboard.composio.dev";

/** Composio's MCP router, the endpoint a consumer (ck_) key works with. */
export const defaultComposioUrl = "https://connect.composio.dev/mcp";

/** Composio's Apps page, where the person picks a toolkit and signs in to its account. */
export const composioAppsUrl = `${composioDashboard}/~/org/connect/apps`;

/** The project settings where Instant Toolkits is turned on; Composio leaves it off by default. */
export const composioInstantSettingsUrl = `${composioDashboard}/~/project/settings/general`;

/** Billing: the organization's prepaid Composio wallet that every Instant call is charged to. */
export const composioWalletUrl = `${composioDashboard}/~/org/settings/billing`;

/** Where the person connects a tool in Composio when OMA has no sign-in link for it: Composio's Apps page. */
export function composioConnectUrl() {
  return composioAppsUrl;
}

/** OMA's answer when asked for a tool's sign-in link: the link, or why there is none (`signedIn`: already signed in). */
export type ComposioSignIn = { url?: string; error?: string; signedIn?: boolean };

/** Whether a link is an https page on Composio's own domain: all a sign-in link may open. */
export function composioSignInLink(value: string) {
  const url = URL.parse(value);
  return Boolean(url && url.protocol === "https:" && !url.username && !url.password && !url.port
    && (url.hostname === "composio.dev" || url.hostname.endsWith(".composio.dev")));
}

/** What to say when there was no sign-in link: Composio's Apps page opened instead, or nothing did on a host's Composio. */
export function signInFallback(result: ComposioSignIn, name: string, hostKeys = false) {
  if (result.url || result.signedIn) return;
  if (hostKeys) return result.error ?? "OMA couldn’t get a sign-in link. Try again in a moment.";
  return `${result.error ?? "OMA couldn’t get a sign-in link."} Composio’s Apps page opened: choose ${name} there.`;
}

/** Whether a tool would run on Composio Instant (paid from the wallet) rather than an account the person signed in. */
export function runsOnInstant(row: ToolIntegration, status: Pick<CampaignToolConnections, "configured" | "connections">) {
  return Boolean(row.composio_instant && row.composio && status.configured && status.connections[row.composio] !== true);
}

/** Whether to say a tool spends the owner's Composio wallet. On a host's Composio, the wallet is the host's. */
export function spendsOwnWallet(row: ToolIntegration, status: Pick<CampaignToolConnections, "configured" | "connections" | "hostKeys">) {
  return !status.hostKeys && runsOnInstant(row, status);
}

/** How the tool-connections answer names OMA's own Settings among the places a connection is used. */
export const usedByOma = "OMA";

/** Where a connection is used, in a few words: "used in Search Content and Technical SEO", "used by OMA". */
export function usedIn(places: string[]) {
  const campaigns = places.filter((place) => place !== usedByOma);
  const parts = [campaigns.length ? `in ${names.format(campaigns)}` : "", places.includes(usedByOma) ? "by OMA" : ""];
  return `used ${parts.filter(Boolean).join(" and ")}`;
}

function sameBinding(a: IntegrationBinding | null | undefined, b: IntegrationBinding | null | undefined) {
  if (!a || !b || a.source !== b.source) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key]);
}

/**
 * A connection another campaign or OMA has for this tool that works now, which the person can reuse here: the binding
 * to save, the button (`Use surajbeston`), the whole choice (`Use surajbeston (used in Technical SEO)`) and the line
 * that says where it comes from. Nothing is reused until the person picks one.
 */
export type ReuseChoice = { binding: IntegrationBinding; button: string; label: string; note: string };

export function reuseChoices(
  status: Pick<CampaignToolConnections, "elsewhere">, toolId: string, current?: IntegrationBinding | null,
): ReuseChoice[] {
  const tool: ElsewhereTool | undefined = status.elsewhere?.find(({ id }) => id === toolId);
  if (!tool) return [];
  return tool.connections.filter(({ working, binding }) => working === true && !sameBinding(binding, current))
    .map(({ binding, account, used_in }) => {
      const where = usedIn(used_in);
      const button = `Use ${account ?? `that ${tool.name}`}`;
      return { binding, button, label: `${button} (${where})`,
        note: `${tool.name}${account ? ` · ${account}` : ""} is connected and ${where}.` };
    });
}

/**
 * The row's own way to connect, offered beside the reuse choices as "Connect another account". None when that way
 * only saves one of the reuse choices again (a tool that reuses Composio can switch between all its accounts), or when
 * it just checks again.
 */
export function anotherAccount(step: ToolStep | undefined, choices: ReuseChoice[]) {
  if (!step || step.check || step.unavailable || !choices.length) return;
  if (step.binding && !step.composio && choices.some(({ binding }) => sameBinding(binding, step.binding)
    || (binding.source === "composio" && step.binding?.source === "composio"))) return;
  return step;
}

/**
 * Tools an agent asked for that this campaign doesn't have yet (named in the Tools link of its card), each with the
 * connections elsewhere the person can reuse. A tool the campaign has shows on its own row instead.
 */
export function askedTools(status: CampaignToolConnections, asked: string[]) {
  const have = new Set((status.integrations ?? []).map(({ id }) => id));
  return [...new Set(asked)].filter((id) => !have.has(id)).flatMap((id) => {
    const tool = status.elsewhere?.find((item) => item.id === id);
    return tool ? [{ id, name: tool.name, composio: tool.composio, choices: reuseChoices(status, id),
      // Adding a tool that is signed in to Composio connects it at once, and its row then switches between the accounts.
      composioReuse: tool.connections.some(({ binding, working }) => binding.source === "composio" && working === true) }] : [];
  });
}

/** The tool ids a card's Tools link names (`?connect=github,wordpress`), at most 8 valid ids. */
export function connectParam(value: string | null | undefined) {
  return (value ?? "").split(",").map((id) => id.trim()).filter((id) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)).slice(0, 8);
}

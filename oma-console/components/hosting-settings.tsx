"use client";

import Link from "next/link";
import { Check, LockKeyhole, Route, Server, ShieldCheck, SquareTerminal, Unlock } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { z } from "zod";

import { Cushion, objects } from "@/components/design-system";
import { usePublicAccessPolling } from "@/lib/public-access-polling";
import { CloudflareDashboardLink } from "./cloudflare-dashboard-link";
import { SectionSkeleton } from "@/components/skeleton-parts";

const modeNames = {
  local: "Private only",
  "public-http": "Public HTTP",
  direct: "Direct HTTPS",
  external: "Your own proxy",
  tunnel: "Your Cloudflare tunnel",
  "managed-tunnel": "Managed tunnel",
} as const;

const hostingInputMode = z.enum(["local", "direct", "external", "tunnel", "managed-tunnel"]);
const statusSchema = z.object({
  mode: z.enum([...hostingInputMode.options, "public-http"]),
  consoleUrl: z.string(),
  managed: z.boolean(), editable: z.boolean().optional(),
  applied: z.boolean(),
  acmeEmail: z.string().optional(),
  bindAddress: z.string().optional(),
  httpPort: z.number().optional(),
  trustedProxyIps: z.array(z.string()).optional(),
  origin: z.string().optional(),
  connectorState: z.enum(["connected", "ready", "disabled", "missing", "starting", "degraded", "unavailable"]).optional(),
  provisioningUrl: z.string().optional(),
  canResume: z.boolean().optional(),
  canSwitchFromTunnel: z.literal(true).optional(),
  publicAccess: z.enum(["unconfirmed", "confirmed", "verified"]).optional(),
  publicVerifiedAt: z.iso.datetime().optional(),
  verificationEnabled: z.boolean().optional(),
  transition: z.object({ state: z.enum(["applying", "pending", "live", "failed"]), message: z.string().optional() }).optional(),
});
export type HostingStatus = z.infer<typeof statusSchema>;
const changeSchema = statusSchema.extend({
  mode: hostingInputMode, appDomains: z.array(z.string()), dnsRequired: z.boolean(), stopsOwnConnector: z.literal(true).optional(),
});
const connectorChangeSchema = changeSchema.extend({ mode: statusSchema.shape.mode.exclude(["tunnel", "managed-tunnel"]), managed: z.literal(false) });
type HostingChange = z.infer<typeof changeSchema>;
type StandardInputs = Pick<HostingStatus, "acmeEmail" | "bindAddress" | "httpPort" | "trustedProxyIps"> & {
  mode: "local" | "direct" | "external";
  consoleUrl?: string;
};
type TunnelInputs = { mode: "tunnel"; consoleUrl: string };
type ManagedInputs = { mode: "managed-tunnel"; provisioningUrl: string; installationId: string };
type HostingInputs = StandardInputs | TunnelInputs | ManagedInputs;
type HostingInputMode = HostingInputs["mode"];
type HostingPlan = { inputs: HostingInputs; result: HostingChange };
type ResumeRequest = { mode: "managed-tunnel"; action: "resume" };
type ConnectRequest = { mode: "tunnel"; action: "connect"; connectorToken: string };
type ConfirmPublicAccessRequest = { mode: Exclude<HostingStatus["mode"], "local">; action: "confirm-public-access"; consoleUrl: string };
type HostingUpdate = (HostingInputs & { action: "plan" }) | ((StandardInputs | TunnelInputs) & { action: "apply" }) |
  (ManagedInputs & { action: "apply"; enrollmentToken: string }) | ResumeRequest | ConnectRequest;
type PasswordField = Pick<HTMLInputElement, "value">;
const tunnelCredential = {
  tunnel: { name: "connectorToken", label: "Cloudflare connector token or Docker command", hint: "Paste the full Docker command or just its connector token, not a Cloudflare management API token. OMA extracts the token and never runs the pasted command." },
  "managed-tunnel": { name: "enrollmentToken", label: "One-time enrollment token", maxLength: 4096, hint: "Use the enrollment token your hosting controller issued for this installation ID." },
} as const;

const loadFailure = "Could not load hosting settings. Make sure the OMA host is available and try again.";
const planFailure = "Could not preview the hosting change. Check the settings and try again.";
const applyFailure = "Could not confirm the hosting change. Check status before trying again. Use private access if this address stops responding.";
const confirmFailure = "Could not record public access. Check status before trying again.";
const connectFailure = "Could not connect the Cloudflare connector on the OMA host. This step does not publish the Console. Check status or try again from the private loopback Console. If it keeps failing, ask your host operator to check local Docker.";
const errorSchema = z.object({ error: z.string().min(1) });
const connectorOwnershipConflict = z.object({ code: z.literal("CONNECTOR_OWNERSHIP_CONFLICT") });
class HostingConnectorConflict extends Error {
  constructor() { super("An existing Docker tunnel resource belongs to a different connector. Hosting has not changed. Ask your host operator to review the old tunnel resources before retrying."); }
}

export function requestHosting(update?: ConfirmPublicAccessRequest, signal?: AbortSignal): Promise<HostingStatus>;
export function requestHosting(update: HostingUpdate): Promise<HostingChange>;
export async function requestHosting(update?: HostingUpdate | ConfirmPublicAccessRequest, signal?: AbortSignal) {
  const connecting = update?.action === "connect";
  const sendsCredential = connecting || (update?.action === "apply" && update.mode === "managed-tunnel");
  const response = await fetch("/api/settings/hosting", {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal,
    ...(update ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update) } : { method: "GET" }),
  }).catch(() => null);
  const body: unknown = await response?.json().catch(() => null);
  if (response?.ok) {
    const result = (connecting ? connectorChangeSchema : !update || update.action === "confirm-public-access" ? statusSchema : changeSchema).safeParse(body);
    if (result.success) return result.data;
  } else if (connecting && response?.status === 409 && connectorOwnershipConflict.safeParse(body).success) {
    throw new HostingConnectorConflict();
  } else if (!sendsCredential) {
    const failure = errorSchema.safeParse(body);
    if (failure.success) throw new Error(failure.data.error);
  }
  throw new Error(!update ? loadFailure : connecting ? connectFailure : update.action === "plan" ? planFailure :
    update.action === "confirm-public-access" ? confirmFailure : applyFailure);
}

export async function planHosting(values: HostingInputs): Promise<HostingPlan> {
  // Keep only public setup fields, even if a caller passes extra properties.
  const inputs = values.mode === "tunnel" ? { mode: values.mode, consoleUrl: values.consoleUrl } :
    values.mode === "managed-tunnel" ? { mode: values.mode, provisioningUrl: values.provisioningUrl, installationId: values.installationId } : values;
  const result = await requestHosting({ ...inputs, action: "plan" });
  const changedController = inputs.mode === "managed-tunnel" && result.provisioningUrl !== undefined &&
    httpsOrigin(result.provisioningUrl) !== inputs.provisioningUrl;
  if (result.mode !== inputs.mode || result.managed || changedController || result.transition?.state === "applying") {
    throw new Error("Hosting changed before the preview was ready. Check hosting status and try again.");
  }
  return { inputs, result };
}

class HostingCredentialError extends Error {}

function readCloudflareConnectorToken(value: string): string {
  const input = value.trim();
  // Recognize the dashboard command as text, never as shell syntax.
  const dockerCommand = /^docker[ \t]+run[ \t]+cloudflare\/cloudflared:latest[ \t]+tunnel[ \t]+--no-autoupdate[ \t]+run[ \t]+--token[ \t]+(["']?)([A-Za-z0-9_+/=\-]{1,16384})\1$/;
  const token = /^[A-Za-z0-9_+/=\-]{1,16384}$/.test(input) ? input : dockerCommand.exec(input)?.[2];
  if (!token) throw new HostingCredentialError("Paste the Cloudflare connector token or the full Docker command shown by Cloudflare.");
  return token;
}

export async function applyHosting(plan: HostingPlan, field?: PasswordField): Promise<HostingChange> {
  const { inputs } = plan;
  if (inputs.mode === "tunnel") return requestHosting({ mode: "tunnel", consoleUrl: inputs.consoleUrl, action: "apply" });
  if (inputs.mode !== "managed-tunnel") return requestHosting({ ...inputs, action: "apply" });
  const value = field?.value ?? "";
  if (field) field.value = "";
  if (!value) throw new HostingCredentialError("Enter the one-time enrollment token before applying.");
  return requestHosting({ mode: "managed-tunnel", provisioningUrl: inputs.provisioningUrl, installationId: inputs.installationId, action: "apply", enrollmentToken: value });
}

export async function connectHosting(field: PasswordField): Promise<HostingChange> {
  const value = field.value;
  field.value = "";
  return requestHosting({ mode: "tunnel", action: "connect", connectorToken: readCloudflareConnectorToken(value) });
}

export function resumeProvisioning(): Promise<HostingChange> {
  return requestHosting({ mode: "managed-tunnel", action: "resume" });
}

const setupCard = "hst-card hosting-card";
const modeHelp: Record<HostingStatus["mode"], string> = {
  local: "From this server or over SSH. Nothing public.",
  direct: "Point a domain here. OMA handles HTTPS.",
  external: "Use the reverse proxy or load balancer you have.",
  tunnel: "No inbound ports to open.",
  "managed-tunnel": "Your hosting provider gives you the address.",
  "public-http": "Unencrypted access by IPv4. Enable this mode from the OMA CLI only.",
};
/** Each mode's icon, drawn on its own tint as the design does. */
const modeIcons: Record<HostingStatus["mode"], string> = {
  tunnel: "/design-system/hosting/cloud.svg", local: "/design-system/hosting/lock.svg", direct: "/design-system/hosting/globe.svg",
  external: "/design-system/hosting/route.svg", "managed-tunnel": "/design-system/hosting/server.svg", "public-http": "/design-system/hosting/globe.svg",
};
type SetupStep = "choose" | "configure" | "review" | "finish";
const setupSteps = [
  ["choose", "Choose mode"], ["configure", "Configure"], ["review", "Review"], ["finish", "Finish"],
] as const;

/** A small status pill, as the design's Tag: green for good, amber for waiting on you, grey otherwise. */
function Tag({ tone, children }: { tone?: "good" | "warn"; children: ReactNode }) {
  return <em className="hst-tag" data-tone={tone}>{children}</em>;
}

/** One hosting mode as a choice card: its icon, its name and what it does. `tag` says why it can't be picked. */
function ModeOption({ mode, checked, disabled, current, tag, onPick }: {
  mode: HostingStatus["mode"]; checked: boolean; disabled?: boolean; current?: boolean; tag?: string; onPick?: () => void;
}) {
  return <label className="hst-mode" aria-disabled={disabled || undefined} data-current={current || undefined} data-checked={checked || undefined}>
    <input type="radio" name="mode" value={mode} checked={checked} disabled={disabled} onChange={onPick}
      aria-describedby={checked ? "hosting-mode-hint" : undefined} />
    <span className="hst-mode-top">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
      <span className="hst-tile" data-mode={mode} aria-hidden="true"><img src={modeIcons[mode]} alt="" /></span>
      {current ? <Tag tone="good">In use</Tag> : tag && <Tag>{tag}</Tag>}
    </span>
    <b>{modeNames[mode]}</b>
    <span id={checked ? "hosting-mode-hint" : undefined}>{modeHelp[mode]}</span>
  </label>;
}

function HostingSteps({ current }: { current: SetupStep }) {
  const active = setupSteps.findIndex(([step]) => step === current);
  return <ol aria-label="Hosting setup steps" className="hst-steps">
    {setupSteps.map(([step, label], index) => <li key={step} aria-current={step === current ? "step" : undefined}
      data-state={index < active ? "done" : undefined}>
      <i aria-hidden="true">{index < active ? <Check size={12} strokeWidth={3} /> : index + 1}</i><span>{label}</span>
    </li>)}
  </ol>;
}

function ManagedAppPublication() {
  return <p>Managed provisioning asks the hosting controller to publish the assigned Console URL and configured app hostnames using the same private origin, <code>http://oma-tunnel-origin:8093</code>. App publication requires a compatible controller. After adding app domains, rerun <code>oma console provision</code> on the host.</p>;
}

const sharedIngressHelp = "This public mode shares one Traefik listener for the Console hostname and exact aliases for public app routes. Private APIs and recovery are not exposed on that listener.";

/** A numbered step in the publish dialog. */
function Step({ n, children }: { n: number; children: ReactNode }) {
  return <li><i aria-hidden="true">{n}</i><div>{children}</div></li>;
}

/** The Cloudflare route to add for a tunnel: the dialog behind "See the steps". */
function CloudflareRoute({ consoleUrl, origin }: { consoleUrl: string; origin?: string }) {
  const hostname = URL.parse(consoleUrl)?.hostname;
  return <>
    <ol className="hst-publish-steps">
      <Step n={1}><p>Go to Routes → Add route → Published application.</p></Step>
      <Step n={2}>
        <p>Enter these details.</p>
        <dl className="hosting-route">
          {hostname && <><dt>Full hostname</dt><dd><code>{hostname}</code></dd></>}
          <dt>Service URL</dt><dd>{origin ? <code>{origin}</code> : "Shown after applying"}</dd>
          <dt>Path &amp; HTTP Host Header</dt><dd>Leave blank</dd>
        </dl>
      </Step>
      <Step n={3}><p>Save. Cloudflare creates the DNS record for you.</p></Step>
      <Step n={4}><p>Open the address on another network. Check it’s your Console, with a valid HTTPS certificate, before you sign in.</p></Step>
    </ol>
    <details className="hst-more">
      <summary>Hostname, origin and app alias details</summary>
      <div>
        <p><strong>Hostname</strong>Select the Cloudflare zone and enter the part before it as Subdomain, such as <code>console</code> in the <code>example.com</code> zone. Leave the subdomain blank for the zone itself.</p>
        <p><strong>Origin</strong>Use OMA’s peer-isolated HTTP origin, not localhost or the public HTTPS URL. Leave the HTTP Host Header override unset to preserve the original Host.</p>
        <p><strong>DNS</strong>No manual DNS record or public server IP is needed. If the hostname conflicts with an existing record, review it or choose an unused hostname.</p>
        <p><strong>App aliases</strong>Publish each configured app alias on the same private origin. A same-zone wildcard can cover multiple aliases, but Traefik still matches only exact configured hostnames. Verify each alias separately.</p>
      </div>
    </details>
  </>;
}

/** The DNS records to add for Direct HTTPS or your own proxy: the dialog behind "See the steps". */
function PublicDnsGuide({ mode, consoleUrl }: { mode: "direct" | "external"; consoleUrl: string }) {
  const hostname = URL.parse(consoleUrl)?.hostname;
  const direct = mode === "direct";
  return <>
    <ol className="hst-publish-steps">
      <Step n={1}><p>Add an <strong>A record</strong> for the Console hostname: <code>{hostname}</code></p></Step>
      <Step n={2}><p>Point it to {direct ? "your server’s public IPv4 address" : "your proxy’s public IPv4 address, not OMA’s private listener"}.</p></Step>
      <Step n={3}><p>Add DNS for each app alias you want to publish.</p></Step>
      <Step n={4}><p>From another network, check DNS, a valid HTTPS certificate and the expected Console before you sign in.</p></Step>
    </ol>
    <details className="hst-more">
      <summary>DNS and listener details</summary>
      <div>
        {direct ? <>
          <p>Add an <strong>AAAA record</strong> only if IPv6 reaches the server. With Cloudflare, start with <strong>DNS only</strong>.</p>
          <p>Allow public TCP 80 for ACME and 443 for HTTPS. Keep private recovery ports closed.</p>
        </> : <>
          <p>Use a <strong>CNAME</strong> to the proxy hostname instead if your DNS provider supports it.</p>
          <p>Configure HTTPS on the proxy and forward the original Host and HTTPS scheme.</p>
        </>}
      </div>
    </details>
  </>;
}

/** Connect-first progress while an untunneled mode is still applied. */
function privateConnectorStage(status: HostingStatus) {
  if (status.mode === "tunnel" || status.mode === "managed-tunnel" || status.managed) return;
  if (status.connectorState === "connected" && status.applied) return "connected";
  if (status.connectorState === "starting") return "starting";
  if (status.connectorState === "degraded" || status.connectorState === "unavailable") return "retry";
}

function isPrivateManaged(status: HostingStatus) {
  return status.mode === "managed-tunnel" && URL.parse(status.consoleUrl)?.protocol !== "https:";
}

function isPublicAccessRecorded(status: HostingStatus) {
  return status.publicAccess === "confirmed" || status.publicAccess === "verified";
}

function canConfirmPublicAccess(status: HostingStatus) {
  return status.applied && status.mode !== "local" && !isPrivateManaged(status) && status.publicAccess === "unconfirmed";
}

function checksPublicAccessAutomatically(status: HostingStatus) {
  return status.verificationEnabled === true && canConfirmPublicAccess(status) && status.transition?.state !== "applying";
}

type Stop = { name: string; detail: string; icon: ReactNode };
type RouteLink = { label?: string; tone?: "good" | "warn" };

/** Where a visitor comes from in this mode, and what stands between them and OMA. */
function routeStops(status: HostingStatus): [Stop, Stop] {
  // eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system
  const big = (src: string) => <img src={src} alt="" width={32} height={32} />;
  const icon = (Icon: typeof Route) => <Icon size={32} strokeWidth={1.6} aria-hidden="true" />;
  const visitor = status.mode === "local"
    ? { name: "Your computer", detail: "On the server or over SSH", icon: icon(SquareTerminal) }
    : { name: "The internet", detail: "Anyone with the address", icon: big("/design-system/hosting/globe-lg.svg") };
  const between: Record<HostingStatus["mode"], Stop> = {
    tunnel: { name: "Cloudflare tunnel", detail: "No open ports", icon: big("/design-system/hosting/cloud-lg.svg") },
    "managed-tunnel": { name: "Managed tunnel", detail: "Run by your hosting provider", icon: icon(Server) },
    direct: { name: "Direct HTTPS", detail: "OMA gets the certificate", icon: icon(ShieldCheck) },
    external: { name: "Your own proxy", detail: "Forwards to OMA", icon: icon(Route) },
    "public-http": { name: "Plain HTTP", detail: "Not encrypted", icon: icon(Unlock) },
    local: { name: "Private access", detail: "Nothing public", icon: icon(LockKeyhole) },
  };
  return [visitor, between[status.mode]];
}

/** The two links on the map: has anyone checked the address from outside, and is OMA's end of the route up. */
function routeLinks(status: HostingStatus): [RouteLink, RouteLink] {
  const { mode, publicAccess, transition, applied, connectorState } = status;
  const outside: RouteLink = mode === "local" ? {} : publicAccess === "verified" ? { label: "Verified", tone: "good" }
    : publicAccess === "confirmed" ? { label: "Checked", tone: "good" } : applied ? { label: "Not checked yet", tone: "warn" } : {};
  const inside: RouteLink = transition?.state === "applying" ? { label: "Applying" } : transition?.state === "failed" ? { label: "Failed", tone: "warn" }
    : !applied ? { label: "Pending", tone: "warn" }
    : connectorState === "starting" ? { label: "Starting" }
    : connectorState === "degraded" || connectorState === "unavailable" || connectorState === "missing" ? { label: "Not connected", tone: "warn" }
    : { label: "Ready", tone: "good" };
  return [outside, inside];
}

/** How a visitor reaches this Console, drawn as three stops with the state of each link between them. */
function HostingRoute({ status }: { status: HostingStatus }) {
  const [visitor, between] = routeStops(status);
  const links = routeLinks(status);
  const host = URL.parse(status.consoleUrl)?.host ?? status.consoleUrl;
  const summary = [`${visitor.name} to ${between.name}${links[0].label ? `: ${links[0].label.toLowerCase()}` : ""}`,
    `${between.name} to your OMA${links[1].label ? `: ${links[1].label.toLowerCase()}` : ""}`].join(". ");
  return <div className="hst-map" role="img" aria-label={summary}>
    {/* eslint-disable-next-line @next/next/no-img-element -- a decorative glow from the design system */}
    <img className="hst-glow" src="/design-system/hosting/glow.svg" alt="" />
    {links.map((link, index) => <span key={index} className="hst-line" data-at={index} data-tone={link.tone}>
      {link.label && <Tag tone={link.tone}>{link.label}</Tag>}
    </span>)}
    {[visitor, between].map((stop, index) => <span key={stop.name} className="hst-stop" data-at={index}>
      <span className="hst-stop-tile">{stop.icon}</span>
      <b>{stop.name}</b><small>{stop.detail}</small>
    </span>)}
    <span className="hst-stop" data-at={2}>
      {/* eslint-disable-next-line @next/next/no-img-element -- OMA's face from the design system */}
      <span className="hst-stop-tile hst-oma">{objects.omaLogo.src && <img src={objects.omaLogo.src} alt="" width={80} height={80} />}</span>
      <b>Your OMA</b><small>{host}</small>
    </span>
  </div>;
}

function HostingStatusView({ status }: { status: HostingStatus }) {
  const { applied, consoleUrl, mode, transition, publicAccess } = status;
  const privateManaged = isPrivateManaged(status);
  // Public modes keep their own status headline; the connector shows in its own row.
  const connector = mode === "local" ? privateConnectorStage(status) : undefined;
  const controllerState = mode === "managed-tunnel" && isPublicAccessRecorded(status) &&
    (transition?.state === "pending" || transition?.state === "failed") ? transition.state : undefined;
  const label = connector === "connected" ? "Cloudflare connector connected" :
    connector === "starting" ? "Connecting the Cloudflare connector" : connector === "retry" ? "Cloudflare connector not connected" :
    publicAccess === "verified" ? "Public access verified automatically" :
    publicAccess === "confirmed" ? "Public access confirmed" :
    privateManaged && transition?.state !== "applying" && transition?.state !== "failed" ? "Pending publication" : transition ? {
    applying: "Applying hosting changes",
    pending: "Pending verification",
    live: !applied ? "Pending apply" : mode === "local" ? "Private access verified" : mode === "tunnel" ? "Applied; public reachability not verified" :
      publicAccess === "unconfirmed" ? "Published; public access not confirmed" : "Live",
    failed: "Hosting change failed",
  }[transition.state] : applied ? mode === "local" ? "Applied" : "Applied; public reachability not verified" : "Pending apply";
  const waiting = transition?.state === "applying" || (transition?.state === "pending" && !applied);
  const caution = connector === "retry" || !connector && transition?.state === "failed" && !controllerState;

  const tone = caution || controllerState === "failed" ? "warn" : publicAccess === "verified" || publicAccess === "confirmed" ||
    label === "Private access verified" || label === "Live" || label === "Applied" && mode === "local" ? "good" : waiting ? undefined : "warn";
  const routeWaiting = mode === "tunnel" && !isPublicAccessRecorded(status) && status.connectorState !== "disabled" && Boolean(status.origin) &&
    !(applied && status.connectorState === "ready");
  const notes = [
    connector === "connected" && "The Console is still private. Set its public hostname next.",
    connector === "retry" && "The connector is not ready on the OMA host. No public hostname has been configured.",
    mode === "public-http" && "Public HTTP is unencrypted and can only be enabled from the OMA CLI. The Console and exact app aliases use the same port.",
    privateManaged && "The assigned Console URL is not published yet. Continue using private recovery.",
    routeWaiting && "Wait for the connector and hostname to be ready, then use Check status. OMA shows the Cloudflare route to add next.",
    checksPublicAccessAutomatically(status) && "Checking automatically for public access.",
    !connector && transition?.message,
    waiting && "Check status again after the host is ready.",
  ].filter((note): note is string => Boolean(note));

  return <div className="hst-status" role="status">
    <div className="hst-cells">
      <div className="hst-cell" data-wide=""><span>Mode</span><b>{modeNames[mode]}</b>
        <Tag tone={tone}>{label}</Tag>
      </div>
      <div className="hst-cell" data-wide=""><span>{privateManaged ? "Private recovery address" : "Address"}</span><b>{consoleUrl}</b></div>
      {!connector && status.connectorState && <div className="hst-cell"><span>Connector</span><b>{status.connectorState[0].toUpperCase() + status.connectorState.slice(1)}</b></div>}
      {publicAccess === "verified" && <div className="hst-cell" title={status.publicVerifiedAt}><span>Last check</span><b>Verified automatically{verifiedOn(status.publicVerifiedAt)}</b></div>}
      {publicAccess === "confirmed" && <div className="hst-cell"><span>Last check</span><b>Confirmed by an operator from another network</b></div>}
      {controllerState && <div className="hst-cell"><span>Controller</span><b>Hosting controller: {controllerState}</b></div>}
    </div>
    {notes.map((note) => <p key={note} className="hst-note">{note}</p>)}
  </div>;
}

function verifiedOn(at?: string) {
  const date = at ? new Date(at) : undefined;
  return date && !Number.isNaN(date.valueOf())
    ? ` on ${date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : "";
}

function HostingInput({ label, name, hint, ...props }: ComponentProps<"input"> & { label: string; name: string; hint?: string }) {
  const id = `hosting-${name}`;
  return <div className="ds-field">
    <label htmlFor={id}>{label}</label>
    <input className="ds-input" name={name} id={id} aria-describedby={hint ? `${id}-hint` : undefined} autoComplete="off" spellCheck={false} {...props} />
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>;
}

function httpsOrigin(value?: string) {
  if (!value || !/^https:\/\/[^\s/@?#\\]+\/?$/i.test(value)) return;
  const url = URL.parse(value);
  if (url?.protocol === "https:") return url.origin;
}

const trustedControllerHelp = "Ask your host administrator to set hosting.trustedProvisioningUrl to the trusted controller origin (HTTPS), then check status again.";

export function HostingModeFields({ mode, status }: { mode: HostingInputMode; status: HostingStatus }) {
  if (mode === "local") return <p>Keep the Console on its private loopback address. Access it from the host or through SSH port forwarding.</p>;
  if (mode === "managed-tunnel") {
    const trustedOrigin = httpsOrigin(status.provisioningUrl);
    if (!trustedOrigin) return <p>{trustedControllerHelp}</p>;
    return <>
      <HostingInput label="Provisioning URL" name="provisioningUrl" type="url" required maxLength={2048} autoCapitalize="none"
        defaultValue={trustedOrigin} hint="Confirm the trusted HTTPS origin of your hosting controller. This is not the Console URL." />
      <HostingInput label="Installation ID" name="installationId" required maxLength={128} autoCapitalize="none"
        hint="Enter the installation ID reserved by your hosting controller. You’ll enter its one-time enrollment token only when applying." />
    </>;
  }
  const current = status.mode === mode ? status : undefined;
  const consoleUrl = <HostingInput label="Console URL" name="consoleUrl" type="url" required maxLength={512} autoCapitalize="none"
      defaultValue={status.mode !== "local" && status.consoleUrl.startsWith("https://") ? status.consoleUrl : ""} placeholder="https://console.example.com"
      hint="Enter the public HTTPS origin only, without a path, query, credentials, or fragment." />;
  if (mode === "tunnel") {
    const connector = privateConnectorStage(status);
    if (connector === "starting") return null;
    if (connector === "connected") return <>
      <h4>Set the Console URL</h4>
      <p>Choose an unused hostname in a Cloudflare DNS zone you control.</p>
      {consoleUrl}
      <div><CloudflareDashboardLink page="tunnels" /></div>
    </>;
    return <>
      <div className="hosting-fields">
        <h4>Connect the Cloudflare tunnel</h4>
        <p>Open your tunnel, choose <strong>Docker</strong>, and copy the install command. Don’t run it: OMA starts the connector.</p>
        <CloudflareDashboardLink page="tunnels" />
      </div>
      <HostingInput {...tunnelCredential.tunnel} type="password" required autoCapitalize="none" />
    </>;
  }
  return <>
    {consoleUrl}
    {mode === "direct" ?
      <HostingInput label="ACME contact email" name="acmeEmail" type="email" required maxLength={254} defaultValue={current?.acmeEmail}
        hint="OMA’s ingress uses this email when obtaining HTTPS certificates." /> :
      <HostingInput label="Trusted proxy IPs or CIDRs" name="trustedProxyIps" required maxLength={2100}
        defaultValue={current?.trustedProxyIps?.join(", ")} placeholder="127.0.0.1, 10.0.0.2/32"
        hint="List the actual proxy peers seen by OMA, separated by commas. Keep the origin listener private and preserve the original Host at your edge." />}
    <details className="ds-details hosting-details">
      <summary>Advanced listener settings</summary>
      <div className="ds-two">
        <HostingInput label="Bind address" name="bindAddress" defaultValue={current?.bindAddress} maxLength={15}
          placeholder={mode === "direct" ? "0.0.0.0" : "127.0.0.1"} />
        <HostingInput label="HTTP port" name="httpPort" type="number" min={1} max={65535} step={1}
          defaultValue={current?.httpPort} placeholder={mode === "direct" ? "80" : "8080"} />
      </div>
    </details>
  </>;
}

export function readHostingInputs(data: FormData, mode: HostingInputMode, trustedProvisioningUrl?: string): HostingInputs {
  if (mode === "local") return { mode };
  const get = (name: string) => String(data.get(name) ?? "").trim();
  if (mode === "managed-tunnel") {
    const trustedOrigin = httpsOrigin(trustedProvisioningUrl);
    if (!trustedOrigin) throw new Error(trustedControllerHelp);
    if (httpsOrigin(get("provisioningUrl")) !== trustedOrigin) {
      throw new Error("Enter the trusted controller origin configured on this host, without a path, query, credentials, or fragment.");
    }
    const installationId = data.get("installationId");
    if (typeof installationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(installationId)) {
      throw new Error("Enter the installation ID provided by your hosting controller.");
    }
    return { mode, provisioningUrl: trustedOrigin, installationId };
  }
  const consoleUrl = get("consoleUrl");
  if (!httpsOrigin(consoleUrl)) {
    throw new Error("Enter a public HTTPS origin without a path, query, credentials, or fragment.");
  }
  if (mode === "tunnel") return { mode, consoleUrl };
  const bindAddress = get("bindAddress");
  const httpPort = get("httpPort");
  const listeners = { ...(bindAddress && { bindAddress }), ...(httpPort && { httpPort: Number(httpPort) }) };
  if (mode === "direct") return { mode, consoleUrl, acmeEmail: get("acmeEmail"), ...listeners };
  const trustedProxyIps = get("trustedProxyIps").split(/[\s,]+/).filter(Boolean);
  if (!trustedProxyIps.length || trustedProxyIps.length > 32 || trustedProxyIps.some((ip) => ip.length > 64)) {
    throw new Error("Enter between 1 and 32 exact proxy IPs or specific CIDRs.");
  }
  return { mode, consoleUrl, trustedProxyIps, ...listeners };
}

export function HostingPlanReview({ result, managedSetup, onApply, onEdit }: {
  result: HostingChange;
  managedSetup?: Omit<ManagedInputs, "mode">;
  onApply: (field?: PasswordField) => void;
  onEdit: () => void;
}) {
  const edit = <button type="button" className="ds-quiet" onClick={onEdit}>Edit settings</button>;
  const managed = result.mode === "managed-tunnel";
  const credential = tunnelCredential["managed-tunnel"];
  return <section className={setupCard} aria-labelledby="hosting-preview-title">
    <div>
      <h3 id="hosting-preview-title" tabIndex={-1} ref={focusHeading}>Review hosting change</h3>
      <p className="ds-note">{result.mode === "tunnel" ? "No hostname changes have been made." : "No changes have been made."}</p>
    </div>
    <div className="ds-box">
      <strong>{modeNames[result.mode]}</strong>
      {(!managed || httpsOrigin(result.consoleUrl)) && <code>{result.consoleUrl}</code>}
    </div>
    {managed && managedSetup && <dl className="hosting-route">
      <dt>Provisioning URL: </dt><dd>{managedSetup.provisioningUrl}</dd>
      <dt>Installation ID: </dt><dd>{managedSetup.installationId}</dd>
    </dl>}
    <ul>
      <li>Keep private access open. Applying can briefly disconnect you and require signing in again.</li>
      {result.stopsOwnConnector && <li>OMA will stop its local Cloudflare connector after the replacement is ready on this host. The Cloudflare tunnel and its DNS records are not changed.</li>}
      {result.mode === "local" ? <li>Public access to the Console and app aliases will stop. Saved aliases stay configured.</li> :
        <li>Public hosting turns off public sign-up. Existing app domains may change reachability or have downtime.</li>}
      {managed && <li>The controller assigns the Console URL. Enrollment locks the hosting mode and Console address.</li>}
    </ul>
    {result.appDomains.length > 0 && <details className="ds-details hosting-details">
      <summary>Existing app domains ({result.appDomains.length})</summary>
      <ul aria-label="Existing app domains">
        {result.appDomains.map((domain) => <li key={domain}>{domain}</li>)}
      </ul>
      {result.mode !== "local" && <p>Review existing DNS and edge routes, including wildcards, that could expose these aliases.</p>}
    </details>}
    {result.mode === "tunnel" && <p>After applying, publish the hostname in Cloudflare. No separate DNS setup is needed.</p>}
    {result.dnsRequired && (result.mode === "direct" || result.mode === "external") && <p>After applying, configure DNS and verify the address.</p>}
    {managed ? <form className="hosting-fields" method="post" onSubmit={(event) => {
      event.preventDefault();
      const field = event.currentTarget.elements.namedItem(credential.name);
      if (field instanceof HTMLInputElement) onApply(field);
    }}>
      <HostingInput label={credential.label} name={credential.name} type="password" required autoCapitalize="none"
        maxLength={credential.maxLength} pattern="\S+" hint={credential.hint} />
      <div className="ds-row"><Cushion type="submit" tone="navy" size="control">Apply hosting changes</Cushion>{edit}</div>
    </form> : <div className="ds-row"><Cushion type="button" tone="navy" size="control" onClick={() => onApply()}>Apply hosting changes</Cushion>{edit}</div>}
  </section>;
}

function focusHeading(node: HTMLHeadingElement | null) { node?.focus(); }

function editableMode(next: HostingStatus, keepTunnel = false): HostingStatus["mode"] {
  if (next.mode !== "tunnel" && next.mode !== "managed-tunnel" && next.applied && !next.managed &&
    (keepTunnel || privateConnectorStage(next))) return "tunnel";
  return next.mode === "tunnel" ? "local" : next.mode;
}

const readHostingStatus = (signal: AbortSignal) => requestHosting(undefined, signal);

/** The steps that finish public setup for this mode, when there are any: shown in the "See the steps" dialog. */
function publishSteps(status: HostingStatus) {
  const { mode, consoleUrl, applied, connectorState } = status;
  if (isPublicAccessRecorded(status)) return;
  if (mode === "tunnel") return connectorState !== "disabled" && status.origin && applied && connectorState === "ready"
    ? { title: "Publish your address", lead: "Four quick steps in Cloudflare. Skip to 4 if the route is already there.",
      icon: "/design-system/hosting/cloud-md.svg", tint: "tunnel", link: "tunnels" as const,
      body: <CloudflareRoute consoleUrl={consoleUrl} origin={status.origin} /> } : undefined;
  if ((mode === "direct" || mode === "external") && applied) return {
    title: "Point your domain here", lead: mode === "direct" ? "Add DNS for the Console, then check it from outside." : "Point DNS at your proxy, then check it from outside.",
    icon: "/design-system/hosting/globe.svg", tint: mode, link: "dns" as const, body: <PublicDnsGuide mode={mode} consoleUrl={consoleUrl} /> };
}

/** Details for modes the host runs on its own; nothing to publish by hand. */
function HostingNotes({ status }: { status: HostingStatus }) {
  if (status.mode === "managed-tunnel") return <details className="hst-more">
    <summary>How the controller publishes domains</summary>
    <div><ManagedAppPublication /></div>
  </details>;
  if (status.mode === "public-http") return <details className="hst-more">
    <summary>DNS for app aliases</summary>
    <div><p>The Console’s IPv4 address does not need DNS. For an app alias, point DNS at that IPv4 address and use the Console’s public port.</p></div>
  </details>;
  if (status.mode === "local" && status.applied) return <p className="hst-note">Private access is configured. No DNS or public route is needed.</p>;
  return null;
}

/** Private recovery: how to get back in if the public Console stops answering. */
function PrivateRecovery() {
  return <section className="hst-help-card" aria-labelledby="hosting-recovery">
    {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
    <img src="/design-system/hosting/key.svg" alt="" width={20} height={20} />
    <h3 id="hosting-recovery">Private recovery</h3>
    <p>Keep SSH or local access open. If the public Console stops, open localhost:3000 (the default) on the server or over SSH port forwarding. Then run “oma doctor” in the install folder.</p>
  </section>;
}

export function HostingEditor({ initial, children }: { initial: HostingStatus; children?: ReactNode }) {
  const [status, setStatus] = useState(initial);
  const [mode, setMode] = useState<HostingStatus["mode"]>(editableMode(initial));
  const [step, setStep] = useState<Exclude<SetupStep, "review">>(() => privateConnectorStage(initial) ? "configure" : "choose");
  const [formVersion, setFormVersion] = useState(0);
  const [plan, setPlan] = useState<HostingPlan>();
  const [busy, setBusy] = useState<"connect" | "plan" | "apply" | "check" | "confirm">();
  const [error, setError] = useState<string>();
  const [uncertain, setUncertain] = useState(false);
  const editingDisabled = status.editable === false;
  const tunnelLocked = status.mode === "tunnel" && status.connectorState !== "disabled" && !(status.applied && status.canSwitchFromTunnel);
  const readOnly = editingDisabled || status.managed || status.mode === "managed-tunnel" || tunnelLocked;
  const editableModes: HostingInputMode[] = ["local", "direct", "external"];
  // A tunnel can replace any applied untunneled mode; a hosting controller only enrolls a private installation.
  const tunnelBlocked = status.mode === "tunnel" ? "current" : !status.applied ? "pending" : undefined;
  const managedBlocked = status.mode === "managed-tunnel" ? "current" : status.mode !== "local" ? "private" : !status.applied ? "pending" : undefined;
  if (!tunnelBlocked) editableModes.push("tunnel");
  if (!managedBlocked) editableModes.push("managed-tunnel");
  const connector = privateConnectorStage(status);
  const needsConnect = mode === "tunnel" && connector !== "connected";
  const canPreview = !needsConnect && mode !== "public-http" && (mode !== "managed-tunnel" || !!httpsOrigin(status.provisioningUrl));
  const applying = busy === "apply" || status.transition?.state === "applying";
  const canResume = !editingDisabled && status.mode === "managed-tunnel" && status.canResume === true;
  const showWizard = !readOnly && !applying && !uncertain;

  const showStatus = useCallback((next: HostingStatus, keepTunnel = false) => {
    const nextMode = editableMode(next, keepTunnel);
    setStatus(next);
    setMode(nextMode);
    if (privateConnectorStage(next) || keepTunnel && nextMode === "tunnel") setStep("configure");
    // Once tunnel hosting is reported, don't reuse the old configuration step for the exit target.
    else if (next.mode === "tunnel") setStep((current) => current === "finish" ? current : "choose");
    setFormVersion((version) => version + 1);
  }, []);

  const acceptPolledStatus = useCallback((next: HostingStatus) => {
    // A receipt for the current address should not reset an in-progress form.
    if (next.mode === status.mode && next.consoleUrl === status.consoleUrl) setStatus(next);
    else showStatus(next);
    return checksPublicAccessAutomatically(next);
  }, [status.mode, status.consoleUrl, showStatus]);
  const cancelPolling = usePublicAccessPolling(!busy && !plan && !applying && !uncertain && checksPublicAccessAutomatically(status),
    readHostingStatus, acceptPolledStatus);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step !== "configure" || readOnly || applying || uncertain || busy || plan || mode === "public-http" || !editableModes.includes(mode)) return;
    if (needsConnect) {
      if (connector === "starting") return;
      const field = event.currentTarget.elements.namedItem(tunnelCredential.tunnel.name);
      if (!(field instanceof HTMLInputElement)) return;
      cancelPolling();
      setError(undefined);
      setBusy("connect");
      try {
        showStatus(await connectHosting(field), true);
      } catch (cause) {
        setError(cause instanceof HostingCredentialError || cause instanceof HostingConnectorConflict ? cause.message : connectFailure);
      } finally {
        setBusy(undefined);
      }
      return;
    }
    if (!canPreview) return;
    cancelPolling();
    setError(undefined);
    setBusy("plan");
    try {
      setPlan(await planHosting(readHostingInputs(new FormData(event.currentTarget), mode, status.provisioningUrl)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : planFailure);
    } finally {
      setBusy(undefined);
    }
  }

  async function runChange(change: () => Promise<HostingChange>) {
    cancelPolling();
    setError(undefined);
    setBusy("apply");
    try {
      showStatus(await change());
      setPlan(undefined);
      setStep("finish");
    } catch (cause) {
      if (!(cause instanceof HostingCredentialError)) {
        setPlan(undefined);
        setUncertain(true);
      }
      setError(cause instanceof Error ? cause.message : applyFailure);
    } finally {
      setBusy(undefined);
    }
  }

  function confirm(field?: PasswordField) {
    if (!plan || busy || readOnly || applying || uncertain) return;
    void runChange(() => applyHosting(plan, field));
  }

  function resume() {
    if (!canResume || plan || busy || uncertain) return;
    void runChange(resumeProvisioning);
  }

  async function checkStatus() {
    if (busy || plan) return;
    cancelPolling();
    setError(undefined);
    setBusy("check");
    try {
      showStatus(await requestHosting(), mode === "tunnel");
      setUncertain(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : loadFailure);
    } finally {
      setBusy(undefined);
    }
  }

  async function confirmPublicAccess() {
    if (editingDisabled || busy || plan || applying || uncertain || status.mode === "local" || !canConfirmPublicAccess(status)) return;
    cancelPolling();
    setError(undefined);
    setBusy("confirm");
    try {
      const next = await requestHosting({ mode: status.mode, action: "confirm-public-access", consoleUrl: status.consoleUrl });
      if (!isPublicAccessRecorded(next) || next.mode !== status.mode || next.consoleUrl !== status.consoleUrl) throw new Error(confirmFailure);
      showStatus(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : confirmFailure);
    } finally {
      setBusy(undefined);
    }
  }

  const steps = editingDisabled ? undefined : publishSteps(status);
  const confirmable = !editingDisabled && canConfirmPublicAccess(status) && !plan && !applying;
  const dialog = useRef<HTMLDialogElement>(null);
  // Like the Channels dialogs, the steps open centred over the page column rather than the whole window.
  const openSteps = () => {
    const node = dialog.current;
    const box = node?.closest(".stg-page")?.getBoundingClientRect();
    if (box) node?.style.setProperty("--hst-centre", `${box.left + box.width / 2}px`);
    if (node && !node.open) node.showModal();
  };
  // Right after a change is applied, the steps to finish it open by themselves, once.
  const finished = step === "finish";
  const hasSteps = Boolean(steps);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!finished) autoOpened.current = false;
    else if (hasSteps && !autoOpened.current) {
      autoOpened.current = true;
      openSteps();
    }
  }, [finished, hasSteps]);
  const confirmButton = <button type="button" className="hst-primary" disabled={!!busy || uncertain} onClick={() => {
    dialog.current?.close();
    void confirmPublicAccess();
  }}>{busy === "confirm" ? "Recording…" : "Confirm public access"}</button>;

  return <div className="hosting">
    <section aria-labelledby="hosting-reach-title" className="hst-card">
      <div className="hst-card-top">
        <div>
          <h3 id="hosting-reach-title">How people reach your Console</h3>
          <p>{status.mode === "local" ? "Only this server, or SSH to it, can open the Console." : "OMA doesn’t watch this from outside, so check again after any change."}</p>
        </div>
        <button type="button" className="hst-soft" disabled={!!busy || !!plan} onClick={checkStatus}>{busy === "check" ? "Checking…" : "Check status"}</button>
        {canResume && <button type="button" className="hst-primary" disabled={!!busy || uncertain || applying} onClick={resume}>Resume provisioning</button>}
      </div>
      <HostingRoute status={status} />
      <HostingStatusView status={status} />
      {!editingDisabled && !plan && <HostingNotes status={status} />}
      {(confirmable || steps && !plan) && <div className="hst-next">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
        <span className="hst-next-icon" aria-hidden="true"><img src="/design-system/hosting/shield.svg" alt="" width={18} height={18} /></span>
        <div>
          <strong id="hosting-confirm-public">{confirmable ? "One thing left: check it from outside" : "Finish publishing your address"}</strong>
          <span>{status.mode === "public-http"
            ? "From an allowed client outside this host, open the address and check that it reaches the expected Console. The connection is unencrypted."
            : confirmable ? "Open the address on another network, like your phone’s data, and look for a valid HTTPS lock."
            : "Add the route or DNS records, then check the address from another network."}</span>
        </div>
        {steps && <button type="button" className="hst-soft hst-outline" onClick={openSteps}>See the steps</button>}
        {confirmable && confirmButton}
      </div>}
    </section>
    {busy === "apply" && <p className="hst-saved" role="status">Applying hosting changes…</p>}
    {error && <p className="hst-problem" role="alert">{error}</p>}
    {uncertain && <p className="hst-note">Check status before retrying. If the Console is unreachable, use private recovery below.</p>}
    {showWizard && step === "choose" && <section className="hst-card" aria-labelledby="hosting-choose-title">
      <div className="hst-card-top">
        <div>
          <h3 id="hosting-choose-title">Change how the Console is reached</h3>
          <p>Choose a way, then OMA takes you through three short steps.</p>
        </div>
      </div>
      <HostingSteps current="choose" />
      <div id="hosting-mode" role="radiogroup" aria-label="Hosting mode" className="hst-modes">
        {status.mode === "public-http" && <ModeOption mode="public-http" checked disabled current />}
        {(["tunnel", "local", "direct", "external", "managed-tunnel"] as const).map((value) => editableModes.includes(value)
          ? <ModeOption key={value} mode={value} checked={mode === value} disabled={!!busy}
            onPick={() => { setMode(value); setError(undefined); }} />
          : <ModeOption key={value} mode={value} checked={false} disabled current={status.mode === value}
            tag={value === "managed-tunnel" && managedBlocked === "private" ? "Needs Private first"
              : (value === "tunnel" ? tunnelBlocked : managedBlocked) === "pending" ? "After the current change" : undefined} />)}
      </div>
      <div className="hst-foot">
        <p>{tunnelBlocked === "pending" ? "Wait for the current hosting to be applied before setting up a tunnel." :
          managedBlocked === "private" ? "A managed tunnel only works from Private only. Switch to that first." :
          managedBlocked === "pending" ? "Wait for private hosting to be applied before setting up a managed tunnel." : "Nothing changes until you review and apply."}</p>
        <button type="button" className="hst-primary" disabled={!!busy || mode === "public-http"} onClick={() => setStep("configure")}>Continue</button>
      </div>
    </section>}
    {(showWizard && step !== "choose" || step === "finish" || busy === "apply" && !!plan) && <HostingSteps current={plan ? "review" : step} />}
    {showWizard && step === "configure" && mode !== "public-http" && <form method="post" onSubmit={submit} hidden={!!plan}>
      <fieldset className={setupCard} disabled={!!busy || !!plan}>
        <h3 tabIndex={-1} ref={plan ? undefined : focusHeading}>{modeNames[mode]}</h3>
        <div className="hosting-fields">
          <HostingModeFields key={`${mode}-${formVersion}`} mode={mode} status={status} />
          {mode === "tunnel" && connector === "starting" && <p className="ds-note">Use <strong>Check status</strong> before setting the Console URL.</p>}
        </div>
        <div className="hst-foot">
          <button type="button" className="hst-text" onClick={() => { setStep("choose"); setError(undefined); }}>Back</button>
          {needsConnect ? connector !== "starting" &&
            <button type="submit" className="hst-primary">{busy === "connect" ? "Connecting…" : connector === "retry" || error ? "Try connecting again" : "Connect tunnel"}</button> :
            <button type="submit" className="hst-primary" disabled={!canPreview}>{busy === "plan" ? "Preparing review…" : "Review change"}</button>}
        </div>
      </fieldset>
    </form>}
    {!editingDisabled && plan && busy !== "apply" && <HostingPlanReview result={plan.result} managedSetup={plan.inputs.mode === "managed-tunnel" ? plan.inputs : undefined}
      onApply={confirm} onEdit={() => setPlan(undefined)} />}
    {showWizard && step === "finish" && <div><button type="button" className="hst-soft" onClick={() => setStep("choose")}>Change hosting again</button></div>}
    {editingDisabled ? <p className="hst-note">The host operator has disabled Hosting changes in the Console.</p>
      : status.mode === "tunnel" && readOnly ? <details className="hst-more">
      <summary>Switch away from this tunnel</summary>
      <div><p>Disable the existing tunnel on the host (<code>oma tunnel disable --apply</code>), then check status from the private Console.</p></div>
    </details> : readOnly && <p className="hst-note">The hosting provider manages this installation’s mode and Console address.</p>}
    <div className="hst-help" aria-label="Hosting help" role="group">
      <section className="hst-help-card" aria-labelledby="hosting-apps-help">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
        <img src="/design-system/hosting/link.svg" alt="" width={20} height={20} />
        <h3 id="hosting-apps-help">App addresses</h3>
        <p>Each app has its own domains. Go to <Link href="/apps">Apps</Link>, pick an app and open Domains.</p>
      </section>
      {status.mode !== "local" && <section className="hst-help-card" aria-labelledby="hosting-public-help">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
        <img src="/design-system/hosting/shield-help.svg" alt="" width={20} height={20} />
        <h3 id="hosting-public-help">What’s public</h3>
        <p>Only your Console address and the app addresses you set up. Private APIs and recovery stay private.</p>
        <p className="hst-help-more">{sharedIngressHelp}</p>
      </section>}
      {children}
    </div>
    {steps && <dialog ref={dialog} className="hst-dialog" aria-labelledby="hosting-publish-title" onClick={(event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}>
      <div className="hst-dialog-head">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system */}
        <span className="hst-tile" data-mode={steps.tint} aria-hidden="true"><img src={steps.icon} alt="" /></span>
        <div>
          <h2 id="hosting-publish-title">{steps.title}</h2>
          <p>{steps.lead}</p>
        </div>
        <button type="button" className="hst-close" aria-label="Close" onClick={() => dialog.current?.close()}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M14.2425 14.25L3.75 3.75M14.25 3.75L3.75 14.2425" stroke="currentColor" strokeWidth="1.125" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      {steps.body}
      <div className="hst-foot">
        <p><CloudflareDashboardLink page={steps.link} plain /></p>
        <button type="button" className="hst-text" onClick={() => dialog.current?.close()}>{confirmable ? "Not yet →" : "Close"}</button>
        {confirmable && confirmButton}
      </div>
    </dialog>}
  </div>;
}

type LoadState = { status: "loading" } | { status: "ready"; hosting: HostingStatus } | { status: "unavailable"; error: string };

export function HostingSettings() {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    if (load.status !== "loading") return;
    const controller = new AbortController();
    void requestHosting(undefined, controller.signal).then(
      (hosting) => { if (!controller.signal.aborted) setLoad({ status: "ready", hosting }); },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setLoad({ status: "unavailable", error: error instanceof Error ? error.message : loadFailure });
        }
      },
    );
    return () => controller.abort();
  }, [load.status]);

  return <section className="hosting" aria-label="Console hosting">
    {load.status === "loading" && <SectionSkeleton label="Loading hosting settings…" shape="fields" count={4} />}
    {load.status === "unavailable" && <div className="hst-foot">
      <p className="hst-problem" role="alert">{load.error}</p>
      <button type="button" className="hst-soft" onClick={() => setLoad({ status: "loading" })}>Retry</button>
    </div>}
    {load.status === "ready" ? <HostingEditor initial={load.hosting}><PrivateRecovery /></HostingEditor>
      : <div className="hst-help" aria-label="Hosting help" role="group"><PrivateRecovery /></div>}
  </section>;
}

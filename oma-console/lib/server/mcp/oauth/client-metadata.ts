/**
 * Reads a Client ID Metadata Document: the JSON an app publishes about itself at the https URL it uses as its client id.
 * The URL comes from whoever sent the owner here, so the request only ever goes to a public address: the names it
 * resolves to are checked and the connection is made to exactly those, redirects aren't followed, and size and time are bounded.
 */

import { lookup, type LookupAddress } from "node:dns";
import { get } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 16 * 1024;
const CACHE_MS = 5 * 60_000;
const MAX_CACHED = 100;

/** IPv4 ranges that aren't the public internet. */
const reserved4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) reserved4.addSubnet(network, prefix, "ipv4");
/** Public IPv6 is 2000::/3, less documentation addresses and the tunnels that can wrap an IPv4 address. */
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const reserved6 = new BlockList();
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) reserved6.addSubnet(network, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !reserved4.check(address, "ipv4");
  return version === 6 && global6.check(address, "ipv6") && !reserved6.check(address, "ipv6");
}

/** The URL a client id names, or null when the id isn't a metadata document URL OMA would read. */
export function metadataDocumentUrl(clientId: string): URL | null {
  if (clientId.length > 2048 || !clientId.startsWith("https://")) return null;
  const url = URL.parse(clientId);
  // `href` differs from the id for dot segments, a default port or odd casing: the id must be the plain address.
  if (!url || url.href !== clientId || url.port || url.username || url.password || clientId.includes("#") || url.pathname === "/") return null;
  return isIP(url.hostname.replace(/^\[|\]$/g, "")) || !url.hostname.includes(".") ? null : url;
}

/** Resolves only to public addresses. The connection uses what this returns, so a name can't change in between. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, found) => {
    const addresses = (found as LookupAddress[] | undefined)?.filter(({ address }) => isPublicAddress(address)) ?? [];
    if (error || !addresses.length) return callback(error ?? new Error("The address isn't public."), "", 0);
    if (options.all) return (callback as unknown as (error: null, addresses: LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function fetchDocument(url: URL): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const request = get(url, {
      lookup: publicLookup, agent: false, signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "application/json", "Accept-Encoding": "identity", "User-Agent": "OMA-Console" },
    }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      if (response.statusCode !== 200 || !/^application\/(?:[\w.-]+\+)?json\b/i.test(response.headers["content-type"] ?? "")) {
        request.destroy(new Error("The metadata document isn't JSON."));
        return;
      }
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) request.destroy(new Error("The metadata document is too large."));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => {
        try {
          const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The metadata document isn't an object.");
          resolve(value as Record<string, unknown>);
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on("error", reject);
  });
}

const cache = new Map<string, { document: Record<string, unknown>; until: number }>();

export async function loadClientMetadata(url: URL, now = Date.now()): Promise<Record<string, unknown>> {
  const cached = cache.get(url.href);
  if (cached && cached.until > now) return cached.document;
  const document = await fetchDocument(url);
  cache.delete(url.href);
  cache.set(url.href, { document, until: now + CACHE_MS });
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return document;
}

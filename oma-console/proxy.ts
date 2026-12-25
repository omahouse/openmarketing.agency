import { NextResponse, type NextRequest } from "next/server";

import { me } from "@/lib/backend";
import { brandPageFor } from "@/lib/brand-paths";
import { ACCESS_COOKIE, LEGACY_REFRESH_COOKIE } from "@/lib/cookies";
import { isExpiring } from "@/lib/jwt";
import { AUTHORIZE_PATH } from "@/lib/secret-links";
import { setupLaterCookie } from "@/lib/setup-later";

/**
 * Renamed from `middleware.ts` in Next.js 16.
 *
 * Performs **optimistic redirects** for protected and auth-only pages. Sessions are a
 * single long-lived access token, so there is nothing to renew here: an expired token
 * means signing in again.
 *
 * This is *not* the authorization boundary. `lib/dal.ts` re-checks every protected
 * read against the API, per the Next.js guidance that proxy checks are optimistic
 * only.
 */

/**
 * Everything not listed here is treated as protected, so a new page cannot leak by
 * being forgotten: adding one without touching this file keeps it private. (A
 * hardcoded list of *protected* prefixes fails the other way — a new page is public
 * until someone remembers to add it, and a redirect thrown inside a streamed
 * Suspense boundary has already sent a 200 to the browser.)
 */
const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/register",
]);

/** Signed-in visitors get bounced from these to Campaigns. */
const AUTH_PAGES = ["/login", "/register"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname);
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  // Sign-in, registration, and the API reference use these assets before a session exists.
  if (pathname === "/oma-brand.css" || /^\/fonts\/(?:figtree-latin(?:-ext)?(?:-italic)?|bricolage-grotesque-latin(?:-ext)?)\.woff2$/.test(pathname)) {
    return NextResponse.next();
  }

  // The bearer API, probes, and Swagger have their own authorization rules.
  if (pathname.startsWith("/api/v1/") || pathname === "/api/v1" ||
      pathname === "/health" || pathname === "/health/ready" ||
      pathname === "/docs" || pathname.startsWith("/docs/") ||
      pathname === "/openapi.json" || pathname === "/openapi.yaml" ||
      // MCP clients authenticate with an OMA MCP API key or an access token and get a protocol 401, never a login page.
      pathname === "/mcp" ||
      // What they call to sign in with OAuth. The owner's own step, /oauth/authorize, needs the session.
      pathname.startsWith("/.well-known/") || pathname === "/oauth/register" || pathname === "/oauth/token" || pathname === "/oauth/revoke" ||
      // The secret form in an AI client's chat sends no session cookie; its one-time token authorizes it.
      pathname.startsWith("/api/secrets/") ||
      // Sandboxed previews send no session cookie; their signed path token authorizes them.
      pathname.startsWith("/preview-files/") ||
      // Files agents publish for anyone with the link.
      pathname.startsWith("/static/") ||
      // Product analytics on its way to PostHog: sent before sign-in too, and never a page.
      pathname === "/ingest/e" || pathname === "/ingest/e/") {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  let authenticated = Boolean(accessToken && !isExpiring(accessToken));
  // An expired cookie, or one the API rejects (signed out elsewhere, password changed), is dead.
  let sessionDropped = Boolean(accessToken) && !authenticated;

  const onAuthPage = AUTH_PAGES.includes(pathname);
  if (onAuthPage && authenticated && accessToken) {
    // An unexpired cookie can belong to a revoked session.
    // Confirm it before redirecting back to a page whose DAL would reject it.
    const current = await me(accessToken);
    authenticated = current.ok;
    if (!current.ok && current.error.status === 401) sessionDropped = true;
  }

  // The brand's and the playbook's own pages joined the Brand pages; old links open the matching tab.
  const brandPage = brandPageFor(pathname, request.nextUrl.searchParams);
  let response: NextResponse;
  if (onAuthPage && authenticated) {
    response = NextResponse.redirect(new URL("/campaigns", request.url));
  } else if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    // Campaigns used to live at /dashboard; old links and bookmarks keep working, query and all.
    const campaigns = new URL(request.url);
    campaigns.pathname = "/campaigns";
    response = NextResponse.redirect(campaigns);
  } else if (pathname === "/previews") {
    // Assets left the rail: what each campaign made is on its own Assets tab. Old links (and agent messages) land on
    // Campaigns; each asset's own page under /previews/ stays.
    response = NextResponse.redirect(new URL("/campaigns", request.url));
  } else if (brandPage) {
    response = NextResponse.redirect(new URL(brandPage, request.url));
  } else if (!authenticated && !isPublic(pathname) && pathname !== "/api/agent/activity"
      && pathname !== "/api/apps" && !pathname.startsWith("/api/apps/") && pathname !== "/api/external-mcps"
      && pathname !== "/api/settings/console-domain" && pathname !== "/api/settings/hosting"
      && pathname !== "/api/settings/default-tools" && pathname !== "/api/settings/mcp-keys" && pathname !== "/api/settings/analytics"
      && pathname !== "/api/settings/updates" && pathname !== "/api/settings/backups"
      && pathname !== "/api/incidents" && !pathname.startsWith("/api/incidents/") && pathname !== "/api/approvals/waiting") {
    // These endpoints return their own JSON 401 after checking the session.
    const loginUrl = new URL("/login", request.url);
    // An app's request to connect is all in its query.
    loginUrl.searchParams.set("next", pathname === AUTHORIZE_PATH ? pathname + request.nextUrl.search : pathname);
    response = NextResponse.redirect(loginUrl);
  } else if (pathname === "/settings/console") {
    response = NextResponse.redirect(new URL("/settings/hosting", request.url));
  } else if (pathname === "/settings/backups") {
    // Backups joined Updates on one page.
    response = NextResponse.redirect(new URL(`/settings/updates${request.nextUrl.search}`, request.url));
  } else if (pathname === "/settings/channels") {
    // Channels left Settings for its own place in the rail; old links (and agent messages) still land there.
    response = NextResponse.redirect(new URL(`/channels${request.nextUrl.search}`, request.url));
  } else {
    response = NextResponse.next();
  }

  if (sessionDropped) response.cookies.delete(ACCESS_COOKIE);
  if (request.cookies.has(LEGACY_REFRESH_COOKIE)) response.cookies.delete(LEGACY_REFRESH_COOKIE);
  // Opening an onboarding screen again ends "Leave setup for now"; the way out itself posts from one, so only page loads.
  if (request.method === "GET" && pathname.startsWith("/onboarding") && request.cookies.has(setupLaterCookie)) {
    response.cookies.delete(setupLaterCookie);
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except Next.js internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

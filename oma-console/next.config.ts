import { isIP } from "node:net";
import type { NextConfig } from "next";

// Dev assets are requested from the browser’s address, which can differ from the container’s.
const devOrigins = new Set<string>();
const appHost = URL.parse(process.env.OMA_APP_URL ?? "")?.hostname;
if (appHost && !appHost.includes("*")) devOrigins.add(appHost);
const bindAddress = (process.env.OMA_BIND_ADDRESS ?? "").trim().replace(/^\[|\]$/g, "");
const bindVersion = isIP(bindAddress);
if (bindVersion && bindAddress !== "0.0.0.0" && bindAddress !== "::") {
  devOrigins.add(bindVersion === 6 ? `[${bindAddress}]` : bindAddress);
}

const nextConfig: NextConfig = {
  allowedDevOrigins: [...devOrigins],
  // Emits .next/standalone for a minimal container image (see Dockerfile).
  output: "standalone",
  headers() {
    // Another site, or an app on a subdomain next to the Console's, must not show these pages in a frame and trick the
    // owner into clicking. Files agents publish (`/static`) may be embedded; previews and API files bring their own policy.
    return [{
      source: "/((?!api/|static/|preview-files/|mcp$).*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    }];
  },
  redirects() {
    return [
      { source: "/playbooks/:id", destination: "/campaigns/:id", permanent: true },
      // The chat's own page is Home now; links to the old one, such as those sent to messaging channels, still open it.
      { source: "/chat", destination: "/home", permanent: false },
    ];
  },
  // The browser's product analytics posts to /ingest/e/ (app/ingest), which Next would otherwise redirect to /ingest/e.
  skipTrailingSlashRedirect: true,
  outputFileTracingIncludes: {
    "/docs/**": ["./node_modules/swagger-ui-dist/swagger-ui.css", "./node_modules/swagger-ui-dist/swagger-ui-bundle.js"],
  },
  cacheComponents: true,
  partialPrefetching: true,
  // A persisted Turbopack dev cache can replay restart updates after the Console restarts.
  experimental: { turbopackFileSystemCacheForDev: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

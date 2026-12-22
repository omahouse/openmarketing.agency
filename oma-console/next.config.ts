import { isIP } from "node:net";
import type { NextConfig } from "next";

import { INGEST_PATH, POSTHOG_ASSETS_HOST, POSTHOG_HOST } from "./lib/product-analytics";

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
  redirects() {
    return [
      { source: "/playbooks/:id", destination: "/campaigns/:id", permanent: true },
      // The chat's own page is Home now; links to the old one, such as those sent to messaging channels, still open it.
      { source: "/chat", destination: "/home", permanent: false },
    ];
  },
  // Product analytics goes to PostHog through the Console's own origin, so content blockers and strict networks don't
  // drop it. PostHog's API paths end in a slash, which Next would otherwise redirect away.
  rewrites() {
    return [
      { source: `${INGEST_PATH}/static/:path*`, destination: `${POSTHOG_ASSETS_HOST}/static/:path*` },
      { source: `${INGEST_PATH}/:path*`, destination: `${POSTHOG_HOST}/:path*` },
    ];
  },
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

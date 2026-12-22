import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { ProductAnalytics } from "@/components/product-analytics";
import { browserAnalytics } from "@/lib/server/product-analytics";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "OMA", template: "%s · OMA" },
  description:
    "OMA learns your brand and turns your goals into campaigns. Your agents plan the work, create content, and track results.",
};
/** OpenUI mounts its Inspect widget in development unless this flag is already set when its package loads. */
const disableOpenUIDevtools = 'globalThis[Symbol.for("openui.devtools.autoMount")]=true;';

/** Product analytics follows the installation's live setting, so it is read per request, never baked into a page. */
async function AnalyticsBoot() {
  await connection();
  return <ProductAnalytics analytics={await browserAnalytics()} />;
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <link rel="preload" href="/fonts/figtree-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <script dangerouslySetInnerHTML={{ __html: disableOpenUIDevtools }} />
      </head>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {children}
        <Suspense fallback={null}>
          <AnalyticsBoot />
        </Suspense>
      </body>
    </html>
  );
}

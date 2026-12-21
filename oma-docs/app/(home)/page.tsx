import type { Metadata } from 'next';
import { DocPage, docPageMetadata } from '@/components/doc-page';
import { appName } from '@/lib/shared';

// The site opens on the user guide's first page, "what OMA is" (content/docs/user/index.mdx), inside the docs layout.
// The designed home page is kept in components/home/home-page.tsx; to bring it back, render <HomePage /> here and
// switch app/(home)/layout.tsx back to HomeLayout.
const slug = ['user'];

export default function Page() {
  return <DocPage slug={slug} />;
}

export function generateMetadata(): Metadata {
  // The same page also lives at /docs/user; point search engines at one address. The root is the site's front
  // door, so its tab title names the site rather than the page ("What OMA is | OMA Docs" stays on /docs/user).
  const title = `${appName}: Open Marketing Agency`;
  const metadata = docPageMetadata(slug);
  return {
    ...metadata,
    title: { absolute: title },
    openGraph: { ...metadata.openGraph, title },
    alternates: { canonical: '/' },
  };
}

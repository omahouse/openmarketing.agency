import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Provider } from '@/components/provider';
import { appName } from '@/lib/shared';
import './global.css';

// Every page's tab title names the site after the page, as in "Install | OMA Docs".
export const metadata: Metadata = {
  title: { default: appName, template: `%s | ${appName}` },
};

// The OMA Console's fonts (oma-console/public/fonts, SIL OFL 1.1, see app/fonts/OFL.txt):
// Figtree for text, Bricolage Grotesque for display headings.
const figtree = localFont({
  src: [
    { path: './fonts/figtree-latin.woff2', weight: '300 900', style: 'normal' },
    { path: './fonts/figtree-latin-italic.woff2', weight: '300 900', style: 'italic' },
  ],
  variable: '--font-figtree',
  display: 'swap',
});

const bricolage = localFont({
  src: [{ path: './fonts/bricolage-grotesque-latin.woff2', weight: '400 800', style: 'normal' }],
  variable: '--font-bricolage',
  display: 'swap',
});

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${bricolage.variable} ${figtree.className}`}
      suppressHydrationWarning
    >
      <body className="flex flex-col min-h-screen">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}

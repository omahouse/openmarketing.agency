'use client';
import { Analytics } from '@/components/analytics';
import SearchDialog from '@/components/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { type ReactNode } from 'react';

export function Provider({ children }: { children: ReactNode }) {
  // Open in light mode for everyone; dark mode only when the reader picks it. The storage key is new so an
  // earlier "system" or "dark" choice from the first release does not carry over.
  return (
    <RootProvider
      search={{ SearchDialog }}
      theme={{ defaultTheme: 'light', enableSystem: false, storageKey: 'oma-docs-theme' }}
    >
      {children}
      <Analytics />
    </RootProvider>
  );
}

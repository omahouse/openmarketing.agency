'use client';
import { Analytics } from '@/components/analytics';
import SearchDialog from '@/components/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { type ReactNode } from 'react';

export function Provider({ children }: { children: ReactNode }) {
  // Follow the reader's system theme until they pick light or dark with the switch.
  return (
    <RootProvider
      search={{ SearchDialog }}
      theme={{ defaultTheme: 'system', enableSystem: true, storageKey: 'oma-docs-theme' }}
    >
      {children}
      <Analytics />
    </RootProvider>
  );
}

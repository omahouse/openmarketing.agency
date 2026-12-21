import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      // The site root shows "what OMA is" (app/(home)/page.tsx), so the logo opens it.
      url: '/',
      // The OMA primary lockup, as in the Console header (oma-console/components/brand.tsx).
      // It is black, so it is inverted in dark mode.
      title: (
        <span className="inline-flex items-center gap-2">
          <img
            src="/images/oma-wordmark.svg"
            alt="OMA"
            width={88}
            height={26}
            className="h-[26px] w-auto dark:invert"
          />
          <span className="rounded-full bg-fd-muted px-2 py-0.5 font-display text-xs font-extrabold tracking-tight text-fd-muted-foreground">
            Docs
          </span>
        </span>
      ),
    },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}

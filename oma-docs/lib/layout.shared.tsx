import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      // The site root shows "what OMA is" (app/(home)/page.tsx), so the logo opens it.
      url: '/',
      // OMA's logo as the Console shows it (oma-console/components/oma-logo.tsx): the sail tile with OMA's name.
      title: (
        <span className="inline-flex items-center gap-2">
          <img
            src="/images/oma-logo.webp"
            alt=""
            width={28}
            height={28}
            className="size-7 rounded-[22.5%]"
          />
          <span className="text-[17px] font-semibold leading-none tracking-[0.02em]">OMA</span>
          <span className="rounded-full bg-fd-muted px-2 py-0.5 font-display text-xs font-extrabold tracking-tight text-fd-muted-foreground">
            Docs
          </span>
        </span>
      ),
    },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}

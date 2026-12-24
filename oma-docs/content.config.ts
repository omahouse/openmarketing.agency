import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';

export const collections = {
  docs: defineCollection({
    // Every page is served under /docs: `content/docs/user/install.mdx` is `/docs/user/install`.
    loader: docsLoader({
      generateId: ({ entry }) => `docs/${entry.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '')}`.replace(/\/$/, ''),
    }),
    schema: docsSchema(),
  }),
};

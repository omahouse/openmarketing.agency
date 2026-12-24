import type { APIRoute } from 'astro';
import { allDocs } from '../lib/markdown';
import { tabs } from '../navigation.mjs';

/** An index of every page, for AI tools: https://llmstxt.org */
export const GET: APIRoute = async () => {
  const docs = new Map((await allDocs()).map((doc) => [doc.id, doc]));
  const sections = tabs.map((tab) => {
    const pages = tab.groups.flatMap((group) =>
      group.pages.map(({ page }) => {
        const { id, data } = docs.get(`docs/${page}`)!;
        return `- [${data.title}](/llms.mdx/${id}.md): ${data.description ?? ''}`;
      }),
    );
    return `## ${tab.label}\n\n${pages.join('\n')}`;
  });
  const intro =
    '# OMA Docs\n\n> Documentation for Open Marketing Agency, an open-source marketing agency that runs on your own server.\n\nEvery page in one file: /llms-full.txt';
  return new Response(`${intro}\n\n${sections.join('\n\n')}\n`);
};

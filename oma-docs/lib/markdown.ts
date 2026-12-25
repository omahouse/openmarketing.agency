/** The docs as plain Markdown, for the "Copy page" button and for AI tools (/llms.txt). */
import { getCollection, type CollectionEntry } from 'astro:content';
import { tabs } from '../navigation.mjs';

export type Doc = CollectionEntry<'docs'>;

/** Every page, in the order of the navigation. Fails on a page that is not in it, so none is left out by mistake. */
export async function allDocs(): Promise<Doc[]> {
  const docs = new Map((await getCollection('docs')).map((doc) => [doc.id, doc]));
  const ordered = tabs.flatMap((tab) =>
    tab.groups.flatMap((group) =>
      group.pages.map(({ page }) => {
        const doc = docs.get(`docs/${page}`);
        docs.delete(`docs/${page}`);
        if (!doc) throw new Error(`navigation.mjs lists "${page}", which is not in content/docs.`);
        return doc;
      }),
    ),
  );
  if (docs.size) throw new Error(`Add these pages to navigation.mjs: ${[...docs.keys()].join(', ')}`);
  return ordered;
}

const attribute = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? '';

/** Turns the docs components of a page into plain Markdown. Code blocks are left as they are. */
function plain(body: string): string {
  let fence = '';
  let step = 0;
  let quote = false;
  const lines: string[] = [];
  for (const line of body.split('\n')) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (mark && (!fence || line.trim() === fence)) fence = fence ? '' : mark;
    const tag = !fence && !mark ? line.trim() : '';

    if (/^<Callout/.test(tag)) {
      quote = true;
      lines.push(`> **${{ info: 'Note', warn: 'Warning', error: 'Danger' }[attribute(tag, 'type')] ?? 'Note'}**`, '>');
    } else if (tag === '</Callout>') quote = false;
    else if (tag === '<Steps>') step = 0;
    else if (tag === '<Step>') lines.push(`**Step ${++step}**`);
    else if (/^<Tab /.test(tag)) lines.push(`**${attribute(tag, 'value')}**`);
    else if (/^<Accordion /.test(tag)) lines.push(`**${attribute(tag, 'title')}**`);
    else if (/^<Card /.test(tag)) lines.push(`**[${attribute(tag, 'title')}](${attribute(tag, 'href')})**`);
    else if (/^<Screenshot/.test(tag)) lines.push(`![${attribute(tag, 'alt')}](${attribute(tag, 'src')})`);
    else if (/^<\/?(Steps|Step|Tabs|Tab|Accordions|Accordion|Cards|Card|Crew|AnalyticsChoice)\b[^>]*>$/.test(tag)) continue;
    else lines.push(quote ? `> ${line.trim()}`.trimEnd() : line);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function toMarkdown(doc: Doc): string {
  const intro = doc.data.description ? `${doc.data.description}\n\n` : '';
  return `# ${doc.data.title} (/${doc.id})\n\n${intro}${plain(doc.body ?? '')}\n`;
}

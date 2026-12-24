import type { APIRoute, GetStaticPaths } from 'astro';
import { shareCard } from '../../../lib/share-card';
import { allDocs } from '../../../lib/markdown';
import { locate } from '../../../navigation.mjs';

/** The picture shown when a page is shared. The home page's is `/og/image.png`. */
export const getStaticPaths = (async () => [
  {
    params: { path: undefined },
    props: { group: 'Documentation', title: 'Run your marketing with OMA', text: 'An open-source marketing agency on your own server.' },
  },
  ...(await allDocs()).map((doc) => ({
    params: { path: doc.id },
    props: { group: locate(doc.id)?.tab.label, title: doc.data.title, text: doc.data.description },
  })),
]) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(await shareCard(props as Parameters<typeof shareCard>[0]), { headers: { 'Content-Type': 'image/png' } });

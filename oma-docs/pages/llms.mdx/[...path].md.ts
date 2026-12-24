import type { APIRoute, GetStaticPaths } from 'astro';
import { allDocs, toMarkdown } from '../../lib/markdown';

/** Each page as Markdown: `/docs/user/install` is at `/llms.mdx/docs/user/install.md`. */
export const getStaticPaths = (async () =>
  (await allDocs()).map((doc) => ({ params: { path: doc.id }, props: { doc } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => new Response(toMarkdown(props.doc));

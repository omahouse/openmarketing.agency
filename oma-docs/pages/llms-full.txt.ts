import type { APIRoute } from 'astro';
import { allDocs, toMarkdown } from '../lib/markdown';

/** Every page as Markdown, in one file. */
export const GET: APIRoute = async () => new Response((await allDocs()).map(toMarkdown).join('\n'));

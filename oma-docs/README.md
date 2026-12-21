# oma-docs

The documentation site for Open Marketing Agency. It is a [Fumadocs](https://fumadocs.dev) site on
Next.js, built as a static export (`output: 'export'` in `next.config.mjs`), so it needs no server.

## Run and build

From the repository root:

```sh
make docs-dev     # live reload on http://localhost:3100
make docs-build   # static site in oma-docs/out
```

Or from this folder with [Bun](https://bun.sh):

```sh
bun install --frozen-lockfile
bun run dev            # next dev
bun run build          # next build, writes out/
bun run start          # serve out/
bun run types:check    # next typegen && tsc --noEmit
```

## Where things are

| Path | What it is |
| --- | --- |
| `content/docs/user/` | User guide pages (`.mdx`). `meta.json` sets the sidebar order. |
| `content/docs/developer/` | Developer guide pages. `meta.json` sets the sidebar order. |
| `content/docs/index.mdx` | The `/docs` landing page. |
| `lib/source.ts` | Content source (`fumadocs-mdx`) and the `llms.txt` renderer. |
| `lib/shared.ts` | Site name, docs route and GitHub repository used for edit links. |
| `components/mdx.tsx` | MDX components available in every page. |
| `app/api/search/route.ts` | Static search index (Orama). |
| `app/llms.txt`, `app/llms-full.txt`, `app/llms.mdx` | Plain-text copies of the docs for LLMs. |

How to add a page and the writing rules are in the developer guide:
[`content/docs/developer/docs-site.mdx`](content/docs/developer/docs-site.mdx). Fumadocs-specific
pointers are in [`AGENTS.md`](AGENTS.md).

# oma-docs

The documentation site for Open Marketing Agency, at https://docs.openmarketing.agency. It is built with
[Astro](https://astro.build) and [Starlight](https://starlight.astro.build) as static files, so it needs no server.

## Run and build

You need [Bun](https://bun.sh) and Node.js 22.23.4 or later. From the repository root:

```sh
make docs-dev     # live reload on http://localhost:3100
make docs-build   # static site in oma-docs/out
```

Or from this folder:

```sh
bun install --frozen-lockfile
bun run dev            # astro dev
bun run build          # astro build, then a check of every internal link
bun run start          # serve out/, with search
bun run types:check    # astro check
```

## Where things are

| Path | What it is |
| --- | --- |
| `content/docs/user/` | User guide pages (`.mdx`). |
| `content/docs/developer/` | Contributor guide pages. |
| `navigation.mjs` | Header tabs, and the order and icons of every sidebar. |
| `components/mdx/` | Components available in every page. |
| `styles/theme.css` | Colors of the light and dark themes. |

How to add a page, the writing rules and the rest of the layout are in the contributor guide:
[`content/docs/developer/docs-site.mdx`](content/docs/developer/docs-site.mdx).

# oma-docs

This site is built with Astro and Starlight. Their APIs may differ from your training data, so check the docs for the task at hand:

- Starlight options: https://starlight.astro.build/reference/configuration/
- Starlight component overrides: https://starlight.astro.build/reference/overrides/
- Astro: https://docs.astro.build

Rules for this folder:

- Read `content/docs/developer/docs-site.mdx` before you write a page. It has the writing rules and the components.
- There is no `src/` folder. Pages are in `content/docs/`, components in `components/`, routes in `pages/`.
- Add every new page to `navigation.mjs`. The build fails if one is missing.
- Use the color variables in `styles/theme.css`, not fixed colors, and check both themes.
- Published URLs must keep working: `/docs/...`, `/llms.txt`, `/llms-full.txt` and `/llms.mdx/...`. If you move a page, add a line to `public/_redirects`.
- Before you finish, run `bun run types:check` and `bun run build`.

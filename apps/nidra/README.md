# Nidra's site

nidra.computer as a Shrubbery site. The words are the `nidra-site` graph: its
`user:rdf` (the product, four pages, their sections and items, the downloads)
and its `:ux:config` (one `ux:layoutJson` LayoutDocument per page), committed as
two N-Triples fossils in `public/graph/`. The page reads them through
`@shrubbery/source`'s static-nt adapter, lays each page out with the
LayoutInterpreter (`@shrubbery/runtime/layout/surface`, a `stack` grid with
`fit-content`, so the page scrolls as a document) and draws the sections with
the site faces (`src/faces.ts`) and Shrubbery components (`mn-app-bar`,
`mn-button` as links, `mn-card`, `mn-code-block`), in the Nidra skin
(`@shrubbery/tokens`, `[data-skin=nidra]`, light and dark).

```sh
pnpm --filter @shrubbery/nidra dev          # http://localhost:5193/
pnpm --filter @shrubbery/nidra graph        # after editing src/content.ts or src/layout.ts: rewrite the fossils
pnpm --filter @shrubbery/nidra build        # dist/: the app, one HTML file per page (title, description,
                                            # the page drawn without script in <noscript>), 404.html, llms.txt
pnpm --filter @shrubbery/nidra test
node apps/nidra/scripts/browser-check.mjs <base-url> <out-dir>   # headless Chrome: every page, 1440 and 390 px,
                                            # light and dark; clean console, no sideways scroll, legal line; screenshots
```

`src/content.ts` is where the words are edited; the site never reads it, only
the graph built from it (the tests fail if the committed fossils drift). The
legal line is code-owned and printed on every page.

## Hosting

The `nidra` Cloudflare Worker (`plans/2026-11-03-auto-ontology-hosted/site/` in
the hub) serves `dist/` as static assets and runs a small Worker only for
`/download/*` (the local edition's files, from the R2 bucket `nidra-downloads`)
and `/api/waitlist` (the hosted waitlist, in the KV namespace `nidra-waitlist`).
Copy `dist/` into that directory's `public/` and run `wrangler deploy` there.
`_headers` (here in `public/`) carries the CSP: own-origin scripts, styles,
fonts and fetches, plus Cloudflare's cookieless Web Analytics beacon (its script
from static.cloudflareinsights.com, its report to cloudflareinsights.com);
form posts to the same origin only.

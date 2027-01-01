# The Zotero service

A small Node.js program that gardend runs beside itself and that reads the Zotero app on the same computer, for the
owner. What a person does with it: [ZOTERO.md](../../ZOTERO.md). No dependencies and no build: `service.json` and
`main.mjs` are the whole of it. Sophia.app carries them (gardend's `shell/build-app.sh --shrubbery`). For a plain
`gardend serve`, put both in `<services dir>/zotero/`; gardend looks there when it starts.

## What it lets through

- **Who**: requests that carry gardend's own secret for its services and the caller role `owner`. `memberAccess` is
  `none`, so gardend refuses everybody else before that. `/health` answers anyone and says only that it runs.
- **Where to**: `http://127.0.0.1:23119/api/users/0/` and nothing else. A caller gives an eight-character item key or
  words to search for, never a host or a path. Redirects are refused. No header of the caller is passed on.
- **What**: it only reads. Two things open the Zotero app on this computer, by `POST`: the app itself, and one item or PDF,
  with a `zotero://` address made here from the key.
- **How much**: 20 seconds for a request, 8 MB for an answer, 2,000 notes and attachments for an item, 20,000 characters for a text.
- **As what**: titles, notes and the rest are somebody else's text. Notes are HTML in Zotero and leave here as plain text;
  control and text-direction characters are removed; a link is passed on only if it is `http` or `https`.

## Routes

| | |
|---|---|
| `GET /status` | `{state, version, total}`; `state` is `ready`, `empty` or a refusal's code |
| `GET /search?q=&limit=` | sources; without `q`, those changed last |
| `GET /items/<key>` | one source |
| `GET /items/<key>/annotations` | its `notes` (highlights too) and `pdfs` |
| `POST /launch`, `/items/<key>/open`, `/items/<key>/pdf` | open Zotero |

A refusal is `{code, error}`. The page has words for each code in `src/cell/zotero-connection.ts`.

## Tests

`tests/zotero-service.test.ts` (this program), `tests/zotero-source.integration.test.ts` (through gardend) and
`pnpm test:zotero-gardend` (in a browser). All three use the real service with an invented library behind it, and none
asks the Zotero of whoever runs them.

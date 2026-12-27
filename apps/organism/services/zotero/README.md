# Local Zotero citations for Sophia on macOS

Keep Zotero running. Its local API must be enabled under Settings → Advanced. In the Sophia document editor use **⌘⇧C** or the **Citation** toolbar button. Search by author or title and select a result. Click the citation to see the source, its incoming links and its live notes. **Promote** appends the selected passage and citation to today’s note. **Open in Zotero** selects the library item. The PDF button appears only for PDF children.

## Scope

* The macOS local owner can read the current Zotero desktop profile’s **My Library**. The connector sends only GET requests to the fixed loopback Zotero API and passes no Sophia headers. No Zotero API key, database access, network service or third-party dependency is needed.
* Search reads up to 20 matches by default. No background sync, group-library search, collection browser, bulk ingest or recursive bibliography discovery runs here. Notes and reader annotations are read live. PDF files stay in Zotero.
* Selecting a record explicitly adds a bibliographic snapshot to the active graph as a document named `zot-<key>`. Anyone with access to the graph can see the saved metadata and any promoted text. The owner sees the live Zotero data when opening the chip. The mapping assumes one personal Zotero library per profile. Avoid switching Zotero libraries behind existing keys.
* A citation creates a `citesEvidence` wire and a promoted passage creates a `quotesFrom` wire. The service has no graph credentials. The foreground client uses its normal graph permissions. Existing snapshots are left alone. Removing a chip does not manage existing graph documents or wires.
* The hosted adapter still uses the hosted routes. This local service has no MCP tools. Read the saved documents and wires with Sophia’s existing tools.

## Packaging

Build the self-host UI from this branch with the local app’s usual extensions. Bundle its output in `Contents/Resources/ui` and copy **service.json** and **main.mjs** together to `Contents/Resources/services/zotero/`. Keep the app's bundled Node runtime (22.19 or newer). The host discovers services at startup. The manifest enables autostart. An explicit profile override takes precedence. For an existing host, start via the authenticated `POST /api/services/zotero/start`. Inspect `GET /api/services/zotero/status` and reload the app window after a UI change. Sign the resulting app as part of the usual local build.

Run `node --test main.test.mjs` here and `pnpm exec vitest run src/cell/__tests__/zotero-source.test.ts` in apps/organism. In a disposable profile, cite a paper with a child note twice in the same paragraph. Check for one source document, one incoming link and two chips after reload. Promote the note into a previously absent daily note. Confirm a single new passage, a working backlink and a resolvable source block with get_wires and get_block.

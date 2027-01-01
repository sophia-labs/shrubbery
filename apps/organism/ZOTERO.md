# Zotero

Cite the sources in your Zotero library from a Sophia document, and read your own notes on them beside the places you
cited them. Sophia reads Zotero on your computer and never changes it.

## What you need

- Sophia on your own Mac (Sophia.app), opened by its owner. Sophia on the web cannot reach Zotero.
- Zotero 7 or newer, open.
- In Zotero, Settings, Advanced: “Allow other applications on this computer to communicate with Zotero” turned on.

Settings, Zotero in Sophia shows whether it is connected, and if it is not, why and what to do. A Sophia built without
the connection shows no citation button.

## Cite

Type `/cite` where the citation goes, or press ⇧⌘C, or use the quotation mark in the toolbar. What you changed last in
Zotero is listed first. Type an author, a title or a year; the arrow keys choose and Enter cites.

Citing saves the source in the graph as a document: its title, authors, year, DOI, links and Zotero key. **Everyone who can
read the graph can read those.** Your notes, highlights, tags and PDFs are not saved. The paragraph is wired to the
source, once however often it is cited there. Deleting a citation from the text leaves the source and the wire.

## Read

Click a citation, or select it and press Enter. “Open a Zotero source” in the command palette (⌘K) opens one you have
not cited. The page shows your notes and highlights, the abstract and tags, and every passage in the graph that cites it.

- **Copy to today’s note** puts a passage in today’s daily note with its citation. The text is then in the graph.
- **Open in Zotero** and **Open PDF in Zotero** show it there.

While Zotero is closed, and on the web, the page still has the saved title and everything that cites it.

## What it does not do

It reads My Library only: no group libraries and no collections. It does not synchronize, import a library or make a
bibliography. A source is known by its Zotero key, so if you change to another library on the same computer, older
citations may say that the source is not in your library.

How the connection works and what it lets through: [services/zotero/README.md](services/zotero/README.md).

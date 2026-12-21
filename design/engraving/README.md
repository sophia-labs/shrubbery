# Sophia engravings

A town rises out of an open book. The owl carries its key. The star over
the town reappears on the owl, the building, the correspondence and the
compass. Copper green, black and amber come from the same print as the app
colours. The site, desktop app and offline reader ship ordinary assets.
Building or using them requires no painting tools.

## The cuts

| Sheet | Place | Reading |
| --- | --- | --- |
| keeper | Site and link preview | The book opens into the archive |
| yorick | Hamlet | One skull between two different lines |
| post, swift | Correspondence | The letter takes flight and finds its reader |
| shelves, quill, meridian | Collections | The shelf, the act of transcription and the bearings of a source |
| lyre | Nietzsche | Music and the title pages |
| gate | Handoff and sign-in | The open doors at the end of the reader’s walk |
| thread | Explorer | A fox follows a line between four points |
| orangery | Garden | An open book is the entrance to a glass library |

The four square owl plates have different drawings. At up to 24 visible
pixels use `pocket`, at 25–53 use `owl`, at 54–116 use `folio`. Use
`keystone` above that. The Mac tool accounts for the Dock inset. The
scalable favicon uses the pocket drawing. The mobile touch icon has square
corners so the launcher can shape it. Never put the large frontispiece in a
16 px square.

## Check what ships

`register.json` records the sheet dimensions, seed, brush touches, drying
ticks, residual, SHA-256 of the studio photograph and hashes of the shipped
impressions. The link preview is a typeset composition. Its size is checked
separately. The same proofs cover ink bindings, transparent edges and the
two copies of the web icons. The design tests run with the site tests.
From the Shrubbery root, with Python 3 and Pillow available, run

```sh
python3 design/engraving/catalogue.py
pnpm --filter @shrubbery/sophia-labs-site test:run
```

## Pull a new print

Use a private empty studio directory. The Goo package must provide
`paintings.studio` and the Rust backend. The first run used Python 3.12.13,
NumPy 2.5.5, SciPy 1.18.1, Shapely 2.2.0, Pillow 13.0.0, libpng and
libwebp 1.6.0. The replay digests identify that particular run. A new
renderer, platform or encoder can produce different bytes. Inspect such
a proof before updating its record.

```sh
plates="$PWD/design/engraving"
studio=$(mktemp -d)
export PYTHONPATH="/path/to/goo"
export GOO_BACKEND=rust
export PYTHONDONTWRITEBYTECODE=1
cd "$studio"
cc -O2 "$plates/deckle.c" $(pkg-config --cflags --libs libpng) -o deckle
python3 "$plates/catalogue.py" --print keeper
python3 "$plates/catalogue.py" --cut keeper
```

`--print` creates the drawing, makes impressions with `Brush.touch`, replays
the events and compares the photograph with the register. Choose one of
the names in the table, an owl size or `inks`. Keep the input passage and
its photograph together. For a full illustration, `--cut` uses that trusted
passage to cut only the perimeter. It preserves the colour of the paper
inside the lines. It leaves PNG and lossless WebP in `cuts/`. Gate, thread
and orangery also produce reduced WebP files for the app. The register
identifies their destinations.

Read `impressions/inks.png` with `colours.py`. The 32 readings are the
contents of `colours.json`. The 25 UI tints in `swatches.py` are derived
in sRGB. Run `python3 design/engraving/swatches.py` from the checkout to
verify the CSS and TypeScript bindings. Add `--write` to update them.
Test both palettes with the tokens suite. Use the colour roles for text
and controls. The yellows reserved for foil and illustration need a dark
ground.

On macOS, run Gardend’s `shell/make-icon.swift --family` on `impressions/`
as described in its shell README. Give the resulting `web/` directory to
`marks.py` to compare or `marks.py --write` to publish the PNGs, SVG, ICO,
and the small data URLs shared by the guest page and component library.
To typeset a 1200 × 630 link preview, run `share.py <site-dist> <output-dir>`
with Playwright 1.61.0 and Chromium. The served page uses the site’s
own type and headline. Verify the static reader and the ZIP with
`pnpm check:reader` and `pnpm check:reader --webkit` in the site app.

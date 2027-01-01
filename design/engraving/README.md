# Sophia engravings

This is the second state of the plates first printed on 21 December 2026.
The subjects and the hand are the same. The colour fills, the sun discs,
the stars, the laurels and the frames have gone. The site, desktop app and
offline reader ship ordinary assets. Building or using them requires no
painting tools.

## The rules

A plate is one ink, `book`, and the paper. Tone comes from line, or from
solid black where the subject is dark. A plate may have one small spot of a
second ink, on the thing it is about. Red (`rust`) is the thread, the seal,
the bookmark. Amber is the owl’s, and only the four marks use it. A plate
has no outline round it and no ground of its own: it ships as ink on a
transparent ground, and the page is the paper. On a dark surface the ink
has to be reversed by the page that shows it.

## The cuts

| Sheet | Place | The plate | Spot |
| --- | --- | --- | --- |
| keeper | Site and link preview | A town rises out of an open book, and the river runs down the gutter | Red bookmark |
| yorick | Hamlet | A skull rests on two books that are not the same | A red line in one book |
| yorick-night | Hamlet, dark page | The same plate, with the cavities drawn as contours so that it can be reversed | The same line |
| post | Correspondence | A moth has settled on a sealed letter | Red seal |
| swift | Correspondence | A swallow carries a letter | Red seal |
| shelves | Collections | Four books stand on a shelf, one leaning | Red band on one spine |
| quill | Collections | A quill writes in an open book | Red first line |
| meridian | Collections | Three points on a globe are joined by lines | None |
| lyre | Nietzsche | A lyre | None |
| gate | Handoff and sign-in | The doors stand open and a reader climbs the steps | Red scarf |
| thread | Explorer | A fox follows a thread between four points | Red thread |
| orangery | Garden | A glasshouse whose doorway is an open book | Red doors |

Keeper, post, swift, shelves, quill, lyre, gate, thread and orangery each have
a `-night` sheet too, in the same ink and with the same spot, drawn to be
reversed on a dark page. Meridian is used as it is.

The four square owl marks have different drawings: a pale face on a dark
square, with amber eyes. At up to 24 visible
pixels use `pocket`, at 25–53 use `owl`, at 54–116 use `folio`. Use
`keystone` above that. The Mac tool accounts for the Dock inset. The
scalable favicon uses the pocket drawing. The mobile touch icon has square
corners so the launcher can shape it. Never put the large frontispiece in a
16 px square.

## Check what ships

`register.json` records the sheet dimensions, seed, brush touches, drying
ticks, residual, SHA-256 of the studio photograph and hashes of the shipped
impressions. The link preview is a typeset composition. Its size is checked
separately. The same proofs cover ink bindings, clear grounds and the
two copies of the web icons. The design tests run with the site tests.
From the Shrubbery root, with Python 3 and Pillow available, run

```sh
python3 design/engraving/catalogue.py
pnpm --filter @shrubbery/sophia-labs-site test:run
```

## Pull a new print

Use a private empty studio directory. The Goo package must provide
`paintings.studio` and the Rust backend. Both states were printed with
Python 3.12.13, NumPy 2.5.5, SciPy 1.18.1, Shapely 2.2.0, Pillow 13.0.0 and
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
python3 "$plates/catalogue.py" --print keeper
python3 "$plates/catalogue.py" --cut keeper
```

`--print` creates the drawing, makes impressions with `Brush.touch`, replays
the events and compares the photograph with the register. Choose one of
the names in the table, an owl size or `inks`. When a drawing has changed,
`--print` finishes the print and then stops with “Different photographic
proof”, because the register still describes the old one. Look at the
photograph, then update its record.

`--cut` is for the plates. It runs `ground.py`, which cuts the photograph as
a separation: alpha says how much ink is at each pixel, and the colour is
exactly the `book` reading or the `rust` reading. Density is the
photograph’s luma, 0 on bare paper (#f7f6f1) and 1 on the solid ink. On the
bench a line of `book` leaves a thin green film on either side. The cut
drops the film’s hue and a contrast curve holds back its density, so the
gaps between close lines stay open. A cut is therefore not the photograph
laid on a clear ground. The photograph stays in the studio, and the
register keeps its digest. The script checks each file for a third colour,
for ink on bare paper, and against the photograph’s luma through the curve.
It leaves PNG and lossless WebP in `cuts/`. Gate, thread and orangery, day and
night, also produce reduced lossless WebP files for the app. The register identifies their
destinations. The marks are not cut. Their photographs go to `impressions/`.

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

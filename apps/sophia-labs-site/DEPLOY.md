# Deploying the Sophia Labs homepage

## Build

```sh
pnpm install --frozen-lockfile --filter '@shrubbery/sophia-labs-site...'
pnpm --filter @shrubbery/sophia-labs-site build
```

(Behind a network that refuses `cdn.sheetjs.com`, which one other app's
lockfile entry names, add `--config.dedupe-peer-dependents=false` to the
install: pnpm 9.0 otherwise fetches that package even for this filter.)

The build writes `apps/sophia-labs-site/dist/`. Run it from a full Shrubbery checkout.
It reads the public example data, engraving and path search from `apps/organism/src/explorer/`
at build time. It requires the packages above, with no extra app install or live garden.
It writes two pages: `/`, the front matter (`src/front.ts`), and `/tools/`, for
people who install the software (`src/tools.ts`). The build checks the pinned
`install.sh` and prints the install command and SHA-256; both are on `/tools/`.
The same build emits the guest reader at `/try/` and the downloadable
`Sophia-reader.zip`. Node 22, pnpm and the filtered install above suffice.
The reader runs in its own Web Worker. It has no gateway credentials, backend
connection, analytics script, CDN library or remote query fallback. Opening a
cited source or Garden is an explicit navigation.

By default the reader uses the pinned Oxigraph package. For the Gardend WebAssembly
build, run `scripts/buildbox browser` in the Gardend checkout with the pinned
wasm-bindgen CLI. Set `GARDEND_BROWSER_DIR` to the absolute directory it
prints. Export it in the shell used for both the build and the release
checks. It must contain the generated JS, WASM and `NOTICE.txt`. A
missing input fails the build. `check:reader` compares the module in the
ZIP with the module at `/try/`. With `GARDEND_BROWSER_DIR` set, it also
checks those bytes and notices against the specific Gardend build.

To build either artifact independently, use an empty output directory.

```sh
pnpm --filter @shrubbery/sophia-labs-site build:reader --out /tmp/sophia-site/try
pnpm --filter @shrubbery/sophia-labs-site build:reader --file --out /tmp/sophia-file
```

Append `--gardend "$GARDEND_BROWSER_DIR"` to either individual build to
select the Gardend module. Unzip the release and open `Sophia.html` in an
offline desktop browser. Run a named graph query and reopen a notebook.
Keep the ZIP separate from personal source files and notebooks.

After a build, run the following checks.

```sh
pnpm --filter @shrubbery/sophia-labs-site test          # config, page, the pinned script, token-only CSS
pnpm --filter @shrubbery/sophia-labs-site check:links   # every link resolves or is configuration (--online fetches)
pnpm --filter @shrubbery/sophia-labs-site check:reader
pnpm --filter @shrubbery/sophia-labs-site check:reader --webkit
pnpm --filter @shrubbery/sophia-labs-site check:browser # Chromium (Playwright), 320 to 1440 px, light, dark, no script
                                                        # both pages, under the rules of dist/_headers: the CSP holds,
                                                        # no command clipped, nothing scrolls sideways, a clean console,
                                                        # no night plate by day, ink on paper in print from either theme,
                                                        # and the reader answers the printed query. The CSP it expects,
                                                        # as check:links --published does, is scripts/csp.txt
```

## What the host serves

Everything in `dist/`, as static files:

| Path | What |
|---|---|
| `/` (`index.html`) | the front page; it reads without JavaScript |
| `/tools/` (`tools/index.html`) | the desktop app, the command line, a local project, the components; it reads without JavaScript too |
| `/plates/*` | the engraved plates, day and night, and the link preview (`keeper.png`) |
| `/install.sh` | the install script, byte for byte; serve it as `text/plain; charset=utf-8` |
| `/theme.js` | follows the reader's light or dark setting before first paint |
| `/assets/*` | script, stylesheet and fonts; names carry a content hash, so they can be cached for a year |
| `/favicon.svg` | the icon |
| `/try/` | local research reader, example data and hashed worker assets |
| `/try/NOTICE.txt` | software licenses and notices |
| `/Sophia-reader.zip` | standalone HTML, the same notices and a short guide |
| `/_headers` | response rules for static assets |

[public/_headers](public/_headers) is the complete policy. If your host
ignores this file, apply those rules yourself. In particular, replace the
homepage CSP under `/try/*` to allow a same-origin Web Worker and WebAssembly.
Two overlapping CSPs would both apply and block the reader. Serve WASM as
`application/wasm`. Preserve the download disposition of the ZIP and
`text/plain` type of the installer.

## On Cloudflare (how sophia-labs.com is served)

`wrangler.toml` here deploys `dist/` as a Worker with static assets only, on the custom domains `sophia-labs.com` and
`www.sophia-labs.com`. Build, then from this directory, with an account token that may edit Workers and the zone:

```sh
wrangler deploy
```

Run `pnpm check:links --published` from this directory after deployment.
This compares the HTML, installer, reader assets, notices and offline ZIP on
both public domains with the build. It also verifies the CSP, referrer policy,
WASM media type and ZIP headers.
The check explicitly requests HTML because a plain download may miss
[Cloudflare's automatic script insertion](https://developers.cloudflare.com/web-analytics/get-started/).
The HTML responses use `no-transform` to keep the reader's copy identical to the build.
Static assets read `dist/_headers`. A custom domain owns its hostname: an older DNS
record for the same name has to be removed before the first deploy.

## Configuration

`site.config.json`, read at build time. The top-level strings can be
overridden by environment variables at build time (an empty variable means
none).

| Value | Variable | Default | What it does |
|---|---|---|---|
| `installScriptUrl` | `SITE_INSTALL_URL` | `https://sophia-labs.com/install.sh` | the command on the page is `curl -fsSL <this> \| sh` |
| `origin` | `SITE_ORIGIN` | `https://sophia-labs.com` | the canonical and Open Graph URL |
| `releaseVersion` | `SITE_RELEASE_VERSION` | none | names `sophia <version>` beside the command, and switches the CLI's state line to "Released" |
| `licenseLine` | `SITE_LICENSE_LINE` | none | a license line in the footer; the license itself is named in the colophon |
| `contactEmail` | `SITE_CONTACT_EMAIL` | none | a contact address in the colophon |
| `links.license` | | Shrubbery's `LICENSE` | the license named in the colophon |
| `links.<id>` | | the public repositories | each brochure's link |
| `states.<id>` | | none | a brochure's state line; none shows the default in `src/content.ts`, true today: the CLI unreleased, Grapevine not yet in the engine bundle |

The words are in `src/content.ts` (hero, steps, components), `src/front.ts`
and `src/tools.ts`.

When the words change, set `REVISED` in `src/content.ts`: the colophon prints it.
When a release changes, change `DESKTOP_VERSION` or `ENGINE_VERSION` there and
read §6 and the two cautions again: they name the engine version with the fault.

## Old addresses

Everything that was on the front page and is now on `/tools/` keeps its anchor
on `/`: `#install`, `#next`, `#components`, `#services` and each component lands
in the index at the foot of the front page, on a link to the same anchor of
`/tools/`. No redirect is needed (a server never sees an anchor) and no script runs.

## Day and night

`/theme.js` sets `data-theme` from the system before first paint; without
script the page is light. `NIGHT_PLATES` in `src/plates.ts` is the one list of
plates that have a night drawing. By day no night file is fetched. At night no
day file is fetched where there is a night drawing.
The cover and the section signs use the page’s current ink in both themes.
The book is printed by `design/engraving/folio.py` and its contour lives in
`packages/nucleus/src/folio.ts`, shared with the Garden home pane.

After a change to the hero, render the link preview again from the build with
`design/engraving/share.py` and copy it to `public/plates/keeper.png`.

## The install script

`public/install.sh` is a copy of `scripts/install.sh` from
`sophia-labs/sophia-mcp`, pinned by commit and sha256 in
`install-source.json`. When that script changes:

```sh
pnpm --filter @shrubbery/sophia-labs-site sync:install <sophia-mcp checkout>
SOPHIA_MCP_DIR=<sophia-mcp checkout> pnpm --filter @shrubbery/sophia-labs-site build
```

With `SOPHIA_MCP_DIR` set, the build also refuses a script that differs from
that checkout's.

## What must be true for the install command to work

1. `dist/` is served at the origin, so `https://sophia-labs.com/install.sh`
   returns `dist/install.sh` (as `text/plain` if the host ignores `_headers`).
2. A `sophia-labs/sophia-mcp` release v0.7.0 or later, carrying `sophia`, is
   GitHub’s latest release. The installer reads
   `https://github.com/sophia-labs/sophia-mcp/releases/latest/download/release.json`.
   Each platform archive for Intel or ARM, macOS or Linux, needs a matching
   SHA256SUMS entry and both `sophia` and `sophia-mcp`. Confirm the reported
   version with `sophia --version`. The v0.7.0 macOS Intel archive and the
   commands on the page were exercised on 2026-12-19 in a disposable profile.
3. For `sophia up` to fetch an engine, the latest release of
   `sophia-labs/gardend` needs the same manifest and checksums with `ui/`
   and `services/` beside `gardend`. Verify the engine version, its startup
   behavior and the desktop bundle independently. Keep the data safety notice
   until the published engine includes the linked fix.
4. When the installer changes, re-sync, rebuild and compare the served script
   to the hash displayed on `/tools/`.
5. Keep `releaseVersion` (or `SITE_RELEASE_VERSION`) aligned with the published
   CLI. Use a disposable profile when testing startup and connection commands.
   Stop the test engine and remove temporary client grants afterward.

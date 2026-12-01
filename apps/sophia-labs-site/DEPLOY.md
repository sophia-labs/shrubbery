# Deploying the Sophia Labs homepage

## Build

```sh
pnpm install --frozen-lockfile --filter '@shrubbery/sophia-labs-site...'
pnpm --filter @shrubbery/sophia-labs-site build
```

(Behind a network that refuses `cdn.sheetjs.com`, which one other app's
lockfile entry names, add `--config.dedupe-peer-dependents=false` to the
install: pnpm 9.0 otherwise fetches that package even for this filter.)

The output is `apps/sophia-labs-site/dist/`. The build needs only this app,
`@shrubbery/tokens` and `@shrubbery/components` (and what those two depend
on); no other app's dependencies. The build refuses an `install.sh` that is not
the pinned one (see below), and its last lines name the install command and
the script's sha256.

Checks, after a build:

```sh
pnpm --filter @shrubbery/sophia-labs-site test          # config, page, the pinned script, token-only CSS
pnpm --filter @shrubbery/sophia-labs-site check:links   # every link resolves or is configuration (--online fetches)
pnpm --filter @shrubbery/sophia-labs-site check:browser # Chromium (Playwright), 390 and 1440 px, light, dark, no script:
                                                        # no command clipped, nothing scrolls sideways, a clean console
```

## What the host serves

Everything in `dist/`, as static files:

| Path | What |
|---|---|
| `/` (`index.html`) | the page; it reads without JavaScript |
| `/install.sh` | the install script, byte for byte; serve it as `text/plain; charset=utf-8` |
| `/theme.js` | follows the reader's light or dark setting before first paint |
| `/assets/*` | script, stylesheet and fonts; names carry a content hash, so they can be cached for a year |
| `/favicon.svg` | the icon |
| `/_headers` | the headers below, for hosts that read a `_headers` file; elsewhere set them yourself |

Headers (as in `public/_headers`):

```
/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/install.sh
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=300
```

## On Cloudflare (how sophia-labs.com is served)

`wrangler.toml` here deploys `dist/` as a Worker with static assets only, on the custom domains `sophia-labs.com` and
`www.sophia-labs.com`. Build, then from this directory, with an account token that may edit Workers and the zone:

```sh
wrangler deploy
```

Static assets read `dist/_headers`, so nothing else needs configuring. A custom domain owns its hostname: an older DNS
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
| `licenseLine` | `SITE_LICENSE_LINE` | none | a license line in the footer; none is printed by default |
| `contactEmail` | `SITE_CONTACT_EMAIL` | none | a contact address in the footer |
| `links.<id>` | | the public repositories | each brochure's link |
| `states.<id>` | | none | a brochure's state line; none shows the default in `src/content.ts`, true today: the CLI unreleased, Grapevine not yet in the engine bundle |

The words themselves (hero, steps, brochures) are in `src/content.ts`.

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
   GitHub's "latest": the script reads
   `https://github.com/sophia-labs/sophia-mcp/releases/latest/download/release.json`.
   That `release.json` has `version` and an `assets` entry for each of
   `x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`, `x86_64-apple-darwin`
   and `aarch64-apple-darwin`; release `v<version>` has `SHA256SUMS` listing
   each asset; each `tar.gz` holds a file named `sophia` (and `sophia-mcp`); and
   `sophia --version` prints `sophia <version>`. The `release.yml` on the CLI's
   branch builds exactly that; the latest published release (0.6.2) has no
   `sophia`, so until the new one exists the script stops with "holds no sophia
   binary".
3. For `sophia up` to fetch an engine, `sophia-labs/gardend`'s latest release
   keeps the same `release.json` + `SHA256SUMS` shape, with `ui/` and
   `services/` beside `gardend` in each archive (0.1.4's archives carry both).
4. If the CLI's `scripts/install.sh` changes before the release, re-sync and
   rebuild (above), so the page serves the script and shows the sha256 the
   release expects.
5. Set `releaseVersion` (or `SITE_RELEASE_VERSION`) when the release exists,
   so the page names it and the CLI's state line says it is released; until
   then the page says it is not yet in a published release.

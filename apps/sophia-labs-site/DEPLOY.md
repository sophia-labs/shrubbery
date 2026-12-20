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
The build checks the pinned `install.sh` and prints the install command and SHA-256.
Verify the `/try/` examples and the passage form on the destination Garden host before switching on their
links. A link can be set to null in `site.config.json` if a host lacks that entry point.

After a build, run the following checks.

```sh
pnpm --filter @shrubbery/sophia-labs-site test          # config, page, the pinned script, token-only CSS
pnpm --filter @shrubbery/sophia-labs-site check:links   # every link resolves or is configuration (--online fetches)
pnpm --filter @shrubbery/sophia-labs-site check:browser # Chromium (Playwright), 320 to 1440 px, light, dark, no script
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
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()

/
  Cache-Control: public, max-age=0, must-revalidate, no-transform

/index.html
  Cache-Control: public, max-age=0, must-revalidate, no-transform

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

Run `pnpm check:links --published` from this directory after deployment.
This compares the HTML and installer on both public domains with the build.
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
   to the hash displayed on the page.
5. Keep `releaseVersion` (or `SITE_RELEASE_VERSION`) aligned with the published
   CLI. Use a disposable profile when testing startup and connection commands.
   Stop the test engine and remove temporary client grants afterward.

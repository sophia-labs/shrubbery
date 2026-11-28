/**
 * config.ts — what about the page depends on where and when it is deployed.
 *
 * The values live in ../site.config.json; each can be overridden at build time
 * by the environment variable named below (an empty variable means null). The
 * install command on the page is derived from `installScriptUrl` alone, so
 * pointing the page at another script is one value.
 */

export interface SiteLinks {
  readonly cli: string | null
  readonly engine: string | null
  readonly app: string | null
  readonly vehicle: string | null
  readonly compute: string | null
  readonly grapevine: string | null
}

export interface SiteConfig {
  /** Canonical origin of the deployed page, for the canonical link. */
  readonly origin: string
  /** The URL the install script is served from: the command is `curl -fsSL <this> | sh`. */
  readonly installScriptUrl: string
  /** A released version of `sophia` to name beside the command; null names none. */
  readonly releaseVersion: string | null
  /** The license line; null (the default) prints none. */
  readonly licenseLine: string | null
  /** A contact address; null prints none. */
  readonly contactEmail: string | null
  readonly links: SiteLinks
  /** A component's state line by brochure id; absent or null shows the default in content.ts. */
  readonly states: Readonly<Record<string, string>>
}

/** Environment variable that overrides each top-level value. */
export const CONFIG_ENV = {
  origin: 'SITE_ORIGIN',
  installScriptUrl: 'SITE_INSTALL_URL',
  releaseVersion: 'SITE_RELEASE_VERSION',
  licenseLine: 'SITE_LICENSE_LINE',
  contactEmail: 'SITE_CONTACT_EMAIL',
} as const

type Env = Readonly<Record<string, string | undefined>>

function str(value: unknown, key: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`site config: ${key} must be a non-empty string`)
  return value.trim()
}

function optional(value: unknown, key: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`site config: ${key} must be a string or null`)
  return value.trim() === '' ? null : value.trim()
}

function httpsUrl(value: string, key: string): string {
  const url = new URL(value)
  if (url.protocol !== 'https:') throw new Error(`site config: ${key} must be an https URL, got ${value}`)
  return url.toString()
}

/** The config from the JSON file's contents and an environment. */
export function resolveConfig(raw: Record<string, unknown>, env: Env = {}): SiteConfig {
  const pick = (key: keyof typeof CONFIG_ENV): unknown => {
    const name = CONFIG_ENV[key]
    return name in env && env[name] !== undefined ? env[name] : raw[key]
  }
  const rawLinks = (raw.links ?? {}) as Record<string, unknown>
  const link = (key: keyof SiteLinks): string | null => {
    const value = optional(rawLinks[key], `links.${key}`)
    return value === null ? null : httpsUrl(value, `links.${key}`)
  }
  const origin = httpsUrl(str(pick('origin'), 'origin'), 'origin').replace(/\/$/, '')
  const contactEmail = optional(pick('contactEmail'), 'contactEmail')
  if (contactEmail !== null && !/^[^\s@<>"]+@[^\s@<>"]+$/.test(contactEmail)) throw new Error(`site config: contactEmail is not an address: ${contactEmail}`)
  return {
    origin,
    installScriptUrl: httpsUrl(str(pick('installScriptUrl'), 'installScriptUrl'), 'installScriptUrl'),
    releaseVersion: optional(pick('releaseVersion'), 'releaseVersion'),
    licenseLine: optional(pick('licenseLine'), 'licenseLine'),
    contactEmail,
    links: { cli: link('cli'), engine: link('engine'), app: link('app'), vehicle: link('vehicle'), compute: link('compute'), grapevine: link('grapevine') },
    states: Object.fromEntries(Object.entries((raw.states ?? {}) as Record<string, unknown>).flatMap(([id, value]) => {
      const line = optional(value, `states.${id}`)
      return line === null ? [] : [[id, line]]
    })),
  }
}

/** The one command a person pastes into a terminal. */
export function installCommand(config: Pick<SiteConfig, 'installScriptUrl'>): string {
  return `curl -fsSL ${config.installScriptUrl} | sh`
}

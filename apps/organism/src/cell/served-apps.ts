/**
 * Which apps with files of their own a hosted build's site really serves.
 *
 * Who may see an app (features.ts) and whether it is there are two questions. The hosted door answers an address it
 * has no file for with the main page, so a row for an app that was not put beside this build opens Garden again and
 * reports nothing. A build says what will be beside it in `VITE_SHRUBBERY_SERVED_APPS` (comma-separated ids), and the
 * same list is written into the bundle (`app-addresses.json`), where the deploy check compares it with the files.
 */
export const APP_ADDRESSES: Readonly<Record<string, string>> = Object.freeze({ hoja: '/hoja/' })

export const APP_ADDRESSES_FILE = 'app-addresses.json'

/** Parse `VITE_SHRUBBERY_SERVED_APPS`. */
export function servedApps(env: Readonly<Record<string, unknown>> | undefined): readonly string[] {
  const raw = env?.VITE_SHRUBBERY_SERVED_APPS
  if (typeof raw !== 'string') return []
  return [...new Set(raw.split(',').map(item => item.trim()).filter(Boolean))]
}

/** What the bundle says of itself; an id with no known address fails the build. */
export function appAddresses(env: Readonly<Record<string, unknown>> | undefined) {
  return {
    schema: 1 as const,
    apps: servedApps(env).map(id => {
      if (!Object.hasOwn(APP_ADDRESSES, id)) throw new Error(`VITE_SHRUBBERY_SERVED_APPS names "${id}", which has no address (known: ${Object.keys(APP_ADDRESSES).join(', ')})`)
      return { id, path: APP_ADDRESSES[id] as string }
    }),
  }
}

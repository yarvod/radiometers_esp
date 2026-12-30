/**
 * The app has three areas: the public site, the cabinet and the demo cabinet.
 * Moving between them reloads the page, so the area chosen at boot never changes
 * and demo data can never mix with real devices in one page.
 */
export type AppArea = 'site' | 'cabinet' | 'demo'

export const DEMO_PREFIX = '/demo'

const SITE_PATHS = new Set(['/', '/en', '/login'])

export const areaOf = (path: string): AppArea => {
  if (path === DEMO_PREFIX || path.startsWith(`${DEMO_PREFIX}/`)) return 'demo'
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  return SITE_PATHS.has(normalized) ? 'site' : 'cabinet'
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** True on a developer's machine, and on the server, which has no page address. */
export const servedLocally = () => import.meta.server || LOCAL_HOSTS.has(window.location.hostname)

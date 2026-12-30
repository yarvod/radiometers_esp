import { areaOf, DEMO_PREFIX } from '~/utils/area'

/** Links inside the cabinet: the demo has the same pages under its own prefix. */
export const useCabinet = () => {
  // The area is fixed for the life of the page (see utils/area.ts), and the demo is client-only.
  const isDemo = import.meta.client && areaOf(window.location.pathname) === 'demo'
  const cabinetPath = (path: string) => (isDemo ? `${DEMO_PREFIX}${path}` : path)
  /** Path without the demo prefix, to compare with cabinet routes. */
  const plainPath = (path: string) => (isDemo ? path.slice(DEMO_PREFIX.length) || '/' : path)
  return { isDemo, cabinetPath, plainPath }
}

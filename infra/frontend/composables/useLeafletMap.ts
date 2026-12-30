import type { Map as LeafletMap, MapOptions } from 'leaflet'
import type { Ref } from 'vue'

export type Leaflet = typeof import('leaflet')

/* ---------- Map ---------- */

const TILES_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILES_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'

const ZOOM_TEXTS = { ru: { in: 'Приблизить', out: 'Отдалить' }, en: { in: 'Zoom in', out: 'Zoom out' } }

/** Adds the zoom buttons with titles in the current language; the result renames them after a switch. */
export const addZoomControl = (L: Leaflet, map: LeafletMap) => {
  const container = L.control.zoom().addTo(map).getContainer()!
  const rename = () => {
    const texts = pickText(ZOOM_TEXTS)
    container.querySelectorAll('a').forEach((button, index) => {
      button.title = index ? texts.out : texts.in
      button.setAttribute('aria-label', button.title)
    })
  }
  rename()
  return rename
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The page scrolls over the map as over any other block. The wheel, and on a touch screen
 * one finger, move the map only after a click on it or keyboard focus. Two fingers always work.
 */
const guardPageScroll = (map: LeafletMap) => {
  const container = map.getContainer()
  const touchScreen = window.matchMedia('(pointer: coarse)')
  const wake = () => {
    map.scrollWheelZoom.enable()
    map.dragging.enable()
  }
  const sleep = () => {
    map.scrollWheelZoom.disable()
    if (touchScreen.matches) map.dragging.disable()
  }
  const isOutside = (target: EventTarget | null) => !(target instanceof Node && container.contains(target))
  const onPointerLeave = (event: PointerEvent) => { if (event.pointerType === 'mouse') sleep() }
  const onFocusOut = (event: FocusEvent) => { if (isOutside(event.relatedTarget)) sleep() }
  const onDocumentPointerDown = (event: PointerEvent) => { if (isOutside(event.target)) sleep() }
  // A trackpad pinch comes as a wheel with ctrlKey: without the map it would zoom the page.
  const onWheel = (event: WheelEvent) => { if (event.ctrlKey) wake() }

  container.addEventListener('click', wake)
  container.addEventListener('focusin', wake)
  container.addEventListener('pointerleave', onPointerLeave)
  container.addEventListener('focusout', onFocusOut)
  container.addEventListener('wheel', onWheel, { capture: true, passive: true })
  document.addEventListener('pointerdown', onDocumentPointerDown)
  sleep()
  return () => document.removeEventListener('pointerdown', onDocumentPointerDown)
}

/** An OSM map in `canvas`, alive from mount to unmount of the component. */
export const useLeafletMap = (canvas: Ref<HTMLElement | null>, options: MapOptions = {}) => {
  const leaflet = shallowRef<Leaflet | null>(null)
  const map = shallowRef<LeafletMap | null>(null)
  const failed = ref(false)
  const { locale } = useLocale()
  let renameZoom = () => {}
  let unmounted = false
  let release: Array<() => void> = []

  const create = async () => {
    failed.value = false
    try {
      const L = await import('leaflet')
      if (unmounted || !canvas.value || map.value) return
      const animated = !prefersReducedMotion()
      const instance = L.map(canvas.value, {
        zoomControl: false,
        minZoom: 1,
        worldCopyJump: true,
        zoomAnimation: animated,
        fadeAnimation: animated,
        markerZoomAnimation: animated,
        ...options,
      })
      renameZoom = addZoomControl(L, instance)
      instance.attributionControl.setPrefix(false)
      L.tileLayer(TILES_URL, { maxZoom: 19, attribution: TILES_ATTRIBUTION }).addTo(instance)
      const resizeObserver = new ResizeObserver(() => instance.invalidateSize({ animate: false }))
      resizeObserver.observe(canvas.value)
      release = [guardPageScroll(instance), () => resizeObserver.disconnect(), () => instance.remove()]
      leaflet.value = L
      map.value = instance
    } catch (error) {
      console.error('Map is unavailable', error)
      failed.value = true
    }
  }

  watch(locale, () => renameZoom())
  onMounted(create)
  onBeforeUnmount(() => {
    unmounted = true
    release.forEach((stop) => stop())
    release = []
    map.value = null
  })

  return { leaflet, map, failed, retry: create }
}

/* ---------- Coordinates ---------- */

export type LatLon = { latitude: number; longitude: number }
export type CoordinateAxis = keyof LatLon

export const COORDINATE_LIMIT: Record<CoordinateAxis, number> = { latitude: 90, longitude: 180 }

const NBSP = '\u00a0'
const SIDES = {
  ru: { north: `с.${NBSP}ш.`, south: `ю.${NBSP}ш.`, east: `в.${NBSP}д.`, west: `з.${NBSP}д.` },
  en: { north: 'N', south: 'S', east: 'E', west: 'W' },
}

/** `49,7188° с. ш., 89,1939° в. д.` or `49.7188° N, 89.1939° E` */
export const formatCoordinates = ({ latitude, longitude }: LatLon) => {
  const sides = pickText(SIDES)
  const part = (value: number, side: string) => `${formatNumber(currentLocale(), Math.abs(value), 4)}°${NBSP}${side}`
  return `${part(latitude, latitude < 0 ? sides.south : sides.north)}, ${part(longitude, longitude < 0 ? sides.west : sides.east)}`
}

const HEMISPHERES: Record<string, { axis: CoordinateAxis; sign: 1 | -1 }> = {
  N: { axis: 'latitude', sign: 1 },
  С: { axis: 'latitude', sign: 1 },
  S: { axis: 'latitude', sign: -1 },
  Ю: { axis: 'latitude', sign: -1 },
  E: { axis: 'longitude', sign: 1 },
  В: { axis: 'longitude', sign: 1 },
  W: { axis: 'longitude', sign: -1 },
  З: { axis: 'longitude', sign: -1 },
}
const LETTER = `([${Object.keys(HEMISPHERES).join('')}])`
const NUMBER = '(?:\\d+(?:[.,]\\d+)?|\\.\\d+)'
// Degrees with optional minutes and seconds: 49.7188, 49,7188°, 49°43'7.7"
const ANGLE = `([+-]?${NUMBER})\\s*(?:°\\s*(?:(${NUMBER})\\s*'\\s*(?:(${NUMBER})\\s*"\\s*)?)?)?`
const COORDINATE = new RegExp(`${LETTER}\\s*${ANGLE}|${ANGLE}${LETTER}?`, 'g')

export type ParsedCoordinate = { value: number; axis: CoordinateAxis | null }

/** All coordinates in the text, in its order; empty when there is anything else in it. */
export const parseCoordinates = (text: string): ParsedCoordinate[] => {
  const normalized = text
    .toUpperCase()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[º˚]/g, '°')
    .replace(/''|[″”“]/g, '"')
    .replace(/[′’‘`]/g, "'")
    .replace(/Е/g, 'E') // the Cyrillic letter looks the same
  const found: ParsedCoordinate[] = []
  const rest = normalized.replace(COORDINATE, (...groups) => {
    const [, before, d1, m1, s1, d2, m2, s2, after] = groups as Array<string | undefined>
    const [d, m, s] = [d1 ?? d2, m1 ?? m2, s1 ?? s2].map((part) => Number((part ?? '0').replace(',', '.')))
    const magnitude = Math.abs(d) + m / 60 + s / 3600
    const hemisphere = HEMISPHERES[before ?? after ?? '']
    const negative = hemisphere ? hemisphere.sign < 0 : (d1 ?? d2 ?? '').startsWith('-')
    found.push({ value: negative ? -magnitude : magnitude, axis: hemisphere?.axis ?? null })
    return ' '
  })
  // «,5» would read as 5. «с. ш.» and «в. д.» leave their second letter.
  return /^\s*,/.test(normalized) || !/^[\s.,;/()ШД]*$/.test(rest) ? [] : found
}

/** A pair written in one string, latitude first unless the letters say otherwise. */
export const parseCoordinatePair = (text: string): LatLon | null => {
  const found = parseCoordinates(text)
  if (found.length !== 2) return null
  const swapped = found[0].axis === 'longitude' || found[1].axis === 'latitude'
  const [latitude, longitude] = swapped ? [found[1], found[0]] : found
  if (latitude.axis === 'longitude' || longitude.axis === 'latitude') return null
  return { latitude: latitude.value, longitude: longitude.value }
}

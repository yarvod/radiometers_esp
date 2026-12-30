<template>
  <BaseMap class="devices-map" :label="t.map" @ready="onReady" @keydown.esc="closePopup(true)">
    <button v-if="moved" type="button" class="btn sm fit" @click="fitAll()">
      {{ points.length > 1 ? t.showAll : t.showOne }}
    </button>

    <Teleport v-for="(pin, index) in visiblePins" :key="pin.point.id" :to="pin.el">
      <span class="stem" :class="{ online: pin.point.online }" :style="stemStyle(pin.layout)"></span>
      <span class="anchor" :class="{ online: pin.point.online }"></span>
      <button
        type="button"
        class="pin"
        :class="{ online: pin.point.online, active: isActive(pin.point.id), 'label-hidden': !pin.layout.labelFits }"
        :style="{ transform: `translate(${pin.layout.x}px, ${pin.layout.y}px)`, '--pulse-delay': `${(index % 5) * 0.55}s` }"
        :aria-label="`${fullTitle(pin.point)}, ${pin.point.online ? t.online : t.offline}`"
        @click="(event) => openPopup(pin.point.id, event.detail === 0)"
        @mouseenter="$emit('hover', pin.point.id)"
        @mouseleave="$emit('hover', null)"
        @focus="$emit('hover', pin.point.id)"
        @blur="$emit('hover', null)"
      >
        <span class="head"><UiIcon name="device" /></span>
        <span class="label" :style="{ transform: `translate(${pin.layout.labelX}px, ${pin.layout.labelY}px)` }">
          <span class="label-title">{{ pin.point.title }}</span>
          <span v-if="pin.point.mark" class="label-mark">{{ pin.point.mark }}</span>
        </span>
      </button>
    </Teleport>

    <Teleport v-if="opened" :to="popupEl">
      <div class="popup">
        <div class="popup-status">
          <DeviceStatus :online="opened.online" /><span>{{ opened.seen }}</span>
        </div>
        <strong class="popup-title" :title="opened.fullName">{{ fullTitle(opened) }}</strong>
        <div class="popup-place">
          <span>{{ formatCoordinates(opened) }}</span>
          <span class="popup-source">{{ opened.source }}</span>
        </div>
        <NuxtLink class="btn primary sm" :to="opened.href">{{ t.open }}</NuxtLink>
      </div>
    </Teleport>
  </BaseMap>
</template>

<script lang="ts">
export type DeviceMapPoint = {
  id: string
  title: string
  /** Tells apart devices with the same title, otherwise empty. */
  mark: string
  fullName: string
  online: boolean
  /** When the device was last heard, in words. */
  seen: string
  latitude: number
  longitude: number
  /** Where the coordinates come from, in words. */
  source: string
  href: string
}

type Point = { x: number; y: number }
type PinLayout = Point & { labelX: number; labelY: number; labelFits: boolean }
type Box = { left: number; top: number; right: number; bottom: number }

const HEAD = 32
const HEAD_GAP = 38
const STEM = 30
const LABEL_HEIGHT = 24
const SINGLE_ZOOM = 9
const MAX_FIT_ZOOM = 12

/**
 * Heads stand above their points; those of close devices move apart until they no longer
 * overlap. The stem still leads to the exact place.
 */
const spreadHeads = (anchors: Point[]): Point[] => {
  // Equal points need some difference to know where to go.
  const heads = anchors.map(({ x, y }, index) => ({
    x: x + Math.cos(index * 2.4) * 0.01,
    y: y - STEM + Math.sin(index * 2.4) * 0.01,
  }))
  for (let step = 0; step < 120; step += 1) {
    let settled = true
    for (let i = 0; i < heads.length; i += 1) {
      for (let j = i + 1; j < heads.length; j += 1) {
        const dx = heads[j].x - heads[i].x
        const dy = heads[j].y - heads[i].y
        const distance = Math.hypot(dx, dy)
        if (distance >= HEAD_GAP - 0.5) continue
        settled = false
        const push = (HEAD_GAP - distance) / 2 / (distance || 1)
        heads[i].x -= dx * push
        heads[i].y -= dy * push
        heads[j].x += dx * push
        heads[j].y += dy * push
      }
    }
    // Above its own point: a head must not cover the place it shows.
    heads.forEach((head, index) => { head.y = Math.min(head.y, anchors[index].y - STEM) })
    if (settled) break
  }
  return heads
}

const boxAround = ({ x, y }: Point, width: number, height: number): Box => ({
  left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2,
})
const overlap = (a: Box, b: Box) =>
  a.left < b.right + 3 && a.right + 3 > b.left && a.top < b.bottom + 3 && a.bottom + 3 > b.top
const inside = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom
</script>

<script setup lang="ts">
import type { Map as LeafletMap, Marker, Popup } from 'leaflet'
import type { Leaflet } from '~/composables/useLeafletMap'
import BaseMap from './BaseMap.vue'
import DeviceStatus from './DeviceStatus.vue'

type Pin = { el: HTMLElement; marker: Marker }

const props = defineProps<{ points: DeviceMapPoint[]; activeId: string | null }>()
defineEmits<{ hover: [id: string | null] }>()

const { locale } = useLocale()
const t = useText({
  ru: { map: 'Карта приборов', showAll: 'Показать все', showOne: 'Вернуться к прибору', online: 'в сети', offline: 'не в сети', open: 'Открыть', close: 'Закрыть' },
  en: { map: 'Map of instruments', showAll: 'Show all', showOne: 'Back to the instrument', online: 'online', offline: 'offline', open: 'Open', close: 'Close' },
})

let L: Leaflet | null = null
let map: LeafletMap | null = null
let popup: Popup | null = null
let ownMove = false
const pins = shallowRef(new Map<string, Pin>())
const layouts = shallowRef(new Map<string, PinLayout>())
const popupEl = document.createElement('div')
const openedId = ref<string | null>(null)
/** The user has left the view that shows all devices. */
const moved = ref(false)

const restLayout: PinLayout = { x: 0, y: -STEM, labelX: 0, labelY: 0, labelFits: false }
const visiblePins = computed(() => props.points.flatMap((point) => {
  const pin = pins.value.get(point.id)
  return pin ? [{ point, el: pin.el, layout: layouts.value.get(point.id) || restLayout }] : []
}))
const opened = computed(() => props.points.find((point) => point.id === openedId.value) || null)
const fullTitle = ({ title, mark }: DeviceMapPoint) => (mark ? `${title} · ${mark}` : title)
const isActive = (id: string) => id === props.activeId || id === openedId.value

const stemStyle = ({ x, y }: PinLayout) => ({
  height: `${Math.hypot(x, y)}px`,
  transform: `rotate(${Math.atan2(x, -y)}rad)`,
})

const layoutPins = () => {
  if (!map || !props.points.length) return
  const size = map.getSize()
  const view: Box = { left: 4, top: 4, right: size.x - 4, bottom: size.y - 4 }
  const anchors = props.points.map((point) => map!.latLngToContainerPoint([point.latitude, point.longitude]))
  const heads = spreadHeads(anchors)
  const headBoxes = heads.map((head) => boxAround(head, HEAD, HEAD))
  const taken: Box[] = [...headBoxes, ...anchors.map((anchor) => boxAround(anchor, 8, 8))]

  layouts.value = new Map(props.points.map((point, index) => {
    const head = heads[index]
    const width = pins.value.get(point.id)?.el.querySelector<HTMLElement>('.label')?.offsetWidth || 0
    const side = HEAD / 2 + 6 + width / 2
    const right = { x: head.x + side, y: head.y }
    const left = { x: head.x - side, y: head.y }
    const places = [right, left, { x: anchors[index].x, y: anchors[index].y + 8 + LABEL_HEIGHT / 2 }, { x: head.x, y: head.y - HEAD / 2 - 6 - LABEL_HEIGHT / 2 }]
    const free = places.find((place) => {
      const box = boxAround(place, width, LABEL_HEIGHT)
      return inside(box, view) && !taken.some((other) => overlap(box, other))
    })
    if (free) taken.push(boxAround(free, width, LABEL_HEIGHT))
    // A label without room shows up on hover, over its neighbours.
    const place = free || (right.x + width / 2 <= view.right ? right : left)
    return [point.id, {
      x: head.x - anchors[index].x,
      y: head.y - anchors[index].y,
      labelX: place.x - head.x - width / 2,
      labelY: place.y - head.y - LABEL_HEIGHT / 2,
      labelFits: !!free,
    }]
  }))
}

const fitAll = (animate = !prefersReducedMotion()) => {
  if (!L || !map || !props.points.length) return
  // The end of a move in progress, such as a fling, must not be taken for the end of this one.
  map.stop()
  ownMove = true
  moved.value = false
  map.fitBounds(L.latLngBounds(props.points.map((point) => [point.latitude, point.longitude])), {
    paddingTopLeft: [48, 72],
    paddingBottomRight: [48, 44],
    maxZoom: props.points.length > 1 ? MAX_FIT_ZOOM : SINGLE_ZOOM,
    animate,
  })
  // Nothing moves when the view is already right, and then there is no `moveend`.
  if (!animate) ownMove = false
}

const syncPins = async () => {
  if (!L || !map) return
  const next = new Map(pins.value)
  const ids = new Set(props.points.map((point) => point.id))
  const gone = [...next].filter(([id]) => !ids.has(id))
  gone.forEach(([id]) => next.delete(id))
  if (openedId.value && !ids.has(openedId.value)) closePopup()
  for (const point of props.points) {
    const known = next.get(point.id)
    if (known) {
      known.marker.setLatLng([point.latitude, point.longitude])
      continue
    }
    const el = document.createElement('div')
    L.DomEvent.disableClickPropagation(el)
    const icon = L.divIcon({ className: 'device-marker', html: el, iconSize: [0, 0] })
    const marker = L.marker([point.latitude, point.longitude], { icon, interactive: false, keyboard: false }).addTo(map)
    next.set(point.id, { el, marker })
  }
  pins.value = next
  await nextTick()
  gone.forEach(([, pin]) => pin.marker.remove())
  if (!moved.value) fitAll(false)
  layoutPins()
}

const placePopup = () => {
  if (!L || !popup || !opened.value) return
  const { x, y } = layouts.value.get(opened.value.id) || restLayout
  popup.options.offset = L.point(x, y - HEAD / 2 + 10)
  popup.setLatLng([opened.value.latitude, opened.value.longitude])
}

const namePopupButton = () =>
  popup?.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', t.value.close)

const openPopup = async (id: string, byKeyboard = false) => {
  if (!L || !map || !pins.value.has(id)) return
  openedId.value = id
  // Leaflet measures the content when it opens.
  await nextTick()
  if (!map) return
  popup ||= L.popup({ content: popupEl, minWidth: 210, maxWidth: 280, autoPanPadding: [16, 16] })
  placePopup()
  popup.openOn(map)
  popup.update()
  namePopupButton()
  if (byKeyboard) popupEl.querySelector('a')?.focus({ preventScroll: true })
}

const closePopup = (returnFocus = false) => {
  const id = openedId.value
  if (!id) return
  popup?.close()
  if (returnFocus) pins.value.get(id)?.el.querySelector('button')?.focus({ preventScroll: true })
}

const onReady = (leaflet: Leaflet, instance: LeafletMap) => {
  L = leaflet
  map = instance
  map.setView([0, 0], 2, { animate: false })
  map.on('movestart', () => { if (!ownMove) moved.value = true })
  map.on('moveend', () => { ownMove = false })
  map.on('zoomend', () => { layoutPins(); placePopup() })
  map.on('resize', () => {
    if (!moved.value) fitAll(false)
    layoutPins()
    placePopup()
  })
  map.on('popupclose', () => { openedId.value = null })
  void syncPins()
  // Labels get their real width with the web font.
  void document.fonts?.ready.then(layoutPins)
}

watch(
  () => props.points.map((point) => [point.id, point.latitude, point.longitude, point.title, point.mark].join('|')).join('\n'),
  syncPins,
)
watch([() => props.activeId, openedId, pins], () => {
  pins.value.forEach((pin, id) => pin.marker.setZIndexOffset(isActive(id) ? 10000 : 0))
})
// The popup keeps the size of the text it was opened with.
watch(locale, () => {
  popup?.update()
  namePopupButton()
}, { flush: 'post' })
onBeforeUnmount(() => {
  map = null
  popup = null
})

defineExpose({ openPopup })
</script>

<style scoped>
.devices-map { height: clamp(340px, 54vh, 560px); }
.fit { position: absolute; top: 10px; right: 10px; z-index: 1000; box-shadow: var(--shadow); }

/* Everything below is placed from the exact point of the device. */
.anchor, .stem { position: absolute; background: var(--muted); }
.anchor { left: -4px; top: -4px; width: 8px; height: 8px; border: 1.5px solid var(--surface); border-radius: 50%; }
.stem { left: -1px; bottom: 0; width: 2px; transform-origin: 50% 100%; transition: transform 0.2s ease, height 0.2s ease; }
.anchor.online, .stem.online { background: var(--ok); }

.pin {
  position: absolute;
  left: -16px;
  top: -16px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  pointer-events: auto;
  transition: transform 0.2s ease;
}
.head {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border: 2px dashed var(--muted);
  border-radius: 50%;
  background: var(--surface);
  color: var(--muted);
  box-shadow: var(--shadow);
  transition: transform 0.15s ease;
}
.head .ui-icon { width: 18px; height: 18px; }
.online .head { border: 2px solid var(--surface); background: var(--ok); color: var(--surface); }
.online .head::after {
  content: '';
  position: absolute;
  inset: -2px;
  border-radius: 50%;
  border: 2px solid var(--ok);
  opacity: 0;
  animation: pin-pulse 3.2s var(--pulse-delay, 0s) ease-out infinite;
}
@keyframes pin-pulse {
  0% { opacity: 0.6; transform: scale(1); }
  70%, 100% { opacity: 0; transform: scale(1.75); }
}

.label {
  position: absolute;
  left: 50%;
  top: 50%;
  display: flex;
  gap: 5px;
  max-width: 190px;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
  white-space: nowrap;
  transition: opacity 0.15s ease;
}
.label-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.label-mark { flex: none; color: var(--muted); font-variant-numeric: tabular-nums; }
.online .label { color: var(--text-strong); }
.label-hidden .label { opacity: 0; pointer-events: none; }

.pin.active .head, .pin:hover .head, .pin:focus-visible .head { transform: scale(1.14); }
.pin.active .label, .pin:hover .label, .pin:focus-visible .label { border-color: var(--accent); color: var(--text-strong); opacity: 1; }
.pin.active .head, .pin:focus-visible .head { box-shadow: 0 0 0 2px var(--accent), var(--focus-ring); }
.pin:focus-visible { outline: 0; box-shadow: none; }

.popup { display: flex; flex-direction: column; gap: 8px; }
.popup-status { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding-right: 26px; color: var(--muted); font-size: 12px; }
.popup-title { color: var(--text-strong); font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.popup-place { display: flex; flex-direction: column; font-variant-numeric: tabular-nums; }
.popup-source { color: var(--muted); font-size: 12px; }
.popup .btn { align-self: flex-start; margin-top: 4px; }

@media (max-width: 640px) {
  .devices-map { height: clamp(320px, 60vh, 420px); }
  .label { max-width: 150px; }
}
@media (prefers-reduced-motion: reduce) {
  .stem, .pin, .head, .label { transition: none; }
  .online .head::after { animation: none; opacity: 0.35; transform: scale(1.22); }
}
</style>

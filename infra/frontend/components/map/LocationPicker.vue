<template>
  <BaseMap class="location-picker" :label="t.label" @ready="onReady" />
</template>

<script setup lang="ts">
import type { CircleMarker, LatLng, Map as LeafletMap, Marker } from 'leaflet'
import type { LatLon, Leaflet } from '~/composables/useLeafletMap'
import BaseMap from './BaseMap.vue'

const props = defineProps<{
  point: LatLon | null
  /** Position measured by the instrument, shown for reference. */
  gnss?: LatLon | null
}>()
const emit = defineEmits<{ pick: [point: LatLon] }>()

const t = useText({ ru: { label: 'Точка установки прибора' }, en: { label: 'Instrument position' } })

const POINT_ZOOM = 11
const WORLD: [number, number] = [35, 40]

let L: Leaflet | null = null
let map: LeafletMap | null = null
let marker: Marker | null = null
let gnssMarker: CircleMarker | null = null
let picking = false

const PIN_SVG = '<svg viewBox="0 0 32 42" aria-hidden="true">'
  + '<path d="M16 41C16 41 30 25.5 30 15.5a14 14 0 1 0-28 0C2 25.5 16 41 16 41Z"/><circle cx="16" cy="15.5" r="5"/></svg>'

// A click after a full turn around the globe gives longitude 380.
const pick = (position: LatLng) => {
  const { lat, lng } = position.wrap()
  picking = true
  emit('pick', { latitude: Number(lat.toFixed(5)), longitude: Number(lng.toFixed(5)) })
  void nextTick(() => { picking = false })
}

const draw = () => {
  if (!L || !map) return
  gnssMarker?.remove()
  const { gnss, point } = props
  // About a metre: the point is rounded, the receiver reports more digits.
  const samePlace = gnss && point
    && Math.abs(gnss.latitude - point.latitude) < 1e-5 && Math.abs(gnss.longitude - point.longitude) < 1e-5
  gnssMarker = gnss && !samePlace
    ? L.circleMarker([gnss.latitude, gnss.longitude], { radius: 6, className: 'gnss-point', interactive: false }).addTo(map)
    : null
  if (!props.point) {
    marker?.remove()
    marker = null
    return
  }
  const position: [number, number] = [props.point.latitude, props.point.longitude]
  if (marker) {
    if (!picking) marker.setLatLng(position)
  } else {
    const icon = L.divIcon({ className: 'location-pin', html: PIN_SVG, iconSize: [32, 42], iconAnchor: [16, 41] })
    marker = L.marker(position, { icon, draggable: true, autoPan: true, keyboard: false }).addTo(map)
    marker.on('drag', () => pick(marker!.getLatLng()))
  }
}

const showPoint = (animate: boolean) => {
  if (!map) return
  const target = props.point || props.gnss
  if (!target) map.setView(WORLD, 1, { animate: false })
  else map.setView([target.latitude, target.longitude], Math.max(map.getZoom() || 0, POINT_ZOOM), { animate })
}

const onReady = (leaflet: Leaflet, instance: LeafletMap) => {
  L = leaflet
  map = instance
  showPoint(false)
  draw()
  map.on('click', (event) => {
    marker?.setLatLng(event.latlng)
    pick(event.latlng)
  })
}

watch(() => [props.point?.latitude, props.point?.longitude, props.gnss?.latitude, props.gnss?.longitude], () => {
  draw()
  // The point came from the fields, not from this map, and may be out of view.
  if (!picking && map && props.point && !map.getBounds().contains([props.point.latitude, props.point.longitude])) {
    showPoint(!prefersReducedMotion())
  }
})
onBeforeUnmount(() => { map = null })
</script>

<style scoped>
.location-picker { height: 280px; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.location-picker :deep(.leaflet-container) { cursor: crosshair; }
.location-picker :deep(.leaflet-dragging .leaflet-container), .location-picker :deep(.leaflet-dragging) { cursor: grabbing; }
.location-picker :deep(.location-pin) { cursor: grab; filter: drop-shadow(0 2px 4px var(--backdrop)); }
.location-picker :deep(.location-pin svg) { display: block; width: 32px; height: 42px; }
.location-picker :deep(.location-pin path) { fill: var(--accent); stroke: var(--surface); stroke-width: 2; }
.location-picker :deep(.location-pin circle) { fill: var(--surface); }
.location-picker :deep(.gnss-point) { fill: var(--glow); fill-opacity: 0.9; stroke: var(--surface); stroke-width: 2; stroke-opacity: 1; }
</style>

<template>
  <div class="page stations-page">
    <div class="header">
      <div>
        <h1>{{ t.title }}</h1>
        <p class="muted">{{ t.lead }}</p>
      </div>
      <button class="btn" type="button" :disabled="mapLoading" @click="openMapModal"><UiIcon name="map" />{{ t.onMap }}</button>
    </div>

    <div class="card">
      <div class="toolbar">
        <label class="search-field">
          <UiIcon name="search" />
          <input type="text" class="search-input" v-model="searchQuery" :placeholder="t.searchHint" :aria-label="t.search" />
          <button v-if="searchQuery" type="button" class="btn ghost icon sm" :aria-label="t.clearSearch" :title="t.clear" @click="clearSearch"><UiIcon name="close" /></button>
        </label>
        <form class="refresh" novalidate @submit.prevent="refreshStations">
          <label class="compact">{{ t.listDate }}
            <input type="datetime-local" v-model="refreshForm.datetimeLocal" step="10800" />
          </label>
          <button class="btn primary" type="submit" :disabled="refreshing">
            <span v-if="refreshing" class="loading-spinner" aria-hidden="true"></span>
            {{ refreshing ? t.refreshing : t.refresh }}
          </button>
        </form>
      </div>
      <p v-if="statusMessage" class="note" :class="statusFailed ? 'error' : 'ok'" role="status">{{ statusMessage() }}</p>

      <UiState v-if="loadError" kind="error" retry @retry="loadStations">{{ loadError() }}</UiState>
      <UiState v-else-if="loading && stations.length === 0" kind="loading">{{ t.loading }}</UiState>
      <UiState v-else-if="stations.length === 0" kind="empty">{{ searchQuery ? t.notFound : t.empty }}</UiState>
      <div v-else class="table-wrap" :aria-busy="loading">
        <table class="table stack interactive">
          <thead>
            <tr>
              <th>{{ t.station }}</th>
              <th>{{ t.coordinates }}</th>
              <th>{{ t.source }}</th>
              <th>{{ t.updated }}</th>
              <th>{{ t.created }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="station in stations"
              :key="station.station_id"
              tabindex="0"
              @click="openStation(station.station_id)"
              @keydown.enter="openStation(station.station_id)"
            >
              <td>
                <div>
                  <strong>{{ station.name || '—' }}</strong>
                  <div class="muted small">{{ station.station_id }}</div>
                </div>
              </td>
              <td :data-label="t.coordinates" class="nowrap">{{ formatCoords(station.lat, station.lon) }}</td>
              <td :data-label="t.source">{{ station.src || '—' }}</td>
              <td :data-label="t.updated" class="nowrap">{{ station.updated_at ? formatDate(station.updated_at) : '—' }}</td>
              <td :data-label="t.created" class="nowrap">{{ formatDate(station.created_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="total > 0" class="pagination">
        <div class="muted">{{ t.range(rangeStart, rangeEnd, total) }}</div>
        <div class="pager">
          <button class="btn ghost icon sm" type="button" :aria-label="t.previousPage" :disabled="page <= 1" @click="goPage(page - 1)"><UiIcon name="left" /></button>
          <span>{{ page }} / {{ pageCount }}</span>
          <button class="btn ghost icon sm" type="button" :aria-label="t.nextPage" :disabled="page >= pageCount" @click="goPage(page + 1)"><UiIcon name="right" /></button>
        </div>
      </div>
    </div>

    <UiModal v-if="mapModalOpen" :title="t.mapTitle" width="1120px" @close="closeMapModal">
      <template #subtitle>{{ mapStatus ? mapStatus() : t.count(mapStationPoints.length) }}</template>
      <div ref="mapEl" class="stations-map"></div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import type { Map as LeafletMap, Marker, Popup } from 'leaflet'
import { apiErrorText } from '~/utils/apiError'

definePageMeta({ layout: 'admin' })
const { locale } = useLocale()
const t = useText({
  ru: {
    title: 'Станции зондирования',
    lead: 'Аэрологические станции, профили которых идут в расчёт.',
    onMap: 'На карте',
    search: 'Поиск станции',
    searchHint: 'Название или ID',
    clearSearch: 'Очистить поиск',
    clear: 'Очистить',
    listDate: 'Список на дату, UTC',
    refresh: 'Обновить список',
    refreshing: 'Обновляем…',
    refreshed: 'Список станций обновлён',
    loading: 'Загружаем станции…',
    notFound: 'По запросу ничего не нашлось',
    empty: 'Станций пока нет, обновите список',
    station: 'Станция',
    coordinates: 'Координаты',
    source: 'Источник',
    updated: 'Обновлено',
    created: 'Создано',
    range: (from: number, to: number, total: number) => `${from}–${to} из ${total}`,
    previousPage: 'Предыдущая страница',
    nextPage: 'Следующая страница',
    mapTitle: 'Станции на карте',
    count: (n: number) => `Станций: ${n}`,
    mapLoading: 'Загружаем станции для карты…',
    unplaced: (n: number) => `Без координат: ${n}`,
    nothingToShow: 'У станций нет координат для отображения',
    unnamed: 'Без названия',
    closePopup: 'Закрыть',
    loadFailed: 'Не удалось загрузить станции',
    mapFailed: 'Не удалось загрузить станции для карты',
    refreshFailed: 'Не удалось обновить список',
  },
  en: {
    title: 'Sounding stations',
    lead: 'Upper-air stations whose profiles are used in the calculations.',
    onMap: 'Show on map',
    search: 'Search for a station',
    searchHint: 'Name or ID',
    clearSearch: 'Clear search',
    clear: 'Clear',
    listDate: 'List as of, UTC',
    refresh: 'Update the list',
    refreshing: 'Updating…',
    refreshed: 'The station list is up to date',
    loading: 'Loading stations…',
    notFound: 'No stations match the search',
    empty: 'No stations yet, update the list',
    station: 'Station',
    coordinates: 'Coordinates',
    source: 'Source',
    updated: 'Updated',
    created: 'Created',
    range: (from: number, to: number, total: number) => `${from}–${to} of ${total}`,
    previousPage: 'Previous page',
    nextPage: 'Next page',
    mapTitle: 'Station map',
    count: (n: number) => (n === 1 ? '1 station' : `${n} stations`),
    mapLoading: 'Loading stations for the map…',
    unplaced: (n: number) => `Without coordinates: ${n}`,
    nothingToShow: 'None of the stations has coordinates',
    unnamed: 'Unnamed',
    closePopup: 'Close',
    loadFailed: 'Could not load stations',
    mapFailed: 'Could not load stations for the map',
    refreshFailed: 'Could not update the list',
  },
})
useHead(() => ({ title: t.value.title }))

const { apiFetch } = useApi()
const { cabinetPath } = useCabinet()

/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null

const stations = ref<any[]>([])
const total = ref(0)
const limit = ref(25)
const offset = ref(0)
const statusMessage = ref<Message>(null)
const statusFailed = ref(false)
const loadError = ref<Message>(null)
const loading = ref(true)
const refreshing = ref(false)
const refreshForm = reactive({ datetimeLocal: '' })
const searchQuery = ref('')
const searchTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const mapModalOpen = ref(false)
const mapLoading = ref(false)
const mapStatus = ref<Message>(null)
const mapStations = ref<any[]>([])
const mapEl = ref<HTMLElement | null>(null)
let mapInstance: LeafletMap | null = null
let mapMarkers: Marker[] = []
let renameZoom = () => {}

const page = computed(() => Math.floor(offset.value / limit.value) + 1)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const rangeStart = computed(() => (total.value === 0 ? 0 : offset.value + 1))
const rangeEnd = computed(() => Math.min(total.value, offset.value + stations.value.length))
const mapStationPoints = computed(() =>
  mapStations.value.filter((station) => isValidCoord(station.lat, station.lon))
)

function floorTo12HoursUtc(date: Date) {
  const copy = new Date(date)
  copy.setUTCMinutes(0, 0, 0)
  const hours = copy.getUTCHours()
  copy.setUTCHours(Math.floor(hours / 12) * 12)
  return copy
}

function toUtcInputValue(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(
    date.getUTCHours()
  )}:${pad(date.getUTCMinutes())}`
}

function parseUtcInput(value: string) {
  if (!value) return null
  const [datePart, timePart] = value.split('T')
  if (!datePart || !timePart) return null
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour, minute] = timePart.split(':').map(Number)
  if ([year, month, day, hour, minute].some((v) => Number.isNaN(v))) return null
  return new Date(Date.UTC(year, month - 1, day, hour, minute, 0))
}

function normalizeUtcInput(value: string) {
  const parsed = parseUtcInput(value)
  if (!parsed) return value
  return toUtcInputValue(floorTo12HoursUtc(parsed))
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(currentFormat(), { dateStyle: 'short', timeStyle: 'short' })
}

function formatCoords(lat?: number, lon?: number) {
  if (lat == null || lon == null) return '—'
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`
}

function isValidCoord(lat?: number, lon?: number) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat! >= -90 && lat! <= 90 && lon! >= -180 && lon! <= 180
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }
    return map[char] || char
  })
}

async function loadStations() {
  loading.value = true
  try {
    const queryParam = searchQuery.value.trim()
    const suffix = queryParam ? `&query=${encodeURIComponent(queryParam)}` : ''
    const res = await apiFetch<any>(`/api/stations?limit=${limit.value}&offset=${offset.value}${suffix}`)
    stations.value = res.items || []
    total.value = res.total || 0
    loadError.value = null
  } catch (e: any) {
    loadError.value = () => apiErrorText(e, t.value.loadFailed)
  } finally {
    loading.value = false
  }
}

async function loadMapStations() {
  mapLoading.value = true
  mapStatus.value = () => t.value.mapLoading
  try {
    const queryParam = searchQuery.value.trim()
    const suffix = queryParam ? `&query=${encodeURIComponent(queryParam)}` : ''
    const collected: any[] = []
    let nextOffset = 0
    let expectedTotal = 0
    do {
      const res = await apiFetch<any>(`/api/stations?limit=500&offset=${nextOffset}${suffix}`)
      const items = res.items || []
      collected.push(...items)
      expectedTotal = res.total || collected.length
      nextOffset += items.length
      if (items.length === 0) break
    } while (collected.length < expectedTotal)
    mapStations.value = collected
    const skipped = collected.length - mapStationPoints.value.length
    mapStatus.value = skipped > 0 ? () => t.value.unplaced(skipped) : null
  } catch (e: any) {
    mapStatus.value = () => apiErrorText(e, t.value.mapFailed)
    mapStations.value = []
  } finally {
    mapLoading.value = false
  }
}

async function openMapModal() {
  mapModalOpen.value = true
  await loadMapStations()
  await nextTick()
  renderMap()
}

function closeMapModal() {
  mapModalOpen.value = false
  destroyMap()
}

function destroyMap() {
  mapMarkers = []
  if (mapInstance) {
    mapInstance.remove()
    mapInstance = null
  }
}

function namePopupButton(popup: Popup) {
  popup.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', t.value.closePopup)
}

async function renderMap() {
  if (!process.client || !mapModalOpen.value || !mapEl.value) return
  destroyMap()
  const points = mapStationPoints.value
  if (points.length === 0) {
    mapStatus.value ||= () => t.value.nothingToShow
    return
  }
  const L = await import('leaflet')
  const centerLat = points.reduce((sum, station) => sum + station.lat, 0) / points.length
  const centerLon = points.reduce((sum, station) => sum + station.lon, 0) / points.length
  mapInstance = L.map(mapEl.value, {
    center: [centerLat, centerLon],
    zoom: points.length === 1 ? 6 : 3,
    scrollWheelZoom: true,
    zoomControl: false,
  })
  renameZoom = addZoomControl(L, mapInstance)
  mapInstance.on('popupopen', ({ popup }) => namePopupButton(popup))
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; OpenStreetMap',
  }).addTo(mapInstance)
  const bounds = L.latLngBounds([])
  const stationIcon = L.divIcon({
    className: 'station-map-marker',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  })
  points.forEach((station) => {
    const label = `${station.station_id}${station.name ? ` · ${station.name}` : ''}`
    const marker = L.marker([station.lat, station.lon], { icon: stationIcon })
      .bindPopup(() => `<strong>${escapeHtml(station.station_id)}</strong><br>${escapeHtml(station.name || t.value.unnamed)}`)
      .bindTooltip(escapeHtml(label), { direction: 'top', offset: [0, -12] })
      .addTo(mapInstance!)
    mapMarkers.push(marker)
    bounds.extend([station.lat, station.lon])
  })
  if (points.length > 1) {
    mapInstance.fitBounds(bounds, { padding: [36, 36], maxZoom: 8 })
  }
  setTimeout(() => mapInstance?.invalidateSize(), 50)
}

async function refreshStations() {
  refreshing.value = true
  statusMessage.value = null
  try {
    const payload: any = {}
    if (refreshForm.datetimeLocal) {
      const normalized = normalizeUtcInput(refreshForm.datetimeLocal)
      const parsed = parseUtcInput(normalized)
      if (parsed) {
        payload.datetime = parsed.toISOString()
      }
    }
    await apiFetch('/api/stations/refresh', { method: 'POST', body: payload })
    await loadStations()
    statusFailed.value = false
    statusMessage.value = () => t.value.refreshed
  } catch (e: any) {
    statusFailed.value = true
    statusMessage.value = () => apiErrorText(e, t.value.refreshFailed)
  } finally {
    refreshing.value = false
  }
}

function goPage(next: number) {
  const newOffset = (next - 1) * limit.value
  if (newOffset < 0) return
  offset.value = newOffset
  loadStations()
}

function clearSearch() {
  searchQuery.value = ''
}

function openStation(id: string) {
  navigateTo(cabinetPath(`/stations/${encodeURIComponent(id)}`))
}

onMounted(() => {
  refreshForm.datetimeLocal = toUtcInputValue(floorTo12HoursUtc(new Date()))
  loadStations()
})

onBeforeUnmount(() => {
  destroyMap()
})

watch(locale, () => {
  renameZoom()
  const opened = mapMarkers.find((marker) => marker.isPopupOpen())?.getPopup()
  if (opened) {
    opened.update()
    namePopupButton(opened)
  }
})

watch(
  () => refreshForm.datetimeLocal,
  (value) => {
    if (!value) return
    const normalized = normalizeUtcInput(value)
    if (normalized !== value) {
      refreshForm.datetimeLocal = normalized
    }
  }
)

watch(
  () => searchQuery.value,
  () => {
    if (searchTimer.value) {
      clearTimeout(searchTimer.value)
    }
    searchTimer.value = setTimeout(() => {
      offset.value = 0
      loadStations()
    }, 350)
  }
)
</script>

<style scoped>
.stations-page { max-width: 1280px; }
.toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 20px; }
.toolbar .search-field { flex: 1 1 280px; }
.refresh { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; }
.refresh .compact { flex: 1 1 190px; }
.nowrap { white-space: nowrap; }
.stations-map { height: min(680px, 68dvh); border-radius: var(--radius-sm); overflow: hidden; background: var(--surface-3); }
.stations-map :deep(.station-map-marker) {
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
  box-shadow: var(--shadow);
}
.stations-map :deep(.leaflet-popup-content) { margin: 10px 14px; font-size: 13px; line-height: 1.4; }
</style>

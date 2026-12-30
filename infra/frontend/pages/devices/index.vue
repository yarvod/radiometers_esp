<template>
  <div class="page devices-page">
    <div class="header">
      <div>
        <h1>{{ t.title }}</h1>
        <p v-if="devices.length" class="muted">{{ summary }}</p>
      </div>
    </div>

    <UiState v-if="loadError" kind="error" retry @retry="loadDevices">{{ apiErrorText(loadError, t.loadFailed) }}</UiState>

    <div v-if="loading && !devices.length" class="device-list" role="status" :aria-label="t.loading">
      <div v-for="index in 3" :key="index" class="card skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </div>
    <UiState v-else-if="!devices.length && !loadError" kind="empty">
      {{ t.empty }}
    </UiState>

    <ul v-if="devices.length" class="device-list">
      <li
        v-for="device in devices"
        :key="device.id"
        class="card device-card"
        :class="{ linked: activeId === device.id }"
        @mouseenter="activeId = device.id"
        @mouseleave="activeId = null"
        @focusin="activeId = device.id"
        @focusout="activeId = null"
      >
        <div class="device-status-row">
          <DeviceStatus :online="device.online" />
          <span v-if="device.recording !== null" class="chip" :class="device.recording ? 'strong' : 'subtle'">
            {{ device.recording ? t.recording : t.notRecording }}
          </span>
          <time v-if="device.seenAt" class="seen" :datetime="device.seenAt.toISOString()" :title="device.seenAt.toLocaleString(localeFormat(locale))">{{ device.seen }}</time>
          <span v-else class="seen">{{ device.seen }}</span>
        </div>

        <div class="device-name">
          <h2 class="device-title">
            <NuxtLink :to="device.href" class="device-link" :title="device.name.full">{{ device.name.title }}</NuxtLink>
          </h2>
          <p v-if="device.identifiers.length" class="device-ids">
            <span v-for="identifier in device.identifiers" :key="identifier">{{ identifier }}</span>
          </p>
        </div>

        <dl v-if="device.readings.length" class="device-readings">
          <div v-for="reading in device.readings" :key="reading.label">
            <dt>{{ reading.label }}</dt><dd>{{ reading.value }}</dd>
          </div>
        </dl>

        <div class="device-place">
          <template v-if="device.location">
            <p>
              <span class="device-coordinates">{{ formatCoordinates(device.location) }}</span>
              <span class="device-source">{{ device.source }}</span>
            </p>
            <button
              type="button"
              class="btn ghost icon sm"
              :aria-label="`${t.showOnMap}: ${device.name.title}`"
              :title="t.showOnMap"
              @click="showOnMap(device.id)"
            >
              <UiIcon name="map" />
            </button>
          </template>
          <p v-else class="device-source">{{ t.noCoordinates }}</p>
        </div>
      </li>
    </ul>

    <section v-if="devices.length" ref="mapSection" class="card map-card" aria-labelledby="devices-map-title">
      <h2 id="devices-map-title" class="map-title">{{ t.map }}</h2>
      <DevicesMap v-if="points.length" ref="devicesMap" :points="points" :active-id="activeId" @hover="activeId = $event" />
      <div v-if="unplaced.length" class="unplaced">
        <h3>{{ points.length ? t.unplaced : t.allUnplaced }}</h3>
        <ul>
          <li v-for="device in unplaced" :key="device.id">
            <span :title="device.name.full">{{ device.name.title }}<template v-if="device.mark"> · {{ device.mark }}</template></span>
            <NuxtLink :to="cabinetPath(`/devices/${encodeURIComponent(device.id)}?tab=settings`)">{{ t.setCoordinates }}</NuxtLink>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import DeviceStatus from '~/components/map/DeviceStatus.vue'
import DevicesMap, { type DeviceMapPoint } from '~/components/map/DevicesMap.vue'
import { useDevicesStore } from '~/stores/devices'
import type { DeviceLocation } from '~/types/device'
import { apiErrorText } from '~/utils/apiError'
import { parseDateAny } from '~/utils/datetime'
import { parseDeviceName } from '~/utils/deviceName'

type DeviceListItem = {
  id: string
  display_name: string | null
  last_seen_at: string | null
  location?: DeviceLocation | null
}

definePageMeta({ layout: 'admin' })
const { locale, num } = useLocale()
const NBSP = '\u00a0'
const plural = new Intl.PluralRules('ru-RU')
const t = useText({
  ru: {
    title: 'Приборы',
    summary: (total: number, online: number) => {
      const word = { one: 'прибор', few: 'прибора' }[plural.select(total) as 'one' | 'few'] || 'приборов'
      return `${total} ${word}, ${online} в сети`
    },
    loading: 'Загружаем приборы',
    loadFailed: 'Не удалось загрузить список приборов',
    empty: 'Приборов пока нет. Прибор появится здесь, когда впервые выйдет на связь.',
    recording: 'Идёт запись',
    notRecording: 'Запись не идёт',
    justNow: 'только что',
    neverSeen: 'ещё не выходил на связь',
    air: 'Воздух',
    humidity: 'Влажность',
    percent: (value: string) => `${value}${NBSP}%`,
    volts: (value: string) => `${value}${NBSP}В`,
    metres: (value: string) => `${value}${NBSP}м`,
    manual: 'указано вручную',
    fromGnss: 'по ГНСС',
    noCoordinates: 'Координаты не указаны',
    showOnMap: 'Показать на карте',
    map: 'Приборы на карте',
    unplaced: 'Без координат',
    allUnplaced: 'Пока ни у одного прибора нет координат',
    setCoordinates: 'Указать координаты',
  },
  en: {
    title: 'Instruments',
    summary: (total: number, online: number) => `${total} ${total === 1 ? 'instrument' : 'instruments'}, ${online} online`,
    loading: 'Loading instruments',
    loadFailed: 'Could not load the instruments',
    empty: 'No instruments yet. An instrument appears here once it connects for the first time.',
    recording: 'Recording',
    notRecording: 'Not recording',
    justNow: 'just now',
    neverSeen: 'never connected',
    air: 'Air',
    humidity: 'Humidity',
    percent: (value: string) => `${value}%`,
    volts: (value: string) => `${value}${NBSP}V`,
    metres: (value: string) => `${value}${NBSP}m`,
    manual: 'set manually',
    fromGnss: 'from GNSS',
    noCoordinates: 'No coordinates',
    showOnMap: 'Show on map',
    map: 'Instruments on the map',
    unplaced: 'Without coordinates',
    allUnplaced: 'None of the instruments has coordinates yet',
    setCoordinates: 'Set coordinates',
  },
})
useHead(() => ({ title: t.value.title }))

const { apiFetch } = useApi()
const { cabinetPath } = useCabinet()
const nuxtApp = useNuxtApp()
const devicesStore = useDevicesStore()
devicesStore.init(nuxtApp.$mqtt)

const dbDevices = ref<DeviceListItem[]>([])
const loading = ref(true)
const loadError = shallowRef<unknown>(null)
/** The device under the pointer or in focus, on a card or on the map. */
const activeId = ref<string | null>(null)

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const { now, tick, isOnline } = useDeviceClock()

const relative = computed(() => new Intl.RelativeTimeFormat(localeFormat(locale.value), { numeric: 'always' }))
const seenText = (at: Date) => {
  const age = now.value - at.getTime()
  if (age < MINUTE) return t.value.justNow
  if (age < HOUR) return relative.value.format(-Math.floor(age / MINUTE), 'minute')
  if (age < DAY) return relative.value.format(-Math.floor(age / HOUR), 'hour')
  if (age < 7 * DAY) return relative.value.format(-Math.floor(age / DAY), 'day')
  const sameYear = at.getFullYear() === new Date(now.value).getFullYear()
  return at.toLocaleDateString(localeFormat(locale.value), { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })
}

const signed = (value: number, digits: number) => num(value, digits).replace('-', '−')

const liveReadings = (state: Record<string, any>) => {
  const readings: Array<{ label: string; value: string }> = []
  const add = (label: string, value: unknown, digits: number, withUnit: (value: string) => string) => {
    if (typeof value === 'number' && Number.isFinite(value)) readings.push({ label, value: withUnit(signed(value, digits)) })
  }
  if (state.meteoOnline === true) {
    add(t.value.air, state.meteoTemp, 1, (value) => `${value}${NBSP}°C`)
    add(t.value.humidity, state.meteoHumidity, 0, t.value.percent)
  }
  add('ADC2', state.voltage2, 3, t.value.volts)
  add('ADC3', state.voltage3, 3, t.value.volts)
  return readings
}

const sourceText = ({ source, altitude_m: altitude }: DeviceLocation) => [
  source === 'manual' ? t.value.manual : t.value.fromGnss,
  ...(typeof altitude === 'number' ? [t.value.metres(signed(altitude, 0))] : []),
].join(' · ')

const devices = computed(() => {
  const names = new Map(dbDevices.value.map((db) => [db.id, parseDeviceName(db.display_name, db.id)]))
  const titles = [...names.values()].map((name) => name.title)
  return dbDevices.value.map((db) => {
    const live = devicesStore.devices.get(db.id)
    const name = names.get(db.id)!
    const heard = Math.max(live?.lastSeen ?? 0, parseDateAny(db.last_seen_at)?.getTime() ?? 0)
    const online = isOnline(heard)
    const state = online ? live?.state : undefined
    const repeated = titles.filter((title) => title === name.title).length > 1
    return {
      id: db.id,
      name,
      /** Tells apart devices with the same title where the serial number is not shown. */
      mark: repeated ? name.serial || db.id : '',
      identifiers: [...(name.serial ? [`S/N ${name.serial}`] : []), ...name.macs.filter((mac) => mac !== name.title.toLowerCase())],
      online,
      seenAt: heard ? new Date(heard) : null,
      seen: heard ? seenText(new Date(heard)) : t.value.neverSeen,
      recording: typeof state?.logging === 'boolean' ? state.logging as boolean : null,
      readings: state ? liveReadings(state) : [],
      location: db.location ?? null,
      source: db.location ? sourceText(db.location) : '',
      href: cabinetPath(`/devices/${encodeURIComponent(db.id)}`),
    }
  })
})

const points = computed<DeviceMapPoint[]>(() => devices.value.flatMap((device) => (device.location
  ? [{
      id: device.id,
      title: device.name.title,
      mark: device.mark,
      fullName: device.name.full,
      online: device.online,
      seen: device.seen,
      latitude: device.location.latitude,
      longitude: device.location.longitude,
      source: device.source,
      href: device.href,
    }]
  : [])))
const unplaced = computed(() => devices.value.filter((device) => !device.location))

const summary = computed(() => t.value.summary(devices.value.length, devices.value.filter((device) => device.online).length))

const loadDevices = async () => {
  loading.value = true
  try {
    dbDevices.value = await apiFetch<DeviceListItem[]>('/api/devices')
    loadError.value = null
  } catch (error) {
    loadError.value = error
  } finally {
    loading.value = false
    tick()
  }
}

const mapSection = ref<HTMLElement | null>(null)
const devicesMap = ref<InstanceType<typeof DevicesMap> | null>(null)
const showOnMap = (id: string) => {
  mapSection.value?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' })
  void devicesMap.value?.openPopup(id)
}

onMounted(loadDevices)
</script>

<style scoped>
.device-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr));
  gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.device-card { position: relative; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.device-card:hover, .device-card.linked { border-color: var(--accent); box-shadow: var(--shadow); }

.device-status-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.seen { margin-left: auto; padding-left: 6px; color: var(--muted); font-size: 12px; white-space: nowrap; }

.device-name { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.device-title {
  display: -webkit-box;
  overflow: hidden;
  font-size: 18px;
  line-height: 1.3;
  text-wrap: wrap;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.device-link { color: inherit; }
/* The link covers the whole card. */
.device-link::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius); }
.device-link:focus-visible { outline: 0; box-shadow: none; }
.device-card:has(.device-link:focus-visible) { border-color: var(--accent); box-shadow: var(--focus-ring); }
.device-ids { display: flex; flex-wrap: wrap; gap: 0 12px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.device-ids span { overflow-wrap: anywhere; }

.device-readings { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.device-readings dt { color: var(--muted); font-size: 12px; }
.device-readings dd { color: var(--text-strong); font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }

.device-place {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 52px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.device-place p { display: flex; flex-direction: column; min-width: 0; }
.device-coordinates { font-size: 13px; font-variant-numeric: tabular-nums; }
.device-source { color: var(--muted); font-size: 12px; }
.device-place .btn { position: relative; z-index: 1; margin-right: -6px; color: var(--muted); }
.device-place .btn:hover { color: var(--accent); }

.map-card { gap: 0; padding: 0; overflow: hidden; }
.map-title { padding: 16px 20px 14px; font-size: 17px; line-height: 1.35; letter-spacing: 0; }
.unplaced { padding: 14px 20px 8px; border-top: 1px solid var(--border); }
.unplaced h3 { color: var(--muted); font-size: 13px; font-weight: 500; }
.unplaced ul { margin: 0; padding: 0; list-style: none; }
.unplaced li { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 16px; padding: 9px 0; }
.unplaced li + li { border-top: 1px solid var(--border); }
.unplaced li > span { min-width: 0; color: var(--text-strong); overflow-wrap: anywhere; }
.unplaced a { font-weight: 500; }
.unplaced a:hover { text-decoration: underline; text-underline-offset: 3px; }

.skeleton { min-height: 200px; }
.skeleton i { height: 14px; border-radius: 7px; background: var(--surface-3); animation: skeleton 1.4s ease-in-out infinite alternate; }
.skeleton i:nth-child(1) { width: 34%; }
.skeleton i:nth-child(2) { width: 72%; height: 20px; }
.skeleton i:nth-child(3) { width: 50%; }
.skeleton i:nth-child(4) { width: 62%; margin-top: auto; }
@keyframes skeleton { to { opacity: 0.45; } }

@media (max-width: 640px) {
  .map-title { padding: 14px 16px 12px; }
  .unplaced { padding-inline: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .device-card { transition: none; }
  .skeleton i { animation: none; }
}
</style>

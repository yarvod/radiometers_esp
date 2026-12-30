<template>
  <div class="page schedule-page">
    <div class="header">
      <div>
        <h1>{{ t.title }}</h1>
        <p class="muted">{{ t.lead }}</p>
      </div>
    </div>

    <p v-if="statusMessage" class="note error" role="alert">{{ statusMessage() }}</p>

    <form class="card" novalidate @submit.prevent="saveConfig">
      <div class="card-head">
        <h3>{{ t.when }}</h3>
        <span class="badge">UTC</span>
      </div>
      <UiState v-if="configError" kind="error" retry @retry="loadConfig">{{ configError() }}</UiState>
      <div v-else class="field-actions">
        <label class="compact">{{ t.interval }}
          <input type="number" min="1" max="24" v-model.number="config.interval_hours" />
        </label>
        <label class="compact">{{ t.offset }}
          <input type="number" min="0" max="23" v-model.number="config.offset_hours" />
        </label>
        <button class="btn primary" type="submit">{{ t.apply }}</button>
      </div>
      <p v-if="configStatus" class="note" :class="configFailed ? 'error' : 'ok'" role="status">{{ configStatus() }}</p>
    </form>

    <div class="grid">
      <div class="card">
        <div class="card-head">
          <h3>{{ t.selected }}</h3>
          <span class="badge">{{ schedule.length }}</span>
        </div>
        <UiState v-if="scheduleError" kind="error" retry @retry="loadSchedule">{{ scheduleError() }}</UiState>
        <UiState v-else-if="scheduleLoading && schedule.length === 0" kind="loading">{{ t.loadingSchedule }}</UiState>
        <UiState v-else-if="schedule.length === 0" kind="empty">{{ t.emptySchedule }}</UiState>
        <div v-else class="table-wrap">
          <table class="table stations">
            <thead>
              <tr>
                <th>{{ t.station }}</th>
                <th>{{ t.download }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in schedule" :key="item.id">
                <td><strong>{{ item.station_code }}</strong><span class="muted">{{ item.station_name || '—' }}</span></td>
                <td>
                  <label class="checkbox">
                    <input type="checkbox" :checked="item.enabled" @change="toggleSchedule(item, $event)" />
                    <span>{{ item.enabled ? t.yes : t.no }}</span>
                  </label>
                </td>
                <td>
                  <button class="btn danger ghost sm" type="button" @click="removeSchedule(item)">{{ t.remove }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>{{ t.all }}</h3>
        </div>
        <label class="search-field">
          <UiIcon name="search" />
          <input type="search" class="search-input" v-model="stationQuery" :placeholder="t.searchHint" :aria-label="t.search" />
        </label>
        <UiState v-if="stationsError" kind="error" retry @retry="loadStations">{{ stationsError() }}</UiState>
        <UiState v-else-if="stationsLoading && stations.length === 0" kind="loading">{{ t.loadingStations }}</UiState>
        <UiState v-else-if="stations.length === 0" kind="empty">{{ stationQuery ? t.notFound : t.emptyStations }}</UiState>
        <div v-else class="table-wrap station-scroll" :aria-busy="stationsLoading">
          <table class="table stations">
            <thead>
              <tr>
                <th>{{ t.station }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="station in stations" :key="station.station_id">
                <td><strong>{{ station.station_id }}</strong><span class="muted">{{ station.name || '—' }}</span></td>
                <td>
                  <button class="btn ghost sm" type="button" @click="addSchedule(station.station_id)">{{ t.add }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { apiErrorText } from '~/utils/apiError'

definePageMeta({ layout: 'admin' })
const t = useText({
  ru: {
    title: 'Расписание профилей',
    lead: 'Профили выбранных станций загружаются сами по этому расписанию.',
    when: 'Когда загружать',
    interval: 'Интервал, часы',
    offset: 'Сдвиг от 00:00, часы',
    apply: 'Применить',
    selected: 'Выбранные станции',
    loadingSchedule: 'Загружаем расписание…',
    emptySchedule: 'Станций в расписании нет, добавьте их из списка',
    station: 'Станция',
    download: 'Загружать',
    yes: 'Да',
    no: 'Нет',
    remove: 'Удалить',
    all: 'Все станции',
    search: 'Поиск станции',
    searchHint: 'Название или ID',
    loadingStations: 'Загружаем станции…',
    notFound: 'По запросу ничего не нашлось',
    emptyStations: 'Станций пока нет',
    add: 'Добавить',
    configSaved: 'Настройки сохранены',
    confirmRemove: (code: string) => `Удалить станцию ${code}?`,
    stationsFailed: 'Не удалось загрузить станции',
    scheduleFailed: 'Не удалось загрузить расписание',
    configFailed: 'Не удалось загрузить настройки расписания',
    saveFailed: 'Не удалось сохранить настройки',
    addFailed: 'Не удалось добавить станцию',
    updateFailed: 'Не удалось обновить станцию',
    removeFailed: 'Не удалось удалить станцию',
  },
  en: {
    title: 'Profile schedule',
    lead: 'Profiles of the selected stations are downloaded automatically on this schedule.',
    when: 'Download times',
    interval: 'Interval, hours',
    offset: 'Offset from 00:00, hours',
    apply: 'Apply',
    selected: 'Selected stations',
    loadingSchedule: 'Loading the schedule…',
    emptySchedule: 'No stations in the schedule yet, add them from the list',
    station: 'Station',
    download: 'Download',
    yes: 'Yes',
    no: 'No',
    remove: 'Remove',
    all: 'All stations',
    search: 'Search for a station',
    searchHint: 'Name or ID',
    loadingStations: 'Loading stations…',
    notFound: 'No stations match the search',
    emptyStations: 'No stations yet',
    add: 'Add',
    configSaved: 'Settings saved',
    confirmRemove: (code: string) => `Remove station ${code} from the schedule?`,
    stationsFailed: 'Could not load stations',
    scheduleFailed: 'Could not load the schedule',
    configFailed: 'Could not load the schedule settings',
    saveFailed: 'Could not save the settings',
    addFailed: 'Could not add the station',
    updateFailed: 'Could not update the station',
    removeFailed: 'Could not remove the station',
  },
})
useHead(() => ({ title: t.value.title }))

const { apiFetch } = useApi()

/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null

const stations = ref<any[]>([])
const stationsLoading = ref(true)
const stationsError = ref<Message>(null)
const stationQuery = ref('')
const schedule = ref<any[]>([])
const scheduleLoading = ref(true)
const scheduleError = ref<Message>(null)
const statusMessage = ref<Message>(null)
const configStatus = ref<Message>(null)
const configError = ref<Message>(null)
const configFailed = ref(false)
const config = reactive({ interval_hours: 3, offset_hours: 2 })
const searchTimer = ref<ReturnType<typeof setTimeout> | null>(null)

async function loadStations() {
  stationsLoading.value = true
  try {
    const suffix = stationQuery.value ? `&query=${encodeURIComponent(stationQuery.value)}` : ''
    const res = await apiFetch<any>(`/api/stations?limit=50&offset=0${suffix}`)
    stations.value = res.items || []
    stationsError.value = null
  } catch (e: any) {
    stationsError.value = () => apiErrorText(e, t.value.stationsFailed)
  } finally {
    stationsLoading.value = false
  }
}

async function loadSchedule() {
  scheduleLoading.value = true
  try {
    const res = await apiFetch<any>(`/api/soundings/schedule`)
    schedule.value = res.items || []
    scheduleError.value = null
  } catch (e: any) {
    scheduleError.value = () => apiErrorText(e, t.value.scheduleFailed)
  } finally {
    scheduleLoading.value = false
  }
}

async function loadConfig() {
  try {
    const res = await apiFetch<any>(`/api/soundings/schedule/config`)
    config.interval_hours = res.interval_hours
    config.offset_hours = res.offset_hours
    configError.value = null
  } catch (e: any) {
    configError.value = () => apiErrorText(e, t.value.configFailed)
  }
}

async function saveConfig() {
  configStatus.value = null
  try {
    await apiFetch(`/api/soundings/schedule/config`, {
      method: 'PUT',
      body: {
        interval_hours: config.interval_hours,
        offset_hours: config.offset_hours,
      },
    })
    configFailed.value = false
    configStatus.value = () => t.value.configSaved
  } catch (e: any) {
    configFailed.value = true
    configStatus.value = () => apiErrorText(e, t.value.saveFailed)
  }
}

async function addSchedule(stationId: string) {
  statusMessage.value = null
  try {
    await apiFetch(`/api/soundings/schedule`, {
      method: 'POST',
      body: { station_id: stationId },
    })
    await loadSchedule()
  } catch (e: any) {
    statusMessage.value = () => apiErrorText(e, t.value.addFailed)
  }
}

async function toggleSchedule(item: any, event: Event) {
  statusMessage.value = null
  const target = event.target as HTMLInputElement
  try {
    await apiFetch(`/api/soundings/schedule/${item.id}`, {
      method: 'PATCH',
      body: { enabled: target.checked },
    })
    await loadSchedule()
  } catch (e: any) {
    target.checked = item.enabled
    statusMessage.value = () => apiErrorText(e, t.value.updateFailed)
  }
}

async function removeSchedule(item: any) {
  if (!confirm(t.value.confirmRemove(item.station_code))) return
  statusMessage.value = null
  try {
    await apiFetch(`/api/soundings/schedule/${item.id}`, { method: 'DELETE' })
    await loadSchedule()
  } catch (e: any) {
    statusMessage.value = () => apiErrorText(e, t.value.removeFailed)
  }
}

watch(
  () => stationQuery.value,
  () => {
    if (searchTimer.value) {
      clearTimeout(searchTimer.value)
    }
    searchTimer.value = setTimeout(loadStations, 300)
  }
)

onMounted(() => {
  loadStations()
  loadSchedule()
  loadConfig()
})
</script>

<style scoped>
.schedule-page { max-width: 1280px; container-type: inline-size; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.field-actions > .compact { flex: 0 1 190px; }
/* Names wrap, so the buttons stay in view without scrolling the table. */
.stations td strong { display: block; }
.stations td:first-child { overflow-wrap: anywhere; }
.stations td:not(:first-child) { width: 1%; white-space: nowrap; }
.station-scroll { max-height: 560px; overflow-y: auto; }
.station-scroll th { position: sticky; top: 0; background: var(--surface); }
@container (max-width: 860px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
  .station-scroll { max-height: 440px; }
}
</style>

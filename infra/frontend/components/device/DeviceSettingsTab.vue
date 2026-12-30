<template>
  <div class="grid settings">
    <form class="card" novalidate @submit.prevent="save">
      <div class="card-head"><h3>{{ t.title }}</h3></div>
      <label class="form-group">{{ t.name }}<input type="text" v-model="form.displayName" @input="dirty = true" /></label>

      <section>
        <h4>{{ t.sensors }}</h4>
        <p v-if="form.tempRows.length === 0" class="muted">{{ t.noSensors }}</p>
        <div v-for="row in form.tempRows" :key="`${row.index}-${row.address}`" class="sensor">
          <span class="chip subtle">t{{ row.index + 1 }}</span>
          <input type="text" v-model="row.label" :aria-label="t.sensorName(row.index + 1)" @input="dirty = true" />
          <span class="muted small address">{{ row.address || t.noAddress }}</span>
        </div>
      </section>

      <section>
        <h4>{{ t.channels }}</h4>
        <div class="field-grid narrow">
          <label class="compact" v-for="key in adcKeys" :key="key">{{ adcDefaults[key] }}
            <input type="text" v-model="form.adcLabels[key]" @input="dirty = true" />
          </label>
        </div>
      </section>

      <section>
        <h4>{{ t.bindings }}</h4>
        <div class="field-grid">
          <label class="compact" v-for="key in bindingKeys" :key="key">{{ bindingLabel(key) }}
            <select v-model="form.tempBindings[key]" @change="dirty = true">
              <option value="">{{ t.notSet }}</option>
              <option v-for="sensor in sensors" :key="`${key}-${sensor.address}`" :value="sensor.address">{{ sensor.label }} ({{ sensor.address }})</option>
            </select>
          </label>
        </div>
      </section>

      <section>
        <h4>{{ t.atmosphere }}</h4>
        <div class="field-grid narrow">
          <label class="compact">{{ t.altitude }}<input type="number" min="0" step="1" v-model.number="form.altitudeM" @input="dirty = true" /></label>
          <label class="compact">{{ t.h0 }}<input type="number" min="1" step="1" v-model.number="form.h0M" @input="dirty = true" /></label>
        </div>
        <div class="form-group">
          <span class="form-label">{{ t.stations }}</span>
          <div class="chip-select">
            <button v-for="station in selectedStations" :key="station.station_id" type="button" class="chip-option selected station" :aria-label="t.removeStation(stationLabel(station))" @click="toggleStation(station.station_id)">{{ stationLabel(station) }}<UiIcon name="close" /></button>
            <button type="button" class="chip-option station" :aria-expanded="stationOpen" @click="stationOpen = !stationOpen"><UiIcon :name="stationOpen ? 'down' : 'plus'" />{{ stationOpen ? t.closeList : t.openList }}</button>
          </div>
          <div v-if="stationOpen" class="station-picker" @keydown.esc="stationOpen = false">
            <label class="search-field">
              <UiIcon name="search" />
              <input class="search-input" type="text" v-model="stationQuery" :placeholder="t.searchHint" :aria-label="t.search" autocomplete="off" @keydown.enter.prevent />
            </label>
            <div class="station-options">
              <label v-for="station in stations" :key="station.station_id" class="checkbox">
                <input type="checkbox" :checked="form.stationIds.includes(station.station_id)" @change="toggleStation(station.station_id)" />
                <span>{{ stationLabel(station) }}</span>
              </label>
              <p v-if="stations.length === 0" class="muted">{{ stationsLoading ? t.searching : t.notFound }}</p>
            </div>
          </div>
          <p class="muted small">{{ t.shortProfiles }}</p>
        </div>
      </section>

      <div class="actions">
        <button class="btn primary" type="submit" :disabled="saving">{{ saving ? t.saving : t.save }}</button>
        <button class="btn ghost" type="button" @click="reset" :disabled="saving">{{ t.reset }}</button>
        <span v-if="status && !statusFailed" class="muted" role="status">{{ status() }}</span>
      </div>
      <p v-if="status && statusFailed" class="note error" role="alert">{{ status() }}</p>
    </form>

    <div class="side">
      <DeviceLocationCard :device-id="deviceId" :config="config" @updated="emit('config-updated', $event)" />

      <form class="card" novalidate @submit.prevent="saveS3Sync">
        <div class="card-head">
          <h3>{{ t.sync.title }}</h3>
          <span class="chip" :class="s3Config?.running ? 'cool' : s3Config?.enabled ? 'online' : 'subtle'">
            {{ s3Config?.running ? t.sync.running : s3Config?.enabled ? t.sync.on : t.sync.off }}
          </span>
        </div>
        <p class="muted">{{ t.sync.lead }}</p>

        <UiState v-if="s3Loading && !s3Config" kind="loading">{{ t.sync.loading }}</UiState>
        <template v-else>
          <label class="checkbox">
            <input v-model="s3Form.enabled" type="checkbox" @change="s3Dirty = true" />
            <span>{{ t.sync.automatic }}</span>
          </label>

          <div class="field-grid">
            <label class="compact">{{ t.sync.bucket }}
              <input v-model.trim="s3Form.bucket" type="text" :placeholder="deviceId" @input="s3Dirty = true" />
            </label>
            <label class="compact">{{ t.sync.interval }}
              <input v-model.number="s3Form.intervalMinutes" type="number" min="1" max="10080" step="1" @input="s3Dirty = true" />
            </label>
          </div>
          <p class="muted small">{{ t.sync.bucketHint }}</p>

          <details>
            <summary>{{ t.sync.more }}</summary>
            <div class="field-grid">
              <label class="compact">{{ t.sync.radiometerFolder }}
                <input v-model.trim="s3Form.radiometerPrefix" type="text" placeholder="radiometers/" @input="s3Dirty = true" />
              </label>
              <label class="compact">{{ t.sync.meteoFolder }}
                <input v-model.trim="s3Form.meteoPrefix" type="text" placeholder="meteo/" @input="s3Dirty = true" />
              </label>
              <label class="compact">{{ t.sync.filesPerRun }}
                <input v-model.number="s3Form.maxFilesPerPrefix" type="number" min="1" max="100" step="1" @input="s3Dirty = true" />
              </label>
            </div>
          </details>

          <dl v-if="s3Config" class="readout">
            <div><dt>{{ t.sync.lastSuccess }}</dt><dd>{{ formatSyncDate(s3Config.last_success_at) }}</dd></div>
            <div><dt>{{ t.sync.next }}</dt><dd>{{ s3Config.enabled ? formatSyncDate(s3Config.next_run_at) : t.sync.notPlanned }}</dd></div>
            <div><dt>{{ t.sync.files }}</dt><dd>{{ s3Config.processed_files }}</dd></div>
            <div><dt>{{ t.sync.measurements }}</dt><dd>{{ s3Config.inserted_measurements }}</dd></div>
            <div><dt>{{ t.sync.readings }}</dt><dd>{{ s3Config.inserted_meteo_readings }}</dd></div>
            <div v-if="s3Config.last_radiometer_key"><dt>{{ t.sync.lastRadiometerFile }}</dt><dd>{{ s3Config.last_radiometer_key }}</dd></div>
            <div v-if="s3Config.last_meteo_key"><dt>{{ t.sync.lastMeteoFile }}</dt><dd>{{ s3Config.last_meteo_key }}</dd></div>
          </dl>

          <p v-if="s3Config?.last_error" class="note error"><strong>{{ t.sync.lastError }}</strong> {{ s3Config.last_error }}</p>
          <p v-if="s3Status" :class="s3StatusError ? 'note error' : 'muted'" role="status">{{ s3Status() }}</p>

          <div class="actions">
            <button class="btn primary" type="submit" :disabled="s3Saving || s3Loading">{{ s3Saving ? t.saving : t.save }}</button>
            <button class="btn" type="button" :disabled="s3Saving || s3Running || s3Loading || s3Config?.running" @click="runS3SyncNow">{{ s3Running ? t.sync.starting : t.sync.runNow }}</button>
            <button class="btn ghost" type="button" :disabled="s3Loading" @click="loadS3Sync()">{{ t.sync.refresh }}</button>
          </div>
        </template>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { DeviceConfig, DeviceS3SyncConfig, DeviceS3SyncUpdate } from '~/types/device'
import DeviceLocationCard from './DeviceLocationCard.vue'
import { apiErrorText } from '~/utils/apiError'

type TempRow = { index: number; address: string; label: string }
type Station = { station_id: string; name: string | null }
type LiveTemp = { address?: string; label: string }

const props = defineProps<{ deviceId: string; config: DeviceConfig; liveTemps: LiveTemp[] }>()
const emit = defineEmits<{ 'config-updated': [config: DeviceConfig] }>()
const { apiFetch } = useApi()
const t = useText({
  ru: {
    title: 'Настройки прибора', name: 'Название', sensors: 'Температурные датчики', noSensors: 'Прибор ещё не прислал список датчиков',
    sensorName: (index: number) => `Имя датчика t${index}`, noAddress: 'адрес неизвестен', channels: 'Названия каналов',
    bindings: 'Какой датчик что измеряет', notSet: 'Не задано', load: 'Тёплая калибровочная нагрузка', temperatureOf: (channel: string) => `Температура ${channel}`,
    atmosphere: 'Расчёт Tэфф, τ и PWV', altitude: 'Высота прибора, м', h0: 'h0, м',
    stations: 'Станции зондирования', removeStation: (name: string) => `Убрать ${name}`, openList: 'Выбрать станции', closeList: 'Свернуть список',
    search: 'Поиск станции', searchHint: 'Название или ID', searching: 'Ищем станции…', notFound: 'Станции не найдены',
    shortProfiles: 'Профили, где меньше 50 точек, в расчёт не идут.',
    save: 'Сохранить', saving: 'Сохраняем…', reset: 'Сбросить', saved: 'Настройки сохранены', saveFailed: 'Не удалось сохранить настройки',
    sync: {
      title: 'Восстановление данных из MinIO', running: 'идёт проверка', on: 'включено', off: 'выключено',
      lead: 'Добавляет в базу измерения из файлов, которые прибор записал без интернета.',
      loading: 'Загружаем настройки синхронизации…', loadFailed: 'Не удалось загрузить настройки синхронизации',
      automatic: 'Проверять новые файлы автоматически', bucket: 'Bucket прибора', interval: 'Интервал, минут',
      bucketHint: 'Bucket: только имя, без адреса MinIO и слешей.', more: 'Дополнительные настройки',
      radiometerFolder: 'Папка радиометра', meteoFolder: 'Папка метеостанции', filesPerRun: 'Файлов из папки за запуск',
      lastSuccess: 'Последняя успешная проверка', next: 'Следующая проверка', notPlanned: 'не запланирована', never: 'ещё не было',
      files: 'Обработано файлов', measurements: 'Восстановлено измерений', readings: 'Восстановлено метеозаписей',
      lastRadiometerFile: 'Последний файл радиометра', lastMeteoFile: 'Последний файл метеостанции', lastError: 'Последняя ошибка.',
      starting: 'Запускаем…', runNow: 'Проверить сейчас', refresh: 'Обновить статус',
      saving: 'Сохраняем настройки синхронизации…', saved: 'Настройки синхронизации сохранены', saveFailed: 'Не удалось сохранить настройки синхронизации',
      queueing: 'Ставим проверку в очередь…', queued: 'Проверка поставлена в очередь', alreadyQueued: 'Проверка уже стоит в очереди', runFailed: 'Не удалось запустить проверку',
    },
  },
  en: {
    title: 'Instrument settings', name: 'Name', sensors: 'Temperature sensors', noSensors: 'The instrument has not sent its list of sensors yet',
    sensorName: (index: number) => `Name of sensor t${index}`, noAddress: 'address unknown', channels: 'Channel names',
    bindings: 'What each sensor measures', notSet: 'Not set', load: 'Warm calibration load', temperatureOf: (channel: string) => `${channel} temperature`,
    atmosphere: 'Teff, τ and PWV', altitude: 'Instrument altitude, m', h0: 'h0, m',
    stations: 'Sounding stations', removeStation: (name: string) => `Remove ${name}`, openList: 'Choose stations', closeList: 'Close the list',
    search: 'Search for a station', searchHint: 'Name or ID', searching: 'Searching…', notFound: 'No stations found',
    shortProfiles: 'Soundings with fewer than 50 points are not used.',
    save: 'Save', saving: 'Saving…', reset: 'Reset', saved: 'Settings saved', saveFailed: 'Could not save the settings',
    sync: {
      title: 'Data recovery from MinIO', running: 'checking', on: 'on', off: 'off',
      lead: 'Adds measurements to the database from files that the instrument recorded while offline.',
      loading: 'Loading sync settings…', loadFailed: 'Could not load the sync settings',
      automatic: 'Check for new files automatically', bucket: 'Instrument bucket', interval: 'Interval, minutes',
      bucketHint: 'Bucket: the name only, without the MinIO address or slashes.', more: 'More settings',
      radiometerFolder: 'Radiometer folder', meteoFolder: 'Weather station folder', filesPerRun: 'Files per folder in one run',
      lastSuccess: 'Last successful check', next: 'Next check', notPlanned: 'not scheduled', never: 'never',
      files: 'Files processed', measurements: 'Measurements recovered', readings: 'Weather records recovered',
      lastRadiometerFile: 'Last radiometer file', lastMeteoFile: 'Last weather station file', lastError: 'Last error.',
      starting: 'Starting…', runNow: 'Check now', refresh: 'Refresh status',
      saving: 'Saving sync settings…', saved: 'Sync settings saved', saveFailed: 'Could not save the sync settings',
      queueing: 'Queueing the check…', queued: 'The check is queued', alreadyQueued: 'A check is already queued', runFailed: 'Could not start the check',
    },
  },
})
const adcDefaults: Record<string, string> = { adc1: 'ADC1', adc2: 'ADC2', adc3: 'ADC3', adc1_cal: 'ADC1 Cal', adc2_cal: 'ADC2 Cal', adc3_cal: 'ADC3 Cal' }
const adcKeys = Object.keys(adcDefaults)
const bindingKeys = ['radiometer_adc1', 'radiometer_adc2', 'radiometer_adc3', 'calibration_load']
const form = reactive({ displayName: '', tempRows: [] as TempRow[], adcLabels: {} as Record<string, string>, tempBindings: {} as Record<string, string>, stationIds: [] as string[], altitudeM: 0, h0M: 5300 })
const dirty = ref(false)
const saving = ref(false)
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const status = ref<Message>(null)
const statusFailed = ref(false)
const say = (text: Message, failed = false) => { status.value = text; statusFailed.value = failed }
const stationOpen = ref(false)
const stationQuery = ref('')
const stations = ref<Station[]>([])
const stationsLoading = ref(false)
const s3Config = ref<DeviceS3SyncConfig | null>(null)
const s3Form = reactive({
  enabled: false,
  bucket: props.deviceId,
  intervalMinutes: 10,
  radiometerPrefix: 'radiometers/',
  meteoPrefix: 'meteo/',
  maxFilesPerPrefix: 10,
})
const s3Loading = ref(false)
const s3Saving = ref(false)
const s3Running = ref(false)
const s3Dirty = ref(false)
const s3Status = ref<Message>(null)
const s3StatusError = ref(false)
const sayS3 = (text: Message, failed = false) => { s3Status.value = text; s3StatusError.value = failed }
let searchTimer: ReturnType<typeof setTimeout> | null = null
let syncPollTimer: ReturnType<typeof setTimeout> | null = null

const labelMap = () => {
  const map = new Map(Object.entries(props.config.temp_label_map || {}))
  props.config.temp_addresses.forEach((address, index) => { if (address && !map.has(address)) map.set(address, props.config.temp_labels[index] || `t${index + 1}`) })
  return map
}
const sensors = computed(() => form.tempRows.filter((row) => row.address).map((row) => ({ address: row.address, label: row.label || `t${row.index + 1}` })))
const selectedStations = computed(() => {
  const byId = new Map(stations.value.map((station) => [station.station_id, station]))
  return form.stationIds.map((id) => byId.get(id) || { station_id: id, name: null })
})

const seed = () => {
  const map = labelMap()
  const length = Math.max(props.config.temp_labels.length, props.config.temp_addresses.length, props.liveTemps.length)
  form.displayName = props.config.display_name || ''
  form.tempRows = Array.from({ length }, (_, index) => {
    const live = props.liveTemps[index]
    const address = props.config.temp_addresses[index] || live?.address || ''
    return { index, address, label: (address && map.get(address)) || props.config.temp_labels[index] || live?.label || `t${index + 1}` }
  })
  form.adcLabels = { ...adcDefaults, ...(props.config.adc_labels || {}) }
  form.tempBindings = Object.fromEntries(bindingKeys.map((key) => [key, props.config.temp_bindings?.[key] || '']))
  const atmosphere = props.config.atmosphere_config || {}
  form.stationIds = [...(atmosphere.station_ids || [])]
  form.altitudeM = Number(atmosphere.altitude_m || 0)
  form.h0M = Number(atmosphere.h0_m || 5300)
  dirty.value = false
}
const reset = () => { say(null); seed() }

const loadStations = async () => {
  stationsLoading.value = true
  try {
    const params = new URLSearchParams({ limit: '80', offset: '0' })
    if (stationQuery.value.trim()) params.set('query', stationQuery.value.trim())
    const response = await apiFetch<{ items: Station[] }>(`/api/stations?${params}`)
    stations.value = response.items || []
  } catch { stations.value = [] } finally { stationsLoading.value = false }
}

const toggleStation = (id: string) => {
  form.stationIds = form.stationIds.includes(id) ? form.stationIds.filter((item) => item !== id) : [...form.stationIds, id]
  dirty.value = true
}
const stationLabel = (station: Station) => station.name ? `${station.station_id} · ${station.name}` : station.station_id
const bindingLabel = (key: string) => key === 'calibration_load' ? t.value.load : t.value.temperatureOf(form.adcLabels[key.replace('radiometer_', '')] || key)

const save = async () => {
  saving.value = true
  say(null)
  try {
    const tempLabels = form.tempRows.map((row) => row.label.trim() || `t${row.index + 1}`)
    const tempAddresses = form.tempRows.map((row) => row.address.trim())
    const tempLabelMap = Object.fromEntries(form.tempRows.filter((row) => row.address).map((row) => [row.address.trim(), row.label.trim() || `t${row.index + 1}`]))
    const adcLabels = Object.fromEntries(adcKeys.map((key) => [key, form.adcLabels[key]?.trim() || adcDefaults[key]]))
    const tempBindings = Object.fromEntries(bindingKeys.map((key) => [key, form.tempBindings[key]?.trim()]).filter(([, value]) => value))
    const previousAtmosphere = props.config.atmosphere_config || {}
    const stationIds = form.stationIds.map((id) => id.trim()).filter(Boolean)
    const atmosphereConfig = {
      ...previousAtmosphere,
      station_ids: stationIds,
      altitude_m: Math.max(0, Number(form.altitudeM) || 0),
      h0_m: Math.max(1, Number(form.h0M) || 5300),
      tau_station_id: stationIds.includes(String(previousAtmosphere.tau_station_id || '')) ? previousAtmosphere.tau_station_id : (stationIds[0] || ''),
    }
    const updated = await apiFetch<DeviceConfig>(`/api/devices/${props.deviceId}`, {
      method: 'PATCH', body: { display_name: form.displayName.trim() || null, temp_labels: tempLabels, temp_addresses: tempAddresses, temp_label_map: tempLabelMap, temp_bindings: tempBindings, atmosphere_config: atmosphereConfig, adc_labels: adcLabels },
    })
    dirty.value = false
    say(() => t.value.saved)
    emit('config-updated', updated)
  } catch (error: any) { say(() => apiErrorText(error, t.value.saveFailed), true) } finally { saving.value = false }
}

const seedS3Form = (config: DeviceS3SyncConfig) => {
  s3Form.enabled = config.enabled
  s3Form.bucket = config.bucket
  s3Form.intervalMinutes = config.interval_minutes
  s3Form.radiometerPrefix = config.radiometer_prefix
  s3Form.meteoPrefix = config.meteo_prefix
  s3Form.maxFilesPerPrefix = config.max_files_per_prefix
  s3Dirty.value = false
}

const loadS3Sync = async (quiet = false) => {
  if (!props.deviceId) return
  s3Loading.value = !quiet
  if (!quiet) sayS3(null)
  try {
    const config = await apiFetch<DeviceS3SyncConfig>(`/api/devices/${props.deviceId}/s3-sync`)
    s3Config.value = config
    if (!s3Dirty.value) seedS3Form(config)
  } catch (error: any) {
    sayS3(() => apiErrorText(error, t.value.sync.loadFailed), true)
  } finally {
    s3Loading.value = false
  }
}

const s3Payload = (): DeviceS3SyncUpdate => ({
  enabled: s3Form.enabled,
  bucket: s3Form.bucket.trim() || props.deviceId,
  interval_minutes: Math.min(10080, Math.max(1, Number(s3Form.intervalMinutes) || 10)),
  radiometer_prefix: s3Form.radiometerPrefix.trim(),
  meteo_prefix: s3Form.meteoPrefix.trim(),
  max_files_per_prefix: Math.min(100, Math.max(1, Number(s3Form.maxFilesPerPrefix) || 10)),
})

const saveS3Sync = async (): Promise<boolean> => {
  s3Saving.value = true
  sayS3(() => t.value.sync.saving)
  try {
    const config = await apiFetch<DeviceS3SyncConfig>(`/api/devices/${props.deviceId}/s3-sync`, {
      method: 'PATCH',
      body: s3Payload(),
    })
    s3Config.value = config
    seedS3Form(config)
    sayS3(() => t.value.sync.saved)
    return true
  } catch (error: any) {
    sayS3(() => apiErrorText(error, t.value.sync.saveFailed), true)
    return false
  } finally {
    s3Saving.value = false
  }
}

const pollS3Status = (attempt = 0) => {
  if (syncPollTimer) clearTimeout(syncPollTimer)
  if (attempt >= 10) return
  syncPollTimer = setTimeout(async () => {
    await loadS3Sync(true)
    if (s3Config.value?.running || attempt < 3) pollS3Status(attempt + 1)
  }, 2000)
}

const runS3SyncNow = async () => {
  if (s3Dirty.value && !(await saveS3Sync())) return
  s3Running.value = true
  sayS3(() => t.value.sync.queueing)
  try {
    const response = await apiFetch<{ queued: boolean }>(`/api/devices/${props.deviceId}/s3-sync/run`, { method: 'POST' })
    sayS3(() => (response.queued ? t.value.sync.queued : t.value.sync.alreadyQueued))
    pollS3Status()
  } catch (error: any) {
    sayS3(() => apiErrorText(error, t.value.sync.runFailed), true)
  } finally {
    s3Running.value = false
  }
}

const formatSyncDate = (value: string | null) => value ? new Date(value).toLocaleString(currentFormat()) : t.value.sync.never

watch(() => props.config, () => { if (!dirty.value) seed() }, { deep: true })
watch(
  () => props.liveTemps.map((item, index) => `${index}:${item.address || ''}:${item.label || ''}`),
  () => {
    if (dirty.value) return
    const known = new Set(form.tempRows.map((row) => row.address).filter(Boolean))
    const hasNewAddress = props.liveTemps.some((item) => item.address && !known.has(item.address))
    if (props.liveTemps.length > form.tempRows.length || hasNewAddress) seed()
  },
)
watch(() => props.deviceId, () => { reset(); loadStations(); s3Config.value = null; s3Dirty.value = false; loadS3Sync() })
watch(stationQuery, () => { if (searchTimer) clearTimeout(searchTimer); searchTimer = setTimeout(loadStations, 300) })
onMounted(() => { seed(); loadStations() })
onActivated(() => loadS3Sync(true))
onDeactivated(() => { if (syncPollTimer) clearTimeout(syncPollTimer) })
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  if (syncPollTimer) clearTimeout(syncPollTimer)
})
</script>

<style scoped>
.settings { align-items: start; }
.side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
section { display: flex; flex-direction: column; gap: 10px; padding-top: 16px; border-top: 1px solid var(--border); }
.field-grid.narrow { grid-template-columns: repeat(auto-fill, minmax(min(130px, 100%), 1fr)); }
.sensor { display: grid; grid-template-columns: 44px minmax(0, 1fr) minmax(0, 1fr); gap: 4px 12px; align-items: center; }
.sensor .chip { justify-self: start; }
.address { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.station { display: inline-flex; align-items: center; gap: 6px; }
.station .ui-icon { flex: none; width: 15px; height: 15px; }
.station-picker { display: flex; flex-direction: column; gap: 10px; padding: 12px; background: var(--surface-2); border-radius: var(--radius-sm); }
.station-options { display: flex; flex-direction: column; max-height: 260px; overflow-y: auto; }
.station-options .checkbox { flex: none; padding: 7px 4px; font-weight: 400; }
summary { width: fit-content; border-radius: 4px; color: var(--accent); font-size: 13px; font-weight: 500; cursor: pointer; }
details[open] summary { margin-bottom: 12px; }
@media (max-width: 480px) {
  .sensor { grid-template-columns: 44px minmax(0, 1fr); }
  .address { grid-column: 2; }
}
</style>

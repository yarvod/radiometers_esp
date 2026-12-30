<template>
  <div class="device-feature-stack">
    <div class="card">
      <div class="card-head"><h3>{{ t.period }}</h3></div>
      <div class="field-grid">
        <label class="compact">{{ t.from }}
          <input
            type="datetime-local"
            v-model="historyFilters.from"
            @focus="historyDateEditing.from = true"
            @blur="validateHistoryDate('from')"
          />
        </label>
        <label class="compact">{{ t.to }}
          <input
            type="datetime-local"
            v-model="historyFilters.to"
            :disabled="historyAutoRefresh"
            @focus="historyDateEditing.to = true"
            @blur="validateHistoryDate('to')"
          />
        </label>
        <label class="compact">{{ t.limit }}
          <input type="number" min="100" max="10000" step="100" v-model.number="historyFilters.limit" />
        </label>
        <label class="compact">{{ t.averaging }}
          <select v-model="historyFilters.bucketMode">
            <option value="auto">{{ t.auto }}</option>
            <option value="manual">{{ t.manual }}</option>
          </select>
        </label>
        <label class="compact" v-if="historyFilters.bucketMode === 'manual'">{{ t.window }}
          <div class="input-pair">
            <input type="number" min="1" step="1" v-model.number="historyFilters.bucketValue" />
            <select v-model="historyFilters.bucketUnit" :aria-label="t.windowUnit">
              <option value="s">{{ t.seconds }}</option>
              <option value="m">{{ t.minutes }}</option>
              <option value="h">{{ t.hours }}</option>
            </select>
          </div>
        </label>
      </div>
      <p class="note error" v-if="historyDateError" role="alert">{{ historyDateError() }}</p>
      <div class="control-columns">
        <div class="control-group">
          <label class="checkbox">
            <input type="checkbox" v-model="tempOutlierFilter.enabled" />
            <span>{{ t.removeOutliers }}</span>
          </label>
          <div class="field-row" v-if="tempOutlierFilter.enabled">
            <label class="compact">{{ t.outlierWindow }}
              <input type="number" min="3" max="501" step="2" v-model.number="tempOutlierFilter.window" />
            </label>
            <label class="compact">{{ t.outlierThreshold }}
              <input type="number" min="0.1" max="100" step="0.1" v-model.number="tempOutlierFilter.threshold" />
            </label>
            <label class="compact">{{ t.outlierNeighbours }}
              <input type="number" min="1" max="500" step="1" v-model.number="tempOutlierFilter.minCount" />
            </label>
          </div>
        </div>
        <div class="control-group inline-group">
          <label class="checkbox">
            <input type="checkbox" v-model="historyAutoRefresh" />
            <span>{{ t.autoRefresh }}</span>
          </label>
          <label class="inline-field">{{ t.interval }}
            <input type="number" min="5" max="300" step="5" v-model.number="historyRefreshSec" />
          </label>
        </div>
      </div>
      <div class="actions">
        <button class="btn primary" type="button" @click="loadHistory" :disabled="historyLoading">
          <span v-if="historyLoading" class="loading-spinner" aria-hidden="true"></span>
          {{ historyLoading ? t.loading : t.load }}
        </button>
        <span class="muted" v-if="historyStatus" role="status">{{ historyStatus() }}</span>
        <template v-if="historyBucketLabel && historyBucketLabel !== 'raw'">
          <span class="chip subtle">{{ t.windowSize(historyBucketLabel) }}</span>
          <span class="chip subtle">{{ t.rawPoints(historyRawCount) }}</span>
        </template>
      </div>
      <UiState v-if="historyError" kind="error" retry @retry="loadHistory">{{ historyError() }}</UiState>
      <p class="muted history-notes" v-if="historyRangeLabel || browserTzLabel">
        <span v-if="historyOutlierStatus">{{ historyOutlierStatus }}</span>
        <span v-if="historyRangeLabel">{{ historyRangeLabel }}</span>
        <span v-if="browserTzLabel">{{ t.browserTime(browserTzLabel) }}</span>
      </p>
    </div>

    <div class="card charts-card">
      <div class="card-head"><h3>{{ t.measurements }}</h3></div>
      <div class="control-columns">
        <div class="form-group">
          <span class="form-label">{{ t.temperatureSensors }}</span>
          <div class="chip-select">
            <button
              v-for="sensor in historyTempOptions"
              :key="`history-temp-${sensor.idx}`"
              type="button"
              class="chip-option"
              :class="{ selected: historySelection.tempIndices.includes(sensor.idx) }"
              :aria-pressed="historySelection.tempIndices.includes(sensor.idx)"
              @click="toggleHistoryTemp(sensor.idx)"
            >
              {{ sensor.label }}
            </button>
            <span v-if="historyTempOptions.length === 0" class="muted">{{ t.noSensors }}</span>
          </div>
        </div>
        <div class="form-group">
          <span class="form-label">{{ t.adcSeries }}</span>
          <div class="chip-select">
            <button
              v-for="series in adcSeriesOptions"
              :key="series.key"
              type="button"
              class="chip-option"
              :class="{ selected: historySelection.adcSeries.includes(series.key) }"
              :aria-pressed="historySelection.adcSeries.includes(series.key)"
              @click="toggleAdcSeries(series.key)"
            >
              {{ series.label }}
            </button>
          </div>
        </div>
      </div>
      <div class="chart-grid">
        <MeasurementHistoryPanel :definitions="measurementChartDefinitions" />
      </div>
    </div>

    <div class="card charts-card">
      <div class="card-head"><h3>{{ t.atmosphere }}</h3></div>
      <div class="field-actions">
        <label class="compact">{{ t.season }}
          <select v-model="configForm.atmosphere.season" @change="markAtmosphereConfigDirty">
            <option value="auto">{{ t.seasonAuto }}</option>
            <option value="summer">{{ t.summer }}</option>
            <option value="winter">{{ t.winter }}</option>
          </select>
        </label>
        <button class="btn primary" type="button" @click="loadHistory" :disabled="historyLoading">{{ t.recalculate }}</button>
        <button class="btn" type="button" @click="saveConfig" :disabled="configSaving || correctionSaving">{{ t.saveCoefficients }}</button>
      </div>
      <p v-if="atmosphereStatus" class="note" role="status">{{ atmosphereStatus() }}</p>
      <p v-if="configStatus" :class="configFailed ? 'note error' : 'muted'" role="status">{{ configStatus() }}</p>
      <div class="control-columns">
        <div class="coefficient-row" v-for="key in atmosphereBandKeys" :key="`coeff-${key}`">
          <div class="coefficient-channel" :class="key">{{ atmosphereBandLabel(key) }}</div>
          <button class="btn ghost sm coefficient-reset" type="button" @click="clearAtmosphereBandOverrides(key)">
            {{ t.fromTable }}
          </button>
          <label class="compact coefficient-mode">{{ t.channel }}
            <select v-model="configForm.atmosphere.bands[key].mode" @change="markAtmosphereConfigDirty">
              <option value="off">{{ t.bandOff }}</option>
              <option value="auto">{{ t.auto }}</option>
              <option value="2mm">{{ t.band2mm }}</option>
              <option value="3mm">{{ t.band3mm }}</option>
              <option value="manual">{{ t.bandManual }}</option>
            </select>
          </label>
          <label class="compact">α
            <input
              type="number"
              step="0.001"
              v-model.number="configForm.atmosphere.bands[key].alpha"
              :placeholder="atmosphereCoefficientPlaceholder(key, 'alpha')"
              @input="markAtmosphereConfigDirty"
            />
          </label>
          <label class="compact">β
            <input
              type="number"
              step="0.001"
              v-model.number="configForm.atmosphere.bands[key].beta"
              :placeholder="atmosphereCoefficientPlaceholder(key, 'beta')"
              @input="markAtmosphereConfigDirty"
            />
          </label>
          <div class="coefficient-used">{{ atmosphereDefaultUsage(key) }}</div>
          <div class="coefficient-used">{{ atmosphereCoefficientUsage(key) }}</div>
        </div>
      </div>

      <CorrectionPanel
        v-model:enabled="correctionEnabled"
        :correction="atmosphereData?.correction ?? null"
        :points="historyData"
        :atmosphere="atmosphereData"
        :gnss-series="gnssSeries"
        :adc-labels="adcLabelMap"
        :loading="historyLoading && !historyAutoRefresh"
        :saving="correctionSaving"
        :dirty="correctionEnabled !== savedCorrectionEnabled && !configSaving"
        :status="correctionStatus?.() ?? ''"
        @save="saveCorrection"
      />

      <div class="chart-grid">
        <AtmosphereHistoryPanel
          :teff="teffChart"
          :tau="tauChart"
          :pwv="pwvChart"
          v-model:average="atmosphereAverage"
          v-model:primary-station="atmospherePrimaryStation"
          :stations="atmosphereStationOptions"
          :gnss-datasets="gnssDataSets"
          :selected-gnss-ids="gnssSelectedIds"
          :gnss-status="gnssStatus?.() ?? ''"
          :pwv-status="pwvRadiometerStatus"
          @toggle-gnss="toggleGnssDataset"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import AtmosphereHistoryPanel from './data/AtmosphereHistoryPanel.vue'
import CorrectionPanel from './data/CorrectionPanel.vue'
import MeasurementHistoryPanel from './data/MeasurementHistoryPanel.vue'
import type {
  AtmosphereBandConfig,
  AtmosphereBandKey,
  AtmosphereConfig,
  DeviceConfig,
  GnssData,
  GnssDataSeries,
  GnssDataSeriesResponse,
} from '~/types/device'
import type {
  AtmosphereCoefficientDefaults,
  AtmosphereCoefficientPair,
  AtmosphereMeasurementPoint,
  AtmosphereResponse,
  DeviceHistoryResponse,
  MeasurementPoint,
  StationOption,
  TempOutlierFilterStats,
} from '~/types/device-data'
import type { HistoryChartDefinition, HistoryChartKey } from '~/types/charts'
import { apiErrorText } from '~/utils/apiError'
import { gnssStyle, seriesStyle, soundingStyle, type ToneStyle } from '~/utils/chartTheme'
import { CORRECTED_SUFFIX, correctedChannels, correctedSuffix, type CorrectionChannel } from '~/utils/correctionStats'
import { browserTimezoneLabel, localInputToIso, toLocalInputValue } from '~/utils/datetime'
const { apiFetch } = useApi()
const texts = {
  ru: {
    period: 'Период', from: 'С', to: 'По', limit: 'Лимит точек', averaging: 'Усреднение', auto: 'Авто', manual: 'Вручную',
    window: 'Окно', windowUnit: 'Единица окна', seconds: 'сек', minutes: 'мин', hours: 'ч',
    removeOutliers: 'Убирать выбросы температуры', outlierWindow: 'Окно, точек', outlierThreshold: 'Порог σ', outlierNeighbours: 'Мин. соседей',
    outliers: (removed: number, total: number, sensors: string) => `Фильтр температуры: убрано ${removed} из ${total}; датчики ${sensors}`,
    autoRefresh: 'Автообновление', interval: 'Интервал, с', load: 'Загрузить', loading: 'Загружаем…',
    windowSize: (size: string) => `Окно: ${size}`, rawPoints: (count: number) => `Исходно: ${count}`,
    browserTime: (zone: string) => `Время по часам браузера: ${zone}`,
    range: (from: string, to: string) => `Диапазон: ${from} — ${to}`, now: 'сейчас', badDate: 'Введите корректную дату и время',
    loadingHistory: 'Загружаем измерения…', loadingFiltered: 'Загружаем измерения и убираем выбросы…', historyFailed: 'Не удалось загрузить измерения',
    aggregated: (count: number, raw: number, size: string) => `Получено ${count} из ${raw} (окно ${size})`,
    received: (count: number) => `Получено точек: ${count}`,

    measurements: 'Измерения', temperatureSensors: 'Температурные датчики', noSensors: 'Датчиков нет', adcSeries: 'Серии ADC',

    atmosphere: 'Атмосфера и PWV', season: 'Сезон коэффициентов', seasonAuto: 'Авто по дате', summer: 'Лето', winter: 'Зима',
    recalculate: 'Пересчитать PWV', saveCoefficients: 'Сохранить коэффициенты', fromTable: 'Взять из таблицы', channel: 'Канал',
    bandOff: 'Не считать', band2mm: '2 мм', band3mm: '3 мм', bandManual: 'α и β вручную', tablePlaceholder: 'таблично',
    seasons: { summer: 'лето', winter: 'зима' },
    tableUsage: (season: string, band: string, alpha: string, beta: string) => `Таблица (${season}, ${band}): α ${alpha}, β ${beta}`,
    used: (alpha: string, beta: string) => `Используется: α ${alpha}, β ${beta}`,
    alphaRange: (min: string, max: string) => `диапазон α ${min}–${max}`,
    coefficientsChanged: 'Коэффициенты изменены — нажмите «Пересчитать PWV»', parametersChanged: 'Параметры изменены — нажмите «Пересчитать PWV»',
    savingCoefficients: 'Сохраняем коэффициенты…', coefficientsSaved: 'Коэффициенты сохранены', coefficientsFailed: 'Не удалось сохранить коэффициенты',
    correctionSaved: 'Сохранено', correctionFailed: 'Не удалось сохранить коррекцию',
    gnssSourcesFailed: 'Не удалось загрузить источники GNSS', gnssSeriesFailed: 'Не удалось загрузить ряд GNSS',
    gnssCapped: (names: string) => `GNSS ряд обрезан лимитом: ${names}`,
    radiometerPoints: (adc2: number, adc3: number) => `Радиометр: ADC2 ${adc2}, ADC3 ${adc3}`,
    noCorrectedPwv: 'После коррекции PWV нет: причины — в панели «Коррекция калибровки»',
    noPwv: 'PWV радиометров нет: проверь режим и alpha/beta для ADC2/ADC3', noTau: 'PWV радиометров нет: нет tau по ADC2/ADC3',

    charts: {
      temp: 'Температуры, °C', adc: 'ADC + Cal', brightness: 'Яркостная температура Tk, K', loadCheck: 'Контроль тёплой нагрузки, K',
      teff: 'Эффективная температура по зондам', tau: 'Оптическая толщина τ', pwv: 'PWV, мм',
    },
    series: {
      loadTemperature: 'T нагрузки, K', fromCal: (channel: string) => `${channel} Tk по Cal`, profile: (station: string) => `Профиль ${station}`,
    },
  },
  en: {
    period: 'Period', from: 'From', to: 'To', limit: 'Point limit', averaging: 'Averaging', auto: 'Auto', manual: 'Manual',
    window: 'Window', windowUnit: 'Window unit', seconds: 's', minutes: 'min', hours: 'h',
    removeOutliers: 'Remove temperature outliers', outlierWindow: 'Window, points', outlierThreshold: 'Threshold, σ', outlierNeighbours: 'Min. neighbours',
    outliers: (removed: number, total: number, sensors: string) => `Temperature filter: ${removed} of ${total} removed; sensors: ${sensors}`,
    autoRefresh: 'Auto-refresh', interval: 'Interval, s', load: 'Load', loading: 'Loading…',
    windowSize: (size: string) => `Window: ${size}`, rawPoints: (count: number) => `Raw points: ${count}`,
    browserTime: (zone: string) => `Times are in the browser time zone: ${zone}`,
    range: (from: string, to: string) => `Range: ${from} – ${to}`, now: 'now', badDate: 'Enter a valid date and time',
    loadingHistory: 'Loading measurements…', loadingFiltered: 'Loading measurements and removing outliers…', historyFailed: 'Could not load the measurements',
    aggregated: (count: number, raw: number, size: string) => `${count} of ${raw} points received (${size} window)`,
    received: (count: number) => `Points received: ${count}`,

    measurements: 'Measurements', temperatureSensors: 'Temperature sensors', noSensors: 'No sensors', adcSeries: 'ADC series',

    atmosphere: 'Atmosphere and PWV', season: 'Season for coefficients', seasonAuto: 'Auto, by date', summer: 'Summer', winter: 'Winter',
    recalculate: 'Recalculate PWV', saveCoefficients: 'Save coefficients', fromTable: 'Use table values', channel: 'Channel',
    bandOff: 'Off', band2mm: '2 mm', band3mm: '3 mm', bandManual: 'Manual α and β', tablePlaceholder: 'from table',
    seasons: { summer: 'summer', winter: 'winter' },
    tableUsage: (season: string, band: string, alpha: string, beta: string) => `Table (${season}, ${band}): α ${alpha}, β ${beta}`,
    used: (alpha: string, beta: string) => `In use: α ${alpha}, β ${beta}`,
    alphaRange: (min: string, max: string) => `range α ${min}–${max}`,
    coefficientsChanged: 'Coefficients changed, press ‘Recalculate PWV’', parametersChanged: 'Settings changed, press ‘Recalculate PWV’',
    savingCoefficients: 'Saving coefficients…', coefficientsSaved: 'Coefficients saved', coefficientsFailed: 'Could not save the coefficients',
    correctionSaved: 'Saved', correctionFailed: 'Could not save the correction',
    gnssSourcesFailed: 'Could not load the GNSS sources', gnssSeriesFailed: 'Could not load the GNSS series',
    gnssCapped: (names: string) => `GNSS series cut off by the point limit: ${names}`,
    radiometerPoints: (adc2: number, adc3: number) => `Radiometer: ADC2 ${adc2}, ADC3 ${adc3}`,
    noCorrectedPwv: 'No PWV after the correction: see ‘Calibration correction’ for the reasons',
    noPwv: 'No radiometer PWV: check the mode and α/β for ADC2 and ADC3', noTau: 'No radiometer PWV: there is no τ for ADC2 and ADC3',

    charts: {
      temp: 'Temperatures, °C', adc: 'ADC + Cal', brightness: 'Brightness temperature Tk, K', loadCheck: 'Warm load check, K',
      teff: 'Effective temperature from soundings', tau: 'Opacity τ', pwv: 'PWV, mm',
    },
    series: {
      loadTemperature: 'Load T, K', fromCal: (channel: string) => `${channel} Tk from Cal`, profile: (station: string) => `Sounding ${station}`,
    },
  },
}
const t = useText(texts)
/** CSV files keep these column names in both languages: other programs find columns by name. */
const csvSeries = texts.ru.series
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const props = defineProps<{
  deviceId: string
  config: DeviceConfig
  liveTemps: Array<{ key: string; label: string; value: unknown; address: string }>
  gnssRevision?: number
}>()
const emit = defineEmits<{
  'config-updated': [config: DeviceConfig]
}>()
const deviceId = computed(() => props.deviceId)
const deviceConfig = computed(() => props.config)
const configDirty = ref(false)
const configStatus = ref<Message>(null)
const configFailed = ref(false)
const configSaving = ref(false)
const configForm = reactive({
  atmosphere: {
    stationIds: [] as string[],
    altitudeM: 0,
    h0M: 5300,
    season: 'auto',
    bands: {
      adc2: { mode: '2mm', alpha: null as number | null, beta: null as number | null },
      adc3: { mode: '3mm', alpha: null as number | null, beta: null as number | null },
    } as Record<AtmosphereBandKey, { mode: string; alpha: number | null; beta: number | null }>,
  },
})

// The correction is switched and saved apart from the coefficients above.
const savedCorrectionEnabled = computed(() => !!props.config.atmosphere_config?.correction?.enabled)
const correctionEnabled = ref(savedCorrectionEnabled.value)
const correctionSaving = ref(false)
const correctionStatus = ref<Message>(null)

const buildTempLabelMap = (
  config?: Pick<DeviceConfig, 'temp_labels' | 'temp_addresses' | 'temp_label_map'> | null,
) => {
  const labelByAddress = new Map<string, string>()
  Object.entries(config?.temp_label_map || {}).forEach(([address, label]) => {
    if (address && label) labelByAddress.set(address, label)
  })
  const labels = config?.temp_labels || []
  const addresses = config?.temp_addresses || []
  addresses.forEach((address, idx) => {
    if (address && !labelByAddress.has(address)) {
      labelByAddress.set(address, labels[idx] || `t${idx + 1}`)
    }
  })
  return labelByAddress
}
const tempEntries = computed(() => props.liveTemps)
const historyTempOptions = computed(() => {
  const labels = historyTempLabels.value.length
    ? historyTempLabels.value
    : deviceConfig.value?.temp_labels?.length
    ? deviceConfig.value.temp_labels
    : tempEntries.value.map((entry, idx) => entry.label || `t${idx + 1}`)
  return labels.map((label, idx) => ({ label, idx }))
})
const adcLabelMap = computed(() => deviceConfig.value?.adc_labels || {})
const adcLabelDefaults: Record<string, string> = {
  adc1: 'ADC1',
  adc2: 'ADC2',
  adc3: 'ADC3',
  adc1_cal: 'ADC1 Cal',
  adc2_cal: 'ADC2 Cal',
  adc3_cal: 'ADC3 Cal',
}
const adcLabel = (key: string, fallback: string) => adcLabelMap.value[key] || fallback
const atmosphereBandKeys: AtmosphereBandKey[] = ['adc2', 'adc3']
const atmosphereBandLabel = (key: AtmosphereBandKey) => `${adcLabel(key, key.toUpperCase())} (${key.toUpperCase()})`
const tempBindingRoles = [
  { key: 'radiometer_adc1' },
  { key: 'radiometer_adc2' },
  { key: 'radiometer_adc3' },
  { key: 'calibration_load' },
]
const atmosphereStationOptions = computed(() => {
  const ids = deviceConfig.value?.atmosphere_config?.station_ids || []
  const byId = new Map(stationOptions.value.map((station) => [station.station_id, station]))
  return ids.map((id) => byId.get(id) || { station_id: id, name: atmosphereData.value?.station_labels?.[id] || null })
})
const selectedAtmosphereStations = computed(() => {
  const byId = new Map(stationOptions.value.map((station) => [station.station_id, station]))
  return configForm.atmosphere.stationIds.map((id) => (
    byId.get(id) || { station_id: id, name: atmosphereData.value?.station_labels?.[id] || null }
  ))
})
const historyFilters = reactive({
  from: '',
  to: '',
  limit: 2000,
  bucketMode: 'auto',
  bucketValue: 10,
  bucketUnit: 's',
})
const tempOutlierFilter = reactive({
  enabled: false,
  window: 9,
  threshold: 3.5,
  minCount: 5,
})
const historySelection = reactive({
  tempIndices: [] as number[],
  adcSeries: ['adc1', 'adc2', 'adc3'] as string[],
})
// Shallow: thousands of points are only replaced as a whole, never edited in place.
const historyData = shallowRef<MeasurementPoint[]>([])
const historyTempLabels = ref<string[]>([])
const historyTempAddresses = ref<string[]>([])
const historyTempBindings = ref<Record<string, string>>({})
const historyBrightnessLabels = ref<Record<string, string>>({})
const atmosphereData = shallowRef<AtmosphereResponse | null>(null)
const gnssDataSets = ref<GnssData[]>([])
const gnssSeries = shallowRef<GnssDataSeries[]>([])
const gnssSelectedIds = ref<string[]>([])
const gnssLoading = ref(false)
const gnssStatus = ref<Message>(null)
const atmosphereCoefficientDefaults = ref<AtmosphereCoefficientDefaults | null>(null)
const atmosphereStatus = ref<Message>(null)
const atmosphereAverage = ref(false)
const atmospherePrimaryStation = ref('')
const stationOptions = ref<StationOption[]>([])
const stationOptionsLoading = ref(false)
const stationSearchQuery = ref('')
const stationSelectOpen = ref(false)
let stationSearchTimer: ReturnType<typeof setTimeout> | null = null
const historyLoading = ref(false)
/** Only the latest request may write its response. */
let historyRequest = 0
const historyStatus = ref<Message>(null)
const historyError = ref<Message>(null)
const historyBucketLabel = ref('')
const historyRawCount = ref(0)
const historyOutlierFilter = ref<TempOutlierFilterStats | null>(null)
const historyAutoRefresh = ref(false)
const historyRefreshSec = ref(15)
const browserTzLabel = ref('')
let historyTimer: ReturnType<typeof setInterval> | null = null

const maskToIndices = (mask: number, count: number) => {
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    if (mask & (1 << i)) out.push(i)
  }
  return out
}

const normalizeIndices = (indices: number[], count: number) => {
  const set = new Set(indices.filter((idx) => idx >= 0 && idx < count))
  return Array.from(set).sort((a, b) => a - b)
}

const parseLocalInput = (value: string) => {
  if (!value) return null
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  if (![year, month, day, hour, minute].every((n) => Number.isFinite(n))) return null
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0)
  if (Number.isNaN(dt.getTime())) return null
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null
  return dt
}

const parseDateAny = (value: string) => {
  if (!value) return null
  const local = parseLocalInput(value)
  if (local) return local
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return null
  return dt
}

const formatTimestamp = (value: string) => {
  const dt = parseDateAny(value)
  if (!dt || Number.isNaN(dt.getTime())) return value
  return dt.toLocaleString(currentFormat(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
const formatOptionalDate = (value: string | null) => value ? formatTimestamp(value) : '—'

const stationLabel = (station: StationOption) => {
  return station.name ? `${station.station_id} · ${station.name}` : station.station_id
}

const finiteOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const normalizedTempOutlierFilterParams = () => {
  let window = Math.max(3, Math.min(501, Math.floor(Number(tempOutlierFilter.window) || 9)))
  if (window % 2 === 0) window += 1
  const threshold = Math.max(0.1, Math.min(100, Number(tempOutlierFilter.threshold) || 3.5))
  const minCount = Math.max(1, Math.min(window - 1, Math.floor(Number(tempOutlierFilter.minCount) || 5)))
  tempOutlierFilter.window = window
  tempOutlierFilter.threshold = threshold
  tempOutlierFilter.minCount = minCount
  return { window, threshold, minCount }
}

const appendTempOutlierFilterParams = (params: URLSearchParams) => {
  if (!tempOutlierFilter.enabled) return
  const normalized = normalizedTempOutlierFilterParams()
  params.set('temp_outlier_filter', 'true')
  params.set('temp_outlier_window', String(normalized.window))
  params.set('temp_outlier_threshold', String(normalized.threshold))
  params.set('temp_outlier_min_count', String(normalized.minCount))
}

const historyOutlierStatus = computed(() => {
  const stats = historyOutlierFilter.value
  if (!stats?.enabled) return ''
  const sensors = (stats.inspected_indices || []).map((idx) => historyTempLabels.value[idx] || `t${idx + 1}`).join(', ')
  return t.value.outliers(stats.removed_count, stats.input_count, sensors || '—')
})

const normalizedSeason = (value: unknown) => {
  const season = String(value || 'auto')
  return season === 'summer' || season === 'winter' ? season : 'auto'
}

const normalizedBandMode = (value: unknown, fallback: string) => {
  const mode = String(value || fallback)
  return ['off', 'auto', '2mm', '3mm', 'manual'].includes(mode) ? mode : fallback
}

const defaultBandForAtmosphereKey = (key: AtmosphereBandKey) => (key === 'adc2' ? '2mm' : '3mm')

const selectedBandForAtmosphereKey = (key: AtmosphereBandKey) => {
  const mode = normalizedBandMode(configForm.atmosphere.bands[key].mode, defaultBandForAtmosphereKey(key))
  return mode === '3mm' || mode === '2mm' ? mode : defaultBandForAtmosphereKey(key)
}

const selectedSeasonForAtmosphereDefaults = (): 'summer' | 'winter' => {
  const season = normalizedSeason(configForm.atmosphere.season)
  if (season === 'summer' || season === 'winter') return season
  const timestamp = atmosphereData.value?.measurement_points?.at(-1)?.timestamp || historyData.value.at(-1)?.timestamp
  const dt = timestamp ? parseDateAny(timestamp) : new Date()
  const month = dt ? dt.getMonth() + 1 : new Date().getMonth() + 1
  return month >= 5 && month <= 10 ? 'summer' : 'winter'
}

const interpolateCoefficient = (band: string, season: 'summer' | 'winter'): AtmosphereCoefficientPair | null => {
  const rows = atmosphereCoefficientDefaults.value?.table?.[band] || []
  if (!rows.length) return atmosphereCoefficientDefaults.value?.channels?.[band]?.seasons?.[season] || null
  const heightKm = Math.max(0, Number(configForm.atmosphere.altitudeM) || 0) / 1000
  if (heightKm <= rows[0].height_km) return rows[0][season]
  const last = rows[rows.length - 1]
  if (heightKm >= last.height_km) return last[season]
  for (let i = 0; i < rows.length - 1; i += 1) {
    const a = rows[i]
    const b = rows[i + 1]
    if (heightKm >= a.height_km && heightKm <= b.height_km) {
      const k = (heightKm - a.height_km) / (b.height_km - a.height_km)
      return {
        alpha: Number(a[season].alpha) + (Number(b[season].alpha) - Number(a[season].alpha)) * k,
        beta: Number(a[season].beta) + (Number(b[season].beta) - Number(a[season].beta)) * k,
      }
    }
  }
  return null
}

const atmosphereDefaultPair = (key: AtmosphereBandKey, season = selectedSeasonForAtmosphereDefaults()) => (
  interpolateCoefficient(selectedBandForAtmosphereKey(key), season)
)

const atmosphereCoefficientPlaceholder = (key: AtmosphereBandKey, field: 'alpha' | 'beta') => {
  const pair = atmosphereDefaultPair(key)
  const value = pair?.[field]
  return value !== null && value !== undefined && Number.isFinite(value) ? String(Number(value.toFixed(6))) : t.value.tablePlaceholder
}

const buildAtmosphereCoefficientPayload = () => {
  const bands: Record<string, { mode: string; alpha?: number; beta?: number }> = {}
  atmosphereBandKeys.forEach((key) => {
    const form = configForm.atmosphere.bands[key]
    const defaultMode = key === 'adc2' ? '2mm' : '3mm'
    const payload: { mode: string; alpha?: number; beta?: number } = {
      mode: normalizedBandMode(form.mode, defaultMode),
    }
    const alpha = finiteOrNull(form.alpha)
    const beta = finiteOrNull(form.beta)
    if (alpha !== null) payload.alpha = alpha
    if (beta !== null) payload.beta = beta
    bands[key] = payload
  })
  return {
    season: normalizedSeason(configForm.atmosphere.season),
    bands,
  }
}

const formatCoefficientValue = (value: number | null) => (
  value !== null && Number.isFinite(value) ? value.toFixed(4) : '—'
)

const atmosphereDefaultUsage = (key: AtmosphereBandKey) => {
  const summer = atmosphereDefaultPair(key, 'summer')
  const winter = atmosphereDefaultPair(key, 'winter')
  const { seasons, tableUsage } = t.value
  return [
    tableUsage(
      seasons[selectedSeasonForAtmosphereDefaults()],
      selectedBandForAtmosphereKey(key),
      formatCoefficientValue(atmosphereDefaultPair(key)?.alpha ?? null),
      formatCoefficientValue(atmosphereDefaultPair(key)?.beta ?? null),
    ),
    `${seasons.summer} ${formatCoefficientValue(summer?.alpha ?? null)}/${formatCoefficientValue(summer?.beta ?? null)}`,
    `${seasons.winter} ${formatCoefficientValue(winter?.alpha ?? null)}/${formatCoefficientValue(winter?.beta ?? null)}`,
  ].join('; ')
}

const coefficientStats = (
  alphaKey: keyof AtmosphereMeasurementPoint,
  betaKey: keyof AtmosphereMeasurementPoint,
) => {
  const points = atmosphereData.value?.measurement_points || []
  const pairs = points
    .map((point) => {
      const alpha = Number(point[alphaKey])
      const beta = Number(point[betaKey])
      if (!Number.isFinite(alpha) || !Number.isFinite(beta)) return null
      return { alpha, beta }
    })
    .filter((item): item is { alpha: number; beta: number } => item !== null)
  if (!pairs.length) return null
  const latest = pairs[pairs.length - 1]
  const minAlpha = Math.min(...pairs.map((pair) => pair.alpha))
  const maxAlpha = Math.max(...pairs.map((pair) => pair.alpha))
  const minBeta = Math.min(...pairs.map((pair) => pair.beta))
  const maxBeta = Math.max(...pairs.map((pair) => pair.beta))
  const varying = Math.abs(maxAlpha - minAlpha) > 1e-9 || Math.abs(maxBeta - minBeta) > 1e-9
  return { latest, minAlpha, maxAlpha, minBeta, maxBeta, varying }
}

const atmosphereCoefficientUsage = (key: AtmosphereBandKey) => {
  const idx = key === 'adc2' ? '2' : '3'
  const stats = coefficientStats(
    `alpha${idx}` as keyof AtmosphereMeasurementPoint,
    `beta${idx}` as keyof AtmosphereMeasurementPoint,
  )
  if (!stats) return t.value.used('—', '—')
  if (!stats.varying) {
    return t.value.used(formatCoefficientValue(stats.latest.alpha), formatCoefficientValue(stats.latest.beta))
  }
  return [
    t.value.used(formatCoefficientValue(stats.latest.alpha), formatCoefficientValue(stats.latest.beta)),
    t.value.alphaRange(formatCoefficientValue(stats.minAlpha), formatCoefficientValue(stats.maxAlpha)),
    `β ${formatCoefficientValue(stats.minBeta)}–${formatCoefficientValue(stats.maxBeta)}`,
  ].join('; ')
}

const clearAtmosphereBandOverrides = (key: AtmosphereBandKey) => {
  configForm.atmosphere.bands[key].alpha = null
  configForm.atmosphere.bands[key].beta = null
  markAtmosphereConfigDirty()
}

const scheduleAtmosphereReload = () => {
  atmosphereStatus.value = () => t.value.coefficientsChanged
}

const markAtmosphereConfigDirty = () => {
  configDirty.value = true
  configStatus.value = null
  configFailed.value = false
  scheduleAtmosphereReload()
}

const formatRangeDate = (value: string) => {
  const dt = parseDateAny(value)
  if (!dt || Number.isNaN(dt.getTime())) return value
  return dt.toLocaleString(currentFormat(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const historyRangeLabel = computed(() => {
  if (!historyFilters.from) return ''
  const fromLabel = formatRangeDate(historyFilters.from)
  if (historyAutoRefresh.value) return t.value.range(fromLabel, t.value.now)
  if (!historyFilters.to) return ''
  return t.value.range(fromLabel, formatRangeDate(historyFilters.to))
})

const historyDateEditing = reactive({ from: false, to: false })
const historyDateError = ref<Message>(null)

const validateHistoryDate = (field: 'from' | 'to') => {
  historyDateEditing[field] = false
  const value = field === 'from' ? historyFilters.from : historyFilters.to
  if (!value) {
    historyDateError.value = null
    return true
  }
  const dt = parseDateAny(value)
  if (!dt || Number.isNaN(dt.getTime())) {
    historyDateError.value = () => t.value.badDate
    return false
  }
  historyDateError.value = null
  return true
}

const setHistoryWindow = (end: Date) => {
  historyDateEditing.from = false
  historyDateEditing.to = false
  historyFilters.to = toLocalInputValue(end)
  historyFilters.from = toLocalInputValue(new Date(end.getTime() - 24 * 60 * 60 * 1000))
}

type SeriesStyle = ToneStyle & { faded?: boolean }
const CHANNEL_STYLES: Record<1 | CorrectionChannel, SeriesStyle> = {
  1: { tone: 'channel1' }, 2: { tone: 'band2mm' }, 3: { tone: 'band3mm' },
}
/** The calibration input of a channel goes with its colour, but quieter. */
const calStyle = (channel: 1 | CorrectionChannel): SeriesStyle => ({ ...CHANNEL_STYLES[channel], faded: true, borderDash: [6, 4] })

type AdcSeriesOption = {
  key: string
  label: string
  style: SeriesStyle
  extract: (row: MeasurementPoint) => number | null
}

const adcSeriesOptions = computed<AdcSeriesOption[]>(() => [
  { key: 'adc1', label: adcLabelMap.value.adc1 || 'ADC1', style: CHANNEL_STYLES[1], extract: (row) => row.adc1 ?? null },
  { key: 'adc2', label: adcLabelMap.value.adc2 || 'ADC2', style: CHANNEL_STYLES[2], extract: (row) => row.adc2 ?? null },
  { key: 'adc3', label: adcLabelMap.value.adc3 || 'ADC3', style: CHANNEL_STYLES[3], extract: (row) => row.adc3 ?? null },
  { key: 'adc1_cal', label: adcLabelMap.value.adc1_cal || 'ADC1 Cal', style: calStyle(1), extract: (row) => row.adc1_cal ?? null },
  { key: 'adc2_cal', label: adcLabelMap.value.adc2_cal || 'ADC2 Cal', style: calStyle(2), extract: (row) => row.adc2_cal ?? null },
  { key: 'adc3_cal', label: adcLabelMap.value.adc3_cal || 'ADC3 Cal', style: calStyle(3), extract: (row) => row.adc3_cal ?? null },
])

const normalizeHistorySelection = (indices: number[], count: number) => {
  const normalized = normalizeIndices(indices, count)
  return normalized.length ? normalized : (count ? [0] : [])
}

/** Channels shown corrected now: all their series switch together, Tk as well as tau and PWV. */
const shownCorrected = computed(() => (
  correctionEnabled.value && atmosphereData.value?.correction?.available
    ? correctedChannels(historyData.value)
    : new Set<CorrectionChannel>()
))

const historyLabels = computed(() => historyData.value.map((row) => formatTimestamp(row.timestamp)))
const historyDatetimes = computed(() => historyData.value.map((row) => dateTimeKey(row.timestamp)))

const buildDataset = (
  label: string,
  data: (number | null)[],
  style: SeriesStyle,
  csvLabel = label,
): Record<string, any> & { label: string; csvLabel: string } => ({
  label,
  csvLabel,
  data,
  ...style,
  borderWidth: 2,
  tension: 0.25,
  pointRadius: 0,
})

const buildTempDatasets = () => {
  const labels = historyTempOptions.value.map((entry) => entry.label)
  const selected = normalizeHistorySelection(historySelection.tempIndices, labels.length)
  return selected.map((idx) => {
    const data = historyData.value.map((row) => {
      const value = row.temps?.[idx]
      return Number.isFinite(value) ? Number(value) : null
    })
    const label = labels[idx] || `t${idx + 1}`
    return buildDataset(label, data, seriesStyle(idx))
  })
}

const buildAdcDatasets = () => {
  return adcSeriesOptions.value
    .filter((series) => historySelection.adcSeries.includes(series.key))
    .map((series) => buildDataset(series.label, historyData.value.map((row) => series.extract(row)), series.style))
}

/** `seriesKey` keeps a hidden series hidden when the correction changes its label. */
const markCorrected = <T extends { label: string; csvLabel: string }>(dataset: T, corrected: boolean) => ({
  ...dataset,
  seriesKey: dataset.csvLabel,
  ...(corrected ? { label: `${dataset.label}${correctedSuffix()}`, csvLabel: `${dataset.csvLabel}${CORRECTED_SUFFIX}` } : {}),
})

const buildBrightnessDatasets = () => {
  const options: Array<{ channel: 1 | CorrectionChannel; label: string }> = [
    {
      channel: 1,
      label: historyBrightnessLabels.value.brightness_temp1 || `${adcLabelMap.value.adc1 || 'ADC1'} Tk`,
    },
    {
      channel: 2,
      label: historyBrightnessLabels.value.brightness_temp2 || `${adcLabelMap.value.adc2 || 'ADC2'} Tk`,
    },
    {
      channel: 3,
      label: historyBrightnessLabels.value.brightness_temp3 || `${adcLabelMap.value.adc3 || 'ADC3'} Tk`,
    },
  ]
  return options
    .map(({ channel, label }) => {
      const corrected = channel !== 1 && shownCorrected.value.has(channel)
      const values = historyData.value.map((row) => (
        (corrected ? row[`corrected_brightness_temp${channel}`] : row[`brightness_temp${channel}`]) ?? null
      ))
      return markCorrected(buildDataset(label, values, CHANNEL_STYLES[channel]), corrected)
    })
    .filter((dataset) => dataset.data.some((value: unknown) => Number.isFinite(value)))
}

const loadTempAddress = computed(() => historyTempBindings.value.calibration_load || deviceConfig.value?.temp_bindings?.calibration_load || '')
const loadTempIndex = computed(() => {
  const address = loadTempAddress.value
  if (!address) return -1
  const addresses = historyTempAddresses.value.length ? historyTempAddresses.value : (deviceConfig.value?.temp_addresses || [])
  return addresses.findIndex((item) => item === address)
})
const loadTempLabel = (names: typeof csvSeries) => {
  const idx = loadTempIndex.value
  if (idx < 0) return names.loadTemperature
  const label = historyTempLabels.value[idx] || deviceConfig.value?.temp_labels?.[idx] || `t${idx + 1}`
  return `${label}, K`
}

const buildLoadCheckDatasets = () => {
  const calOptions = [
    {
      channelName: adcLabelMap.value.adc1 || 'ADC1',
      style: CHANNEL_STYLES[1],
      extract: (row: MeasurementPoint) => row.cal_brightness_temp1 ?? null,
    },
    {
      channelName: adcLabelMap.value.adc2 || 'ADC2',
      style: CHANNEL_STYLES[2],
      extract: (row: MeasurementPoint) => row.cal_brightness_temp2 ?? null,
    },
    {
      channelName: adcLabelMap.value.adc3 || 'ADC3',
      style: CHANNEL_STYLES[3],
      extract: (row: MeasurementPoint) => row.cal_brightness_temp3 ?? null,
    },
  ]
  const datasets = calOptions
    .map((series) => buildDataset(
      t.value.series.fromCal(series.channelName),
      historyData.value.map((row) => series.extract(row)),
      series.style,
      csvSeries.fromCal(series.channelName),
    ))
    .filter((dataset) => dataset.data.some((value: unknown) => Number.isFinite(value)))
  const idx = loadTempIndex.value
  if (idx >= 0) {
    const data = historyData.value.map((row) => {
      const value = row.temps?.[idx]
      return Number.isFinite(value) ? Number(value) + 273.15 : null
    })
    const loadDataset = buildDataset(loadTempLabel(t.value.series), data, { tone: 'reference', borderDash: [6, 4] }, loadTempLabel(csvSeries))
    datasets.unshift(loadDataset)
  }
  return datasets
}

type ChartTimelineEntry = {
  key: string
  label: string
  datetime: string
  sort: number
}

const timelineSortValue = (value: string) => {
  const dt = parseDateAny(value)
  return dt && !Number.isNaN(dt.getTime()) ? dt.getTime() : Number.MAX_SAFE_INTEGER
}

const buildTimeline = (entries: { timestamp: string }[]) => {
  const byKey = new Map<string, ChartTimelineEntry>()
  entries.forEach((entry) => {
    const key = dateTimeKey(entry.timestamp)
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        label: formatTimestamp(entry.timestamp),
        datetime: key,
        sort: timelineSortValue(entry.timestamp),
      })
    }
  })
  return Array.from(byKey.values()).sort((a, b) => a.sort - b.sort)
}

const dateTimeKey = (value: string) => {
  const dt = parseDateAny(value)
  return dt && !Number.isNaN(dt.getTime()) ? dt.toISOString() : value
}

const buildAtmosphereDataset = (label: string, data: (number | null)[], style: SeriesStyle, csvLabel = label) => {
  const dataset = buildDataset(label, data, style, csvLabel)
  dataset.tension = 0.2
  dataset.pointRadius = 1.5
  dataset.spanGaps = true
  return dataset
}

const mapTimelineValues = (timeline: ChartTimelineEntry[], values: Map<string, number>) => (
  timeline.map((entry) => values.get(entry.key) ?? null)
)

const stationOrder = computed(() => Array.from(new Set((atmosphereData.value?.t_eff_points || []).map((point) => point.station_id))))
/** One look per station in all charts. */
const stationStyle = (stationId: string) => soundingStyle(Math.max(0, stationOrder.value.indexOf(stationId)))

const buildTeffDatasets = () => {
  const response = atmosphereData.value
  if (!response) return { labels: [], datetimes: [], datasets: [] }
  const timeline = buildTimeline(response.t_eff_points.map((point) => ({
    timestamp: point.sounding_time,
  })))
  const byStation = new Map<string, Map<string, number>>()
  response.t_eff_points.forEach((point) => {
    if (!Number.isFinite(point.t_eff)) return
    if (!byStation.has(point.station_id)) byStation.set(point.station_id, new Map())
    byStation.get(point.station_id)!.set(dateTimeKey(point.sounding_time), Number(point.t_eff))
  })
  return {
    labels: timeline.map((entry) => entry.label),
    datetimes: timeline.map((entry) => entry.datetime),
    datasets: Array.from(byStation.entries()).map(([stationId, values]) =>
      buildAtmosphereDataset(response.station_labels[stationId] || stationId, mapTimelineValues(timeline, values), stationStyle(stationId))
    ),
  }
}

const atmosphereAdcSeries = computed(() => {
  const items: Array<{ channel: 1 | CorrectionChannel; adcKey: string; label: string }> = [
    { channel: 1, adcKey: 'adc1', label: adcLabelMap.value.adc1 || 'ADC1' },
    { channel: 2, adcKey: 'adc2', label: adcLabelMap.value.adc2 || 'ADC2' },
    { channel: 3, adcKey: 'adc3', label: adcLabelMap.value.adc3 || 'ADC3' },
  ]
  const labelCounts = new Map<string, number>()
  items.forEach((item) => labelCounts.set(item.label, (labelCounts.get(item.label) || 0) + 1))
  return items.map((item) => ({
    ...item,
    label: (labelCounts.get(item.label) || 0) > 1 ? `${item.label} ${item.adcKey.toUpperCase()}` : item.label,
  }))
})

/** Radiometer tau or PWV by time as shown now, raw or corrected. */
const atmosphereSeries = (kind: 'tau' | 'pwv', channel: 1 | CorrectionChannel) => {
  const corrected = channel !== 1 && shownCorrected.value.has(channel)
  const values = new Map<string, number>()
  atmosphereData.value?.measurement_points.forEach((point) => {
    const value = corrected ? point[`corrected_${kind}${channel}`] : point[`${kind}${channel}`]
    if (Number.isFinite(value)) values.set(dateTimeKey(point.timestamp), Number(value))
  })
  return { values, corrected }
}
const buildRadiometerDatasets = (kind: 'tau' | 'pwv', timeline: ChartTimelineEntry[]) => (
  atmosphereAdcSeries.value
    .map(({ channel, label }) => {
      const { values, corrected } = atmosphereSeries(kind, channel)
      const name = `${label} ${kind === 'tau' ? 'tau' : 'PWV'}`
      return markCorrected(buildAtmosphereDataset(name, mapTimelineValues(timeline, values), CHANNEL_STYLES[channel]), corrected)
    })
    .filter((dataset) => dataset.data.some((value: number | null) => Number.isFinite(value)))
)

// Kept apart from the datasets: the correction toggle must not rebuild thousands of time labels.
const tauTimeline = computed(() => buildTimeline(atmosphereData.value?.measurement_points || []))
const pwvTimeline = computed(() => buildTimeline([
  ...(atmosphereData.value?.measurement_points || []),
  ...(atmosphereData.value?.t_eff_points || []).map((point) => ({ timestamp: point.sounding_time })),
  ...gnssSeries.value.flatMap((series) => series.points.map((point) => ({ timestamp: point.measured_at }))),
]))

const buildTauDatasets = () => {
  const timeline = tauTimeline.value
  return {
    labels: timeline.map((entry) => entry.label),
    datetimes: timeline.map((entry) => entry.datetime),
    datasets: buildRadiometerDatasets('tau', timeline),
  }
}

const buildPwvAtmosphereDatasets = () => {
  const response = atmosphereData.value
  const timeline = pwvTimeline.value
  if (!timeline.length) return { labels: [], datetimes: [], datasets: [] }
  const radiometerDatasets = buildRadiometerDatasets('pwv', timeline)
  const byStation = new Map<string, Map<string, number>>()
  ;(response?.t_eff_points || []).forEach((point) => {
    if (!Number.isFinite(point.pwv_profile)) return
    if (!byStation.has(point.station_id)) byStation.set(point.station_id, new Map())
    byStation.get(point.station_id)!.set(dateTimeKey(point.sounding_time), Number(point.pwv_profile))
  })
  const profileDatasets = Array.from(byStation.entries()).map(([stationId, values]) => {
    const station = response?.station_labels[stationId] || stationId
    const dataset = buildAtmosphereDataset(
      t.value.series.profile(station),
      mapTimelineValues(timeline, values),
      stationStyle(stationId),
      csvSeries.profile(station),
    )
    dataset.pointRadius = 2
    return dataset
  })
  const gnssDatasets = gnssSeries.value
    .map((series, idx) => {
      const values = new Map<string, number>()
      series.points.forEach((point) => {
        if (Number.isFinite(point.pw_mm)) {
          values.set(dateTimeKey(point.measured_at), Number(point.pw_mm))
        }
      })
      const dataset = buildAtmosphereDataset(
        `${series.dataset.name} GNSS`,
        mapTimelineValues(timeline, values),
        gnssStyle(idx),
      )
      dataset.pointRadius = 2
      dataset.borderWidth = 2
      return dataset
    })
    .filter((dataset) => dataset.data.some((value: number | null) => Number.isFinite(value)))
  return {
    labels: timeline.map((entry) => entry.label),
    datetimes: timeline.map((entry) => entry.datetime),
    datasets: [...radiometerDatasets, ...profileDatasets, ...gnssDatasets],
  }
}

const countFiniteAtmosphereValues = (key: keyof AtmosphereMeasurementPoint) => {
  const points = atmosphereData.value?.measurement_points || []
  return points.reduce((count, point) => count + (Number.isFinite(point[key]) ? 1 : 0), 0)
}

const pwvRadiometerStatus = computed(() => {
  if (!atmosphereData.value?.measurement_points?.length) return ''
  const tau2 = countFiniteAtmosphereValues('tau2')
  const tau3 = countFiniteAtmosphereValues('tau3')
  const pwv2 = atmosphereSeries('pwv', 2).values.size
  const pwv3 = atmosphereSeries('pwv', 3).values.size
  if (pwv2 || pwv3) return t.value.radiometerPoints(pwv2, pwv3)
  if (countFiniteAtmosphereValues('pwv2') || countFiniteAtmosphereValues('pwv3')) {
    return t.value.noCorrectedPwv
  }
  return tau2 || tau3 ? t.value.noPwv : t.value.noTau
})

// One computed per chart: a change redraws only the charts it affects.
const measurementChart = (key: HistoryChartKey & keyof typeof texts.ru.charts, build: () => HistoryChartDefinition['datasets']) => (
  computed<HistoryChartDefinition>(() => ({
    key, title: t.value.charts[key], labels: historyLabels.value, datetimes: historyDatetimes.value, datasets: build(),
  }))
)
const measurementCharts = [
  measurementChart('temp', buildTempDatasets),
  measurementChart('adc', buildAdcDatasets),
  measurementChart('brightness', buildBrightnessDatasets),
  measurementChart('loadCheck', buildLoadCheckDatasets),
]
const measurementChartDefinitions = computed(() => measurementCharts.map((chart) => chart.value))

const teffChart = computed<HistoryChartDefinition>(() => ({
  key: 'teff', title: t.value.charts.teff, ...buildTeffDatasets(), atmosphere: true,
}))
const tauChart = computed<HistoryChartDefinition>(() => ({
  key: 'tau', title: t.value.charts.tau, ...buildTauDatasets(), atmosphere: true,
}))
const pwvChart = computed<HistoryChartDefinition>(() => ({
  key: 'pwv', title: t.value.charts.pwv, ...buildPwvAtmosphereDatasets(), atmosphere: true,
}))

watch(
  () => historyTempOptions.value.length,
  (count) => {
    historySelection.tempIndices = normalizeHistorySelection(historySelection.tempIndices, count)
  }
)

watch(
  () => [historyAutoRefresh.value, historyRefreshSec.value],
  () => {
    if (historyAutoRefresh.value) {
      startHistoryTimer()
      loadHistory()
    } else {
      stopHistoryTimer()
    }
  }
)

watch(
  () => [atmospherePrimaryStation.value, atmosphereAverage.value],
  () => {
    if (!deviceConfig.value?.atmosphere_config?.station_ids?.length) return
    if (!historyFilters.from) return
    atmosphereStatus.value = () => t.value.parametersChanged
  }
)

watch(
  () => stationSearchQuery.value,
  () => {
    if (stationSearchTimer) clearTimeout(stationSearchTimer)
    stationSearchTimer = setTimeout(() => {
      loadStationOptions()
    }, 300)
  }
)

function toggleHistoryTemp(idx: number) {
  const count = historyTempOptions.value.length
  if (historySelection.tempIndices.includes(idx)) {
    if (historySelection.tempIndices.length <= 1) {
      return
    }
    historySelection.tempIndices = historySelection.tempIndices.filter((value) => value !== idx)
  } else {
    historySelection.tempIndices = normalizeIndices([...historySelection.tempIndices, idx], count)
  }
}

function toggleAdcSeries(key: string) {
  const selected = new Set(historySelection.adcSeries)
  if (selected.has(key)) {
    selected.delete(key)
  } else {
    selected.add(key)
  }
  historySelection.adcSeries = adcSeriesOptions.value.filter((option) => selected.has(option.key)).map((option) => option.key)
}

function toggleAtmosphereStation(stationId: string) {
  const selected = new Set(configForm.atmosphere.stationIds.map((id) => id.trim()).filter(Boolean))
  if (selected.has(stationId)) {
    selected.delete(stationId)
  } else {
    selected.add(stationId)
  }
  configForm.atmosphere.stationIds = Array.from(selected)
  configDirty.value = true
}

function toggleGnssDataset(datasetId: string) {
  if (gnssSelectedIds.value.includes(datasetId)) {
    gnssSelectedIds.value = gnssSelectedIds.value.filter((item) => item !== datasetId)
  } else {
    gnssSelectedIds.value = [...gnssSelectedIds.value, datasetId]
  }
  loadGnssSeries()
}

async function loadGnssDataSets() {
  if (!deviceId.value) return
  gnssLoading.value = true
  try {
    const items = await apiFetch<GnssData[]>(`/api/devices/${deviceId.value}/gnss-data`)
    gnssDataSets.value = items || []
    const available = new Set(gnssDataSets.value.map((item) => item.id))
    const selected = gnssSelectedIds.value.filter((item) => available.has(item))
    gnssSelectedIds.value = selected.length ? selected : gnssDataSets.value.map((item) => item.id)
  } catch (e: any) {
    gnssStatus.value = () => apiErrorText(e, t.value.gnssSourcesFailed)
  } finally {
    gnssLoading.value = false
  }
}

async function loadGnssSeries() {
  if (!deviceId.value || !historyFilters.from || !historyFilters.to || !gnssSelectedIds.value.length) {
    gnssSeries.value = []
    return
  }
  const from = localInputToIso(historyFilters.from)
  const to = historyAutoRefresh.value ? new Date().toISOString() : localInputToIso(historyFilters.to)
  if (!from || !to) return
  try {
    const params = new URLSearchParams({ from, to, limit_per_dataset: '10000' })
    gnssSelectedIds.value.forEach((id) => params.append('ids', id))
    const response = await apiFetch<GnssDataSeriesResponse>(
      `/api/devices/${deviceId.value}/gnss-data/series?${params.toString()}`,
    )
    gnssSeries.value = response.items || []
    const capped = gnssSeries.value.filter((item) => item.capped).map((item) => item.dataset.name)
    if (capped.length) {
      gnssStatus.value = () => t.value.gnssCapped(capped.join(', '))
    }
  } catch (e: any) {
    gnssSeries.value = []
    gnssStatus.value = () => apiErrorText(e, t.value.gnssSeriesFailed)
  }
}

async function loadStationOptions(query = stationSearchQuery.value) {
  stationOptionsLoading.value = true
  try {
    const params = new URLSearchParams({ limit: '80', offset: '0' })
    const trimmed = query.trim()
    if (trimmed) params.set('query', trimmed)
    const res = await apiFetch<{ items: StationOption[]; total: number }>(`/api/stations?${params.toString()}`)
    stationOptions.value = (res.items || []).map((item) => ({ station_id: item.station_id, name: item.name || null }))
  } catch (e) {
    stationOptions.value = []
  } finally {
    stationOptionsLoading.value = false
  }
}

async function loadAtmosphereCoefficientDefaults() {
  if (!deviceId.value) return
  try {
    const params = new URLSearchParams()
    params.set('coefficients', JSON.stringify(buildAtmosphereCoefficientPayload()))
    const response = await apiFetch<AtmosphereCoefficientDefaults>(
      `/api/devices/${deviceId.value}/atmosphere/coefficients?${params.toString()}`,
    )
    atmosphereCoefficientDefaults.value = response
  } catch (e) {
    atmosphereCoefficientDefaults.value = null
  }
}

async function loadHistory() {
  if (!deviceId.value) return
  if (!validateHistoryDate('from') || (!historyAutoRefresh.value && !validateHistoryDate('to'))) return
  historyRequest += 1
  const request = historyRequest
  historyLoading.value = true
  const filtered = tempOutlierFilter.enabled
  historyStatus.value = () => (filtered ? t.value.loadingFiltered : t.value.loadingHistory)
  atmosphereStatus.value = null
  historyError.value = null
  try {
    const params = new URLSearchParams({
      limit: String(historyFilters.limit),
      average: atmosphereAverage.value ? 'true' : 'false',
    })
    appendTempOutlierFilterParams(params)
    params.set('coefficients', JSON.stringify(buildAtmosphereCoefficientPayload()))
    const selected = deviceConfig.value?.atmosphere_config?.station_ids || []
    const primary = atmospherePrimaryStation.value || selected[0]
    if (primary) params.set('tau_station_id', primary)
    if (historyFilters.bucketMode === 'manual') {
      const multiplier = historyFilters.bucketUnit === 'h' ? 3600 : historyFilters.bucketUnit === 'm' ? 60 : 1
      const seconds = Math.max(1, Math.floor(historyFilters.bucketValue * multiplier))
      params.set('bucket_seconds', String(seconds))
    }
    if (historyFilters.from) {
      const isoFrom = localInputToIso(historyFilters.from)
      if (isoFrom) params.set('from', isoFrom)
    }
    if (historyAutoRefresh.value) {
      params.set('to', new Date().toISOString())
    } else if (historyFilters.to) {
      const isoTo = localInputToIso(historyFilters.to)
      if (isoTo) params.set('to', isoTo)
    }
    const response = await apiFetch<DeviceHistoryResponse>(`/api/devices/${deviceId.value}/history?${params.toString()}`)
    if (request !== historyRequest) return
    historyData.value = response.points
    historyTempLabels.value = response.temp_labels || []
    historyTempAddresses.value = response.temp_addresses || []
    historyTempBindings.value = response.temp_bindings || {}
    historyBrightnessLabels.value = response.brightness_temp_labels || {}
    historyOutlierFilter.value = response.temp_outlier_filter || null
    atmosphereData.value = response.atmosphere
    historyBucketLabel.value = response.bucket_label
    historyRawCount.value = response.raw_count
    const { aggregated, points: { length: count }, raw_count: raw, bucket_label: size } = response
    historyStatus.value = () => (aggregated ? t.value.aggregated(count, raw, size) : t.value.received(count))
    void loadGnssSeries()
  } catch (e: any) {
    if (request !== historyRequest) return
    historyStatus.value = null
    historyError.value = () => apiErrorText(e, t.value.historyFailed)
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}

const startHistoryTimer = () => {
  if (historyTimer) clearInterval(historyTimer)
  historyTimer = setInterval(() => {
    if (historyLoading.value) return
    if (historyDateEditing.from || historyDateEditing.to || historyDateError.value) return
    loadHistory()
  }, Math.max(5, historyRefreshSec.value) * 1000)
}

const stopHistoryTimer = () => {
  if (historyTimer) {
    clearInterval(historyTimer)
    historyTimer = null
  }
}

const seedConfigForm = () => {
  const config = deviceConfig.value
  if (!config) return
  const atmosphere = config.atmosphere_config || {}
  configForm.atmosphere.stationIds = [...(atmosphere.station_ids || [])]
  configForm.atmosphere.altitudeM = Number.isFinite(Number(atmosphere.altitude_m)) ? Number(atmosphere.altitude_m) : 0
  configForm.atmosphere.h0M = Number.isFinite(Number(atmosphere.h0_m)) ? Number(atmosphere.h0_m) : 5300
  configForm.atmosphere.season = normalizedSeason(atmosphere.season)
  const bands = atmosphere.bands || {}
  atmosphereBandKeys.forEach((key) => {
    const defaultMode = key === 'adc2' ? '2mm' : '3mm'
    const band = (bands[key] || {}) as AtmosphereBandConfig
    configForm.atmosphere.bands[key] = {
      mode: normalizedBandMode(band.mode, defaultMode),
      alpha: finiteOrNull(band.alpha),
      beta: finiteOrNull(band.beta),
    }
  })
  atmospherePrimaryStation.value = String(atmosphere.tau_station_id || configForm.atmosphere.stationIds[0] || '')
  atmosphereAverage.value = !!atmosphere.tau_average
}

const resetConfig = () => {
  configDirty.value = false
  configStatus.value = null
  seedConfigForm()
}

const patchAtmosphereConfig = (atmosphereConfig: AtmosphereConfig) => (
  apiFetch<DeviceConfig>(`/api/devices/${deviceId.value}`, {
    method: 'PATCH',
    body: { atmosphere_config: atmosphereConfig },
  })
)

/** Saves only the switch; unsaved coefficients stay unsaved, and the other way round below. */
const saveCorrection = async () => {
  if (!deviceId.value) return
  correctionSaving.value = true
  correctionStatus.value = null
  try {
    const saved = await patchAtmosphereConfig({
      ...props.config.atmosphere_config,
      correction: { enabled: correctionEnabled.value },
    })
    emit('config-updated', saved)
    await nextTick()
    correctionStatus.value = () => t.value.correctionSaved
  } catch (e: any) {
    correctionStatus.value = () => apiErrorText(e, t.value.correctionFailed)
  } finally {
    correctionSaving.value = false
  }
}

const saveConfig = async () => {
  if (!deviceId.value) return
  configSaving.value = true
  configFailed.value = false
  configStatus.value = () => t.value.savingCoefficients
  try {
    const stationIds = configForm.atmosphere.stationIds.map((id) => id.trim()).filter(Boolean)
    const atmosphereConfig = {
      ...(props.config.atmosphere_config || {}),
      station_ids: stationIds,
      altitude_m: Math.max(0, Number(configForm.atmosphere.altitudeM) || 0),
      h0_m: Math.max(1, Number(configForm.atmosphere.h0M) || 5300),
      tau_station_id: stationIds.includes(atmospherePrimaryStation.value)
        ? atmospherePrimaryStation.value
        : (stationIds[0] || ''),
      tau_average: atmosphereAverage.value,
      ...buildAtmosphereCoefficientPayload(),
    }
    const saved = await patchAtmosphereConfig(atmosphereConfig)
    configDirty.value = false
    configStatus.value = () => t.value.coefficientsSaved
    emit('config-updated', saved)
    await loadAtmosphereCoefficientDefaults()
    await loadHistory()
  } catch (e: any) {
    configFailed.value = true
    configStatus.value = () => apiErrorText(e, t.value.coefficientsFailed)
  } finally {
    configSaving.value = false
  }
}

const initialize = async () => {
  setHistoryWindow(new Date())
  seedConfigForm()
  correctionEnabled.value = savedCorrectionEnabled.value
  loadStationOptions()
  loadAtmosphereCoefficientDefaults()
  await loadGnssDataSets()
  await loadHistory()
}

onBeforeMount(() => {
  if (!historyFilters.from || !historyFilters.to) setHistoryWindow(new Date())
})

onMounted(() => {
  void initialize()
  browserTzLabel.value = browserTimezoneLabel()
})

onBeforeUnmount(() => {
  stopHistoryTimer()
  if (stationSearchTimer) clearTimeout(stationSearchTimer)
})

onDeactivated(stopHistoryTimer)
onActivated(() => {
  if (!historyFilters.from || !historyFilters.to) setHistoryWindow(new Date())
  if (historyAutoRefresh.value) startHistoryTimer()
})

watch(
  () => props.deviceId,
  () => {
    stopHistoryTimer()
    historyRequest += 1
    historyLoading.value = false
    historyData.value = []
    atmosphereData.value = null
    correctionStatus.value = null
    gnssDataSets.value = []
    gnssSeries.value = []
    configDirty.value = false
    initialize()
  },
)

// Without the correction: saving it must not reset coefficients, station or averaging chosen but not saved.
watch(
  () => JSON.stringify({ ...props.config.atmosphere_config, correction: null }),
  () => {
    if (!configDirty.value) seedConfigForm()
  },
)

// The user may have switched it again while it was being saved.
watch(savedCorrectionEnabled, (enabled) => {
  if (!correctionSaving.value) correctionEnabled.value = enabled
})
watch(correctionEnabled, () => { correctionStatus.value = null })

watch(
  () => props.gnssRevision,
  async () => {
    await loadGnssDataSets()
    await loadGnssSeries()
  },
)

</script>

<style scoped>
.charts-card { gap: 20px; }
.coefficient-channel { display: flex; align-items: center; gap: 8px; }
.coefficient-channel::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: 3px; background: var(--band-2mm); }
.coefficient-channel.adc3::before { background: var(--band-3mm); }
</style>

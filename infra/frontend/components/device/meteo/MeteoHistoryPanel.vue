<template>
  <div class="card">
    <div class="card-head">
      <h3>{{ t.title }}</h3>
    </div>
    <div class="field-grid">
      <label class="compact">{{ t.from }}
        <input type="datetime-local" v-model="filters.from" />
      </label>
      <label class="compact">{{ t.to }}
        <input type="datetime-local" v-model="filters.to" :disabled="autoRefresh" />
      </label>
      <label class="compact">{{ t.limit }}
        <input type="number" min="100" max="10000" step="100" v-model.number="filters.limit" />
      </label>
      <label class="compact">{{ t.averaging }}
        <select v-model="filters.bucketMode">
          <option value="auto">{{ t.auto }}</option>
          <option value="manual">{{ t.manual }}</option>
        </select>
      </label>
      <label class="compact" v-if="filters.bucketMode === 'manual'">{{ t.window }}
        <span class="input-pair">
          <input type="number" min="1" step="1" v-model.number="filters.bucketValue" />
          <select v-model="filters.bucketUnit">
            <option value="s">{{ t.seconds }}</option>
            <option value="m">{{ t.minutes }}</option>
            <option value="h">{{ t.hours }}</option>
          </select>
        </span>
      </label>
    </div>
    <p class="muted" v-if="timezoneLabel">{{ t.browserTime(timezoneLabel) }}</p>
    <div class="actions">
      <button class="btn primary" type="button" @click="load" :disabled="loading">
        <span v-if="loading" class="loading-spinner" aria-hidden="true"></span>
        {{ loading ? t.loading : t.load }}
      </button>
      <button class="btn ghost" type="button" @click="downloadCsv" :disabled="!hasAnyData">{{ t.download }}</button>
      <label class="checkbox"><input type="checkbox" v-model="autoRefresh" /><span>{{ t.autoRefresh }}</span></label>
      <label class="inline-field" v-if="autoRefresh">{{ t.interval }}
        <input type="number" min="5" max="300" step="5" v-model.number="refreshSeconds" />
      </label>
      <span class="muted" v-if="status && !statusFailed" role="status">{{ status() }}</span>
      <template v-if="bucketLabel && bucketLabel !== 'raw'">
        <span class="chip subtle">{{ t.windowSize(bucketLabel) }}</span>
        <span class="chip subtle">{{ t.rawPoints(rawCount) }}</span>
      </template>
    </div>
    <UiState v-if="status && statusFailed" kind="error">{{ status() }}</UiState>
    <UiState v-else-if="loading && !hasAnyData" kind="loading">{{ t.loadingData }}</UiState>
    <UiState v-else-if="loaded && !hasAnyData" kind="empty">{{ t.empty }}</UiState>

    <div v-if="hasAnyData" class="chart-grid compact-charts">
      <div v-if="hasTemperatureHumidity" class="chart-box"><h4>{{ t.charts.temperatureHumidity }}</h4><div class="chart-body"><canvas ref="temperatureHumidityEl"></canvas></div></div>
      <div v-if="hasPressure" class="chart-box"><h4>{{ t.charts.pressure }}</h4><div class="chart-body"><canvas ref="pressureEl"></canvas></div></div>
      <div v-if="hasWind" class="chart-box"><h4>{{ t.charts.wind }}</h4><div class="chart-body"><canvas ref="windEl"></canvas></div></div>
      <div v-if="hasDirection" class="chart-box"><h4>{{ t.charts.direction }}</h4><div class="chart-body"><canvas ref="directionEl"></canvas></div></div>
      <div v-if="hasRainfall" class="chart-box"><h4>{{ t.charts.rainfall }}</h4><div class="chart-body"><canvas ref="rainfallEl"></canvas></div></div>
      <div v-if="hasLightUvi" class="chart-box"><h4>{{ t.charts.lightUvi }}</h4><div class="chart-body"><canvas ref="lightUviEl"></canvas></div></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MeteoHistoryPoint, MeteoHistoryResponse } from '~/types/device'
import type { HistoryChartDefinition } from '~/types/charts'
import { downloadCsvFile, historyChartCsvFilename, historyChartToCsv } from '~/utils/chartCsv'
import { apiErrorText } from '~/utils/apiError'
import { lineChartOptions, loadChartCtor, paintDatasets, repaintChart, type ChartTone } from '~/utils/chartTheme'
import { browserTimezoneLabel, formatChartTimestamp, localInputToIso, parseDateAny, toLocalInputValue } from '~/utils/datetime'

const props = defineProps<{ deviceId: string }>()
const { apiFetch } = useApi()
const { theme } = useTheme()
const { locale } = useLocale()
const t = useText({
  ru: {
    title: 'История метеоданных', from: 'С', to: 'По', limit: 'Лимит', averaging: 'Усреднение', auto: 'Авто', manual: 'Вручную',
    window: 'Окно', seconds: 'сек', minutes: 'мин', hours: 'ч', browserTime: (zone: string) => `Время по часам браузера: ${zone}`,
    load: 'Загрузить', loading: 'Загружаем…', download: 'Скачать CSV', autoRefresh: 'Автообновление', interval: 'Интервал, сек',
    windowSize: (size: string) => `Окно: ${size}`, rawPoints: (count: number) => `Исходно: ${count}`,
    loadingData: 'Загружаем метеоданные…', empty: 'Метеоданных за этот период нет', loadFailed: 'Не удалось загрузить историю метеоданных',
    badPeriod: 'Начало периода должно быть не позже конца',
    aggregated: (count: number, raw: number, size: string) => `Получено ${count} из ${raw} (окно ${size})`,
    received: (count: number) => `Получено точек: ${count}`,
    charts: { temperatureHumidity: 'Температура и влажность', pressure: 'Давление', wind: 'Ветер и порывы', direction: 'Направление ветра', rainfall: 'Осадки', lightUvi: 'Освещённость и УФ-индекс' },
    series: { temp_c: 'Температура, °C', humidity_pct: 'Влажность, %', pressure_hpa: 'Давление, hPa', wind_speed_ms: 'Ветер', gust_speed_ms: 'Порывы', wind_dir_deg: 'Направление', rainfall_mm: 'Осадки', light_lux: 'Освещённость', uvi: 'УФ-индекс' },
    units: { speed: 'м/с', mm: 'мм', lux: 'лк' },
  },
  en: {
    title: 'Weather history', from: 'From', to: 'To', limit: 'Point limit', averaging: 'Averaging', auto: 'Auto', manual: 'Manual',
    window: 'Window', seconds: 's', minutes: 'min', hours: 'h', browserTime: (zone: string) => `Times are in the browser time zone: ${zone}`,
    load: 'Load', loading: 'Loading…', download: 'Download CSV', autoRefresh: 'Auto-refresh', interval: 'Interval, s',
    windowSize: (size: string) => `Window: ${size}`, rawPoints: (count: number) => `Raw points: ${count}`,
    loadingData: 'Loading weather data…', empty: 'No weather data in this period', loadFailed: 'Could not load the weather history',
    badPeriod: 'The period must not start after it ends',
    aggregated: (count: number, raw: number, size: string) => `${count} of ${raw} points received (${size} window)`,
    received: (count: number) => `Points received: ${count}`,
    charts: { temperatureHumidity: 'Temperature and humidity', pressure: 'Pressure', wind: 'Wind and gusts', direction: 'Wind direction', rainfall: 'Rainfall', lightUvi: 'Illuminance and UV index' },
    series: { temp_c: 'Temperature, °C', humidity_pct: 'Humidity, %', pressure_hpa: 'Pressure, hPa', wind_speed_ms: 'Wind', gust_speed_ms: 'Gusts', wind_dir_deg: 'Direction', rainfall_mm: 'Rainfall', light_lux: 'Illuminance', uvi: 'UV index' },
    units: { speed: 'm/s', mm: 'mm', lux: 'lx' },
  },
})

const filters = reactive({ from: '', to: '', limit: 2000, bucketMode: 'auto', bucketValue: 1, bucketUnit: 'm' })
const points = ref<MeteoHistoryPoint[]>([])
const loading = ref(false)
const loaded = ref(false)
/** A function, so that the text follows a language switch. */
const status = ref<(() => string) | null>(null)
const statusFailed = ref(false)
const rawCount = ref(0)
const bucketLabel = ref('')
const autoRefresh = ref(false)
const refreshSeconds = ref(30)
const timezoneLabel = ref('')
let refreshTimer: ReturnType<typeof setInterval> | null = null
let requestVersion = 0
let ChartCtor: any = null

const temperatureHumidityEl = ref<HTMLCanvasElement | null>(null)
const pressureEl = ref<HTMLCanvasElement | null>(null)
const windEl = ref<HTMLCanvasElement | null>(null)
const directionEl = ref<HTMLCanvasElement | null>(null)
const rainfallEl = ref<HTMLCanvasElement | null>(null)
const lightUviEl = ref<HTMLCanvasElement | null>(null)
const charts: Record<string, any> = {}
const chartScales: Record<string, Record<string, any>> = {}

const finite = (value: unknown) => Number.isFinite(Number(value))
const hasField = (key: keyof MeteoHistoryPoint) => points.value.some((point) => point[key] !== null && finite(point[key]))
const hasTemperatureHumidity = computed(() => hasField('temp_c') || hasField('humidity_pct'))
const hasPressure = computed(() => hasField('pressure_hpa'))
const hasWind = computed(() => hasField('wind_speed_ms') || hasField('gust_speed_ms'))
const hasDirection = computed(() => hasField('wind_dir_deg'))
const hasRainfall = computed(() => hasField('rainfall_mm'))
const hasLightUvi = computed(() => hasField('light_lux') || hasField('uvi'))
const hasAnyData = computed(() => hasTemperatureHumidity.value || hasPressure.value || hasWind.value || hasDirection.value || hasRainfall.value || hasLightUvi.value)

const labels = () => points.value.map((point) => formatChartTimestamp(point.timestamp))
const values = (key: keyof MeteoHistoryPoint) => points.value.map((point) => point[key] !== null && finite(point[key]) ? Number(point[key]) : null)
type MeteoField = Exclude<keyof MeteoHistoryPoint, 'timestamp' | 'timestamp_ms'>
const dataset = (field: MeteoField, tone: ChartTone, axis = 'y') => ({
  label: t.value.series[field], seriesKey: field, data: values(field), tone, borderWidth: 2,
  pointRadius: 0, tension: 0.2, yAxisID: axis,
})
// The file keeps its column names in both languages: other programs find columns by name.
const CSV_COLUMNS: Array<[MeteoField, string]> = [
  ['temp_c', 'Температура, °C'], ['humidity_pct', 'Влажность, %'], ['pressure_hpa', 'Давление, hPa'],
  ['wind_speed_ms', 'Ветер, м/с'], ['gust_speed_ms', 'Порывы, м/с'], ['wind_dir_deg', 'Направление, °'],
  ['rainfall_mm', 'Осадки, мм'], ['light_lux', 'Освещённость, лк'], ['uvi', 'УФ-индекс'],
]
const csvDefinition = computed<HistoryChartDefinition>(() => {
  // A chart is shown whole when any of its fields has data, and so are its columns.
  const shown: Record<MeteoField, boolean> = {
    temp_c: hasTemperatureHumidity.value, humidity_pct: hasTemperatureHumidity.value, pressure_hpa: hasPressure.value,
    wind_speed_ms: hasWind.value, gust_speed_ms: hasWind.value, wind_dir_deg: hasDirection.value,
    rainfall_mm: hasRainfall.value, light_lux: hasLightUvi.value, uvi: hasLightUvi.value,
  }
  return {
    key: 'meteo',
    title: t.value.title,
    labels: labels(),
    datetimes: points.value.map((point) => parseDateAny(point.timestamp)?.toISOString() || point.timestamp),
    datasets: CSV_COLUMNS.filter(([field]) => shown[field]).map(([field, csvLabel]) => ({ csvLabel, data: values(field) })),
  }
})
const downloadCsv = () => {
  if (!hasAnyData.value) return
  downloadCsvFile(historyChartToCsv(csvDefinition.value), historyChartCsvFilename(csvDefinition.value))
}
const axis = (title: string, position: 'left' | 'right' = 'left', extra: Record<string, any> = {}) => ({
  type: 'linear', position, title: { display: true, text: title }, ...extra,
})
const upsertChart = (name: string, element: HTMLCanvasElement | null, datasets: any[], scales: Record<string, any>) => {
  if (!ChartCtor || !element) return
  chartScales[name] = scales
  paintDatasets(datasets)
  if (!charts[name]) {
    charts[name] = new ChartCtor(element, { type: 'line', data: { labels: labels(), datasets }, options: lineChartOptions(scales) })
  } else {
    const hidden = new Map<string, boolean>()
    charts[name].data.datasets.forEach((item: any, index: number) => {
      if (item?.seriesKey) hidden.set(item.seriesKey, !charts[name].isDatasetVisible(index))
    })
    datasets.forEach((item) => {
      if (hidden.has(item.seriesKey)) item.hidden = hidden.get(item.seriesKey)
    })
    charts[name].data.labels = labels()
    charts[name].data.datasets = datasets
    repaintChart(charts[name], lineChartOptions(scales))
  }
}

watch(theme, () => Object.entries(charts).forEach(([name, chart]) => repaintChart(chart, lineChartOptions(chartScales[name]))))

const destroyMissingCharts = () => {
  const visible: Record<string, boolean> = {
    temperatureHumidity: hasTemperatureHumidity.value, pressure: hasPressure.value, wind: hasWind.value,
    direction: hasDirection.value, rainfall: hasRainfall.value, lightUvi: hasLightUvi.value,
  }
  Object.entries(charts).forEach(([name, chart]) => {
    if (!visible[name]) { chart.destroy(); delete charts[name] }
  })
}

const render = async () => {
  if (!ChartCtor) return
  await nextTick()
  destroyMissingCharts()
  if (hasTemperatureHumidity.value) upsertChart('temperatureHumidity', temperatureHumidityEl.value, [
    dataset('temp_c', 'magenta', 'y'), dataset('humidity_pct', 'teal', 'y1'),
  ], { y: axis('°C'), y1: axis('%', 'right', { grid: { drawOnChartArea: false }, min: 0, max: 100 }) })
  if (hasPressure.value) upsertChart('pressure', pressureEl.value, [dataset('pressure_hpa', 'violet')], { y: axis('hPa') })
  if (hasWind.value) upsertChart('wind', windEl.value, [dataset('wind_speed_ms', 'teal'), dataset('gust_speed_ms', 'violet')], { y: axis(t.value.units.speed, 'left', { beginAtZero: true }) })
  if (hasDirection.value) upsertChart('direction', directionEl.value, [dataset('wind_dir_deg', 'teal')], { y: axis('°', 'left', { min: 0, max: 360, ticks: { stepSize: 90 } }) })
  if (hasRainfall.value) upsertChart('rainfall', rainfallEl.value, [dataset('rainfall_mm', 'teal')], { y: axis(t.value.units.mm, 'left', { beginAtZero: true }) })
  if (hasLightUvi.value) upsertChart('lightUvi', lightUviEl.value, [dataset('light_lux', 'olive', 'y'), dataset('uvi', 'magenta', 'y1')], { y: axis(t.value.units.lux), y1: axis('UVI', 'right', { grid: { drawOnChartArea: false }, beginAtZero: true }) })
}

watch(locale, render)

const buildParams = () => {
  const params = new URLSearchParams({ device_id: props.deviceId, limit: String(Math.max(100, Math.min(10000, filters.limit || 2000))) })
  const from = localInputToIso(filters.from)
  const to = autoRefresh.value ? new Date().toISOString() : localInputToIso(filters.to)
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (filters.bucketMode === 'manual') {
    const multiplier = filters.bucketUnit === 'h' ? 3600 : filters.bucketUnit === 'm' ? 60 : 1
    params.set('bucket_seconds', String(Math.max(1, Math.min(86400, Math.floor(filters.bucketValue * multiplier)))))
  }
  return params
}

const load = async () => {
  if (!props.deviceId) return
  const from = localInputToIso(filters.from)
  const to = autoRefresh.value ? new Date().toISOString() : localInputToIso(filters.to)
  if (!from || !to || new Date(from).getTime() > new Date(to).getTime()) {
    status.value = () => t.value.badPeriod
    statusFailed.value = true
    return
  }
  const version = ++requestVersion
  loading.value = true
  status.value = null
  statusFailed.value = false
  try {
    const response = await apiFetch<MeteoHistoryResponse>(`/api/meteo-readings?${buildParams()}`)
    if (version !== requestVersion) return
    points.value = response.points || []
    rawCount.value = response.raw_count
    bucketLabel.value = response.bucket_label
    loaded.value = true
    status.value = () => (response.aggregated
      ? t.value.aggregated(response.points.length, response.raw_count, response.bucket_label)
      : t.value.received(response.points.length))
    await render()
  } catch (error: any) {
    if (version !== requestVersion) return
    status.value = () => apiErrorText(error, t.value.loadFailed)
    statusFailed.value = true
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

const stopTimer = () => { if (refreshTimer) clearInterval(refreshTimer); refreshTimer = null }
const startTimer = () => {
  stopTimer()
  if (!autoRefresh.value) return
  refreshTimer = setInterval(load, Math.max(5, Math.min(300, refreshSeconds.value)) * 1000)
}
const destroyCharts = () => { Object.keys(charts).forEach((key) => { charts[key].destroy(); delete charts[key] }) }

watch([autoRefresh, refreshSeconds], startTimer)
watch(() => props.deviceId, () => {
  requestVersion += 1
  points.value = []
  loaded.value = false
  status.value = null
  destroyCharts()
  load()
})

onMounted(async () => {
  const end = new Date()
  filters.to = toLocalInputValue(end)
  filters.from = toLocalInputValue(new Date(end.getTime() - 24 * 60 * 60 * 1000))
  timezoneLabel.value = browserTimezoneLabel()
  ChartCtor = await loadChartCtor()
  await load()
})
onBeforeUnmount(() => { requestVersion += 1; stopTimer(); destroyCharts() })
onDeactivated(stopTimer)
onActivated(startTimer)
</script>

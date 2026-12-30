<template>
  <div class="page station-page" v-if="stationId">
    <div class="header">
      <div class="title">
        <NuxtLink :to="cabinetPath('/stations')" class="btn ghost icon" :aria-label="t.back" :title="t.back"><UiIcon name="back" /></NuxtLink>
        <div>
          <h1>{{ station?.name || t.station(stationId) }}</h1>
          <p v-if="station?.name" class="muted">{{ t.soundingStation(station.station_id) }}</p>
        </div>
      </div>
    </div>

    <UiState v-if="statusMessage" kind="error" retry @retry="loadStation">{{ statusMessage() }}</UiState>
    <UiState v-else-if="loading && !station" kind="loading">{{ t.loadingStation }}</UiState>

    <div class="station-grid">
      <form class="card" novalidate @submit.prevent="saveStation">
        <div class="card-head"><h3>{{ t.details }}</h3></div>
        <label class="form-group">{{ t.name }}
          <input type="text" v-model="editForm.name" />
        </label>
        <div class="field-row two">
          <label class="compact">{{ t.latitude }}
            <input type="number" step="0.0001" v-model.number="editForm.lat" />
          </label>
          <label class="compact">{{ t.longitude }}
            <input type="number" step="0.0001" v-model.number="editForm.lon" />
          </label>
        </div>
        <label class="form-group">{{ t.source }}
          <input type="text" v-model="editForm.src" />
        </label>
        <div class="actions">
          <button class="btn primary" type="submit">{{ t.save }}</button>
        </div>
        <p v-if="editStatus" class="note" :class="editFailed ? 'error' : 'ok'" role="status">{{ editStatus() }}</p>
      </form>

      <form class="card" novalidate @submit.prevent="startSoundingJob">
        <div class="card-head"><h3>{{ t.loadProfiles }}</h3></div>
        <div class="field-row two">
          <label class="compact">{{ t.start }}
            <input type="datetime-local" v-model="loadForm.startAt" step="10800" />
          </label>
          <label class="compact">{{ t.end }}
            <input type="datetime-local" v-model="loadForm.endAt" step="10800" />
          </label>
          <label class="compact">{{ t.step }}
            <input type="number" min="1" max="24" v-model.number="loadForm.stepHours" />
          </label>
        </div>
        <div class="actions">
          <button class="btn primary" type="submit" :disabled="jobRunning">
            <span v-if="jobRunning" class="loading-spinner" aria-hidden="true"></span>
            {{ jobRunning ? t.downloading : t.download }}
          </button>
        </div>
        <div v-if="job" class="job">
          <div class="job-line"><span>{{ jobStatusLabel(job.status) }}</span><span>{{ t.progress(job.done, job.total || 0) }}</span></div>
          <div class="progress-bar"><span class="progress-fill" :style="{ width: jobPercent + '%' }"></span></div>
          <p v-if="job.error" class="note error">{{ job.error }}</p>
        </div>
        <p v-if="jobStatus" class="note error" role="alert">{{ jobStatus() }}</p>
      </form>

      <div class="card wide">
        <div class="card-head">
          <h3>{{ t.profiles }}</h3>
          <span class="badge">{{ soundingsTotal }}</span>
        </div>
        <form class="field-actions" novalidate @submit.prevent="goSoundingsPage(1)">
          <label class="compact">{{ t.from }}
            <input type="datetime-local" v-model="filterForm.startAt" step="10800" />
          </label>
          <label class="compact">{{ t.to }}
            <input type="datetime-local" v-model="filterForm.endAt" step="10800" />
          </label>
          <button class="btn" type="submit">{{ t.show }}</button>
          <button class="btn ghost" type="button" @click="resetSoundingsFilter">{{ t.reset }}</button>
        </form>

        <div class="bulk">
          <span class="muted">{{ t.selected(selectedCount) }}</span>
          <select v-model="bulkAction" :aria-label="t.bulkAction">
            <option value="csv">{{ t.downloadCsv }}</option>
            <option value="pwv">{{ t.plotPwv }}</option>
          </select>
          <button class="btn primary sm" type="button" @click="runBulkAction" :disabled="!hydrated || selectedCount === 0 || bulkRunning">{{ t.run }}</button>
        </div>
        <div v-if="exportJob" class="job">
          <div class="job-line"><span>{{ t.exportState(jobStatusLabel(exportJob.status)) }}</span><span>{{ t.progress(exportJob.done, exportJob.total || 0) }}</span></div>
          <div class="progress-bar"><span class="progress-fill" :style="{ width: exportPercent + '%' }"></span></div>
          <div v-if="exportJob.status === 'done' && exportJob.file_name" class="actions">
            <button class="btn sm" type="button" @click="downloadExport"><UiIcon name="download" />{{ t.downloadFile(exportJob.file_name) }}</button>
          </div>
          <p v-if="exportJob.error" class="note error">{{ exportJob.error }}</p>
        </div>
        <p v-if="exportStatus" class="note error" role="alert">{{ exportStatus() }}</p>
        <p v-if="openError" class="note error" role="alert">{{ openError() }}</p>

        <UiState v-if="soundingsError" kind="error" retry @retry="loadSoundings">{{ soundingsError() }}</UiState>
        <UiState v-else-if="soundingsLoading && soundings.length === 0" kind="loading">{{ t.loadingProfiles }}</UiState>
        <UiState v-else-if="soundings.length === 0" kind="empty">{{ t.emptyProfiles }}</UiState>
        <div v-else class="table-wrap" :aria-busy="soundingsLoading">
          <table class="table soundings">
            <thead>
              <tr>
                <th class="check-cell"><input type="checkbox" :checked="allSelected" :aria-label="t.selectAll" @change="toggleSelectAll" /></th>
                <th>{{ t.time }}</th>
                <th class="num">{{ t.levels }}</th>
                <th class="station-name">{{ t.stationColumn }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in soundings" :key="item.id" :class="{ selected: selectedSounding?.id === item.id }">
                <td class="check-cell"><input type="checkbox" v-model="selectedIds" :value="item.id" :aria-label="t.select(formatUtc(item.sounding_time))" /></td>
                <td>{{ formatUtc(item.sounding_time) }}</td>
                <td class="num">{{ item.row_count }}</td>
                <td class="station-name">{{ item.station_name || '—' }}</td>
                <td class="open-cell"><button class="btn ghost sm" type="button" @click="openSounding(item.id)">{{ t.open }}</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="soundingsTotal > 0" class="pagination">
          <div class="muted">{{ t.range(rangeStart, rangeEnd, soundingsTotal) }}</div>
          <div class="pager">
            <button class="btn ghost icon sm" type="button" :aria-label="t.previousPage" :disabled="soundingsPage <= 1" @click="goSoundingsPage(soundingsPage - 1)"><UiIcon name="left" /></button>
            <span>{{ soundingsPage }} / {{ soundingsPageCount }}</span>
            <button class="btn ghost icon sm" type="button" :aria-label="t.nextPage" :disabled="soundingsPage >= soundingsPageCount" @click="goSoundingsPage(soundingsPage + 1)"><UiIcon name="right" /></button>
          </div>
        </div>
      </div>

      <div v-if="selectedSounding" ref="soundingCard" class="card wide">
        <div class="card-head">
          <h3>{{ t.profile(formatUtc(selectedSounding.sounding_time)) }}</h3>
        </div>
        <div class="table-wrap profile-rows">
          <table class="table">
            <thead>
              <tr>
                <th v-for="col in selectedSounding.columns" :key="col" class="num">{{ col }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in visibleRows" :key="idx">
                <td v-for="(cell, cidx) in row" :key="`${idx}-${cidx}`" class="num">{{ formatCell(cell) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="selectedSounding.rows.length > maxRows" class="muted">{{ t.firstRows(maxRows, selectedSounding.rows.length) }}</p>
      </div>
    </div>

    <UiModal v-if="pwvModalOpen" :title="t.pwvTitle" width="980px" @close="closePwvModal">
      <form class="field-actions" novalidate @submit.prevent="loadPwv">
        <label class="compact">{{ t.minHeight }}
          <input type="number" min="0" step="50" v-model.number="pwvMinHeight" />
        </label>
        <label class="compact">{{ t.timeShift }}
          <input type="number" min="-12" max="12" step="1" v-model.number="pwvOffsetHours" />
        </label>
        <button class="btn primary" type="submit" :disabled="!hydrated || pwvLoading">{{ t.plot }}</button>
      </form>
      <UiState v-if="pwvStatus" kind="error">{{ pwvStatus() }}</UiState>
      <UiState v-else-if="pwvLoading" kind="loading">{{ t.calculatingPwv }}</UiState>
      <UiState v-else-if="pwvItems.length === 0" kind="empty">{{ t.emptyChart }}</UiState>
      <template v-else>
        <div class="status-row">
          <span class="chip subtle">{{ station?.name || station?.station_id || stationId }}</span>
          <span class="chip subtle">{{ t.min(pwvMin) }}</span>
          <span class="chip subtle">{{ t.max(pwvMax) }}</span>
        </div>
        <div class="chart-body"><canvas ref="pwvChartCanvas"></canvas></div>
      </template>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { apiErrorText } from '~/utils/apiError'
import { downloadCsvFile } from '~/utils/chartCsv'
import { lineChartOptions, loadChartCtor, paintDatasets, repaintChart } from '~/utils/chartTheme'

definePageMeta({ layout: 'admin' })

const route = useRoute()
const { apiFetch, apiUrl } = useApi()
const { isDemo, cabinetPath } = useCabinet()
const { theme } = useTheme()
const { locale, num } = useLocale()
const t = useText({
  ru: {
    back: 'К списку станций',
    station: (id: string) => `Станция ${id}`,
    soundingStation: (id: string) => `Станция зондирования ${id}`,
    loadingStation: 'Загружаем станцию…',
    details: 'Данные станции',
    name: 'Название',
    latitude: 'Широта, °',
    longitude: 'Долгота, °',
    source: 'Источник',
    save: 'Сохранить',
    saved: 'Изменения сохранены',
    loadProfiles: 'Загрузить профили',
    start: 'Начало, UTC',
    end: 'Конец, UTC',
    step: 'Шаг, часы',
    download: 'Загрузить',
    downloading: 'Загружаем…',
    progress: (done: number, total: number) => `${done} из ${total}`,
    job: { pending: 'в очереди', running: 'выполняется', done: 'готово', failed: 'ошибка', error: 'ошибка' } as Record<string, string>,
    noDates: 'Укажите диапазон дат (UTC)',
    profiles: 'Профили',
    from: 'С, UTC',
    to: 'По, UTC',
    show: 'Показать',
    reset: 'Сбросить',
    selected: (n: number) => `Выбрано: ${n}`,
    bulkAction: 'Действие с выбранными профилями',
    downloadCsv: 'Скачать CSV',
    plotPwv: 'Построить PWV',
    run: 'Выполнить',
    exportState: (state: string) => `Экспорт: ${state}`,
    downloadFile: (name: string) => `Скачать ${name}`,
    nothingSelected: 'Выберите профили для экспорта',
    loadingProfiles: 'Загружаем профили…',
    emptyProfiles: 'Профилей за этот период нет',
    selectAll: 'Выбрать все',
    select: (time: string) => `Выбрать ${time}`,
    time: 'Время, UTC',
    levels: 'Уровней',
    stationColumn: 'Станция',
    open: 'Открыть',
    range: (from: number, to: number, total: number) => `${from}–${to} из ${total}`,
    previousPage: 'Предыдущая страница',
    nextPage: 'Следующая страница',
    profile: (time: string) => `Профиль ${time} UTC`,
    firstRows: (shown: number, total: number) => `Первые ${shown} строк из ${total}`,
    pwvTitle: 'PWV по выбранным профилям',
    minHeight: 'Мин. высота, м',
    timeShift: 'Сдвиг времени, часы',
    plot: 'Построить',
    calculatingPwv: 'Считаем PWV…',
    emptyChart: 'Графика пока нет: нажмите «Построить»',
    min: (value: string) => `Мин. ${value} мм`,
    max: (value: string) => `Макс. ${value} мм`,
    timeAxis: (zone: string) => `Время (${zone})`,
    pwvAxis: 'PWV, мм',
    millimetres: (value: string) => `${value} мм`,
    stationFailed: 'Не удалось загрузить станцию',
    saveFailed: 'Не удалось сохранить изменения',
    profilesFailed: 'Не удалось загрузить профили',
    openFailed: 'Не удалось открыть профиль',
    exportFailed: 'Не удалось запустить экспорт',
    exportStatusFailed: 'Не удалось получить статус экспорта',
    fileFailed: 'Не удалось скачать файл',
    pwvFailed: 'Не удалось рассчитать PWV',
    jobFailed: 'Не удалось запустить загрузку',
    jobStatusFailed: 'Не удалось получить статус загрузки',
  },
  en: {
    back: 'Back to stations',
    station: (id: string) => `Station ${id}`,
    soundingStation: (id: string) => `Sounding station ${id}`,
    loadingStation: 'Loading the station…',
    details: 'Station details',
    name: 'Name',
    latitude: 'Latitude, °',
    longitude: 'Longitude, °',
    source: 'Source',
    save: 'Save',
    saved: 'Changes saved',
    loadProfiles: 'Download profiles',
    start: 'Start, UTC',
    end: 'End, UTC',
    step: 'Step, hours',
    download: 'Download',
    downloading: 'Downloading…',
    progress: (done: number, total: number) => `${done} of ${total}`,
    job: { pending: 'queued', running: 'in progress', done: 'done', failed: 'failed', error: 'failed' } as Record<string, string>,
    noDates: 'Set the date range (UTC)',
    profiles: 'Profiles',
    from: 'From, UTC',
    to: 'To, UTC',
    show: 'Show',
    reset: 'Reset',
    selected: (n: number) => `Selected: ${n}`,
    bulkAction: 'Action for the selected profiles',
    downloadCsv: 'Download CSV',
    plotPwv: 'Plot PWV',
    run: 'Run',
    exportState: (state: string) => `Export: ${state}`,
    downloadFile: (name: string) => `Download ${name}`,
    nothingSelected: 'Select the profiles to export',
    loadingProfiles: 'Loading profiles…',
    emptyProfiles: 'No profiles in this period',
    selectAll: 'Select all',
    select: (time: string) => `Select ${time}`,
    time: 'Time, UTC',
    levels: 'Levels',
    stationColumn: 'Station',
    open: 'Open',
    range: (from: number, to: number, total: number) => `${from}–${to} of ${total}`,
    previousPage: 'Previous page',
    nextPage: 'Next page',
    profile: (time: string) => `Profile ${time} UTC`,
    firstRows: (shown: number, total: number) => `First ${shown} rows of ${total}`,
    pwvTitle: 'PWV from the selected profiles',
    minHeight: 'Min. height, m',
    timeShift: 'Time shift, hours',
    plot: 'Plot',
    calculatingPwv: 'Calculating PWV…',
    emptyChart: 'No chart yet: press Plot',
    min: (value: string) => `Min. ${value} mm`,
    max: (value: string) => `Max. ${value} mm`,
    timeAxis: (zone: string) => `Time (${zone})`,
    pwvAxis: 'PWV, mm',
    millimetres: (value: string) => `${value} mm`,
    stationFailed: 'Could not load the station',
    saveFailed: 'Could not save the changes',
    profilesFailed: 'Could not load profiles',
    openFailed: 'Could not open the profile',
    exportFailed: 'Could not start the export',
    exportStatusFailed: 'Could not get the export status',
    fileFailed: 'Could not download the file',
    pwvFailed: 'Could not calculate PWV',
    jobFailed: 'Could not start the download',
    jobStatusFailed: 'Could not get the download status',
  },
})
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null

const stationId = computed(() => {
  const raw = route.params.stationId
  return Array.isArray(raw) ? raw[0] : raw
})

const station = ref<any | null>(null)
useHead(() => ({ title: station.value?.name || t.value.station(stationId.value) }))
const statusMessage = ref<Message>(null)
const editStatus = ref<Message>(null)
const editFailed = ref(false)
const loading = ref(true)
const editForm = reactive({
  name: '',
  lat: null as number | null,
  lon: null as number | null,
  src: '',
})
const soundings = ref<any[]>([])
const soundingsTotal = ref(0)
const soundingsOffset = ref(0)
const soundingsLimit = ref(25)
const soundingsLoading = ref(true)
const soundingsError = ref<Message>(null)
const openError = ref<Message>(null)
const selectedSounding = ref<any | null>(null)
const soundingCard = ref<HTMLElement | null>(null)
const selectedIds = ref<string[]>([])
const bulkAction = ref('csv')
const maxRows = 200
const job = ref<any | null>(null)
const jobStatus = ref<Message>(null)
const jobTimer = ref<ReturnType<typeof setInterval> | null>(null)
const exportJob = ref<any | null>(null)
const exportStatus = ref<Message>(null)
const exportTimer = ref<ReturnType<typeof setInterval> | null>(null)
const pwvModalOpen = ref(false)
const pwvMinHeight = ref(0)
const pwvOffsetHours = ref(0)
const pwvItems = ref<any[]>([])
const pwvLoading = ref(false)
const pwvStatus = ref<Message>(null)
const pwvChartCanvas = ref<HTMLCanvasElement | null>(null)
let pwvChart: any = null
let ChartCtor: any = null
const hydrated = ref(false)
const loadForm = reactive({
  startAt: '',
  endAt: '',
  stepHours: 3,
})
const filterForm = reactive({
  startAt: '',
  endAt: '',
})

function syncForm() {
  editForm.name = station.value?.name || ''
  editForm.lat = station.value?.lat ?? null
  editForm.lon = station.value?.lon ?? null
  editForm.src = station.value?.src || ''
}

async function loadStation() {
  if (!stationId.value) return
  loading.value = true
  try {
    station.value = await apiFetch(`/api/stations/${stationId.value}`)
    statusMessage.value = null
    syncForm()
  } catch (e: any) {
    statusMessage.value = () => apiErrorText(e, t.value.stationFailed)
  } finally {
    loading.value = false
  }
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

function formatUtc(value: string) {
  const date = new Date(value)
  return date.toISOString().replace('T', ' ').slice(0, 16)
}

const soundingsPage = computed(() => Math.floor(soundingsOffset.value / soundingsLimit.value) + 1)
const soundingsPageCount = computed(() => Math.max(1, Math.ceil(soundingsTotal.value / soundingsLimit.value)))
const rangeStart = computed(() => (soundingsTotal.value === 0 ? 0 : soundingsOffset.value + 1))
const rangeEnd = computed(() => Math.min(soundingsTotal.value, soundingsOffset.value + soundings.value.length))
const jobStatusLabel = (status: string) => t.value.job[status] || status
const jobRunning = computed(() => job.value && ['pending', 'running'].includes(job.value.status))
const exportRunning = computed(() => exportJob.value && ['pending', 'running'].includes(exportJob.value.status))
const bulkRunning = computed(() => exportRunning.value || pwvLoading.value)
const jobPercent = computed(() => {
  if (!job.value || !job.value.total) return 0
  return Math.min(100, Math.round((job.value.done / job.value.total) * 100))
})
const exportPercent = computed(() => {
  if (!exportJob.value || !exportJob.value.total) return 0
  return Math.min(100, Math.round((exportJob.value.done / exportJob.value.total) * 100))
})
const selectedCount = computed(() => selectedIds.value.length)
const allSelected = computed(() => {
  if (soundings.value.length === 0) return false
  return soundings.value.every((item) => selectedIds.value.includes(item.id))
})
const visibleRows = computed(() => {
  if (!selectedSounding.value) return []
  return selectedSounding.value.rows.slice(0, maxRows)
})
const pwvMin = computed(() => {
  const values = pwvItems.value.map((item) => item.pwv).filter((v) => typeof v === 'number') as number[]
  if (!values.length) return '—'
  return num(Math.min(...values), 2)
})
const pwvMax = computed(() => {
  const values = pwvItems.value.map((item) => item.pwv).filter((v) => typeof v === 'number') as number[]
  if (!values.length) return '—'
  return num(Math.max(...values), 2)
})
const xAxisTitle = computed(() => {
  const offset = pwvOffsetHours.value || 0
  const sign = offset >= 0 ? '+' : ''
  return t.value.timeAxis(`UTC${offset ? sign + offset : ''}`)
})

function formatCell(value: any) {
  if (value == null) return ''
  if (typeof value === 'number') return value.toFixed(2)
  return String(value)
}

function formatOffset(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(pwvOffsetHours.value)) return formatUtc(value)
  const shifted = new Date(date.getTime() + pwvOffsetHours.value * 3600 * 1000)
  return shifted.toISOString().replace('T', ' ').slice(0, 16)
}

const pwvChartOptions = () => lineChartOptions(
  { y: { title: { display: true, text: t.value.pwvAxis } } },
  {
    x: { title: { display: true, text: xAxisTitle.value } },
    tooltip: {
      callbacks: {
        label: (context: any) => (typeof context.parsed.y === 'number' ? t.value.millimetres(num(context.parsed.y, 3)) : '—'),
      },
    },
  },
)

const renderPwvChart = () => {
  if (!ChartCtor || !pwvChartCanvas.value || !pwvItems.value.length) return
  const data = {
    labels: pwvItems.value.map((item) => formatOffset(item.sounding_time)),
    datasets: paintDatasets([{
      label: station.value?.name || station.value?.station_id || stationId.value || 'PWV',
      data: pwvItems.value.map((item) => (typeof item.pwv === 'number' ? item.pwv : null)),
      tone: 'teal',
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 4,
      tension: 0.25,
      spanGaps: false,
    }]),
  }
  if (!pwvChart) {
    pwvChart = new ChartCtor(pwvChartCanvas.value, { type: 'line', data, options: pwvChartOptions() })
    return
  }
  pwvChart.data = data
  repaintChart(pwvChart, pwvChartOptions())
}
watch([theme, locale], () => { if (pwvChart) repaintChart(pwvChart, pwvChartOptions()) })

const destroyPwvChart = () => {
  if (pwvChart) {
    pwvChart.destroy()
    pwvChart = null
  }
}

async function loadSoundings() {
  if (!stationId.value) return
  soundingsLoading.value = true
  try {
    const params: string[] = [`limit=${soundingsLimit.value}`, `offset=${soundingsOffset.value}`]
    const start = parseUtcInput(filterForm.startAt)
    const end = parseUtcInput(filterForm.endAt)
    if (start) params.push(`from=${encodeURIComponent(start.toISOString())}`)
    if (end) params.push(`to=${encodeURIComponent(end.toISOString())}`)
    const res = await apiFetch<any>(`/api/stations/${stationId.value}/soundings?${params.join('&')}`)
    soundings.value = res.items || []
    soundingsTotal.value = res.total || 0
    soundingsError.value = null
    syncSelection()
  } catch (e: any) {
    soundingsError.value = () => apiErrorText(e, t.value.profilesFailed)
  } finally {
    soundingsLoading.value = false
  }
}

async function openSounding(id: string) {
  openError.value = null
  try {
    selectedSounding.value = await apiFetch(`/api/stations/${stationId.value}/soundings/${id}`)
    await nextTick()
    soundingCard.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  } catch (e: any) {
    openError.value = () => apiErrorText(e, t.value.openFailed)
  }
}

function goSoundingsPage(next: number) {
  const newOffset = (next - 1) * soundingsLimit.value
  if (newOffset < 0) return
  soundingsOffset.value = newOffset
  loadSoundings()
}

function resetSoundingsFilter() {
  filterForm.startAt = ''
  filterForm.endAt = ''
  soundingsOffset.value = 0
  loadSoundings()
}

function syncSelection() {
  const available = new Set(soundings.value.map((item) => item.id))
  selectedIds.value = selectedIds.value.filter((id) => available.has(id))
}

function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.value = []
  } else {
    selectedIds.value = soundings.value.map((item) => item.id)
  }
}

async function runBulkAction() {
  if (bulkAction.value === 'csv') {
    await startExport()
    return
  }
  if (bulkAction.value === 'pwv') {
    openPwvModal()
  }
}

async function startExport() {
  if (!stationId.value) return
  exportStatus.value = null
  if (selectedIds.value.length === 0) {
    exportStatus.value = () => t.value.nothingSelected
    return
  }
  try {
    exportJob.value = await apiFetch(`/api/stations/${stationId.value}/soundings/export`, {
      method: 'POST',
      body: {
        ids: selectedIds.value,
      },
    })
    trackExportJob()
  } catch (e: any) {
    exportStatus.value = () => apiErrorText(e, t.value.exportFailed)
  }
}

async function pollExportJob() {
  if (!exportJob.value) return
  try {
    exportJob.value = await apiFetch(`/api/soundings/exports/${exportJob.value.id}`)
    if (!['pending', 'running'].includes(exportJob.value.status)) {
      stopExportPolling()
    }
  } catch (e: any) {
    exportStatus.value = () => apiErrorText(e, t.value.exportStatusFailed)
    stopExportPolling()
  }
}

function trackExportJob() {
  stopExportPolling()
  exportTimer.value = setInterval(pollExportJob, 2000)
}

function stopExportPolling() {
  if (exportTimer.value) {
    clearInterval(exportTimer.value)
    exportTimer.value = null
  }
}

async function downloadExport() {
  if (!exportJob.value) return
  const path = `/api/soundings/exports/${exportJob.value.id}/download`
  if (isDemo) {
    // There is no server behind the demo to download from.
    try {
      downloadCsvFile(await apiFetch<string>(path), exportJob.value.file_name)
    } catch (e: any) {
      exportStatus.value = () => apiErrorText(e, t.value.fileFailed)
      return
    }
  } else {
    window.location.href = apiUrl(path)
  }
  exportJob.value.file_name = null
}

function openPwvModal() {
  pwvModalOpen.value = true
  pwvStatus.value = null
  pwvItems.value = []
}

function closePwvModal() {
  pwvModalOpen.value = false
  destroyPwvChart()
}

async function loadPwv() {
  if (!stationId.value) return
  pwvStatus.value = null
  pwvLoading.value = true
  try {
    const res = await apiFetch<any>(`/api/stations/${stationId.value}/soundings/pwv`, {
      method: 'POST',
      body: {
        ids: selectedIds.value,
        min_height: pwvMinHeight.value || 0,
      },
    })
    pwvItems.value = res.items || []
  } catch (e: any) {
    pwvStatus.value = () => apiErrorText(e, t.value.pwvFailed)
  } finally {
    pwvLoading.value = false
  }
  if (pwvItems.value.length > 0) {
    await nextTick()
    renderPwvChart()
  }
}

async function startSoundingJob() {
  if (!stationId.value) return
  jobStatus.value = null
  const startAt = parseUtcInput(loadForm.startAt)
  const endAt = parseUtcInput(loadForm.endAt)
  if (!startAt || !endAt) {
    jobStatus.value = () => t.value.noDates
    return
  }
  try {
    job.value = await apiFetch(`/api/stations/${stationId.value}/soundings/load`, {
      method: 'POST',
      body: {
        start_at: startAt.toISOString(),
        end_at: endAt.toISOString(),
        step_hours: loadForm.stepHours,
      },
    })
    trackJob()
  } catch (e: any) {
    jobStatus.value = () => apiErrorText(e, t.value.jobFailed)
  }
}

async function pollJob() {
  if (!job.value) return
  try {
    job.value = await apiFetch(`/api/soundings/jobs/${job.value.id}`)
    if (!['pending', 'running'].includes(job.value.status)) {
      stopJobPolling()
      await loadSoundings()
    }
  } catch (e: any) {
    jobStatus.value = () => apiErrorText(e, t.value.jobStatusFailed)
    stopJobPolling()
  }
}

function trackJob() {
  stopJobPolling()
  jobTimer.value = setInterval(pollJob, 2000)
}

function stopJobPolling() {
  if (jobTimer.value) {
    clearInterval(jobTimer.value)
    jobTimer.value = null
  }
}

async function saveStation() {
  if (!stationId.value) return
  editStatus.value = null
  try {
    const payload: any = {}
    if (editForm.name.trim()) payload.name = editForm.name.trim()
    if (editForm.lat != null) payload.lat = editForm.lat
    if (editForm.lon != null) payload.lon = editForm.lon
    if (editForm.src.trim()) payload.src = editForm.src.trim()
    station.value = await apiFetch(`/api/stations/${stationId.value}`, {
      method: 'PATCH',
      body: payload,
    })
    editFailed.value = false
    editStatus.value = () => t.value.saved
    syncForm()
  } catch (e: any) {
    editFailed.value = true
    editStatus.value = () => apiErrorText(e, t.value.saveFailed)
  }
}

onMounted(() => {
  hydrated.value = true
  loadStation()
  const now = new Date()
  const start = new Date(now.getTime() - 24 * 3600 * 1000)
  loadForm.startAt = toUtcInputValue(start)
  loadForm.endAt = toUtcInputValue(now)
  filterForm.startAt = ''
  filterForm.endAt = ''
  loadSoundings()
  loadChartCtor().then((ctor) => { ChartCtor = ctor; renderPwvChart() })
})

onBeforeUnmount(() => {
  stopJobPolling()
  stopExportPolling()
  destroyPwvChart()
})

watch(
  () => [pwvOffsetHours.value, pwvModalOpen.value, pwvItems.value.length, pwvLoading.value, station.value?.name],
  () => {
    if (!pwvModalOpen.value || pwvLoading.value || pwvItems.value.length === 0) {
      destroyPwvChart()
      return
    }
    nextTick().then(() => renderPwvChart())
  },
  { flush: 'post' }
)
</script>

<style scoped>
.station-page { max-width: 1280px; container-type: inline-size; }
.title { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.title .btn { margin: -3px 0 0 -10px; }
.station-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.wide { grid-column: 1 / -1; }
.field-row.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.job { display: flex; flex-direction: column; gap: 8px; }
.job .btn { overflow-wrap: anywhere; }
.job-line { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; font-variant-numeric: tabular-nums; }
.job-line > :first-child::first-letter { text-transform: uppercase; }
.bulk { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; background: var(--surface-2); border-radius: var(--radius-sm); }
.bulk .muted { flex: 1 0 100px; }
.bulk select { width: auto; min-height: 32px; padding-block: 4px; }
.num { text-align: right; }
.check-cell { width: 34px; line-height: 0; }
.soundings td:not(.station-name) { white-space: nowrap; }
.soundings .open-cell { width: 1%; }
.soundings .num { width: 90px; }
.station-name { padding-left: 28px !important; }
tr.selected td { background: var(--accent-soft); }
.profile-rows { max-height: 480px; overflow: auto; }
.profile-rows th { position: sticky; top: 0; background: var(--surface); }
@container (max-width: 760px) {
  .station-grid { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 480px) {
  .station-name { display: none; }
  .soundings .num { width: auto; }
  .soundings :is(th, td) { padding-inline: 6px; }
  .soundings td:not(.station-name) { white-space: normal; }
  .field-row.two { grid-template-columns: minmax(0, 1fr); }
}
</style>

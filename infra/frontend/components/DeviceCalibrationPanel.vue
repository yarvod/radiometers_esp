<template>
  <div class="card">
    <div class="card-head">
      <h3>{{ t.title }}</h3>
      <span class="badge">{{ total }}</span>
      <button class="btn primary" type="button" :disabled="logging" @click="openCreate"><UiIcon name="plus" />{{ t.create }}</button>
    </div>
    <p v-if="logging" class="note warn">{{ t.recordingNote }}</p>
    <p v-if="status && !statusFailed" class="note ok" role="status">{{ status() }}</p>
    <UiState v-if="status && statusFailed" kind="error" retry @retry="loadCalibrations">{{ status() }}</UiState>
    <UiState v-if="loading && calibrations.length === 0" kind="loading">{{ t.loading }}</UiState>
    <UiState v-else-if="!statusFailed && calibrations.length === 0" kind="empty">{{ t.empty }}</UiState>

    <div v-if="calibrations.length" class="table-wrap" :aria-busy="loading">
      <table class="table stack calibrations">
        <thead>
          <tr>
            <th>{{ t.date }}</th>
            <th>{{ t.loads }}</th>
            <th v-for="channel in channels" :key="channel.key">{{ channel.label }}</th>
            <th>{{ t.receivers }}</th>
            <th>{{ t.comment }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in calibrations" :key="item.id">
            <td :data-label="t.date" class="nowrap">{{ formatDate(item.created_at) }}</td>
            <td :data-label="t.loads" class="nowrap">{{ fmt(item.t_black_body_1, 2) }} / {{ fmt(item.t_black_body_2, 2) }}</td>
            <td v-for="channel in channels" :key="channel.key" :data-label="channel.label">
              <dl class="coefficients">
                <dt>k</dt><dd>{{ fmt(item[`${channel.key}_slope`], 6) }}</dd>
                <dt>b</dt><dd>{{ fmt(item[`${channel.key}_intercept`], 3) }}</dd>
                <dt>{{ t.noise }}</dt><dd>{{ fmt(item[`${channel.key}_noise_temp`], 1) }} K</dd>
              </dl>
            </td>
            <td :data-label="t.receivers" class="nowrap">{{ fmt(item.t_adc1, 1) }} / {{ fmt(item.t_adc2, 1) }} / {{ fmt(item.t_adc3, 1) }}</td>
            <td :data-label="t.comment" class="comment">{{ item.comment || '—' }}</td>
            <td>
              <div class="row-actions">
                <button class="btn ghost sm" type="button" @click="openEdit(item)">{{ t.edit }}</button>
                <button class="btn danger ghost sm" type="button" @click="deleteCalibration(item)" :disabled="deletingId === item.id">{{ t.remove }}</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="total > 0" class="pagination">
      <button class="btn ghost sm" type="button" @click="loadCalibrations" :disabled="loading"><UiIcon name="refresh" />{{ t.refresh }}</button>
      <div class="pager">
        <button class="btn ghost icon sm" type="button" :aria-label="t.previous" :disabled="page <= 1 || loading" @click="goPage(page - 1)"><UiIcon name="left" /></button>
        <span>{{ page }} / {{ pageCount }}</span>
        <button class="btn ghost icon sm" type="button" :aria-label="t.next" :disabled="page >= pageCount || loading" @click="goPage(page + 1)"><UiIcon name="right" /></button>
      </div>
    </div>

    <UiModal v-if="modalOpen" :title="editingId ? t.editTitle : t.create" width="960px" :locked="isSampling" @close="closeCreate">
      <div class="field-grid temps">
        <label class="compact">{{ t.duration }}
          <input type="number" min="1" max="120" step="1" v-model.number="form.durationSec" />
        </label>
        <label v-for="channel in channels" :key="channel.key" class="compact">T {{ channel.label }}, °C
          <input type="number" step="0.1" v-model.number="form[`t_${channel.key}`]" />
        </label>
        <button class="btn" type="button" @click="applyBoundRadiometerTemps">{{ t.fromSensors }}</button>
      </div>
      <ul class="bound muted">
        <li v-for="channel in channels" :key="channel.key">{{ boundTempText(`radiometer_${channel.key}`, channel.label) }}</li>
        <li>{{ boundTempText('calibration_load', t.warmLoad) }}</li>
      </ul>

      <div class="loads">
        <section v-for="load in loads" :key="load.phase" class="control-group">
          <div class="card-head">
            <h4>{{ t.loadTitle(load.phase) }}</h4>
            <span class="badge">{{ t.sampleCount(load.count) }}</span>
          </div>
          <label class="form-group">{{ t.blackbody }}
            <input type="number" step="0.01" v-model.number="form[load.field]" />
          </label>
          <div class="actions">
            <button class="btn primary" type="button" :disabled="logging || isSampling" @click="startSample(load.phase)">
              <span v-if="samplingPhase === load.phase" class="loading-spinner" aria-hidden="true"></span>
              {{ samplingPhase === load.phase ? t.measuring : t.start }}
            </button>
            <button class="btn" type="button" :disabled="samplingPhase !== load.phase" @click="stopSample">{{ t.stop }}</button>
            <button v-if="load.phase === 2" class="btn ghost" type="button" @click="applyBoundLoadTemp">{{ t.loadFromSensor }}</button>
          </div>
          <dl class="readout">
            <div v-for="channel in channels" :key="channel.key"><dt>{{ channel.label }}</dt><dd>{{ fmt(load.average[channel.key], 6) }} {{ t.volt }}</dd></div>
          </dl>
        </section>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>{{ t.channel }}</th><th class="num">k</th><th class="num">b</th><th class="num">{{ t.noise }}, K</th></tr></thead>
          <tbody>
            <tr v-for="channel in channels" :key="channel.key">
              <td>{{ channel.label }}</td>
              <td class="num">{{ fmt(coefficients[channel.key].slope, 6) }}</td>
              <td class="num">{{ fmt(coefficients[channel.key].intercept, 3) }}</td>
              <td class="num">{{ fmt(coefficients[channel.key].noiseTemp, 1) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <label class="form-group">{{ t.comment }}
        <textarea v-model="form.comment" rows="2"></textarea>
      </label>

      <p v-if="modalStatus" :class="modalFailed ? 'note error' : 'note'" role="status">{{ modalStatus() }}</p>
      <div class="actions">
        <button class="btn primary" type="button" :disabled="saving || isSampling" @click="saveCalibration">{{ saving ? t.saving : t.save }}</button>
        <span class="muted" v-if="!modalStatus && saveBlockReason">{{ saveBlockReason }}</span>
      </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { useDevicesStore } from '~/stores/devices'
import { apiErrorText } from '~/utils/apiError'

type Calibration = {
  id: string
  device_id: string
  created_at: string
  t_black_body_1: number
  t_black_body_2: number
  adc1_1: number | null
  adc2_1: number | null
  adc3_1: number | null
  adc1_2: number | null
  adc2_2: number | null
  adc3_2: number | null
  t_adc1: number
  t_adc2: number
  t_adc3: number
  adc1_slope: number | null
  adc2_slope: number | null
  adc3_slope: number | null
  adc1_intercept: number | null
  adc2_intercept: number | null
  adc3_intercept: number | null
  adc1_noise_temp: number | null
  adc2_noise_temp: number | null
  adc3_noise_temp: number | null
  comment: string | null
}

type CalibrationsResponse = {
  items: Calibration[]
  total: number
  limit: number
  offset: number
}

type AdcSample = {
  adc1: number | null
  adc2: number | null
  adc3: number | null
}

type TempSensorEntry = {
  key: string
  label: string
  value: number | string | null
  address: string
}

const props = defineProps<{
  deviceId: string
  logging: boolean
  adcLabels: Record<string, string>
  tempBindings?: Record<string, string>
  tempSensors?: TempSensorEntry[]
}>()

const { apiFetch } = useApi()
const t = useText({
  ru: {
    title: 'Калибровки по двум нагрузкам', create: 'Новая калибровка', editTitle: 'Изменить калибровку',
    recordingNote: 'Идёт запись измерений. Остановите её на вкладке «Управление», чтобы сделать калибровку.',
    stopRecording: 'Остановите запись измерений перед калибровкой',
    loading: 'Загружаем калибровки…', loadFailed: 'Не удалось загрузить калибровки', empty: 'Калибровок пока нет',
    date: 'Дата', loads: 'Нагрузки, K', receivers: 'Приёмники, °C', comment: 'Комментарий', noise: 'Tш', channel: 'Канал',
    edit: 'Изменить', remove: 'Удалить', refresh: 'Обновить', previous: 'Предыдущая страница', next: 'Следующая страница',
    duration: 'Время замера, с', fromSensors: 'Взять с датчиков', warmLoad: 'Тёплая нагрузка',
    loadTitle: (phase: number) => `Нагрузка ${phase}`, sampleCount: (count: number) => `Замеров: ${count}`, blackbody: 'Температура чёрного тела, K',
    start: 'Начать', measuring: 'Измеряем…', stop: 'Стоп', loadFromSensor: 'Взять T с датчика', volt: 'В',
    save: 'Сохранить', saving: 'Сохраняем…',
    sensorNotSet: (label: string) => `${label}: датчик не задан`, sensorNoData: (label: string, sensor: string) => `${label}: ${sensor}, нет данных`,
    loadSensorMissing: 'Датчик тёплой нагрузки не задан, или от него нет данных',
    measureFirst: (phase: number) => `Сначала измерьте нагрузку ${phase}`, badTemperatures: 'Проверьте температуры: во всех полях должны быть числа',
    samePoints: 'Ни в одном канале нет двух разных точек',
    measuringLoad: (phase: number) => `Измеряем нагрузку ${phase}…`, noAnswer: 'Прибор не ответил',
    stopped: (phase: number, count: number) => `Нагрузка ${phase}: измерение остановлено, замеров ${count}`,
    finished: (phase: number, count: number) => `Нагрузка ${phase}: измерение закончено, замеров ${count}`,
    updated: 'Калибровка обновлена.', saved: 'Калибровка сохранена.', skipped: (channels: string) => ` Пропущено: ${channels}`, saveFailed: 'Не удалось сохранить калибровку',
    confirmRemove: (date: string) => `Удалить калибровку от ${date}?`, removed: 'Калибровка удалена', removeFailed: 'Не удалось удалить калибровку',
  },
  en: {
    title: 'Two-load calibrations', create: 'New calibration', editTitle: 'Edit calibration',
    recordingNote: 'Recording is running. Stop it on the Control tab to calibrate.',
    stopRecording: 'Stop the recording before calibrating',
    loading: 'Loading calibrations…', loadFailed: 'Could not load the calibrations', empty: 'No calibrations yet',
    date: 'Date', loads: 'Loads, K', receivers: 'Receivers, °C', comment: 'Comment', noise: 'Trx', channel: 'Channel',
    edit: 'Edit', remove: 'Delete', refresh: 'Refresh', previous: 'Previous page', next: 'Next page',
    duration: 'Sampling time, s', fromSensors: 'Read from sensors', warmLoad: 'Warm load',
    loadTitle: (phase: number) => `Load ${phase}`, sampleCount: (count: number) => `Samples: ${count}`, blackbody: 'Blackbody temperature, K',
    start: 'Start', measuring: 'Measuring…', stop: 'Stop', loadFromSensor: 'Read T from sensor', volt: 'V',
    save: 'Save', saving: 'Saving…',
    sensorNotSet: (label: string) => `${label}: no sensor set`, sensorNoData: (label: string, sensor: string) => `${label}: ${sensor}, no data`,
    loadSensorMissing: 'The warm load sensor is not set or sends no data',
    measureFirst: (phase: number) => `Measure load ${phase} first`, badTemperatures: 'Check the temperatures: every field needs a number',
    samePoints: 'No channel has two different points',
    measuringLoad: (phase: number) => `Measuring load ${phase}…`, noAnswer: 'The instrument did not respond',
    stopped: (phase: number, count: number) => `Load ${phase}: measurement stopped, samples: ${count}`,
    finished: (phase: number, count: number) => `Load ${phase}: measurement finished, samples: ${count}`,
    updated: 'Calibration updated.', saved: 'Calibration saved.', skipped: (channels: string) => ` Skipped: ${channels}`, saveFailed: 'Could not save the calibration',
    confirmRemove: (date: string) => `Delete the calibration of ${date}?`, removed: 'Calibration deleted', removeFailed: 'Could not delete the calibration',
  },
})
const store = useDevicesStore()
const nuxtApp = useNuxtApp()

const calibrations = ref<Calibration[]>([])
const loading = ref(false)
const saving = ref(false)
const deletingId = ref('')
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const status = ref<Message>(null)
const statusFailed = ref(false)
const modalStatus = ref<Message>(null)
const modalFailed = ref(false)
const say = (text: Message, failed = false) => { status.value = text; statusFailed.value = failed }
const sayInModal = (text: Message, failed = false) => { modalStatus.value = text; modalFailed.value = failed }
const modalOpen = ref(false)
const editingId = ref('')
const page = ref(1)
const limit = 10
const total = ref(0)
const samplingPhase = ref<1 | 2 | null>(null)
let samplingRunId = 0
const samples1 = ref<AdcSample[]>([])
const samples2 = ref<AdcSample[]>([])

const form = reactive({
  durationSec: 10,
  t_black_body_1: 77,
  t_black_body_2: 300,
  t_adc1: 25,
  t_adc2: 25,
  t_adc3: 25,
  comment: '',
})

const resetForm = () => {
  form.durationSec = 10
  form.t_black_body_1 = 77
  form.t_black_body_2 = 300
  form.t_adc1 = 25
  form.t_adc2 = 25
  form.t_adc3 = 25
  form.comment = ''
  samples1.value = []
  samples2.value = []
  applyBoundRadiometerTemps()
}

const isSampling = computed(() => samplingPhase.value !== null)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const adcLabel = (key: string, fallback: string) => props.adcLabels?.[key] || fallback
type ChannelKey = keyof AdcSample
const channels = computed<Array<{ key: ChannelKey; label: string }>>(() => [
  { key: 'adc1', label: adcLabel('adc1', 'ADC1') },
  { key: 'adc2', label: adcLabel('adc2', 'ADC2') },
  { key: 'adc3', label: adcLabel('adc3', 'ADC3') },
])
const loads = computed(() => [
  { phase: 1 as const, field: 't_black_body_1' as const, count: samples1.value.length, average: avg1.value },
  { phase: 2 as const, field: 't_black_body_2' as const, count: samples2.value.length, average: avg2.value },
])
const tempByAddress = computed(() => {
  const result = new Map<string, TempSensorEntry>()
  ;(props.tempSensors || []).forEach((sensor) => {
    if (sensor.address) result.set(sensor.address, sensor)
  })
  return result
})
const boundTempC = (role: string) => {
  const address = props.tempBindings?.[role] || ''
  const sensor = address ? tempByAddress.value.get(address) : null
  const value = sensor ? Number(sensor.value) : Number.NaN
  return Number.isFinite(value) ? value : null
}
const boundTempText = (role: string, label: string) => {
  const address = props.tempBindings?.[role] || ''
  if (!address) return t.value.sensorNotSet(label)
  const sensor = tempByAddress.value.get(address)
  const value = boundTempC(role)
  if (value === null) return t.value.sensorNoData(label, sensor?.label || address)
  return `${label}: ${sensor?.label || address} ${value.toFixed(1)} °C`
}
const applyBoundRadiometerTemps = () => {
  const adc1 = boundTempC('radiometer_adc1')
  const adc2 = boundTempC('radiometer_adc2')
  const adc3 = boundTempC('radiometer_adc3')
  if (adc1 !== null) form.t_adc1 = Number(adc1.toFixed(1))
  if (adc2 !== null) form.t_adc2 = Number(adc2.toFixed(1))
  if (adc3 !== null) form.t_adc3 = Number(adc3.toFixed(1))
}
const applyBoundLoadTemp = () => {
  const loadC = boundTempC('calibration_load')
  if (loadC === null) {
    sayInModal(() => t.value.loadSensorMissing, true)
    return
  }
  const loadK = Number((loadC + 273.15).toFixed(2))
  form.t_black_body_2 = loadK
}

const fmt = (value: number | null | undefined, digits = 3) => {
  if (!Number.isFinite(value)) return '—'
  return Number(value).toFixed(digits)
}

const formatDate = (value: string) => {
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return value
  return dt.toLocaleString(currentFormat())
}

const average = (samples: AdcSample[]) => {
  if (!samples.length) return { adc1: null, adc2: null, adc3: null }
  const avgChannel = (key: keyof AdcSample) => {
    const values = samples
      .map((sample) => sample[key])
      .filter((value): value is number => Number.isFinite(value))
    if (!values.length) return null
    return values.reduce((sum, value) => sum + value, 0) / values.length
  }
  return {
    adc1: avgChannel('adc1'),
    adc2: avgChannel('adc2'),
    adc3: avgChannel('adc3'),
  }
}

const coefficient = (t1: number, t2: number, adcA: number | null, adcB: number | null) => {
  if (!Number.isFinite(t1) || !Number.isFinite(t2) || !Number.isFinite(adcA) || !Number.isFinite(adcB)) {
    return { slope: null, intercept: null, noiseTemp: null }
  }
  const denominator = Number(adcB) - Number(adcA)
  if (Math.abs(denominator) < 1e-12) return { slope: null, intercept: null, noiseTemp: null }
  const slope = (t2 - t1) / denominator
  const intercept = t1 - slope * Number(adcA)
  const hot = t1 >= t2
    ? { temp: t1, adc: Number(adcA), coldTemp: t2, coldAdc: Number(adcB) }
    : { temp: t2, adc: Number(adcB), coldTemp: t1, coldAdc: Number(adcA) }
  const yFactor = Math.abs(hot.coldAdc) >= 1e-12 ? hot.adc / hot.coldAdc : Number.NaN
  const noiseTemp = Number.isFinite(yFactor) && Math.abs(yFactor - 1) >= 1e-12
    ? (hot.temp - hot.coldTemp * yFactor) / (yFactor - 1)
    : null
  return { slope, intercept, noiseTemp }
}

const avg1 = computed(() => average(samples1.value))
const avg2 = computed(() => average(samples2.value))
const coefficients = computed(() => ({
  adc1: coefficient(form.t_black_body_1, form.t_black_body_2, avg1.value.adc1, avg2.value.adc1),
  adc2: coefficient(form.t_black_body_1, form.t_black_body_2, avg1.value.adc2, avg2.value.adc2),
  adc3: coefficient(form.t_black_body_1, form.t_black_body_2, avg1.value.adc3, avg2.value.adc3),
}))

const canSave = computed(() => {
  return !saveBlockReason.value
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const saveBlockReason = computed(() => {
  if (samples1.value.length === 0) return t.value.measureFirst(1)
  if (samples2.value.length === 0) return t.value.measureFirst(2)
  if (![form.t_black_body_1, form.t_black_body_2, form.t_adc1, form.t_adc2, form.t_adc3].every(Number.isFinite)) {
    return t.value.badTemperatures
  }
  if (![coefficients.value.adc1.slope, coefficients.value.adc2.slope, coefficients.value.adc3.slope].some(Number.isFinite)) {
    return t.value.samePoints
  }
  return ''
})

const skippedChannels = computed(() => {
  const skipped: string[] = []
  if (!Number.isFinite(coefficients.value.adc1.slope)) skipped.push(adcLabel('adc1', 'ADC1'))
  if (!Number.isFinite(coefficients.value.adc2.slope)) skipped.push(adcLabel('adc2', 'ADC2'))
  if (!Number.isFinite(coefficients.value.adc3.slope)) skipped.push(adcLabel('adc3', 'ADC3'))
  return skipped
})

const nullableNumber = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

const currentSample = (snapshot?: any) => {
  const state = snapshot || store.devices.get(props.deviceId)?.state || {}
  const adc1 = nullableNumber(state.voltage1 ?? state.adc1)
  const adc2 = nullableNumber(state.voltage2 ?? state.adc2)
  const adc3 = nullableNumber(state.voltage3 ?? state.adc3)
  if (![adc1, adc2, adc3].some(Number.isFinite)) return null
  return { adc1, adc2, adc3 }
}

const loadCalibrations = async () => {
  if (!props.deviceId) return
  loading.value = true
  if (statusFailed.value) say(null)
  try {
    const offset = (page.value - 1) * limit
    const res = await apiFetch<CalibrationsResponse>(`/api/devices/${props.deviceId}/calibrations?limit=${limit}&offset=${offset}`)
    calibrations.value = res.items
    total.value = res.total
  } catch (e: any) {
    say(() => apiErrorText(e, t.value.loadFailed), true)
  } finally {
    loading.value = false
  }
}

const goPage = (nextPage: number) => {
  page.value = Math.min(Math.max(1, nextPage), pageCount.value)
  loadCalibrations()
}

const openCreate = () => {
  if (props.logging) {
    say(() => t.value.stopRecording, true)
    return
  }
  editingId.value = ''
  resetForm()
  modalOpen.value = true
  sayInModal(null)
}

const openEdit = (item: Calibration) => {
  editingId.value = item.id
  form.durationSec = 10
  form.t_black_body_1 = item.t_black_body_1
  form.t_black_body_2 = item.t_black_body_2
  form.t_adc1 = item.t_adc1
  form.t_adc2 = item.t_adc2
  form.t_adc3 = item.t_adc3
  form.comment = item.comment || ''
  samples1.value = [{ adc1: item.adc1_1, adc2: item.adc2_1, adc3: item.adc3_1 }]
  samples2.value = [{ adc1: item.adc1_2, adc2: item.adc2_2, adc3: item.adc3_2 }]
  modalOpen.value = true
  sayInModal(null)
}

const closeCreate = () => {
  if (isSampling.value) return
  modalOpen.value = false
}

const startSample = async (phase: 1 | 2) => {
  if (props.logging) {
    sayInModal(() => t.value.stopRecording, true)
    return
  }
  if (isSampling.value) return
  if (phase === 1) samples1.value = []
  if (phase === 2) samples2.value = []
  applyBoundRadiometerTemps()
  if (phase === 2) applyBoundLoadTemp()
  const target = phase === 1 ? samples1 : samples2
  const durationMs = Math.max(1, Number(form.durationSec) || 1) * 1000
  const intervalMs = 500
  const startedAt = Date.now()
  const runId = ++samplingRunId
  samplingPhase.value = phase
  sayInModal(() => t.value.measuringLoad(phase))

  while (samplingRunId === runId && samplingPhase.value === phase && Date.now() - startedAt < durationMs) {
    try {
      const snapshot = await store.getState(nuxtApp.$mqtt, props.deviceId)
      if (samplingRunId !== runId || samplingPhase.value !== phase) break
      if (!snapshot) {
        // Older firmware answers get_state without resp.data and publishes the
        // snapshot on the separate state topic. Give that message a short time
        // to arrive, then read the latest Pinia state.
        await sleep(250)
      }
      const sample = currentSample(snapshot)
      if (sample) target.value.push(sample)
    } catch (e: any) {
      sayInModal(() => e?.message || t.value.noAnswer, true)
    }
    await sleep(intervalMs)
  }

  if (samplingRunId !== runId || samplingPhase.value !== phase) {
    const count = target.value.length
    sayInModal(() => t.value.stopped(phase, count))
    return
  }
  samplingPhase.value = null
  const count = target.value.length
  sayInModal(() => t.value.finished(phase, count))
}

const stopSample = () => {
  samplingRunId += 1
  samplingPhase.value = null
}

const saveCalibration = async () => {
  if (!canSave.value) {
    sayInModal(() => saveBlockReason.value, true)
    return
  }
  saving.value = true
  sayInModal(null)
  try {
    const url = editingId.value
      ? `/api/devices/${props.deviceId}/calibrations/${editingId.value}`
      : `/api/devices/${props.deviceId}/calibrations`
    const body = {
      t_black_body_1: form.t_black_body_1,
      t_black_body_2: form.t_black_body_2,
      adc1_1: avg1.value.adc1,
      adc2_1: avg1.value.adc2,
      adc3_1: avg1.value.adc3,
      adc1_2: avg2.value.adc1,
      adc2_2: avg2.value.adc2,
      adc3_2: avg2.value.adc3,
      t_adc1: form.t_adc1,
      t_adc2: form.t_adc2,
      t_adc3: form.t_adc3,
      comment: form.comment,
    }
    console.info('Saving calibration', { url, body, skippedChannels: skippedChannels.value })
    await apiFetch<Calibration>(url, {
      method: editingId.value ? 'PATCH' : 'POST',
      body,
    })
    modalOpen.value = false
    const edited = !!editingId.value
    const skipped = skippedChannels.value.join(', ')
    say(() => (edited ? t.value.updated : t.value.saved) + (skipped ? t.value.skipped(skipped) : ''))
    page.value = 1
    await loadCalibrations()
  } catch (e: any) {
    console.error('Calibration save failed', e)
    sayInModal(() => apiErrorText(e, t.value.saveFailed), true)
  } finally {
    saving.value = false
  }
}

const deleteCalibration = async (item: Calibration) => {
  const confirmed = window.confirm(t.value.confirmRemove(formatDate(item.created_at)))
  if (!confirmed) return
  deletingId.value = item.id
  try {
    await apiFetch(`/api/devices/${props.deviceId}/calibrations/${item.id}`, {
      method: 'DELETE',
    })
    say(() => t.value.removed)
    if (calibrations.value.length === 1 && page.value > 1) {
      page.value -= 1
    }
    await loadCalibrations()
  } catch (e: any) {
    say(() => apiErrorText(e, t.value.removeFailed), true)
  } finally {
    deletingId.value = ''
  }
}

watch(
  () => props.deviceId,
  () => {
    say(null)
    page.value = 1
    loadCalibrations()
  },
  { immediate: true }
)
onDeactivated(stopSample)
onBeforeUnmount(stopSample)
</script>

<style scoped>
.nowrap { white-space: nowrap; }
.row-actions { display: flex; gap: 6px; }
.num { text-align: right !important; }
@container table (min-width: 561px) {
  .calibrations { min-width: 820px; }
  .calibrations :is(th, td):not(:first-child, :last-child) { padding-inline: 8px; }
  .row-actions { flex-direction: column; }
}
.calibrations td { vertical-align: top; }
.comment { min-width: 120px; overflow-wrap: anywhere; }
.coefficients { display: grid; grid-template-columns: auto auto; justify-content: start; gap: 1px 10px; white-space: nowrap; }
.coefficients dt { color: var(--muted); }
.field-grid.temps { grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); }
.bound { display: flex; flex-wrap: wrap; gap: 2px 20px; padding: 0; list-style: none; }
.loads { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 14px; }
.loads section { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.loads .badge { margin-left: auto; }
</style>

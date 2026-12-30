<template>
  <div class="device-feature-stack">
    <div class="grid">
      <div class="card">
        <div class="card-head">
          <h3>{{ t.station }}</h3>
          <span v-if="!hasMeteo" class="chip subtle">{{ t.notFound }}</span>
          <span v-else class="chip" :class="state.meteoOnline ? 'online' : 'danger'">{{ state.meteoOnline ? t.online : t.offline }}</span>
        </div>
        <UiState v-if="!hasMeteo" kind="empty">{{ t.never }}</UiState>
        <template v-else>
          <dl class="readout tiles">
            <div v-for="item in readings" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
          </dl>
          <p v-if="state.meteoTimestampMs" class="muted">{{ t.lastPoll(formatLocalDateTime(state.meteoTimestampMs)) }}</p>
        </template>
      </div>

      <form class="card" novalidate @submit.prevent="saveConfig">
        <div class="card-head"><h3>{{ t.intervals }}</h3></div>
        <div class="field-grid intervals">
          <div class="form-group">
            <label for="meteo-poll-interval">{{ t.poll }}</label>
            <input id="meteo-poll-interval" v-model.number="form.pollIntervalS" type="number" min="1" max="3600" step="1" aria-describedby="meteo-poll-hint" @input="dirty = true" />
            <span id="meteo-poll-hint" class="muted small">{{ t.pollHint }}</span>
          </div>
          <div class="form-group">
            <label for="meteo-file-interval">{{ t.file }}</label>
            <input id="meteo-file-interval" v-model.number="form.fileIntervalS" type="number" min="10" max="86400" step="1" aria-describedby="meteo-file-hint" @input="dirty = true" />
            <span id="meteo-file-hint" class="muted small">{{ t.fileHint }}</span>
          </div>
        </div>
        <button class="btn primary" type="submit" :disabled="saving">{{ saving ? t.savingShort : t.save }}</button>
        <p v-if="status" class="muted" role="status">{{ status() }}</p>
      </form>
    </div>
    <MeteoHistoryPanel :device-id="deviceId" />
  </div>
</template>

<script setup lang="ts">
import MeteoHistoryPanel from './meteo/MeteoHistoryPanel.vue'
import { useDevicesStore } from '~/stores/devices'
import { formatLocalDateTime } from '~/utils/datetime'

const props = defineProps<{ deviceId: string; state: Record<string, any>; configured: boolean }>()
const store = useDevicesStore()
const nuxtApp = useNuxtApp()
store.init(nuxtApp.$mqtt)
const { num } = useLocale()
const t = useText({
  ru: {
    station: 'Метеостанция WN90LP', notFound: 'не найдена', online: 'на связи', offline: 'нет связи',
    never: 'Прибор ещё ни разу не получил ответ от метеостанции',
    lastPoll: (time: string) => `Последний опрос: ${time}`,
    intervals: 'Интервалы опроса', poll: 'Опрос станции, секунды', pollHint: 'От 1 до 3600',
    file: 'Запись в CSV, секунды', fileHint: 'От 10 до 86400, пишется последнее измерение',
    save: 'Сохранить', savingShort: 'Сохраняем…',
    temperature: 'Температура', humidity: 'Влажность', pressure: 'Давление', wind: 'Ветер', gusts: 'Порывы', rainfall: 'Осадки', light: 'Освещённость', uvi: 'УФ-индекс',
    units: { percent: ' %', speed: ' м/с', mm: ' мм', lux: ' лк' },
    badPoll: 'Интервал состояния должен быть целым числом от 1 до 3600 секунд',
    badFile: 'Интервал CSV должен быть целым числом от 10 до 86400 секунд',
    saving: 'Сохраняю config.txt на SD и резервную копию в NVS…',
    saved: 'Интервалы сохранены в SD и NVS и уже применены',
    saveFailed: 'Не удалось сохранить интервалы',
  },
  en: {
    station: 'WN90LP weather station', notFound: 'not found', online: 'responding', offline: 'no response',
    never: 'The instrument has never had a reply from a weather station',
    lastPoll: (time: string) => `Last polled: ${time}`,
    intervals: 'Polling intervals', poll: 'Station polling, seconds', pollHint: '1 to 3600',
    file: 'CSV recording, seconds', fileHint: '10 to 86400, the latest reading is written',
    save: 'Save', savingShort: 'Saving…',
    temperature: 'Temperature', humidity: 'Humidity', pressure: 'Pressure', wind: 'Wind', gusts: 'Gusts', rainfall: 'Rainfall', light: 'Illuminance', uvi: 'UV index',
    units: { percent: '%', speed: ' m/s', mm: ' mm', lux: ' lx' },
    badPoll: 'The polling interval must be a whole number from 1 to 3600 seconds',
    badFile: 'The CSV interval must be a whole number from 10 to 86400 seconds',
    saving: 'Saving config.txt to the SD card and a backup copy to NVS…',
    saved: 'Intervals saved to the SD card and NVS, and applied',
    saveFailed: 'Could not save the intervals',
  },
})
const form = reactive({ pollIntervalS: 9, fileIntervalS: 60 })
const dirty = ref(false)
const saving = ref(false)
/** A function, so that the text follows a language switch. */
const status = ref<(() => string) | null>(null)
const hasMeteo = computed(() => props.configured || props.state?.meteoOnline === true || Number.isFinite(Number(props.state?.meteoTimestampMs)))
const live = (key: string, digits: number, suffix: string) => {
  if (!props.state?.meteoOnline) return '—'
  const value = Number(props.state?.[key])
  return Number.isFinite(value) ? `${num(value, digits)}${suffix}` : '—'
}
const windLabel = computed(() => {
  if (!props.state?.meteoOnline) return '—'
  const speed = Number(props.state?.meteoWindSpeed)
  const direction = Number(props.state?.meteoWindDir)
  const speedText = Number.isFinite(speed) ? `${num(speed, 1)}${t.value.units.speed}` : '—'
  return Number.isFinite(direction) ? `${speedText}, ${direction.toFixed(0)}°` : speedText
})
const readings = computed(() => [
  { label: t.value.temperature, value: live('meteoTemp', 1, ' °C') },
  { label: t.value.humidity, value: live('meteoHumidity', 0, t.value.units.percent) },
  { label: t.value.pressure, value: live('meteoPressure', 1, ' hPa') },
  { label: t.value.wind, value: windLabel.value },
  { label: t.value.gusts, value: live('meteoGustSpeed', 1, t.value.units.speed) },
  { label: t.value.rainfall, value: live('meteoRainfall', 1, t.value.units.mm) },
  { label: t.value.light, value: live('meteoLight', 0, t.value.units.lux) },
  { label: t.value.uvi, value: live('meteoUvi', 1, '') },
])

const seedConfig = () => {
  const poll = Number(props.state?.meteoPollIntervalS)
  const file = Number(props.state?.meteoFileIntervalS)
  form.pollIntervalS = Number.isInteger(poll) ? poll : 9
  form.fileIntervalS = Number.isInteger(file) ? file : 60
  dirty.value = false
}

const saveConfig = async () => {
  if (!Number.isInteger(form.pollIntervalS) || form.pollIntervalS < 1 || form.pollIntervalS > 3600) {
    status.value = () => t.value.badPoll
    return
  }
  if (!Number.isInteger(form.fileIntervalS) || form.fileIntervalS < 10 || form.fileIntervalS > 86400) {
    status.value = () => t.value.badFile
    return
  }
  saving.value = true
  status.value = () => t.value.saving
  try {
    await store.meteoConfigApply(nuxtApp.$mqtt, props.deviceId, {
      pollIntervalS: form.pollIntervalS,
      fileIntervalS: form.fileIntervalS,
    })
    dirty.value = false
    status.value = () => t.value.saved
  } catch (error: any) {
    status.value = () => error?.message || t.value.saveFailed
  } finally {
    saving.value = false
  }
}

watch(() => props.state, () => { if (!dirty.value && !saving.value) seedConfig() }, { deep: true })
watch(() => props.deviceId, () => { status.value = null; seedConfig() })
onMounted(seedConfig)
</script>

<style scoped>
.readout dd { font-size: 17px; }
.intervals { align-items: start; }
</style>

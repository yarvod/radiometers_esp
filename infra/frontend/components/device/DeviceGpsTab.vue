<template>
  <div class="device-feature-stack">
    <DeviceGpsPanel
      :has-gps="hasGps"
      :actual-mode="actualMode"
      :antenna-short="antennaShort"
      :antenna-short-raw="antennaShortRaw"
      :position-valid="positionValid"
      :latitude="numberState('gpsLat')"
      :longitude="numberState('gpsLon')"
      :altitude="numberState('gpsAlt')"
      :fix-quality="numberState('gpsFixQuality')"
      :satellites="numberState('gpsSatellites')"
      :position-age-ms="numberState('gpsPositionAgeMs') ?? numberState('gpsFixAgeMs')"
      :time-valid="state.gpsTimeValid === true"
      :time-iso="String(state.gpsTimeIso || '')"
      :time-age-ms="numberState('gpsTimeAgeMs')"
      :form="form"
      :saving="saving"
      :status="status?.() ?? ''"
      :failed="statusFailed"
      @save="save"
      @probe="probe"
      @update:mode="updateMode"
      @update:rtcm-text="updateRtcmText"
    />
    <GnssDataManager :device-id="deviceId" @changed="$emit('gnss-changed')" />
  </div>
</template>

<script setup lang="ts">
import GnssDataManager from './gps/GnssDataManager.vue'
import type { DeviceGpsConfig } from '~/types/device'
import { useDevicesStore } from '~/stores/devices'
import { apiErrorText } from '~/utils/apiError'

const props = defineProps<{ deviceId: string; state: Record<string, any> }>()
defineEmits<{ 'gnss-changed': [] }>()

const { apiFetch } = useApi()
const store = useDevicesStore()
const nuxtApp = useNuxtApp()
store.init(nuxtApp.$mqtt)

const config = ref<DeviceGpsConfig | null>(null)
const dirty = ref(false)
const saving = ref(false)
const t = useText({
  ru: {
    loadFailed: 'Не удалось загрузить настройки GPS', noCodes: 'Укажите хотя бы один код RTCM',
    saving: 'Сохраняем настройки GPS…', saved: 'Настройки GPS сохранены, команда отправлена', saveFailed: 'Не удалось применить настройки GPS',
    probing: 'Запрашиваем MODE…', probed: 'Команда MODE отправлена', probeFailed: 'Не удалось запросить MODE',
  },
  en: {
    loadFailed: 'Could not load the GPS settings', noCodes: 'Enter at least one RTCM code',
    saving: 'Saving GPS settings…', saved: 'GPS settings saved, command sent', saveFailed: 'Could not apply the GPS settings',
    probing: 'Requesting MODE…', probed: 'MODE command sent', probeFailed: 'Could not request MODE',
  },
})
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const status = ref<Message>(null)
const statusFailed = ref(false)
const say = (text: Message, failed = false) => { status.value = text; statusFailed.value = failed }
const form = reactive({ mode: 'base_time_60', rtcmText: '1004,1006,1033' })

const numberState = (key: string) => {
  const value = Number(props.state?.[key])
  return Number.isFinite(value) ? value : null
}
const liveTypes = computed(() => Array.isArray(props.state?.gpsRtcmTypes)
  ? props.state.gpsRtcmTypes.map(Number).filter(Number.isFinite)
  : [])
const actualMode = computed(() => String(props.state?.gpsActualMode || config.value?.actual_mode || ''))
const antennaShort = computed(() => typeof props.state?.gpsAntennaShort === 'boolean' ? props.state.gpsAntennaShort : null)
const antennaShortRaw = computed(() => numberState('gpsAntennaShortRaw'))
const positionValid = computed(() => props.state?.gpsPositionValid === true)
const hasGps = computed(() => !!config.value?.has_gps || liveTypes.value.length > 0 || !!props.state?.gpsMode || !!actualMode.value || positionValid.value || props.state?.gpsTimeValid === true)

const seed = () => {
  const types = liveTypes.value.length ? liveTypes.value : config.value?.rtcm_types?.length ? config.value.rtcm_types : [1004, 1006, 1033]
  form.rtcmText = types.join(',')
  form.mode = String(props.state?.gpsMode || config.value?.mode || 'base_time_60')
  dirty.value = false
}

const parseTypes = () => [...new Set(form.rtcmText.split(/[,\s;]+/).map(Number)
  .filter((value) => Number.isInteger(value) && value > 0 && value <= 4095))].sort((a, b) => a - b)

const load = async () => {
  if (!props.deviceId) return
  try {
    config.value = await apiFetch<DeviceGpsConfig>(`/api/devices/${props.deviceId}/gps`)
    say(null)
    if (!dirty.value) seed()
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.loadFailed), true)
  }
}

const save = async () => {
  const rtcmTypes = parseTypes()
  if (!rtcmTypes.length) { say(() => t.value.noCodes, true); return }
  saving.value = true
  say(() => t.value.saving)
  try {
    config.value = await apiFetch<DeviceGpsConfig>(`/api/devices/${props.deviceId}/gps`, {
      method: 'PATCH', body: { has_gps: true, rtcm_types: rtcmTypes, mode: form.mode },
    })
    await store.gpsApply(nuxtApp.$mqtt, props.deviceId, { mode: form.mode, rtcmTypes })
    dirty.value = false
    say(() => t.value.saved)
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.saveFailed), true)
  } finally { saving.value = false }
}

const probe = async () => {
  saving.value = true
  say(() => t.value.probing)
  try {
    await store.gpsProbe(nuxtApp.$mqtt, props.deviceId)
    say(() => t.value.probed)
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.probeFailed), true)
  } finally { saving.value = false }
}

const updateMode = (value: string) => { form.mode = value; dirty.value = true }
const updateRtcmText = (value: string) => { form.rtcmText = value; dirty.value = true }

watch(() => props.deviceId, () => { config.value = null; say(null); dirty.value = false; load() })
watch(() => props.state, () => { if (!dirty.value) seed() }, { deep: true })
onMounted(load)
</script>

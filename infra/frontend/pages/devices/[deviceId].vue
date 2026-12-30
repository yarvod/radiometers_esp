<template>
  <div v-if="deviceId" class="page device-page">
    <div class="header">
      <div class="title">
        <NuxtLink :to="cabinetPath('/devices')" class="btn ghost icon" :aria-label="t.back" :title="t.back"><UiIcon name="back" /></NuxtLink>
        <div>
          <h1>{{ deviceName.title }}</h1>
          <p v-if="deviceName.serial || deviceName.macs.length" class="muted ids">
            <span v-if="deviceName.serial">S/N {{ deviceName.serial }}</span>
            <span v-for="mac in deviceName.macs" :key="mac">{{ mac }}</span>
          </p>
        </div>
      </div>
      <div class="live">
        <DeviceStatus :online="isOnline(device?.lastSeen)" />
        <span v-if="lastSeen" class="muted">{{ t.updated(lastSeen) }}</span>
        <button class="btn sm" type="button" :aria-label="t.refresh" @click="refreshState"><UiIcon name="refresh" /><span>{{ t.refresh }}</span></button>
      </div>
    </div>

    <div ref="tabBar" class="tabs" role="tablist" :aria-label="t.sections" @keydown="onTabKey">
      <button
        v-for="tab in visibleTabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="tab-btn"
        :class="{ active: activeTab === tab.id }"
        :aria-selected="activeTab === tab.id"
        :tabindex="activeTab === tab.id ? 0 : -1"
        @click="setActiveTab(tab.id)"
      >
        {{ tab.label }}
      </button>
    </div>

    <template v-if="!deviceConfig && ['data', 'settings'].includes(activeTab)">
      <UiState v-if="configError" kind="error" retry @retry="loadDeviceConfig">{{ configError() }}</UiState>
      <UiState v-else kind="loading">{{ t.loading }}</UiState>
    </template>

    <KeepAlive :max="1">
      <DeviceDataTab
        v-if="activeTab === 'data' && deviceConfig"
        :key="`data-${deviceId}`"
        :device-id="deviceId"
        :config="deviceConfig"
        :live-temps="tempEntries"
        :gnss-revision="gnssRevision"
        @config-updated="applyDeviceConfig"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceControlTab
        v-if="activeTab === 'control'"
        :key="`control-${deviceId}`"
        :device-id="deviceId"
        :state="device?.state || {}"
        :adc-labels="adcLabelMap"
        :temps="tempEntries"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceGpsTab
        v-if="activeTab === 'gps'"
        :key="`gps-${deviceId}`"
        :device-id="deviceId"
        :state="device?.state || {}"
        @gnss-changed="gnssRevision += 1"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceMeteoTab
        v-if="activeTab === 'meteo'"
        :key="`meteo-${deviceId}`"
        :device-id="deviceId"
        :state="device?.state || {}"
        :configured="!!deviceConfig?.has_meteo"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceCalibrationPanel
        v-if="activeTab === 'calibration'"
        :key="`calibration-${deviceId}`"
        :device-id="deviceId"
        :logging="!!device?.state?.logging"
        :adc-labels="adcLabelMap"
        :temp-bindings="deviceConfig?.temp_bindings || {}"
        :temp-sensors="tempEntries"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceSettingsTab
        v-if="activeTab === 'settings' && deviceConfig"
        :key="`settings-${deviceId}`"
        :device-id="deviceId"
        :config="deviceConfig"
        :live-temps="tempEntries"
        @config-updated="applyDeviceConfig"
      />
    </KeepAlive>

    <KeepAlive :max="1">
      <DeviceErrorsTab v-if="activeTab === 'errors'" :key="`errors-${deviceId}`" :device-id="deviceId" />
    </KeepAlive>
  </div>
</template>

<script setup lang="ts">
import DeviceStatus from '~/components/map/DeviceStatus.vue'
import { useDevicesStore } from '~/stores/devices'
import { apiErrorText } from '~/utils/apiError'
import { parseDeviceName } from '~/utils/deviceName'
import type { DeviceConfig, DeviceTab } from '~/types/device'

definePageMeta({ layout: 'admin' })

const { apiFetch } = useApi()
const { cabinetPath } = useCabinet()
const route = useRoute()
const store = useDevicesStore()
const t = useText({
  ru: {
    back: 'К списку приборов',
    updated: (time: string) => `Данные от ${time}`,
    refresh: 'Обновить',
    sections: 'Разделы прибора',
    loading: 'Загружаем настройки прибора…',
    loadFailed: 'Не удалось загрузить настройки прибора',
    tabs: { data: 'Данные', control: 'Управление', gps: 'GPS', meteo: 'Метео', calibration: 'Калибровка', settings: 'Настройки', errors: 'Ошибки' },
  },
  en: {
    back: 'All instruments',
    updated: (time: string) => `Updated ${time}`,
    refresh: 'Refresh',
    sections: 'Instrument sections',
    loading: 'Loading instrument settings…',
    loadFailed: 'Could not load the instrument settings',
    tabs: { data: 'Data', control: 'Control', gps: 'GPS', meteo: 'Weather', calibration: 'Calibration', settings: 'Settings', errors: 'Errors' },
  },
})
const nuxtApp = useNuxtApp()
store.init(nuxtApp.$mqtt)

const deviceId = computed(() => String(route.params.deviceId || ''))
const device = computed(() => (deviceId.value ? store.devices.get(deviceId.value) : undefined))
const { isOnline } = useDeviceClock()
const lastSeen = computed(() => (device.value?.lastSeen ? new Date(device.value.lastSeen).toLocaleTimeString(currentFormat()) : ''))
const deviceConfig = ref<DeviceConfig | null>(null)
const configError = ref<(() => string) | null>(null)
const gnssRevision = ref(0)

const TABS: DeviceTab[] = ['data', 'control', 'gps', 'meteo', 'calibration', 'settings', 'errors']
const tabFromQuery = (): DeviceTab => {
  const raw = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab
  if (raw === 'gnss') return 'gps'
  return raw && TABS.includes(raw as DeviceTab) ? raw as DeviceTab : 'control'
}
const activeTab = ref<DeviceTab>(tabFromQuery())

const deviceName = computed(() => parseDeviceName(deviceConfig.value?.display_name, deviceId.value || '—'))
const adcLabelMap = computed(() => deviceConfig.value?.adc_labels || {})
const hasMeteo = computed(() => !!deviceConfig.value?.has_meteo || device.value?.state?.meteoOnline === true)
const visibleTabs = computed(() => TABS
  .filter((id) => id !== 'meteo' || hasMeteo.value)
  .map((id) => ({ id, label: t.value.tabs[id] })))

const buildTempLabelMap = (config: DeviceConfig | null) => {
  const result = new Map<string, string>(Object.entries(config?.temp_label_map || {}))
  ;(config?.temp_addresses || []).forEach((address, idx) => {
    if (address && !result.has(address)) result.set(address, config?.temp_labels?.[idx] || `t${idx + 1}`)
  })
  return result
}

const tempEntries = computed(() => {
  const sensors = device.value?.state?.tempSensors
  const labels = deviceConfig.value?.temp_labels || []
  const labelsByAddress = buildTempLabelMap(deviceConfig.value)
  if (Array.isArray(sensors)) {
    return sensors.map((value, idx) => ({ key: `t${idx + 1}`, label: labels[idx] || `t${idx + 1}`, value, address: '' }))
  }
  if (!sensors || typeof sensors !== 'object') return []
  return Object.entries(sensors as Record<string, any>)
    .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
    .map(([key, entry], idx) => {
      const objectEntry = entry && typeof entry === 'object'
      const address = objectEntry ? String(entry.address || '') : ''
      return {
        key,
        label: (address && labelsByAddress.get(address)) || labels[idx] || key,
        value: objectEntry ? entry.value : entry,
        address,
      }
    })
})

useHead(() => ({ title: deviceName.value.title }))

const setActiveTab = (tab: DeviceTab) => {
  activeTab.value = tab
  navigateTo({ path: route.path, query: { ...route.query, tab } }, { replace: true })
}

const tabBar = ref<HTMLElement | null>(null)
const onTabKey = async (event: KeyboardEvent) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const ids = visibleTabs.value.map((tab) => tab.id)
  setActiveTab(ids[(ids.indexOf(activeTab.value) + step + ids.length) % ids.length])
  await nextTick()
  tabBar.value?.querySelector<HTMLElement>('.active')?.focus({ preventScroll: true })
}
// The bar scrolls sideways on a phone. scrollIntoView would also move the page.
const revealActiveTab = () => {
  const bar = tabBar.value
  const tab = bar?.querySelector<HTMLElement>('.active')
  if (!bar || !tab) return
  const shift = tab.getBoundingClientRect().left - bar.getBoundingClientRect().left
  bar.scrollTo({ left: bar.scrollLeft + shift - (bar.clientWidth - tab.offsetWidth) / 2 })
}
watch([activeTab, visibleTabs], revealActiveTab, { flush: 'post' })
onMounted(revealActiveTab)

const refreshState = async () => {
  if (!deviceId.value) return
  try {
    await store.getState(nuxtApp.$mqtt, deviceId.value)
  } catch (error) {
    console.error(error)
  }
}

const loadDeviceConfig = async () => {
  const requestedId = deviceId.value
  if (!requestedId) return
  configError.value = null
  try {
    const config = await apiFetch<DeviceConfig>(`/api/devices/${requestedId}`)
    if (deviceId.value === requestedId) deviceConfig.value = config
  } catch (error) {
    if (deviceId.value === requestedId) {
      deviceConfig.value = null
      configError.value = () => apiErrorText(error, t.value.loadFailed)
    }
    console.error(error)
  }
}

// A save may finish after the user has opened another device.
const applyDeviceConfig = (config: DeviceConfig) => {
  if (config.id === deviceId.value) deviceConfig.value = config
}

watch(
  () => route.query.tab,
  () => {
    const next = tabFromQuery()
    activeTab.value = next
    const raw = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab
    if (raw === 'gnss') navigateTo({ path: route.path, query: { ...route.query, tab: 'gps' } }, { replace: true })
  },
  { immediate: true },
)

watch(
  deviceId,
  () => {
    deviceConfig.value = null
    gnssRevision.value = 0
    loadDeviceConfig()
    refreshState()
  },
  { immediate: true },
)
</script>

<style scoped>
.device-page > .header { align-items: center; }
.title { display: flex; flex: 1 1 320px; align-items: flex-start; gap: 6px; min-width: 0; }
.title .btn { margin: -3px 0 0 -10px; }
.ids { display: flex; flex-wrap: wrap; gap: 0 14px; font-variant-numeric: tabular-nums; }
.live { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) {
  .live .btn { width: 36px; padding: 0; }
  .live .btn span { display: none; }
}
</style>

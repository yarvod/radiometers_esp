<template>
  <form class="card location-card" novalidate @submit.prevent="save">
    <div class="card-head">
      <h3>{{ t.title }}</h3>
      <span v-if="location" class="badge" :class="{ accent: location.source === 'manual' }">
        {{ location.source === 'manual' ? t.manual : t.fromGnss }}
      </span>
    </div>

    <div class="location-body">
      <div class="location-side">
        <div class="current">
          <p v-if="location" class="current-value">{{ formatCoordinates(location) }}</p>
          <p v-else class="current-value none">{{ t.noCoordinates }}</p>
          <p v-if="altitude" class="muted">{{ altitude }}</p>
        </div>

        <div class="location-fields">
          <div v-for="field in FIELDS" :key="field.axis" class="form-group">
            <label :for="`${uid}-${field.axis}`">{{ t[field.axis] }}</label>
            <input
              :id="`${uid}-${field.axis}`"
              v-model="form[field.axis]"
              type="text"
              autocomplete="off"
              spellcheck="false"
              :placeholder="field.example"
              :disabled="busy"
              :aria-invalid="!!visibleErrors[field.axis]"
              :aria-describedby="visibleErrors[field.axis] ? `${uid}-${field.axis}-error` : undefined"
              @input="onInput"
              @paste="onPaste"
              @change="onChange(field.axis)"
            />
            <span v-if="visibleErrors[field.axis]" :id="`${uid}-${field.axis}-error`" class="field-error">{{ visibleErrors[field.axis] }}</span>
          </div>
        </div>

        <p v-if="gnssNote" class="muted gnss-note"><span class="gnss-dot" aria-hidden="true"></span><span>{{ gnssNote }}</span></p>
        <div v-if="dirty || canReset" class="actions">
          <template v-if="dirty">
            <button type="submit" class="btn primary" :disabled="busy">
              <span v-if="status === 'saving'" class="loading-spinner" aria-hidden="true"></span>
              {{ status === 'saving' ? t.saving : t.save }}
            </button>
            <button type="button" class="btn ghost" :disabled="busy" @click="cancel">{{ t.cancel }}</button>
          </template>
          <button v-if="canReset" type="button" class="btn" :disabled="busy" @click="reset">
            <span v-if="status === 'resetting'" class="loading-spinner" aria-hidden="true"></span>
            {{ gnss ? t.useGnss : t.clear }}
          </button>
        </div>
        <p v-if="status === 'saved'" class="saved" role="status"><UiIcon name="check" />{{ t.saved }}</p>
        <p v-if="status === 'error'" class="note error" role="alert">{{ apiErrorText(failure, t.saveFailed) }}</p>
      </div>

      <LocationPicker class="location-map" :point="draft" :gnss="gnss" @pick="onPick" />
    </div>
  </form>
</template>

<script setup lang="ts">
import LocationPicker from '~/components/map/LocationPicker.vue'
import type { CoordinateAxis, LatLon } from '~/composables/useLeafletMap'
import type { DeviceConfig } from '~/types/device'
import { apiErrorText } from '~/utils/apiError'

const props = defineProps<{ deviceId: string; config: DeviceConfig }>()
const emit = defineEmits<{ updated: [config: DeviceConfig] }>()
const { apiFetch } = useApi()
const uid = useId()
const { num } = useLocale()
const NBSP = '\u00a0'
const t = useText({
  ru: {
    title: 'Где стоит прибор',
    manual: 'указано вручную',
    fromGnss: 'по ГНСС',
    noCoordinates: 'Координаты не указаны',
    altitude: (value: string) => `${value} м над уровнем моря`,
    latitude: 'Широта',
    longitude: 'Долгота',
    missing: { latitude: 'Укажите широту', longitude: 'Укажите долготу' },
    notNumber: 'Нужно число, например 49.7188',
    otherAxis: { latitude: 'Это широта', longitude: 'Это долгота' },
    range: (limit: number) => `От −${limit} до ${limit}`,
    metres: (value: string) => `${value}${NBSP}м`,
    kilometres: (value: string) => `${value}${NBSP}км`,
    gnssNote: (place: string, distance: string) => `ГНСС прибора: ${place}, в${NBSP}${distance} от точки`,
    save: 'Сохранить',
    saving: 'Сохраняем…',
    saved: 'Сохранено',
    cancel: 'Отменить',
    useGnss: 'Взять из ГНСС',
    clear: 'Убрать координаты',
    saveFailed: 'Не удалось сохранить координаты',
  },
  en: {
    title: 'Instrument location',
    manual: 'set manually',
    fromGnss: 'from GNSS',
    noCoordinates: 'No coordinates',
    altitude: (value: string) => `${value} m above sea level`,
    latitude: 'Latitude',
    longitude: 'Longitude',
    missing: { latitude: 'Enter the latitude', longitude: 'Enter the longitude' },
    notNumber: 'Enter a number, e.g. 49.7188',
    otherAxis: { latitude: 'This is a latitude', longitude: 'This is a longitude' },
    range: (limit: number) => `From −${limit} to ${limit}`,
    metres: (value: string) => `${value}${NBSP}m`,
    kilometres: (value: string) => `${value}${NBSP}km`,
    gnssNote: (place: string, distance: string) => `GNSS position: ${place}, ${distance} from this point`,
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved',
    cancel: 'Cancel',
    useGnss: 'Use GNSS position',
    clear: 'Clear coordinates',
    saveFailed: 'Could not save the coordinates',
  },
})

const FIELDS: Array<{ axis: CoordinateAxis; example: string }> = [
  { axis: 'latitude', example: '55.7558' },
  { axis: 'longitude', example: '37.6173' },
]

const location = computed(() => props.config.location ?? null)
const gnss = computed(() => props.config.gnss_location ?? null)
const canReset = computed(() => location.value?.source === 'manual')

const toText = (value: number | undefined) => (value === undefined ? '' : String(Number(value.toFixed(6))))
const stored = computed(() => ({
  latitude: toText(location.value?.latitude),
  longitude: toText(location.value?.longitude),
}))
const form = reactive({ ...stored.value })
const status = ref<'idle' | 'saving' | 'resetting' | 'saved' | 'error'>('idle')
const failure = shallowRef<unknown>(null)
/** Fields the user has finished with: an error while typing would be in the way. */
const checked = reactive({ latitude: false, longitude: false })

const busy = computed(() => status.value === 'saving' || status.value === 'resetting')
const dirty = computed(() => FIELDS.some(({ axis }) => form[axis].trim() !== stored.value[axis]))

const readField = (axis: CoordinateAxis): { value: number | null; error: string } => {
  const text = form[axis].trim()
  if (!text) return { value: null, error: t.value.missing[axis] }
  const found = parseCoordinates(text)
  if (found.length !== 1) return { value: null, error: t.value.notNumber }
  const [{ value, axis: written }] = found
  if (written && written !== axis) return { value: null, error: t.value.otherAxis[written] }
  const limit = COORDINATE_LIMIT[axis]
  if (Math.abs(value) > limit) return { value: null, error: t.value.range(limit) }
  return { value, error: '' }
}
const fields = computed(() => ({ latitude: readField('latitude'), longitude: readField('longitude') }))
const draft = computed<LatLon | null>(() => {
  const { latitude, longitude } = fields.value
  return latitude.value === null || longitude.value === null
    ? null
    : { latitude: latitude.value, longitude: longitude.value }
})
const visibleErrors = computed(() => ({
  latitude: checked.latitude && dirty.value ? fields.value.latitude.error : '',
  longitude: checked.longitude && dirty.value ? fields.value.longitude.error : '',
}))

const altitude = computed(() => {
  const value = location.value?.altitude_m
  return typeof value === 'number' ? t.value.altitude(num(value, 0)) : ''
})

const distanceMeters = (a: LatLon, b: LatLon) => {
  const rad = Math.PI / 180
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const gnssNote = computed(() => {
  if (!gnss.value || !draft.value) return ''
  const distance = distanceMeters(draft.value, gnss.value)
  // The fields hold fewer digits than the receiver reports.
  if (distance < 1) return ''
  const away = distance < 1000 ? t.value.metres(num(distance, 0)) : t.value.kilometres(num(distance / 1000, 0))
  return t.value.gnssNote(formatCoordinates(gnss.value), away)
})

const setForm = (latitude: string, longitude: string) => {
  form.latitude = latitude
  form.longitude = longitude
}
const cancel = () => {
  setForm(stored.value.latitude, stored.value.longitude)
  checked.latitude = checked.longitude = false
  status.value = 'idle'
}
const onInput = () => { if (!busy.value) status.value = 'idle' }

/** Both coordinates in one string go to their fields. */
const splitPair = (text: string) => {
  const pair = parseCoordinatePair(text)
  if (!pair) return false
  setForm(toText(pair.latitude), toText(pair.longitude))
  checked.latitude = checked.longitude = true
  onInput()
  return true
}
const onPaste = (event: ClipboardEvent) => {
  if (splitPair(event.clipboardData?.getData('text') || '')) event.preventDefault()
}
const onChange = (axis: CoordinateAxis) => {
  if (splitPair(form[axis])) return
  checked[axis] = true
  const { value } = fields.value[axis]
  if (value !== null) form[axis] = toText(value)
}
const onPick = (point: LatLon) => {
  if (busy.value) return
  setForm(toText(point.latitude), toText(point.longitude))
  onInput()
}

const put = async (body: { latitude: number | null; longitude: number | null }, kind: 'saving' | 'resetting') => {
  const deviceId = props.deviceId
  status.value = kind
  try {
    const updated = await apiFetch<DeviceConfig>(`/api/devices/${encodeURIComponent(deviceId)}/location`, { method: 'PUT', body })
    emit('updated', updated)
    if (deviceId !== props.deviceId) return
    setForm(toText(updated.location?.latitude), toText(updated.location?.longitude))
    checked.latitude = checked.longitude = false
    status.value = 'saved'
  } catch (error) {
    if (deviceId !== props.deviceId) return
    failure.value = error
    status.value = 'error'
  }
}
const save = () => {
  checked.latitude = checked.longitude = true
  if (busy.value || !dirty.value || !draft.value) return
  return put(draft.value, 'saving')
}
const reset = () => put({ latitude: null, longitude: null }, 'resetting')

// Another card may bring a fresh config: what is being typed here must stay.
watch(stored, (next, previous) => {
  const untouched = FIELDS.every(({ axis }) => form[axis].trim() === previous[axis])
  if (untouched) setForm(next.latitude, next.longitude)
})
watch(() => props.deviceId, cancel)
</script>

<style scoped>
.location-card { container-type: inline-size; }
.location-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px 24px; }
.location-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.current { display: flex; flex-direction: column; gap: 3px; font-variant-numeric: tabular-nums; }
.current-value { color: var(--text-strong); font-size: 17px; font-weight: 600; line-height: 1.35; }
.current-value.none { color: var(--muted); font-weight: 500; }
.gnss-note { display: flex; gap: 7px; font-variant-numeric: tabular-nums; }
.gnss-dot { flex: none; width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; background: var(--glow); }
.location-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.location-fields input[aria-invalid='true'] { border-color: var(--danger); }
.field-error { color: var(--danger); font-size: 12px; line-height: 1.35; }
.saved { display: flex; align-items: center; gap: 6px; color: var(--ok); font-size: 13px; font-weight: 500; }
.saved .ui-icon { width: 18px; height: 18px; }
@container (min-width: 700px) {
  .location-body { grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); }
  .location-map { height: 100%; min-height: 300px; }
}
</style>

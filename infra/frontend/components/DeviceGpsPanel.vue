<template>
  <div class="grid">
    <div class="card">
      <div class="card-head">
        <h3>{{ t.receiver }}</h3>
        <span class="chip" :class="hasGps ? 'online' : 'subtle'">{{ hasGps ? t.found : t.notFound }}</span>
        <span class="chip" :class="positionValid ? 'online' : 'warn'">{{ positionValid ? t.hasFix : t.noFix }}</span>
      </div>
      <dl class="readout">
        <div v-for="item in readings" :key="item.label"><dt>{{ item.label }}</dt><dd :class="{ bad: item.bad }">{{ item.value }}</dd></div>
      </dl>
    </div>

    <form class="card" novalidate @submit.prevent="$emit('save')">
      <div class="card-head"><h3>{{ t.settings }}</h3></div>
      <label class="form-group">{{ t.mode }}
        <select :value="form.mode" @change="onModeChange">
          <option value="base_time_60">BASE TIME 60</option>
          <option value="base">BASE</option>
          <option value="rover_uav">ROVER UAV</option>
          <option value="keep">{{ t.keep }}</option>
        </select>
      </label>
      <div class="form-group">
        <label for="gps-rtcm">{{ t.codes }}</label>
        <input id="gps-rtcm" :value="form.rtcmText" placeholder="1004,1006,1033" aria-describedby="gps-rtcm-hint" @input="onRtcmInput" />
        <span id="gps-rtcm-hint" class="muted small">{{ t.codesHint }}</span>
      </div>
      <div class="actions">
        <button class="btn primary" type="submit" :disabled="saving">{{ t.save }}</button>
        <button class="btn" type="button" :disabled="saving" @click="$emit('probe')">{{ t.probe }}</button>
      </div>
      <p v-if="status" :class="failed ? 'note error' : 'muted'" role="status">{{ status }}</p>
    </form>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  hasGps: boolean
  actualMode: string
  antennaShort: boolean | null
  antennaShortRaw: number | null
  positionValid: boolean
  latitude: number | null
  longitude: number | null
  altitude: number | null
  fixQuality: number | null
  satellites: number | null
  positionAgeMs: number | null
  timeValid: boolean
  timeIso: string
  timeAgeMs: number | null
  form: { mode: string; rtcmText: string }
  saving: boolean
  status: string
  failed?: boolean
}>()

const emit = defineEmits<{
  save: []
  probe: []
  'update:mode': [value: string]
  'update:rtcmText': [value: string]
}>()

const { num } = useLocale()
const t = useText({
  ru: {
    receiver: 'Приёмник GNSS', found: 'обнаружен', notFound: 'не обнаружен', hasFix: 'есть координаты', noFix: 'нет координат',
    settings: 'Настройки приёмника', mode: 'Режим', keep: 'Не менять', codes: 'Коды RTCM через запятую',
    codesHint: 'Обычно 1004, 1006, 1033. Команда уходит на порт COM2 приёмника Unicore по MQTT.',
    save: 'Сохранить и применить', probe: 'Запросить текущий режим',
    age: (seconds: number) => `, ${seconds} с назад`,
    coordinates: 'Координаты', altitude: 'Высота', metres: (value: string) => `${value} м`, quality: 'Качество решения, fix',
    satellites: 'Спутников', time: 'Время GPS', noTime: 'нет',
    antenna: 'Антенна, ANT_SHORT', antennaShort: 'замыкание', antennaOk: 'в норме',
    savedMode: 'Режим в настройках', actualMode: 'Текущий режим', port: 'Порт',
  },
  en: {
    receiver: 'GNSS receiver', found: 'detected', notFound: 'not detected', hasFix: 'position fix', noFix: 'no position',
    settings: 'Receiver settings', mode: 'Mode', keep: 'Leave as is', codes: 'RTCM codes, comma-separated',
    codesHint: 'Usually 1004, 1006, 1033. The command goes over MQTT to the COM2 port of the Unicore receiver.',
    save: 'Save and apply', probe: 'Request current mode',
    age: (seconds: number) => `, ${seconds} s ago`,
    coordinates: 'Coordinates', altitude: 'Altitude', metres: (value: string) => `${value} m`, quality: 'Fix quality',
    satellites: 'Satellites', time: 'GPS time', noTime: 'none',
    antenna: 'Antenna, ANT_SHORT', antennaShort: 'short circuit', antennaOk: 'normal',
    savedMode: 'Mode in settings', actualMode: 'Current mode', port: 'Port',
  },
})

const onModeChange = (event: Event) => {
  emit('update:mode', (event.target as HTMLSelectElement).value)
}

const onRtcmInput = (event: Event) => {
  emit('update:rtcmText', (event.target as HTMLInputElement).value)
}

const formatAge = (ageMs: number | null) => {
  if (ageMs === null || !Number.isFinite(ageMs)) return ''
  return t.value.age(Math.round(ageMs / 1000))
}
const fixed = (value: number | null, digits: number) => (Number.isFinite(value) ? Number(value).toFixed(digits) : '—')

const readings = computed<Array<{ label: string; value: string | number; bad?: boolean }>>(() => [
  { label: t.value.coordinates, value: props.positionValid ? `${fixed(props.latitude, 6)}, ${fixed(props.longitude, 6)}${formatAge(props.positionAgeMs)}` : 'NO FIX' },
  ...(props.positionValid && props.altitude !== null ? [{ label: t.value.altitude, value: t.value.metres(num(props.altitude, 1)) }] : []),
  ...(props.positionValid ? [{ label: t.value.quality, value: props.fixQuality ?? '—' }] : []),
  { label: t.value.satellites, value: props.satellites ?? '—' },
  { label: t.value.time, value: props.timeValid ? `${props.timeIso || '—'}${formatAge(props.timeAgeMs)}` : t.value.noTime },
  { label: t.value.antenna, value: props.antennaShort === null ? '—' : props.antennaShort ? t.value.antennaShort : t.value.antennaOk, bad: props.antennaShort === true },
  { label: 'ANT raw', value: props.antennaShortRaw ?? '—' },
  { label: t.value.savedMode, value: props.form.mode },
  { label: t.value.actualMode, value: props.actualMode || '—' },
  { label: t.value.port, value: 'COM2' },
])
</script>

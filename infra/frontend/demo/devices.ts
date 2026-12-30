/** The fictional devices: what they are, their settings and records. Edits live until the page is reloaded. */
import type {
  AtmosphereConfig,
  DeviceConfig,
  DeviceGnssLocation,
  DeviceGpsConfig,
  DeviceS3SyncConfig,
  ErrorEvent,
} from '~/types/device'
import { pastCalibrations, type Calibration } from './calibration'
import { clamp, seedOf, uniform } from './noise'
import { DAY, HOUR, MINUTE, SCALE_HEIGHT_M, SECOND, type Climate } from './physics'
import type { Channel, Receiver, ThermalRecord } from './receiver'
import { SITE_CLIMATES } from './stations'
import { fail, failField, isoTime, keepOwn, newId, say, type Draft, type Label, type Text } from './support'

type DeviceError = Draft<ErrorEvent>

/** Time span in which rows were recorded; `to` is null while it goes on. */
export type LogSpan = { from: number; to: number | null; useMotor: boolean }

export type DemoDevice = {
  id: string
  seed: number
  climate: Climate
  receivers: Record<Channel, Receiver>
  sensorAddresses: string[]
  installedAt: number
  /** The device has been silent since this time; null when it works */
  silentSince: number | null
  hasMeteo: boolean
  gnssPosition: DeviceGnssLocation | null
  /** Settings that the user can change */
  config: {
    display_name: Label | null
    temp_labels: Label[]
    temp_addresses: string[]
    temp_label_map: Record<string, Label>
    temp_bindings: Record<string, string>
    atmosphere_config: AtmosphereSettings
    adc_labels: Record<string, Label>
  }
  manualPosition: { latitude: number; longitude: number } | null
  gps: DeviceGpsConfig
  s3: DeviceS3SyncConfig
  s3RunUntil: number
  calibrations: Calibration[]
  errors: DeviceError[]
  logSpans: LogSpan[]
  thermalLog: ThermalRecord[]
  /** Black body in front of the horn while the measurement is stopped, see simulator.ts */
  calibrationBody: 'cold' | 'warm'
  /** Grows with every change that history depends on */
  revision: number
}

// --- Errors ------------------------------------------------------------------------

type Severity = 'info' | 'warning' | 'error'

export const addError = (device: DemoDevice, code: string, severity: Severity, message: Text, active: boolean, time = Date.now()) => {
  const event: DeviceError = {
    id: newId('error'),
    device_id: device.id,
    timestamp: isoTime(time),
    timestamp_ms: time,
    code,
    severity,
    message,
    active,
    created_at: isoTime(time + SECOND),
  }
  device.errors.push(event)
  return event
}

const TROUBLES: Array<{ code: string; severity: Severity; message: Text; minutes: number }> = [
  {
    code: 'minio_upload', severity: 'warning', minutes: 11,
    message: { ru: 'Не удалось передать файл в хранилище', en: 'File upload to the storage failed' },
  },
  {
    code: 'temp_sensor', severity: 'warning', minutes: 1,
    message: { ru: 'Датчик температуры M1820 не ответил', en: 'Temperature sensor M1820 did not respond' },
  },
  {
    code: 'time_sync', severity: 'warning', minutes: 3,
    message: { ru: 'Не удалось получить время по NTP', en: 'NTP sync timed out' },
  },
  {
    code: 'gps_rtcm', severity: 'warning', minutes: 6,
    message: { ru: 'Приёмник ГНСС присылает пустые сообщения RTCM', en: 'The GNSS receiver is sending empty RTCM messages' },
  },
  {
    code: 'adc_read', severity: 'error', minutes: 1,
    message: { ru: 'Не удалось прочитать канал ADC3', en: 'Could not read channel ADC3' },
  },
]

/** Rare troubles of the last three months, each one cleared soon after. */
const addPastErrors = (device: DemoDevice) => {
  const end = device.silentSince ?? Date.now()
  for (let slot = Math.floor((end - 90 * DAY) / DAY); slot * DAY < end; slot += 1) {
    if (uniform(device.seed + 90, slot) > 0.35) continue
    const kind = Math.floor(uniform(device.seed + 91, slot) ** 1.6 * TROUBLES.length)
    const trouble = TROUBLES[kind]
    if (trouble.code === 'gps_rtcm' && !device.gps.has_gps) continue
    const start = slot * DAY + Math.floor(uniform(device.seed + 92, slot) * 86000) * SECOND
    const stop = start + Math.ceil(trouble.minutes * (0.5 + uniform(device.seed + 93, slot)) * 60) * SECOND
    if (stop >= end) continue
    addError(device, trouble.code, trouble.severity, trouble.message, true, start)
    addError(device, trouble.code, trouble.severity, trouble.message, false, stop)
  }
}

// --- S3 recovery -------------------------------------------------------------------

const S3_RUN_MS = 6 * SECOND
// Most rows of a file have already come over MQTT, only the missing ones are added.
const MISSED_ROWS = 7
const MISSED_METEO_ROWS = 1

const s3Defaults = (id: string, hasMeteo: boolean, lastRun: number, files: number): DeviceS3SyncConfig => ({
  device_id: id,
  enabled: true,
  bucket: 'demo-radiometer',
  interval_minutes: 30,
  radiometer_prefix: `${id}/data/`,
  meteo_prefix: hasMeteo ? `${id}/meteo/` : '',
  max_files_per_prefix: 20,
  last_radiometer_key: null,
  last_meteo_key: null,
  next_run_at: isoTime(lastRun),
  last_started_at: isoTime(lastRun),
  last_success_at: isoTime(lastRun + 9 * SECOND),
  last_error: null,
  processed_files: files,
  inserted_measurements: files * MISSED_ROWS,
  inserted_meteo_readings: hasMeteo ? files * MISSED_METEO_ROWS : 0,
  running: false,
})

const fileStamp = (time: number) => isoTime(time).slice(0, 19).replace(/[-:]/g, '').replace('T', '_')

const finishS3Run = (device: DemoDevice, time: number, files: number) => {
  const { s3 } = device
  s3.last_started_at = isoTime(time)
  s3.last_success_at = isoTime(time + S3_RUN_MS)
  s3.next_run_at = isoTime(time + s3.interval_minutes * MINUTE)
  s3.processed_files += files
  s3.inserted_measurements += files * MISSED_ROWS
  if (device.hasMeteo) s3.inserted_meteo_readings += files * MISSED_METEO_ROWS
}

export const s3View = (device: DemoDevice): DeviceS3SyncConfig => {
  const now = Date.now()
  const { s3 } = device
  const running = now < device.s3RunUntil
  if (!running && device.s3RunUntil) {
    finishS3Run(device, device.s3RunUntil - S3_RUN_MS, device.silentSince ? 0 : 2)
    device.s3RunUntil = 0
  }
  const interval = s3.interval_minutes * MINUTE
  const due = Math.floor((now - Date.parse(s3.next_run_at)) / interval)
  if (!running && s3.enabled && due >= 0) finishS3Run(device, Date.parse(s3.next_run_at) + due * interval, due > 0 ? 1 : 0)
  const newest = Math.floor(((device.silentSince ?? now) - 10 * MINUTE) / HOUR) * HOUR
  return {
    ...s3,
    running,
    last_radiometer_key: `${s3.radiometer_prefix}data_${fileStamp(newest)}_demo.txt`,
    last_meteo_key: device.hasMeteo ? `${s3.meteo_prefix}meteo_${fileStamp(newest)}_demo.txt` : null,
  }
}

export const runS3 = (device: DemoDevice) => {
  if (Date.now() < device.s3RunUntil) return { queued: false }
  device.s3RunUntil = Date.now() + S3_RUN_MS
  return { queued: true }
}

const prefixOf = (value: unknown, current: string) =>
  typeof value === 'string' ? value.trim().replace(/^\/+/, '').replace(/([^/])$/, '$1/') : current

export const updateS3 = (device: DemoDevice, body: any) => {
  const { s3 } = device
  const bucket = typeof body?.bucket === 'string' ? body.bucket.trim() : s3.bucket
  if (!bucket || bucket.includes('/')) {
    fail(400, { ru: 'Укажите имя хранилища S3 без косых черт', en: 'Enter an S3 bucket name without slashes' })
  }
  const interval = body?.interval_minutes ?? s3.interval_minutes
  if (!(interval >= 1 && interval <= 10080)) {
    failField({ ru: 'период проверки должен быть от 1 до 10080 минут', en: 'the interval must be from 1 to 10080 minutes' })
  }
  const files = body?.max_files_per_prefix ?? s3.max_files_per_prefix
  if (!(files >= 1 && files <= 100)) {
    failField({ ru: 'за один раз можно взять от 1 до 100 файлов', en: 'one run can take from 1 to 100 files' })
  }
  device.s3 = {
    ...s3,
    bucket,
    interval_minutes: interval,
    max_files_per_prefix: files,
    enabled: typeof body?.enabled === 'boolean' ? body.enabled : s3.enabled,
    radiometer_prefix: prefixOf(body?.radiometer_prefix, s3.radiometer_prefix),
    meteo_prefix: prefixOf(body?.meteo_prefix, s3.meteo_prefix),
    next_run_at: isoTime(Date.now() + interval * MINUTE),
  }
  return s3View(device)
}

// --- Settings ----------------------------------------------------------------------

const numberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const BAND_MODES = new Set(['auto', 'off', '2mm', '3mm', 'manual'])

const normalizeBand = (raw: any, fallback: string) => {
  const mode = String(raw?.mode ?? fallback).trim().toLowerCase()
  const alpha = numberOrNull(raw?.alpha)
  const beta = numberOrNull(raw?.beta)
  return {
    mode: BAND_MODES.has(mode) ? mode : fallback,
    ...(alpha === null ? {} : { alpha }),
    ...(beta === null ? {} : { beta }),
  }
}

const SEASONS = new Set(['auto', 'summer', 'winter'])

export type AtmosphereSettings = Required<AtmosphereConfig>

export const normalizeAtmosphere = (raw: any): AtmosphereSettings => {
  const ids = Array.isArray(raw?.station_ids) ? raw.station_ids.map((item: unknown) => String(item).trim()) : []
  const stationIds: string[] = [...new Set<string>(ids.filter(Boolean))]
  const season = String(raw?.season ?? 'auto').toLowerCase()
  const primary = String(raw?.tau_station_id ?? '').trim()
  const scaleHeight = numberOrNull(raw?.h0_m) ?? SCALE_HEIGHT_M
  return {
    station_ids: stationIds,
    altitude_m: Math.max(0, numberOrNull(raw?.altitude_m) ?? 0),
    h0_m: scaleHeight > 0 ? scaleHeight : SCALE_HEIGHT_M,
    tau_station_id: stationIds.includes(primary) ? primary : stationIds[0] ?? '',
    tau_average: !!raw?.tau_average,
    season: SEASONS.has(season) ? season : 'auto',
    bands: {
      adc2: normalizeBand(raw?.bands?.adc2, '2mm'),
      adc3: normalizeBand(raw?.bands?.adc3, '3mm'),
      ...(raw?.bands?.adc1 ? { adc1: normalizeBand(raw.bands.adc1, 'off') } : {}),
    },
    correction: { enabled: !!raw?.correction?.enabled },
  }
}

const updateLabels = (current: Record<string, Label>, typed: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(typed).map(([key, value]) => [key, keepOwn(current[key], String(value ?? ''))]))

export const updateDevice = (device: DemoDevice, body: any) => {
  const { config } = device
  if (typeof body?.display_name === 'string') {
    const name = body.display_name.trim()
    config.display_name = name ? keepOwn(config.display_name, name) : null
  }
  if (Array.isArray(body?.temp_labels)) {
    config.temp_labels = body.temp_labels.map((label: unknown, i: number) => keepOwn(config.temp_labels[i], String(label ?? '')))
  }
  if (Array.isArray(body?.temp_addresses)) config.temp_addresses = body.temp_addresses.map(String)
  if (body?.temp_label_map) config.temp_label_map = updateLabels(config.temp_label_map, body.temp_label_map)
  if (body?.temp_bindings) config.temp_bindings = { ...body.temp_bindings }
  if (body?.adc_labels) config.adc_labels = updateLabels(config.adc_labels, body.adc_labels)
  if (body?.atmosphere_config) config.atmosphere_config = normalizeAtmosphere(body.atmosphere_config)
  device.revision += 1
  return configView(device)
}

const inRange = (value: unknown, limit: number) => typeof value === 'number' && Math.abs(value) <= limit

export const setLocation = (device: DemoDevice, body: any) => {
  const latitude = body?.latitude ?? null
  const longitude = body?.longitude ?? null
  if ((latitude === null) !== (longitude === null)) {
    failField({ ru: 'укажите и широту, и долготу', en: 'enter both latitude and longitude' })
  }
  if (latitude !== null && !inRange(latitude, 90)) {
    failField({ ru: 'широта должна быть от −90 до 90°', en: 'latitude must be from −90 to 90°' })
  }
  if (longitude !== null && !inRange(longitude, 180)) {
    failField({ ru: 'долгота должна быть от −180 до 180°', en: 'longitude must be from −180 to 180°' })
  }
  device.manualPosition = latitude === null ? null : { latitude, longitude }
  return configView(device)
}

const GPS_MODES = new Set(['keep', 'base_time_60', 'base', 'rover_uav', 'rover'])

export const updateGps = (device: DemoDevice, body: any) => {
  const { gps } = device
  if (body?.mode !== undefined && body.mode !== null && !GPS_MODES.has(body.mode)) {
    fail(400, { ru: 'Неизвестный режим приёмника', en: 'Unknown receiver mode' })
  }
  if (Array.isArray(body?.rtcm_types)) {
    const types: number[] = [...new Set<number>(body.rtcm_types.map(Number))]
    if (!types.length || types.some((type) => !Number.isInteger(type) || type < 1 || type > 4095)) {
      fail(400, { ru: 'Номера сообщений RTCM: целые от 1 до 4095', en: 'RTCM message numbers must be whole, from 1 to 4095' })
    }
    gps.rtcm_types = types
  }
  if (typeof body?.has_gps === 'boolean') gps.has_gps = body.has_gps
  if (body?.mode) gps.mode = body.mode
  if (typeof body?.actual_mode === 'string') gps.actual_mode = body.actual_mode
  gps.updated_at = isoTime(Date.now())
  return gps
}

export const gpsView = (device: DemoDevice) => device.gps

// --- Views -------------------------------------------------------------------------

const locationOf = (device: DemoDevice): DeviceConfig['location'] => {
  if (device.manualPosition) {
    const altitude = device.config.atmosphere_config.altitude_m
    return { ...device.manualPosition, altitude_m: altitude ?? null, source: 'manual' }
  }
  return device.gnssPosition ? { ...device.gnssPosition, source: 'gnss' } : null
}

export const listView = (device: DemoDevice) => ({
  id: device.id,
  display_name: device.config.display_name,
  created_at: isoTime(device.installedAt),
  last_seen_at: isoTime(device.silentSince ?? Date.now() - 3 * SECOND),
  has_meteo: device.hasMeteo,
  location: locationOf(device),
})

export const configView = (device: DemoDevice): Draft<DeviceConfig> => ({
  ...listView(device),
  ...device.config,
  gnss_location: device.gnssPosition,
})

// --- The devices themselves ----------------------------------------------------------

type DeviceInput = {
  id: string
  name: Text
  climate: Climate
  station: string
  installedAt: number
  silentSince?: number
  hasMeteo: boolean
  hasGnss: boolean
  manualPosition?: DemoDevice['manualPosition']
  receivers: Record<Channel, Omit<Receiver, 'seed'>>
  correction: boolean
}

const SENSOR_LABELS: Text[] = [
  { ru: 'Модуль 2 мм', en: '2 mm module' },
  { ru: 'Модуль 3 мм', en: '3 mm module' },
  { ru: 'Нагрузка', en: 'Load' },
  { ru: 'Корпус', en: 'Housing' },
  { ru: 'Блок питания', en: 'Power supply' },
]

const ADC_LABELS: Record<string, Text> = {
  adc1: { ru: 'ADC1, опорное', en: 'ADC1, reference' },
  adc2: { ru: '2 мм', en: '2 mm' },
  adc3: { ru: '3 мм', en: '3 mm' },
  adc1_cal: { ru: 'ADC1 (нагрузка)', en: 'ADC1 (load)' },
  adc2_cal: { ru: '2 мм (нагрузка)', en: '2 mm (load)' },
  adc3_cal: { ru: '3 мм (нагрузка)', en: '3 mm (load)' },
}

const createDevice = (input: DeviceInput, number: number): DemoDevice => {
  const seed = seedOf(input.id) % 1_000_000
  const sensorAddresses = SENSOR_LABELS.map((_, i) => `28DE${String(number).padStart(4, '0')}0000000${i + 1}`)
  const silentSince = input.silentSince ?? null
  const { latitude, longitude, altitude } = input.climate
  const created = isoTime(input.installedAt)
  const files = Math.floor(((silentSince ?? Date.now()) - input.installedAt) / HOUR)
  const base: Omit<DemoDevice, 'calibrations'> = {
    id: input.id,
    seed,
    climate: input.climate,
    receivers: {
      2: { seed: seed + 200, ...input.receivers[2] },
      3: { seed: seed + 300, ...input.receivers[3] },
    },
    sensorAddresses,
    installedAt: input.installedAt,
    silentSince,
    hasMeteo: input.hasMeteo,
    gnssPosition: input.hasGnss ? { latitude, longitude, altitude_m: altitude } : null,
    manualPosition: input.manualPosition ?? null,
    config: {
      display_name: input.name,
      temp_labels: [...SENSOR_LABELS],
      temp_addresses: [...sensorAddresses],
      temp_label_map: Object.fromEntries(sensorAddresses.map((address, i) => [address, SENSOR_LABELS[i]])),
      temp_bindings: {
        radiometer_adc2: sensorAddresses[0],
        radiometer_adc3: sensorAddresses[1],
        calibration_load: sensorAddresses[2],
      },
      atmosphere_config: normalizeAtmosphere({
        station_ids: [input.station],
        altitude_m: altitude,
        correction: { enabled: input.correction },
      }),
      adc_labels: { ...ADC_LABELS },
    },
    gps: {
      device_id: input.id,
      has_gps: input.hasGnss,
      rtcm_types: [1004, 1006, 1033],
      mode: 'base_time_60',
      actual_mode: input.hasGnss ? 'MODE BASE TIME 60' : null,
      created_at: created,
      updated_at: created,
    },
    s3: s3Defaults(input.id, input.hasMeteo, Math.floor(Date.now() / (30 * MINUTE)) * 30 * MINUTE - 30 * MINUTE, files),
    s3RunUntil: 0,
    errors: [],
    logSpans: [{ from: input.installedAt, to: silentSince, useMotor: true }],
    thermalLog: [],
    calibrationBody: 'cold',
    revision: 0,
  }
  const device = { ...base, calibrations: pastCalibrations(base) }
  addPastErrors(device)
  return device
}

const yesterday = Math.floor(Date.now() / DAY) * DAY - DAY
const coastSilence = yesterday + 14 * HOUR + 37 * MINUTE

export const devices: DemoDevice[] = [
  createDevice({
    id: 'demo-mountain',
    name: { ru: 'Демо · Высокогорье', en: 'Demo · Mountain site' },
    climate: SITE_CLIMATES.mountain,
    station: 'DM101',
    installedAt: Date.UTC(2025, 8, 3, 6),
    hasMeteo: true,
    hasGnss: true,
    receivers: {
      2: { slope: 850, noiseTemp: 905, wander: 2.1, moduleDrift: 2.9, noise: 0.15 },
      3: { slope: 620, noiseTemp: 640, wander: 0.95, moduleDrift: 0.7, noise: 0.2 },
    },
    correction: true,
  }, 1),
  createDevice({
    id: 'demo-tundra',
    name: {
      ru: 'Демо · Тундра WMK-23 (SN:00-0001) aa:bb:cc:dd:ee:01 aa:bb:cc:dd:ee:02',
      en: 'Demo · Tundra WMK-23 (SN:00-0001) aa:bb:cc:dd:ee:01 aa:bb:cc:dd:ee:02',
    },
    climate: SITE_CLIMATES.tundra,
    station: 'DM102',
    installedAt: Date.UTC(2025, 9, 14, 5),
    hasMeteo: true,
    hasGnss: true,
    receivers: {
      2: { slope: 790, noiseTemp: 860, wander: 1.8, moduleDrift: 2.4, noise: 0.16 },
      3: { slope: 655, noiseTemp: 690, wander: 1, moduleDrift: 0.9, noise: 0.2 },
    },
    correction: false,
  }, 2),
  createDevice({
    id: 'demo-coast',
    name: { ru: 'Демо · Побережье', en: 'Demo · Coast' },
    climate: SITE_CLIMATES.coast,
    station: 'DM103',
    installedAt: Date.UTC(2025, 10, 6, 2),
    silentSince: coastSilence,
    hasMeteo: true,
    hasGnss: true,
    manualPosition: { latitude: 43.1, longitude: 132.2 },
    receivers: {
      2: { slope: 820, noiseTemp: 935, wander: 1.9, moduleDrift: 2.6, noise: 0.15 },
      3: { slope: 600, noiseTemp: 655, wander: 0.9, moduleDrift: 0.8, noise: 0.21 },
    },
    correction: false,
  }, 3),
  createDevice({
    id: 'demo-roof',
    name: { ru: 'Демо · Крыша института', en: 'Demo · Institute roof' },
    climate: SITE_CLIMATES.roof,
    station: 'DM104',
    installedAt: Date.UTC(2026, 1, 11, 8),
    hasMeteo: false,
    hasGnss: false,
    receivers: {
      2: { slope: 870, noiseTemp: 880, wander: 1.7, moduleDrift: 2.2, noise: 0.14 },
      3: { slope: 640, noiseTemp: 670, wander: 0.9, moduleDrift: 0.6, noise: 0.19 },
    },
    correction: false,
  }, 4),
]

const coast = devices.find((device) => device.id === 'demo-coast')!
addError(coast, 'sd_mount', 'error', {
  ru: 'SD-карта не отвечает (ESP_ERR_TIMEOUT)',
  en: 'The SD card is not responding (ESP_ERR_TIMEOUT)',
}, true, coastSilence - 4 * MINUTE)

export const requireDevice = (id: string) => devices.find((device) => device.id === id) ?? fail(404, { ru: 'Прибор не найден', en: 'Instrument not found' })

export const listErrors = (device: DemoDevice, params: URLSearchParams) => {
  const limit = clamp(Number(params.get('limit')) || 50, 1, 500)
  const offset = Math.max(0, Number(params.get('offset')) || 0)
  const from = Date.parse(params.get('from') || '')
  const to = Date.parse(params.get('to') || '')
  const status = params.get('status')
  const name = (params.get('name') || '').trim().toLowerCase()
  const found = device.errors
    .filter((event) => {
      const time = event.timestamp_ms ?? 0
      if (Number.isFinite(from) && time < from) return false
      if (Number.isFinite(to) && time > to) return false
      if (status === 'active' && !event.active) return false
      if (status === 'cleared' && event.active) return false
      return !name || say(event.code).toLowerCase().includes(name)
    })
    .sort((a, b) => (b.timestamp_ms ?? 0) - (a.timestamp_ms ?? 0))
  return {
    items: found.slice(offset, offset + limit),
    total: found.length,
    limit,
    offset,
  }
}

/** Answers of /history, /atmosphere/coefficients and /meteo-readings, computed for the requested range. */
import type {
  AtmosphereCoefficientDefaults,
  AtmosphereMeasurementPoint,
  AtmosphereTeffPoint,
  CorrectionFlag,
  CorrectionInfo,
  DeviceHistoryResponse,
  MeasurementPoint,
  TempOutlierFilterStats,
} from '~/types/device-data'
import type { MeteoHistoryPoint, MeteoHistoryResponse } from '~/types/device'
import { bandOf, boundSensor, byTime, coefficientsOf, pickCalibration, type Calibration, type Coefficients } from './calibration'
import { coefficientsBetween, correctionDays, correctedBrightness, type CorrectionContext } from './correction'
import { normalizeAtmosphere, type AtmosphereSettings, type DemoDevice } from './devices'
import { clamp, gauss, round, uniform } from './noise'
import {
  COEFFICIENTS,
  COSMIC_K,
  DAY,
  dryOpacity,
  HOUR,
  MINUTE,
  opacityOf,
  SECOND,
  seasonOf,
  surfaceWeather,
  tableCoefficients,
  type Band,
  type Season,
} from './physics'
import { CHANNELS, readingAt, REFERENCE_V, ROW_STEP, withNoise, type Reading } from './receiver'
import { findStation, launchMetrics, launchTimes, nearestLaunch, type DemoStation } from './stations'
import { fail, failField, isoTime, say, type Draft, type Label } from './support'

// --- Coefficients ----------------------------------------------------------------------

const BAD_COEFFICIENTS = { ru: 'Не удалось прочитать коэффициенты', en: 'Could not read the coefficients' }
const BAD_RANGE = { ru: 'проверьте даты начала и конца', en: 'check the start and end dates' }

/** Settings of the device with the coefficients that the page is trying out. */
const requestedConfig = (device: DemoDevice, params: URLSearchParams): AtmosphereSettings => {
  const saved = normalizeAtmosphere(device.config.atmosphere_config)
  const raw = params.get('coefficients')
  if (!raw) return saved
  let draft: any
  try {
    draft = JSON.parse(raw)
  } catch {
    fail(400, BAD_COEFFICIENTS)
  }
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) fail(400, BAD_COEFFICIENTS)
  return normalizeAtmosphere({
    ...saved,
    season: draft.season ?? saved.season,
    bands: { ...saved.bands, ...(draft.bands ?? {}) },
    correction: { ...saved.correction, ...(draft.correction ?? {}) },
  })
}

export const coefficientDefaults = (device: DemoDevice, params: URLSearchParams): Draft<AtmosphereCoefficientDefaults> => {
  const config = requestedConfig(device, params)
  const now = Date.now()
  const season = config.season === 'auto' ? seasonOf(now) : (config.season as Season)
  const channels: Draft<AtmosphereCoefficientDefaults['channels']> = {}
  for (const adc of ['adc2', 'adc3'] as const) {
    const settings = config.bands[adc]
    const label = device.config.adc_labels[adc] ?? ''
    const mode = settings?.mode ?? 'auto'
    const band = bandOf(adc, say(label), mode) as Band
    channels[adc] = {
      label: label || adc.toUpperCase(),
      mode,
      band,
      season,
      manual: { alpha: settings?.alpha ?? null, beta: settings?.beta ?? null },
      table: tableCoefficients(band, config.altitude_m, season),
      effective: coefficientsOf(device, config, adc, now),
      seasons: {
        summer: tableCoefficients(band, config.altitude_m, 'summer'),
        winter: tableCoefficients(band, config.altitude_m, 'winter'),
      },
    }
  }
  const pair = ([alpha, beta]: [number, number]) => ({ alpha, beta })
  return {
    altitude_m: config.altitude_m,
    season: config.season,
    effective_season: season,
    table: Object.fromEntries(
      Object.entries(COEFFICIENTS).map(([band, rows]) => [
        band,
        rows.map((row) => ({ height_km: row.height, summer: pair(row.summer), winter: pair(row.winter) })),
      ]),
    ),
    channels,
  }
}

// --- Rows and buckets ------------------------------------------------------------------

/** Rows are numbered by time: row k is taken at k * ROW_STEP. */
type Chunk = { first: number; last: number; useMotor: boolean }

const recordedRows = (device: DemoDevice, from: number, to: number): Chunk[] =>
  device.logSpans
    .map((span) => ({
      first: Math.ceil(Math.max(from, span.from) / ROW_STEP),
      last: Math.floor(Math.min(to, span.to ?? Infinity, Date.now()) / ROW_STEP),
      useMotor: span.useMotor,
    }))
    .filter((chunk) => chunk.last >= chunk.first)

const countRows = (chunks: Chunk[]) => chunks.reduce((sum, chunk) => sum + chunk.last - chunk.first + 1, 0)

// A 1-wire sensor sometimes answers with its power-on value; the outlier filter of the page removes such rows.
const GLITCH_SENSOR = 2
const GLITCH_C = 85
const GLITCH_EVERY = 4 * DAY

const glitchesIn = (device: DemoDevice, chunk: Chunk) => {
  let count = 0
  const slotOf = (row: number) => Math.floor((row * ROW_STEP) / GLITCH_EVERY)
  for (let slot = slotOf(chunk.first); slot <= slotOf(chunk.last); slot += 1) {
    const row = Math.floor(((slot + uniform(device.seed + 70, slot)) * GLITCH_EVERY) / ROW_STEP)
    if (row >= chunk.first && row <= chunk.last) count += 1
  }
  return count
}

type Averaged = { time: number; reading: Reading; hasLoad: boolean }

const SAMPLES_PER_BUCKET = 4

/** Mean of the rows, computed from a few of them: the signal is smooth, and the noise falls with their number. */
const averageRows = (device: DemoDevice, time: number, chunks: Chunk[], filter: boolean): Averaged | null => {
  const glitches = chunks.reduce((sum, chunk) => sum + glitchesIn(device, chunk), 0)
  const total = countRows(chunks)
  const count = filter ? total - glitches : total
  if (count <= 0) return null
  const samples = Math.min(total, SAMPLES_PER_BUCKET)
  const readings: Reading[] = []
  for (let i = 0; i < samples; i += 1) {
    let position = Math.floor(((i + 0.5) * total) / samples)
    let index = 0
    while (position > chunks[index].last - chunks[index].first) {
      position -= chunks[index].last - chunks[index].first + 1
      index += 1
    }
    readings.push(readingAt(device, (chunks[index].first + position) * ROW_STEP))
  }
  const mean = (pick: (reading: Reading) => number) => readings.reduce((sum, item) => sum + pick(item), 0) / samples
  const average: Reading = {
    sky: { 2: mean((item) => item.sky[2]), 3: mean((item) => item.sky[3]) },
    load: { 2: mean((item) => item.load[2]), 3: mean((item) => item.load[3]) },
    temps: readings[0].temps.map((_, i) => mean((item) => item.temps[i])),
    busV: mean((item) => item.busV),
    busI: mean((item) => item.busI),
  }
  const reading = withNoise(device, average, chunks[0].first, count)
  if (!filter && glitches) reading.temps[GLITCH_SENSOR] += (glitches * (GLITCH_C - reading.temps[GLITCH_SENSOR])) / total
  return { time, reading, hasLoad: chunks.some((chunk) => chunk.useMotor) }
}

const bucketLabel = (seconds: number) => {
  const short = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))
  if (!seconds) return 'raw'
  if (seconds < 60) return `${seconds}s`
  return seconds < 3600 ? `${short(seconds / 60)}m` : `${short(seconds / 3600)}h`
}

const readSeries = (device: DemoDevice, from: number, to: number, limit: number, requested: number | null, filter: boolean) => {
  const chunks = recordedRows(device, from, to)
  const rawCount = countRows(chunks)
  const items: Averaged[] = []
  if (!rawCount) return { items, rawCount, bucket: 0 }
  if (!requested && rawCount <= limit) {
    for (const chunk of chunks) {
      for (let row = chunk.first; row <= chunk.last; row += 1) {
        const item = averageRows(device, row * ROW_STEP, [{ ...chunk, first: row, last: row }], filter)
        if (item) items.push(item)
      }
    }
    return { items, rawCount, bucket: 0 }
  }
  const first = chunks[0].first * ROW_STEP
  const last = chunks[chunks.length - 1].last * ROW_STEP
  const bucket = requested ?? Math.max(1, Math.ceil((last - first) / SECOND / limit))
  const step = bucket * SECOND
  let current = 0
  for (let start = Math.floor(first / step) * step; start <= last && items.length < limit; start += step) {
    while (current < chunks.length && chunks[current].last * ROW_STEP < start) current += 1
    const inside: Chunk[] = []
    for (let i = current; i < chunks.length && chunks[i].first * ROW_STEP < start + step; i += 1) {
      const low = Math.max(chunks[i].first, Math.ceil(start / ROW_STEP))
      const high = Math.min(chunks[i].last, Math.ceil((start + step) / ROW_STEP) - 1)
      if (low <= high) inside.push({ first: low, last: high, useMotor: chunks[i].useMotor })
    }
    const item = inside.length ? averageRows(device, start, inside, filter) : null
    if (item) items.push(item)
  }
  return { items, rawCount, bucket }
}

// --- /history ------------------------------------------------------------------------------

const rangeOf = (device: DemoDevice, params: URLSearchParams) => {
  const from = params.get('from') ? Date.parse(params.get('from')!) : device.installedAt
  const to = params.get('to') ? Date.parse(params.get('to')!) : Date.now()
  if (!Number.isFinite(from) || !Number.isFinite(to)) failField(BAD_RANGE)
  return { from, to }
}

const measurementPoint = (device: DemoDevice, ordered: Calibration[], item: Averaged): MeasurementPoint => {
  const { reading, time, hasLoad } = item
  const { gnssPosition, seed } = device
  const row = Math.round(time / ROW_STEP)
  const temps = reading.temps.map((value) => round(value, 3))
  const point: MeasurementPoint = {
    timestamp: isoTime(time),
    timestamp_ms: time,
    adc1: REFERENCE_V,
    adc2: round(reading.sky[2], 7),
    adc3: round(reading.sky[3], 7),
    temps,
    bus_v: round(reading.busV, 3),
    bus_i: round(reading.busI, 3),
    bus_p: round(reading.busV * reading.busI, 3),
    adc1_cal: hasLoad ? REFERENCE_V : null,
    adc2_cal: hasLoad ? round(reading.load[2], 7) : null,
    adc3_cal: hasLoad ? round(reading.load[3], 7) : null,
    gps_lat: gnssPosition ? gnssPosition.latitude + 4e-6 * gauss(seed + 71, row) : null,
    gps_lon: gnssPosition ? gnssPosition.longitude + 5e-6 * gauss(seed + 72, row) : null,
    gps_alt: gnssPosition ? round((gnssPosition.altitude_m ?? 0) + 0.8 * gauss(seed + 73, row), 2) : null,
    gps_fix_quality: gnssPosition ? 1 : null,
    gps_satellites: gnssPosition ? 21 + Math.round(2 * gauss(seed + 74, row)) : null,
    gps_fix_age_ms: gnssPosition ? 200 + Math.round(600 * uniform(seed + 75, row)) : null,
    brightness_temp1: null,
    brightness_temp2: null,
    brightness_temp3: null,
    cal_brightness_temp1: null,
    cal_brightness_temp2: null,
    cal_brightness_temp3: null,
    corrected_brightness_temp2: null,
    corrected_brightness_temp3: null,
    correction_flags2: [],
    correction_flags3: [],
  }
  for (const channel of [1, 2, 3] as const) {
    const sensor = boundSensor(device, `radiometer_adc${channel}`)
    const calibration = pickCalibration(ordered, time, channel, temps[sensor] ?? null)
    if (!calibration) continue
    const load = point[`adc${channel}_cal`]
    point[`brightness_temp${channel}`] = calibration.slope * point[`adc${channel}`] + calibration.intercept
    point[`cal_brightness_temp${channel}`] = load === null ? null : calibration.slope * load + calibration.intercept
  }
  return point
}

const isPresent = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined

const effectiveTempOf = (context: CorrectionContext, time: number) => {
  const nearest = context.tEffStations
    .map((station) => {
      const launch = nearestLaunch(station, time, Infinity)
      const metrics = launch === null ? null : launchMetrics(station, launch, context.config.altitude_m)
      return launch === null || !metrics ? null : { station, launch, tEff: metrics.tEff }
    })
    .filter(isPresent)
  if (!nearest.length) return { tEff: null, station: null, age: null }
  return {
    tEff: nearest.reduce((sum, item) => sum + item.tEff, 0) / nearest.length,
    station: context.average ? 'avg' : nearest[0].station.station_id,
    age: Math.max(...nearest.map((item) => Math.abs(item.launch - time))) / HOUR,
  }
}

const atmospherePoint = (context: CorrectionContext, point: MeasurementPoint): AtmosphereMeasurementPoint => {
  const { device, config } = context
  const time = point.timestamp_ms!
  const { tEff, station, age } = effectiveTempOf(context, time)
  const result: any = {
    timestamp: point.timestamp,
    timestamp_ms: time,
    t_eff: tEff,
    t_eff_station_id: station,
    t_eff_age_hours: age,
  }
  const pwvOf = (tau: number | null, { alpha, beta }: Coefficients) =>
    tau === null || alpha === null || !beta ? null : (tau - dryOpacity(alpha, config.altitude_m, config.h0_m)) / beta
  for (const channel of [1, 2, 3] as const) {
    const pair = coefficientsOf(device, config, `adc${channel}`, time)
    const tau = opacityOf(point[`brightness_temp${channel}`], tEff)
    result[`brightness_temp${channel}`] = point[`brightness_temp${channel}`]
    result[`tau${channel}`] = tau
    result[`alpha${channel}`] = pair.alpha
    result[`beta${channel}`] = pair.beta
    result[`pwv${channel}`] = pwvOf(tau, pair)
    if (channel === 1) continue
    const brightness = point[`corrected_brightness_temp${channel}`]
    const corrected = opacityOf(brightness, tEff)
    const pwv = pwvOf(corrected, pair)
    result[`corrected_tau${channel}`] = corrected
    result[`corrected_pwv${channel}`] = pwv
    const flags: CorrectionFlag[] = point[`correction_flags${channel}`]
    if ((brightness !== null && brightness < COSMIC_K) || (pwv ?? 0) < 0) flags.push('unphysical')
    if (corrected !== null && corrected > 1) flags.push('high_opacity')
    else if (corrected === null && tEff !== null && brightness !== null) flags.push('opacity_undefined')
  }
  return result
}

const tEffPoints = (selected: DemoStation[], altitude: number, from: number, to: number): Draft<AtmosphereTeffPoint>[] =>
  selected
    .flatMap((station) =>
      launchTimes(station, from, to).map((time) => {
        const metrics = launchMetrics(station, time, altitude)
        return {
          station_id: station.station_id,
          station_name: station.name,
          sounding_time: isoTime(time),
          t_eff: metrics?.tEff ?? null,
          pwv_profile: metrics?.pwv ?? null,
          row_count: metrics?.rowCount ?? 0,
        }
      }),
    )
    .sort((a, b) => a.sounding_time.localeCompare(b.sounding_time) || a.station_id.localeCompare(b.station_id))

const outlierStats = (
  device: DemoDevice,
  params: URLSearchParams,
  enabled: boolean,
  chunks: Chunk[],
): TempOutlierFilterStats => {
  const total = countRows(chunks)
  const removed = enabled ? chunks.reduce((sum, chunk) => sum + glitchesIn(device, chunk), 0) : 0
  const bound = Object.keys(device.config.temp_bindings).map((role) => boundSensor(device, role))
  return {
    enabled,
    window: Number(params.get('temp_outlier_window')) || 9,
    threshold: Number(params.get('temp_outlier_threshold')) || 3.5,
    min_count: Number(params.get('temp_outlier_min_count')) || 5,
    inspected_indices: enabled ? [...new Set(bound.filter((index) => index >= 0))].sort((a, b) => a - b) : [],
    removed_count: removed,
    input_count: total,
    output_count: total - removed,
  }
}

const brightnessLabel = (label: Label): Label =>
  typeof label === 'string' ? `${label} Tk` : { ru: `${label.ru} Tk`, en: `${label.en} Tk` }

export const deviceHistory = (device: DemoDevice, params: URLSearchParams): Draft<DeviceHistoryResponse> => {
  const { from, to } = rangeOf(device, params)
  const limit = clamp(Math.floor(Number(params.get('limit')) || 2000), 1, 10000)
  const requested = Math.floor(Number(params.get('bucket_seconds')) || 0) || null
  const filter = params.get('temp_outlier_filter') === 'true' && boundSensor(device, 'calibration_load') === GLITCH_SENSOR
  const ordered = byTime(device.calibrations)
  const { items, rawCount, bucket } = readSeries(device, from, to, limit, requested, filter)
  const points = items.map((item) => measurementPoint(device, ordered, item))

  const saved = requestedConfig(device, params)
  const average = params.get('average') === 'true'
  const primary = params.get('tau_station_id') || saved.tau_station_id
  const config: AtmosphereSettings = {
    ...saved,
    tau_station_id: saved.station_ids.includes(primary) ? primary : saved.tau_station_id,
    tau_average: average,
  }
  const selected = config.station_ids.map(findStation).filter(isPresent)
  const context: CorrectionContext = {
    device,
    config,
    average,
    stations: selected,
    tEffStations: average ? selected : selected.filter((station) => station.station_id === config.tau_station_id),
  }

  const correction: CorrectionInfo = {
    available: false,
    reason: !ordered.length ? 'no_calibration' : config.station_ids.length ? null : 'no_stations',
    window_days: 30,
    min_days: 5,
    days: {},
  }
  if (!correction.reason) {
    correction.available = true
    if (points.length) {
      const shownFrom = Math.max(from, points[0].timestamp_ms!)
      const shownTo = Math.min(to, points[points.length - 1].timestamp_ms! + bucket * SECOND)
      for (const channel of CHANNELS) correction.days[`adc${channel}`] = correctionDays(context, channel, shownFrom, shownTo)
      for (const point of points) {
        const start = Math.max(from, point.timestamp_ms!)
        const end = Math.max(start, Math.min(to, point.timestamp_ms! + bucket * SECOND))
        for (const channel of CHANNELS) {
          const refined = coefficientsBetween(context, channel, start, end)
          if (!refined) {
            point[`correction_flags${channel}`].push('no_reference')
            continue
          }
          const moduleTemp = point.temps[boundSensor(device, `radiometer_adc${channel}`)] ?? null
          point[`corrected_brightness_temp${channel}`] = correctedBrightness(refined, point[`adc${channel}`], moduleTemp)
        }
      }
    }
  }

  const { adc_labels: labels, temp_addresses: addresses, temp_label_map: names, temp_labels: legacy } = device.config
  const sensors = Math.max(addresses.length, points[0]?.temps.length ?? 0)
  const stats = outlierStats(device, params, filter, recordedRows(device, from, to))
  const common = {
    raw_count: rawCount,
    bucket_seconds: bucket,
    bucket_label: bucketLabel(bucket),
    aggregated: bucket > 0,
    temp_outlier_filter: stats,
  }
  const hasStations = config.station_ids.length > 0
  return {
    ...common,
    points,
    limit,
    temp_labels: Array.from({ length: sensors }, (_, i) => names[addresses[i]] || legacy[i] || `t${i + 1}`),
    temp_addresses: [...addresses],
    temp_label_map: { ...names },
    temp_bindings: { ...device.config.temp_bindings },
    adc_labels: { ...labels },
    brightness_temp_labels: Object.fromEntries(
      [1, 2, 3].map((channel) => [`brightness_temp${channel}`, brightnessLabel(labels[`adc${channel}`] || `ADC${channel}`)]),
    ),
    atmosphere: {
      ...common,
      config,
      station_labels: Object.fromEntries(selected.map((station) => [station.station_id, station.name || station.station_id])),
      adc_labels: { ...labels },
      t_eff_points: hasStations ? tEffPoints(selected, config.altitude_m, from, to) : [],
      measurement_points: hasStations ? points.map((point) => atmospherePoint(context, point)) : [],
      correction,
    },
  }
}

// --- /meteo-readings --------------------------------------------------------------------------

const METEO_STEP = MINUTE

const meteoPoint = (device: DemoDevice, time: number, first: number, count: number): MeteoHistoryPoint => {
  const samples = Math.min(count, 4)
  const rows = Array.from({ length: samples }, (_, i) =>
    surfaceWeather(device.climate, first + Math.floor(((i + 0.5) * count) / samples) * METEO_STEP),
  )
  const mean = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((sum, row) => sum + pick(row), 0) / samples
  const east = mean((row) => Math.sin((row.windDir * Math.PI) / 180))
  const north = mean((row) => Math.cos((row.windDir * Math.PI) / 180))
  const minute = first / METEO_STEP
  const shrink = 1 / Math.sqrt(count)
  return {
    timestamp: isoTime(time),
    timestamp_ms: time,
    temp_c: round(mean((row) => row.temp) + 0.05 * shrink * gauss(device.seed + 76, minute), 2),
    humidity_pct: round(clamp(mean((row) => row.humidity) + 0.4 * shrink * gauss(device.seed + 77, minute), 1, 99), 1),
    wind_speed_ms: round(mean((row) => row.windSpeed), 2),
    gust_speed_ms: round(Math.max(...rows.map((row) => row.gust)), 2),
    wind_dir_deg: Math.round((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
    pressure_hpa: round(mean((row) => row.pressure) + 0.05 * shrink * gauss(device.seed + 78, minute), 2),
    rainfall_mm: round(rows[samples - 1].rainfall, 1),
    light_lux: Math.round(mean((row) => row.light)),
    uvi: round(mean((row) => row.uvi), 1),
  }
}

export const meteoHistory = (device: DemoDevice, params: URLSearchParams): MeteoHistoryResponse => {
  const from = Date.parse(params.get('from') || '')
  const to = Date.parse(params.get('to') || '')
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) failField(BAD_RANGE)
  const limit = clamp(Math.floor(Number(params.get('limit')) || 2000), 2, 10000)
  const requested = Math.floor(Number(params.get('bucket_seconds')) || 0)
  const first = Math.ceil(Math.max(from, device.installedAt) / METEO_STEP) * METEO_STEP
  const last = Math.floor(Math.min(to, device.silentSince ?? Infinity, Date.now()) / METEO_STEP) * METEO_STEP
  const rawCount = device.hasMeteo && last >= first ? (last - first) / METEO_STEP + 1 : 0
  const raw = !requested && rawCount <= limit
  const bucket = raw || !rawCount ? 0 : Math.max(requested || 1, Math.ceil((last - first) / SECOND / (limit - 1)))
  const points: MeteoHistoryPoint[] = []
  if (raw) {
    for (let i = 0; i < rawCount; i += 1) points.push(meteoPoint(device, first + i * METEO_STEP, first + i * METEO_STEP, 1))
  } else {
    for (let start = first; start <= last && rawCount; start += bucket * SECOND) {
      const low = Math.ceil(start / METEO_STEP) * METEO_STEP
      const high = Math.min(last, Math.ceil((start + bucket * SECOND) / METEO_STEP) * METEO_STEP - METEO_STEP)
      if (low <= high) points.push(meteoPoint(device, start, low, (high - low) / METEO_STEP + 1))
    }
  }
  return { points, raw_count: rawCount, limit, bucket_seconds: bucket, bucket_label: bucketLabel(bucket), aggregated: bucket > 0 }
}

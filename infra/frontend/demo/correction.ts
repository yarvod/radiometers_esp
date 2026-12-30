/**
 * Daily refinement of the calibration, the same method as services/correction.py of the
 * backend: medians of the previous 30 days at the load and at the sky, whose true
 * temperature follows from the PWV of GNSS or soundings.
 */
import type { CorrectionDay, CorrectionReference } from '~/types/device-data'
import { boundSensor, byTime, coefficientsOf, isRecorded, pickCalibration } from './calibration'
import type { AtmosphereSettings, DemoDevice } from './devices'
import { gnssAt } from './gnss'
import { clamp, gauss } from './noise'
import { brightnessOf, DAY, dryOpacity, HOUR, KELVIN } from './physics'
import { readingAt, sensorTemps, type Channel } from './receiver'
import { launchMetrics, launchTimes, nearestLaunch, type DemoStation } from './stations'
import { isoTime } from './support'

const WINDOW_DAYS = 30
const MIN_REFERENCE_DAYS = 5
const SOUNDING_GAP = 3 * HOUR
const T_EFF_GAP = 3 * DAY
const HIGH_OPACITY = 1
const MAX_DRIFT_DISTANCE_C = 5

export type CorrectionContext = {
  device: DemoDevice
  config: AtmosphereSettings
  average: boolean
  stations: DemoStation[]
  tEffStations: DemoStation[]
}

type Kind = 'gnss' | 'soundings'

/** Medians of one day: volts at the two points and the temperatures they stand for. */
type ReferenceDay = {
  skyAdc: number
  skyTemp: number
  loadAdc: number | null
  loadTemp: number | null
  moduleTemp: number | null
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

const present = (value: number | null): value is number => value !== null

// Keys carry the settings and the revision of the device, so an edit never meets stale days.
const referenceCache = new Map<string, ReferenceDay | null>()
const dayCache = new Map<string, CorrectionDay>()

const remember = <T>(cache: Map<string, T>, key: string, compute: () => T): T => {
  const known = cache.get(key)
  if (known !== undefined) return known
  if (cache.size > 20000) cache.clear()
  const value = compute()
  cache.set(key, value)
  return value
}

const contextKey = ({ device, config, average, stations }: CorrectionContext) =>
  [device.id, device.revision, average, JSON.stringify(config), stations.map((item) => item.loaded.size).join()].join('|')

const effectiveTemp = (context: CorrectionContext, time: number, before: number) => {
  const values = context.tEffStations.map((station) => {
    const launch = nearestLaunch(station, time, T_EFF_GAP, before)
    return launch === null ? null : launchMetrics(station, launch, context.config.altitude_m)?.tEff ?? null
  }).filter(present)
  return values.length ? mean(values) : null
}

const soundingPwv = (context: CorrectionContext, time: number, before: number) => {
  const values = context.stations.map((station) => {
    const launch = nearestLaunch(station, time, SOUNDING_GAP, before)
    return launch === null ? null : launchMetrics(station, launch, context.config.altitude_m)?.pwv ?? null
  }).filter(present)
  return values.length ? median(values) : null
}

const referenceDay = (context: CorrectionContext, channel: Channel, kind: Kind, day: number): ReferenceDay | null => {
  const { device, config } = context
  const dayEnd = day + DAY
  const moments =
    kind === 'gnss'
      ? [2, 8, 14, 20].map((hour) => day + hour * HOUR)
      : [...new Set(context.stations.flatMap((station) => launchTimes(station, day, dayEnd - 1)))]
  const loadSensor = boundSensor(device, 'calibration_load')
  const moduleSensor = boundSensor(device, `radiometer_adc${channel}`)
  const pairs: ReferenceDay[] = []
  for (const time of moments) {
    if (!isRecorded(device, time)) continue
    const pwv = kind === 'gnss' ? gnssAt(device, time) : soundingPwv(context, time, dayEnd)
    const tEff = pwv === null ? null : effectiveTemp(context, time, dayEnd)
    const { alpha, beta } = coefficientsOf(device, config, `adc${channel}`, time)
    if (pwv === null || tEff === null || alpha === null || !beta || beta < 0) continue
    const tau = dryOpacity(alpha, config.altitude_m, config.h0_m) + beta * pwv
    if (tau > HIGH_OPACITY) continue
    const reading = readingAt(device, time)
    pairs.push({
      skyAdc: reading.sky[channel],
      skyTemp: brightnessOf(tau, tEff),
      loadAdc: loadSensor >= 0 ? reading.load[channel] : null,
      loadTemp: loadSensor >= 0 ? reading.temps[loadSensor] + KELVIN : null,
      moduleTemp: moduleSensor >= 0 ? reading.temps[moduleSensor] : null,
    })
  }
  if (!pairs.length) return null
  const medianOf = (key: keyof ReferenceDay) => {
    const values = pairs.map((pair) => pair[key]).filter(present)
    return values.length ? median(values) : null
  }
  return {
    skyAdc: medianOf('skyAdc')!,
    skyTemp: medianOf('skyTemp')!,
    loadAdc: medianOf('loadAdc'),
    loadTemp: medianOf('loadTemp'),
    moduleTemp: medianOf('moduleTemp'),
  }
}

const makeDay = (context: CorrectionContext, key: string, channel: Channel, day: number): CorrectionDay => {
  const { device } = context
  const moduleSensor = boundSensor(device, `radiometer_adc${channel}`)
  const lastModuleTemp = moduleSensor >= 0 ? sensorTemps(device, day - DAY / 2)[moduleSensor] : null
  const calibration = pickCalibration(byTime(device.calibrations), day + DAY - 1, channel, lastModuleTemp)
  const result: CorrectionDay = {
    date: isoTime(day).slice(0, 10),
    slope: null,
    intercept: null,
    calibration_slope: calibration?.slope ?? null,
    calibration_intercept: calibration?.intercept ?? null,
    sky_error: null,
    load_error: null,
    reference: null,
    reference_days: 0,
    module_temp: null,
    temp_drift: 0,
  }
  if (!calibration) return result

  const window = (kind: Kind) => {
    const found = new Map<number, ReferenceDay>()
    for (let back = 1; back <= WINDOW_DAYS; back += 1) {
      const date = day - back * DAY
      if (date + DAY < device.installedAt) break
      const item = remember(referenceCache, `${key}|${kind}|${channel}|${date}`, () => referenceDay(context, channel, kind, date))
      if (item) found.set(date, item)
    }
    return found
  }
  const gnss = window('gnss')
  // GNSS measures at the site, so it replaces the soundings of the same day.
  const days = gnss.size >= MIN_REFERENCE_DAYS ? gnss : new Map([...window('soundings'), ...gnss])
  result.reference_days = days.size
  if (days.size < MIN_REFERENCE_DAYS) return result
  const reference: CorrectionReference = gnss.size >= MIN_REFERENCE_DAYS ? 'gnss' : gnss.size ? 'mixed' : 'soundings'

  const items = [...days.values()]
  const moduleTemps = items.map((item) => item.moduleTemp).filter(present)
  const moduleTemp = moduleTemps.length ? median(moduleTemps) : null
  // The real method measures the drift from hourly steps, which leaves a few percent of error.
  const { moduleDrift, seed } = device.receivers[channel]
  const drift = moduleTemp === null ? 0 : moduleDrift * (1 + 0.03 * gauss(seed + 20, day / DAY))
  const errors = items.map((item) => {
    const shift = moduleTemp === null || item.moduleTemp === null ? 0 : drift * (item.moduleTemp - moduleTemp)
    const sky = calibration.slope * item.skyAdc + calibration.intercept - shift
    const load = item.loadAdc === null ? null : calibration.slope * item.loadAdc + calibration.intercept - shift
    return { sky, skyError: sky - item.skyTemp, load, loadError: load === null ? null : load - item.loadTemp! }
  })
  const sky = median(errors.map((item) => item.sky))
  const skyError = median(errors.map((item) => item.skyError))
  const loads = errors.map((item) => item.load).filter(present)
  const loadError = loads.length ? median(errors.map((item) => item.loadError).filter(present)) : null
  const distance = loads.length ? median(loads) - sky : 0
  // The error grows linearly from the sky to the load; without a load it is constant.
  const growth = loadError !== null && distance > 0 ? (loadError - skyError) / distance : 0
  return {
    ...result,
    slope: calibration.slope * (1 - growth),
    intercept: calibration.intercept * (1 - growth) - skyError + growth * sky,
    sky_error: skyError,
    load_error: loadError,
    reference,
    module_temp: moduleTemp,
    temp_drift: drift * (1 - growth),
  }
}

const dayAt = (context: CorrectionContext, key: string, channel: Channel, day: number) =>
  remember(dayCache, `${key}|${channel}|${day}`, () => makeDay(context, key, channel, day))

const daysBetween = (from: number, to: number) => {
  const days: number[] = []
  for (let day = Math.floor(from / DAY) * DAY; day <= to; day += DAY) days.push(day)
  return days
}

const hasRows = (device: DemoDevice, day: number) =>
  device.logSpans.some((span) => span.from < day + DAY && (span.to ?? Infinity) > day)

export const correctionDays = (context: CorrectionContext, channel: Channel, from: number, to: number) => {
  const key = contextKey(context)
  return daysBetween(from, to)
    .filter((day) => hasRows(context.device, day))
    .map((day) => dayAt(context, key, channel, day))
}

export type Refined = { slope: number; intercept: number; moduleTemp: number | null; drift: number }

let lastKey: { context: CorrectionContext; key: string } | null = null

/** Calibration of a point, or its mean over the days that an averaged point covers. */
export const coefficientsBetween = (context: CorrectionContext, channel: Channel, from: number, to: number): Refined | null => {
  if (lastKey?.context !== context) lastKey = { context, key: contextKey(context) }
  const { key } = lastKey
  const days = daysBetween(from, Math.max(from, to - 1)).map((day) => dayAt(context, key, channel, day))
  const known = days.filter((day) => day.slope !== null)
  if (known.length * 2 <= days.length) return null
  const moduleTemps = known.map((day) => day.module_temp).filter(present)
  return {
    slope: mean(known.map((day) => day.slope!)),
    intercept: mean(known.map((day) => day.intercept!)),
    moduleTemp: moduleTemps.length === known.length ? mean(moduleTemps) : null,
    drift: mean(known.map((day) => day.temp_drift)),
  }
}

export const correctedBrightness = (refined: Refined, adc: number, moduleTemp: number | null) => {
  const value = refined.slope * adc + refined.intercept
  if (refined.moduleTemp === null || moduleTemp === null) return value
  return value - refined.drift * clamp(moduleTemp - refined.moduleTemp, -MAX_DRIFT_DISTANCE_C, MAX_DRIFT_DISTANCE_C)
}

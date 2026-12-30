/** Calibration records, and what the settings of a device make of its volts: calibration in force, alpha and beta. */
import type { AtmosphereSettings, DemoDevice } from './devices'
import { gauss, round, uniform } from './noise'
import { DAY, HOUR, KELVIN, MINUTE, seasonOf, tableCoefficients, type Band, type Season } from './physics'
import { CHANNELS, REFERENCE_V, SETPOINT_C, voltageOf, type Channel } from './receiver'
import { fail, failField, isoTime, keepOwn, newId, say, type Label } from './support'

export type Calibration = {
  id: string
  device_id: string
  created_at: string
  t_black_body_1: number
  t_black_body_2: number
  comment: Label | null
} & Record<`adc${1 | 2 | 3}_${1 | 2}`, number | null> &
  Record<`t_adc${1 | 2 | 3}`, number> &
  Record<`adc${1 | 2 | 3}_${'slope' | 'intercept' | 'noise_temp'}`, number | null>

// --- Records -----------------------------------------------------------------------

const twoPointFit = (t1: number, t2: number, adc1: number | null, adc2: number | null) => {
  if (adc1 === null || adc2 === null || Math.abs(adc2 - adc1) < 1e-12) return { slope: null, intercept: null, noiseTemp: null }
  const slope = (t2 - t1) / (adc2 - adc1)
  const [hot, cold] = t1 >= t2 ? [{ t: t1, adc: adc1 }, { t: t2, adc: adc2 }] : [{ t: t2, adc: adc2 }, { t: t1, adc: adc1 }]
  const y = Math.abs(cold.adc) >= 1e-12 ? hot.adc / cold.adc : Number.NaN
  const noiseTemp = Number.isFinite(y) && Math.abs(y - 1) >= 1e-12 ? (hot.t - cold.t * y) / (y - 1) : null
  return { slope, intercept: t1 - slope * adc1, noiseTemp }
}

const finiteOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const NO_TEMPERATURE = { ru: 'укажите температуры обеих нагрузок', en: 'enter the temperatures of both loads' }

const fillCalibration = (base: Pick<Calibration, 'id' | 'device_id' | 'created_at' | 'comment'>, body: any): Calibration => {
  const t1 = finiteOrNull(body?.t_black_body_1) ?? failField(NO_TEMPERATURE)
  const t2 = finiteOrNull(body?.t_black_body_2) ?? failField(NO_TEMPERATURE)
  const result: any = { ...base, t_black_body_1: t1, t_black_body_2: t2 }
  let usable = 0
  for (const adc of [1, 2, 3]) {
    const first = finiteOrNull(body[`adc${adc}_1`])
    const second = finiteOrNull(body[`adc${adc}_2`])
    const fit = twoPointFit(t1, t2, first, second)
    if (fit.slope !== null) usable += 1
    result[`adc${adc}_1`] = first
    result[`adc${adc}_2`] = second
    result[`t_adc${adc}`] = finiteOrNull(body[`t_adc${adc}`]) ?? 25
    result[`adc${adc}_slope`] = fit.slope
    result[`adc${adc}_intercept`] = fit.intercept
    result[`adc${adc}_noise_temp`] = fit.noiseTemp
  }
  if (!usable) fail(400, { ru: 'Ни в одном канале нет двух разных точек', en: 'No channel has two different points' })
  return result
}

const CALIBRATION_EVERY = 75 * DAY
const NITROGEN_K = 77.3
const FIRST = { ru: 'Ввод в эксплуатацию, жидкий азот', en: 'Commissioning, liquid nitrogen' }
const REGULAR = { ru: 'Плановая калибровка, жидкий азот', en: 'Scheduled calibration, liquid nitrogen' }

/** Calibrations since the installation of the device. */
export const pastCalibrations = (device: Omit<DemoDevice, 'calibrations'>) => {
  const items: Calibration[] = []
  const end = device.silentSince ?? Date.now()
  for (let i = 0; device.installedAt + i * CALIBRATION_EVERY < end; i += 1) {
    const time = device.installedAt + i * CALIBRATION_EVERY + 7 * HOUR + Math.floor(uniform(device.seed + 80, i) * 240) * MINUTE
    if (time >= end) break
    const loadK = SETPOINT_C - 0.4 + KELVIN
    // Taken slightly below the working temperature, so a calibration made in the demo is always a closer match.
    const body: any = { t_black_body_1: NITROGEN_K, t_black_body_2: round(loadK, 2), t_adc1: 29.2 }
    body.adc1_1 = body.adc1_2 = REFERENCE_V
    for (const channel of CHANNELS) {
      const { slope, seed } = device.receivers[channel]
      const point = (kelvin: number, index: number) =>
        round(voltageOf(device, channel, kelvin, time, SETPOINT_C) + (0.05 * gauss(seed + 81, index)) / slope, 6)
      body[`adc${channel}_1`] = point(NITROGEN_K, 2 * i)
      body[`adc${channel}_2`] = point(loadK, 2 * i + 1)
      body[`t_adc${channel}`] = 29.2
    }
    items.push(fillCalibration({
      id: `demo-cal-${device.id}-${i + 1}`, device_id: device.id, created_at: isoTime(time), comment: i ? REGULAR : FIRST,
    }, body))
  }
  return items
}

const indexOf = (device: DemoDevice, id: string) => {
  const index = device.calibrations.findIndex((item) => item.id === id)
  return index >= 0 ? index : fail(404, { ru: 'Калибровка не найдена', en: 'Calibration not found' })
}

export const listCalibrations = (device: DemoDevice, limit: number, offset: number) => ({
  items: byTime(device.calibrations).reverse().slice(offset, offset + limit),
  total: device.calibrations.length,
  limit,
  offset,
})

export const addCalibration = (device: DemoDevice, body: any) => {
  const item = fillCalibration({
    id: newId('cal'), device_id: device.id, created_at: isoTime(Date.now()), comment: String(body?.comment ?? '').trim() || null,
  }, body)
  device.calibrations.push(item)
  device.calibrationBody = 'cold'
  device.revision += 1
  return item
}

export const updateCalibration = (device: DemoDevice, id: string, body: any) => {
  const index = indexOf(device, id)
  const { created_at, comment } = device.calibrations[index]
  const typed = String(body?.comment ?? '').trim()
  const item = fillCalibration({ id, device_id: device.id, created_at, comment: typed ? keepOwn(comment, typed) : null }, body)
  device.calibrations[index] = item
  device.revision += 1
  return item
}

export const deleteCalibration = (device: DemoDevice, id: string) => {
  device.calibrations.splice(indexOf(device, id), 1)
  device.revision += 1
  return { status: 'ok' }
}

// --- Use ---------------------------------------------------------------------------

export const byTime = (items: Calibration[]) =>
  [...items].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))

/** Among the calibrations made so far, the one taken at the closest module temperature; the latest on a tie. */
export const pickCalibration = (ordered: Calibration[], time: number, channel: 1 | Channel, moduleTemp: number | null) => {
  const known = Math.max(1, ordered.filter((item) => Date.parse(item.created_at) <= time).length)
  let best: { slope: number; intercept: number; distance: number } | null = null
  for (const item of ordered.slice(0, known)) {
    const slope = item[`adc${channel}_slope`]
    const intercept = item[`adc${channel}_intercept`]
    if (slope === null || intercept === null) continue
    const distance = moduleTemp === null ? 0 : Math.abs(item[`t_adc${channel}`] - moduleTemp)
    if (!best || distance <= best.distance) best = { slope, intercept, distance }
  }
  return best
}

export const boundSensor = (device: DemoDevice, role: string) => {
  const address = device.config.temp_bindings[role]
  return address ? device.config.temp_addresses.indexOf(address) : -1
}

export const bandOf = (adc: string, label: string | undefined, mode: string): Band | null => {
  if (mode === '2mm' || mode === '3mm') return mode
  const text = (label || '').toLowerCase().replace(/\s+/g, '')
  if (/2(mm|мм)/.test(text)) return '2mm'
  if (/3(mm|мм)/.test(text)) return '3mm'
  return adc === 'adc2' ? '2mm' : adc === 'adc3' ? '3mm' : null
}

export type Coefficients = { alpha: number | null; beta: number | null }

export const coefficientsOf = (
  device: DemoDevice,
  config: AtmosphereSettings,
  adc: 'adc1' | 'adc2' | 'adc3',
  time: number,
): Coefficients => {
  const settings = config.bands[adc]
  const mode = settings?.mode ?? 'auto'
  const manual = { alpha: settings?.alpha ?? null, beta: settings?.beta ?? null }
  if (mode === 'off') return { alpha: null, beta: null }
  if (mode === 'manual') return manual
  const band = bandOf(adc, say(device.config.adc_labels[adc] ?? ''), mode)
  if (!band) return { alpha: null, beta: null }
  const season = config.season === 'auto' ? seasonOf(time) : (config.season as Season)
  const table = tableCoefficients(band, config.altitude_m, season)
  return { alpha: manual.alpha ?? table.alpha, beta: manual.beta ?? table.beta }
}

/** Whether rows were being recorded at the moment. */
export const isRecorded = (device: DemoDevice, time: number) =>
  time <= Date.now() && device.logSpans.some((span) => time >= span.from && time <= (span.to ?? Infinity))

/** The instrument: thermostat, module sensors and what the ADC shows for a given sky. */
import { clamp, gauss, wave } from './noise'
import { DAY, HOUR, KELVIN, MINUTE, SECOND, skyBrightness, weatherAt, type Band } from './physics'
import type { DemoDevice } from './devices'

export type Channel = 2 | 3
export const CHANNELS: Channel[] = [2, 3]
const BAND_OF: Record<Channel, Band> = { 2: '2mm', 3: '3mm' }

export type Receiver = {
  seed: number
  /** Kelvin per volt */
  slope: number
  /** Receiver noise temperature, K */
  noiseTemp: number
  /** How far the gain wanders within months, K */
  wander: number
  /** Response to the module temperature, K/°C */
  moduleDrift: number
  /** Noise of one 5 s average, K */
  noise: number
}

/** The first ADC channel watches a constant voltage, so it has no calibration. */
export const REFERENCE_V = 1.05

/** One row: 5 s of the sky and 5 s of the internal load. */
export const ROW_STEP = 10 * SECOND
export const SETPOINT_C = 30
/** The thermostat holds this place at SETPOINT_C with the heater off at the box temperature. */
export const HEATER_GAIN_C = 45

/** What the inside of the unit would cool to without the heater, °C. */
export const boxTemperature = (device: DemoDevice, time: number) =>
  10 + 0.45 * weatherAt(device.climate, time).freeTemp

export type ThermalRecord = { time: number; offset: number; heater: number }

const usualHeater = (device: DemoDevice, time: number) =>
  clamp(((SETPOINT_C - boxTemperature(device, time)) / HEATER_GAIN_C) * 100, 2, 98)

/** Thermostat state: the settled one, or what the live simulation wrote down in this session. */
export const thermalAt = (device: DemoDevice, time: number): Omit<ThermalRecord, 'time'> => {
  const log = device.thermalLog
  if (log.length && time >= log[0].time) {
    let low = 0
    let high = log.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (log[middle].time <= time) low = middle
      else high = middle - 1
    }
    if (time - log[low].time < MINUTE) return log[low]
  }
  return { offset: 0, heater: usualHeater(device, time) }
}

/** Ripple around the setpoint, within ±0.2 °C. */
const ripple = (seed: number, time: number) =>
  0.2 *
  Math.tanh(
    (0.09 * wave(seed, time, 38 * MINUTE) + 0.07 * wave(seed + 1, time, 4 * HOUR) + 0.03 * wave(seed + 2, time, 7 * MINUTE)) /
      0.2,
  )

/** t1 and t2 are the receiver modules, t3 the load, t4 the case, t5 the power supply. */
export const sensorTemps = (device: DemoDevice, time: number, thermal = thermalAt(device, time)) => {
  const { seed } = device
  const shared = ripple(seed + 40, time)
  const box = boxTemperature(device, time)
  return [
    SETPOINT_C + thermal.offset + shared,
    SETPOINT_C + thermal.offset + 0.7 * shared + 0.3 * ripple(seed + 44, time),
    SETPOINT_C - 0.4 + 0.8 * thermal.offset + 0.8 * shared + 0.05 * wave(seed + 48, time, 2 * HOUR),
    15 + 0.42 * box + 0.4 * thermal.offset + 0.3 * wave(seed + 49, time, 50 * MINUTE),
    22 + 0.4 * box + 0.06 * thermal.heater + 0.3 * wave(seed + 50, time, 35 * MINUTE),
  ]
}

const COLD_POINT_K = 40
const LOAD_POINT_K = 303

/** Volts for a body of a known temperature; the gain slowly wanders between calibrations. */
export const voltageOf = (device: Pick<DemoDevice, 'receivers'>, channel: Channel, kelvin: number, time: number, moduleTemp: number) => {
  const { seed, slope, noiseTemp, wander, moduleDrift } = device.receivers[channel]
  const cold = wander * (0.9 * wave(seed, time, 45 * DAY) + 0.3 * wave(seed + 1, time, 12 * DAY))
  const warm = 0.55 * cold + 0.6 * wander * wave(seed + 2, time, 60 * DAY)
  const error = cold + ((warm - cold) * (kelvin - COLD_POINT_K)) / (LOAD_POINT_K - COLD_POINT_K)
  return (kelvin + error + moduleDrift * (moduleTemp - SETPOINT_C) + noiseTemp) / slope
}

export type Reading = {
  sky: Record<Channel, number>
  load: Record<Channel, number>
  temps: number[]
  busV: number
  busI: number
}

/** Noise-free reading of a moment. */
export const readingAt = (device: DemoDevice, time: number): Reading => {
  const thermal = thermalAt(device, time)
  const temps = sensorTemps(device, time, thermal)
  const loadK = temps[2] + KELVIN
  const pwv = weatherAt(device.climate, time).pwv
  const sky = {} as Record<Channel, number>
  const load = {} as Record<Channel, number>
  for (const channel of CHANNELS) {
    const moduleTemp = temps[channel - 2]
    sky[channel] = voltageOf(device, channel, skyBrightness(device.climate, BAND_OF[channel], time, pwv), time, moduleTemp)
    load[channel] = voltageOf(device, channel, loadK, time, moduleTemp)
  }
  const busI = 0.62 + (1.9 * thermal.heater) / 100
  return { sky, load, temps, busI, busV: 24.15 - 0.12 * busI + 0.04 * wave(device.seed + 51, time, 3 * HOUR) }
}

/** Mean of `count` noisy rows; `index` keeps the noise of a row the same in every request. */
export const withNoise = (device: DemoDevice, reading: Reading, index: number, count = 1): Reading => {
  const shrink = 1 / Math.sqrt(count)
  const noisy = (values: Record<Channel, number>, shift: number) => {
    const result = {} as Record<Channel, number>
    for (const channel of CHANNELS) {
      const { seed, noise, slope } = device.receivers[channel]
      result[channel] = values[channel] + (noise * shrink * gauss(seed + shift, index)) / slope
    }
    return result
  }
  return {
    sky: noisy(reading.sky, 10),
    load: noisy(reading.load, 11),
    temps: reading.temps.map((value, i) => value + 0.015 * shrink * gauss(device.seed + 60 + i, index)),
    busV: reading.busV + 0.01 * shrink * gauss(device.seed + 66, index),
    busI: reading.busI + 0.006 * shrink * gauss(device.seed + 67, index),
  }
}

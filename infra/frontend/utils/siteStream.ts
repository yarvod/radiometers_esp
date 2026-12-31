/**
 * What a made-up WMK-23 sends, for the data section of the public page. Topics, fields, file names and
 * columns are those of the firmware; the values move slowly. No clock and no chance here: the server
 * and the browser must draw the same first picture.
 */
import { skyTemperature, type Band } from './atmosphereModel'

const BOOT = 12
const TOPIC = 'wmk23'
/** The first file of the picture was opened at this moment; all seconds below count from it. */
const OPENED_AT = Date.UTC(2026, 11, 31, 8, 4, 12)
/** One measurement: five seconds of the sky and five of the internal load. */
export const CYCLE_S = 10
/** The live stream starts eight hours later: the files of these hours are already in the storage. */
export const LIVE_FROM_S = 29000

const round = (value: number, digits: number) => Number(value.toFixed(digits))
const isoAt = (seconds: number) => `${new Date(OPENED_AT + seconds * 1000).toISOString().slice(0, 19)}Z`

// --- Measurement ------------------------------------------------------------------
/** The first ADC watches a constant voltage; the second and the third are the 2 and 3 mm channels. */
const REFERENCE_V = 1.05
const RECEIVERS: Record<Band, { noiseK: number; kelvinPerVolt: number }> = {
  '2mm': { noiseK: 547, kelvinPerVolt: 620 },
  '3mm': { noiseK: 456, kelvinPerVolt: 560 },
}

/** Repeatable noise, −1…1. */
const noise = (seconds: number, seed: number) => {
  const value = Math.sin(seconds * 0.713 + seed * 78.233) * 9631.17
  return 2 * (value - Math.floor(value)) - 1
}

const readingAt = (seconds: number, pwv: number) => {
  const water = pwv * (1 + 0.05 * Math.sin(seconds / 310) + 0.02 * Math.sin(seconds / 73))
  const temps = [36.02 + 0.09 * Math.sin(seconds / 420), 35.87 + 0.07 * Math.sin(seconds / 420 - 0.6)]
  const volts = (band: Band, kelvin: number, seed: number) => {
    const { noiseK, kelvinPerVolt } = RECEIVERS[band]
    return (kelvin + noiseK + 0.15 * noise(seconds, seed)) / kelvinPerVolt
  }
  const loadK = 273.15 + temps[1]
  return {
    adc2: volts('2mm', skyTemperature('2mm', water), 1),
    adc3: volts('3mm', skyTemperature('3mm', water), 2),
    adc2Cal: volts('2mm', loadK, 3),
    adc3Cal: volts('3mm', loadK, 4),
    temps: temps.map((value, i) => round(value + 0.015 * noise(seconds, 5 + i), 2)),
    busV: 24.06 + 0.01 * noise(seconds, 7),
    busI: 0.94 + 0.02 * noise(seconds, 8),
    lat: 43.5 + 4e-6 * noise(seconds, 9),
    lon: 42.5 + 4e-6 * noise(seconds, 10),
    alt: 2100 + 0.7 * noise(seconds, 11),
    meteo: {
      tempC: round(-6.4 + 0.5 * Math.sin(seconds / 900), 1),
      humidityPct: Math.round(58 + 4 * Math.sin(seconds / 700)),
    },
  }
}

// --- MQTT -------------------------------------------------------------------------
/** Body of the `measure` topic, shortened, in the order of the firmware. */
export const measureMessage = (seconds: number, pwv: number) => {
  const reading = readingAt(seconds, pwv)
  return {
    timestampIso: isoAt(seconds),
    adc2: round(reading.adc2, 6),
    adc3: round(reading.adc3, 6),
    temps: reading.temps,
    adc2Cal: round(reading.adc2Cal, 6),
    adc3Cal: round(reading.adc3Cal, 6),
    gpsLat: round(reading.lat, 7),
    gpsLon: round(reading.lon, 7),
    meteo: reading.meteo,
  }
}

export type LogLine = { topic: string; body: string }
export const logLine = (channel: 'measure' | 'state', message: object): LogLine =>
  ({ topic: `${TOPIC}/${channel}`, body: JSON.stringify(message) })

/** Body of the `state` topic, shortened. */
export const stateMessage = (seconds: number, pwv: number) => {
  const { adc2, adc3, busV, temps } = readingAt(seconds, pwv)
  return { voltage1: REFERENCE_V, voltage2: round(adc2, 6), voltage3: round(adc3, 6), inaBusVoltage: round(busV, 3), heaterPower: round(41 - 8 * (temps[0] - 36), 1) }
}

export type JsonLine = { indent: string; key: string; value: string; comma: string; tone: string }
const TONES: Record<string, string> = { adc2: 'b2mm', adc2Cal: 'b2mm', adc3: 'b3mm', adc3Cal: 'b3mm' }

/** Readable JSON line by line: objects open up, arrays stay on one line. */
export const jsonLines = (message: object, name = '', indent = '', comma = ''): JsonLine[] => {
  const entries = Object.entries(message)
  return [
    { indent, key: name, value: '{', comma: '', tone: '' },
    ...entries.flatMap(([key, value], i) => {
      const next = i < entries.length - 1 ? ',' : ''
      if (value && typeof value === 'object' && !Array.isArray(value)) return jsonLines(value, key, `${indent}  `, next)
      const text = Array.isArray(value) ? `[${value.join(', ')}]` : JSON.stringify(value)
      return [{ indent: `${indent}  `, key, value: text, comma: next, tone: TONES[key] ?? (typeof value === 'string' ? 'string' : '') }]
    }),
    { indent, key: '', value: '}', comma, tone: '' },
  ]
}

// --- S3 ---------------------------------------------------------------------------
const HOUR_S = 3600
const FOLDERS = [
  { name: 'radiometers', prefix: 'data', extension: 'txt', size: (hour: number) => `${57 + (hour % 2)}KiB` },
  { name: 'meteo', prefix: 'meteo', extension: 'txt', size: (hour: number) => `${25 + (hour % 3)}KiB` },
  { name: 'gps', prefix: 'gps_rtcm3', extension: 'rtcm3', size: (hour: number) => `1.${7 + (hour % 3)}MiB` },
]

const openedAt = (index: number) => Math.floor(index / FOLDERS.length) * (HOUR_S + 4) + (index % FOLDERS.length) * 3

/** Files in the order in which they reach the storage: every hour brings one of each kind. */
export const storedFile = (index: number) => {
  const folder = FOLDERS[index % FOLDERS.length]
  const stamp = isoAt(openedAt(index)).slice(0, 19).replace(/[-:]/g, '').replace('T', '_')
  return {
    index,
    size: folder.size(Math.floor(index / FOLDERS.length)),
    key: `${folder.name}/${folder.prefix}_${stamp}_${BOOT}.${folder.extension}`,
  }
}

const CSV_HEADER = 'timestamp_iso,timestamp_ms,adc1,adc2,adc3,temp1,temp2,bus_v,bus_i,bus_p,adc1_cal,adc2_cal,adc3_cal,'
  + 'gps_lat,gps_lon,gps_alt,gps_fix_quality,gps_satellites,gps_fix_age_ms'

/** First lines of the newest radiometer file among `index` and the files before it, split into cells. */
export const fileHead = (index: number, pwv: number, rows: number) => {
  const file = index - (index % FOLDERS.length)
  const lines = Array.from({ length: rows }, (_, row) => {
    const seconds = openedAt(file) + (row + 1) * CYCLE_S
    const r = readingAt(seconds, pwv)
    return [
      isoAt(seconds), String(OPENED_AT + seconds * 1000),
      ...[REFERENCE_V, r.adc2, r.adc3].map((value) => value.toFixed(6)),
      ...r.temps.map((value) => value.toFixed(2)),
      ...[r.busV, r.busI, r.busV * r.busI].map((value) => value.toFixed(3)),
      ...[REFERENCE_V, r.adc2Cal, r.adc3Cal].map((value) => value.toFixed(6)),
      r.lat.toFixed(8), r.lon.toFixed(8), r.alt.toFixed(3), '1', '22', String(400 + Math.round(180 * noise(seconds, 13))),
    ]
  })
  return { key: storedFile(file).key, lines: [CSV_HEADER.split(','), ...lines] }
}

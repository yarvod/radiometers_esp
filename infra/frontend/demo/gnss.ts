/** GNSS PWV datasets: generated ones follow the sky of the device, imported ones keep the rows of the file. */
import type {
  GnssData,
  GnssDataImportResponse,
  GnssDataMeasurementPoint,
  GnssDataSeriesResponse,
} from '~/types/device'
import { devices, type DemoDevice } from './devices'
import { gauss, round, wave } from './noise'
import { DAY, HOUR, MINUTE, weatherAt } from './physics'
import { fail, failField, isoTime, keepOwn, newId, say, type Draft, type Label, type Text } from './support'

type Row = { time: number; pw: number; spw: number | null; temp: number | null }

type Dataset = {
  id: string
  device: DemoDevice
  name: Label
  description: Label | null
  createdAt: number
  updatedAt: number
  importedAt: number | null
  generated: { from: number; to: number | null; step: number; bias: number; seed: number } | null
  /** Imported rows, by time; they win over generated ones */
  rows: Map<number, Row>
}

/** New files of a working receiver arrive every three hours. */
const latestImport = (device: DemoDevice) => Math.floor((device.silentSince ?? Date.now()) / (3 * HOUR)) * 3 * HOUR

const generatedEnd = (dataset: Dataset) => dataset.generated?.to ?? latestImport(dataset.device)

const generatedRow = (dataset: Dataset, time: number): Row => {
  const { bias, seed, step } = dataset.generated!
  const { pwv, temp } = weatherAt(dataset.device.climate, time)
  const index = time / step
  return {
    time,
    pw: round(Math.max(0.1, pwv + bias + 0.14 * wave(seed, time, 5 * HOUR) + 0.06 * gauss(seed + 1, index)), 2),
    spw: round(0.28 + 0.05 * gauss(seed + 2, index), 2),
    temp: round(temp, 1),
  }
}

const rowsBetween = (dataset: Dataset, from: number, to: number, limit: number) => {
  const result = [...dataset.rows.values()].filter((row) => row.time >= from && row.time <= to)
  if (dataset.generated) {
    const { step } = dataset.generated
    const end = Math.min(to, generatedEnd(dataset))
    let time = Math.ceil(Math.max(from, dataset.generated.from) / step) * step
    for (let count = 0; time <= end && count <= limit; time += step, count += 1) {
      if (!dataset.rows.has(time)) result.push(generatedRow(dataset, time))
    }
  }
  return result.sort((a, b) => a.time - b.time)
}

let datasets: Dataset[] = devices
  .filter((device) => device.gnssPosition)
  .flatMap((device, index) => {
    const from = device.installedAt + 2 * DAY
    const main: Dataset = {
      id: `demo-gnss-${device.id}-1`,
      device,
      name: { ru: 'Приёмник на площадке', en: 'On-site receiver' },
      description: { ru: 'PWV по зенитной тропосферной задержке, шаг 30 минут', en: 'PWV from the zenith tropospheric delay, every 30 minutes' },
      createdAt: from,
      updatedAt: latestImport(device),
      importedAt: null,
      generated: { from, to: null, step: 30 * MINUTE, bias: [0.05, -0.04, 0.08][index % 3], seed: device.seed + 500 },
      rows: new Map(),
    }
    if (device.id !== 'demo-mountain') return [main]
    const end = from + 120 * DAY
    const processed: Dataset = {
      ...main,
      id: `demo-gnss-${device.id}-2`,
      name: { ru: 'Постобработка PPP', en: 'PPP post-processing' },
      description: { ru: 'Точные орбиты и часы, шаг 1 час, первые четыре месяца', en: 'Precise orbits and clocks, hourly, the first four months' },
      createdAt: end + 9 * DAY,
      updatedAt: end + 9 * DAY,
      importedAt: end + 9 * DAY,
      generated: { from, to: end, step: HOUR, bias: 0.01, seed: device.seed + 510 },
      rows: new Map(),
    }
    return [main, processed]
  })

const view = (dataset: Dataset): Draft<GnssData> => {
  let start = Infinity
  let end = -Infinity
  let count = dataset.rows.size
  for (const time of dataset.rows.keys()) {
    start = Math.min(start, time)
    end = Math.max(end, time)
  }
  if (dataset.generated) {
    const { from, step } = dataset.generated
    const first = Math.ceil(from / step) * step
    const last = Math.floor(generatedEnd(dataset) / step) * step
    count += Math.floor((last - first) / step) + 1
    for (const time of dataset.rows.keys()) if (time >= first && time <= last && time % step === 0) count -= 1
    start = Math.min(start, first)
    end = Math.max(end, last)
  }
  const imported = dataset.importedAt ?? (dataset.generated ? latestImport(dataset.device) + 6 * MINUTE : null)
  return {
    id: dataset.id,
    device_id: dataset.device.id,
    name: dataset.name,
    description: dataset.description,
    measurement_count: count,
    start_at: count ? isoTime(start) : null,
    end_at: count ? isoTime(end) : null,
    last_import_at: imported === null ? null : isoTime(Math.min(imported, Date.now())),
    created_at: isoTime(dataset.createdAt),
    updated_at: isoTime(dataset.updatedAt),
  }
}

const ofDevice = (device: DemoDevice) => datasets.filter((dataset) => dataset.device === device)

const requireDataset = (device: DemoDevice, id: string) =>
  ofDevice(device).find((dataset) => dataset.id === id) ?? fail(404, { ru: 'Набор ГНСС не найден', en: 'GNSS dataset not found' })

const checkName = (device: DemoDevice, raw: unknown, except?: Dataset) => {
  const name = String(raw ?? '').trim()
  if (!name) fail(400, { ru: 'Введите название набора', en: 'Enter a name for the dataset' })
  if (ofDevice(device).some((dataset) => dataset !== except && say(dataset.name) === name)) {
    fail(409, { ru: 'Набор с таким названием уже есть', en: 'A dataset with this name already exists' })
  }
  return name
}

export const listGnss = (device: DemoDevice) => ofDevice(device).sort((a, b) => a.createdAt - b.createdAt).map(view)

export const createGnss = (device: DemoDevice, body: any) => {
  const dataset: Dataset = {
    id: newId('gnss'),
    device,
    name: checkName(device, body?.name),
    description: String(body?.description ?? '').trim() || null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    importedAt: null,
    generated: null,
    rows: new Map(),
  }
  datasets.push(dataset)
  device.revision += 1
  return view(dataset)
}

export const updateGnss = (device: DemoDevice, id: string, body: any) => {
  const dataset = requireDataset(device, id)
  if (body?.name !== undefined && body.name !== null) {
    dataset.name = keepOwn(dataset.name, checkName(device, body.name, dataset))
  }
  if (body?.description !== undefined) {
    const typed = String(body.description ?? '').trim()
    dataset.description = typed ? keepOwn(dataset.description, typed) : null
  }
  dataset.updatedAt = Date.now()
  return view(dataset)
}

export const deleteGnss = (device: DemoDevice, id: string) => {
  const dataset = requireDataset(device, id)
  datasets = datasets.filter((item) => item !== dataset)
  device.revision += 1
  return { status: 'ok' }
}

export const gnssSeries = (device: DemoDevice, params: URLSearchParams): Draft<GnssDataSeriesResponse> => {
  const from = Date.parse(params.get('from') || '')
  const to = Date.parse(params.get('to') || '')
  if (!Number.isFinite(from) || !Number.isFinite(to)) failField({ ru: 'проверьте даты начала и конца', en: 'check the start and end dates' })
  const limit = Math.max(1, Math.min(200000, Number(params.get('limit_per_dataset')) || 10000))
  const wanted = params.getAll('ids')
  const selected = ofDevice(device).filter((dataset) => !wanted.length || wanted.includes(dataset.id))
  return {
    items: selected.map((dataset) => {
      const rows = rowsBetween(dataset, from, to, limit)
      const points: GnssDataMeasurementPoint[] = rows.slice(0, limit).map((row) => ({
        measured_at: isoTime(row.time),
        timestamp_ms: row.time,
        pw_mm: row.pw,
        spw_mm: row.spw,
        temperature_c: row.temp,
      }))
      return { dataset: view(dataset), points, capped: rows.length > limit }
    }),
    limit_per_dataset: limit,
  }
}

const REFERENCE_GAP = 40 * MINUTE

/** PWV of the datasets next to a moment, the median when there are several. */
export const gnssAt = (device: DemoDevice, time: number): number | null => {
  const values: number[] = []
  for (const dataset of ofDevice(device)) {
    const near: Row[] = []
    if (dataset.generated) {
      const { from, step } = dataset.generated
      const nearest = Math.round(time / step) * step
      if (nearest >= from && nearest <= generatedEnd(dataset)) near.push(generatedRow(dataset, nearest))
    }
    for (const row of dataset.rows.values()) if (Math.abs(row.time - time) <= REFERENCE_GAP) near.push(row)
    if (near.length) values.push(near.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a)).pw)
  }
  if (!values.length) return null
  values.sort((a, b) => a - b)
  const middle = values.length >> 1
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
}

const parseLine = (line: string): Row | null => {
  const parts = line.split(/\s+/)
  if (parts.length !== 9) return null
  const [year, month, day, hour, minute, second, pw, spw, temp] = parts.map(Number)
  const time = Date.UTC(year, month - 1, day, hour, minute, second)
  const date = new Date(time)
  // Date.UTC moves month 13 to the next year and year 26 to 1926 instead of refusing them.
  const exact = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return exact && Number.isFinite(pw)
    ? { time, pw, spw: Number.isFinite(spw) ? spw : null, temp: Number.isFinite(temp) ? temp : null }
    : null
}

const BAD_NUMBER: Text = { ru: 'неверное число или дата', en: 'invalid number or date' }
const BAD_COLUMNS: Text = { ru: 'нужно 9 столбцов через пробел', en: 'expected 9 columns separated by spaces' }
const NO_ROWS: Text = { ru: 'В файле нет строк с данными ГНСС', en: 'The file has no rows with GNSS data' }

const rowError = (line: number, reason: Text): Text => ({ ru: `Строка ${line}: ${reason.ru}`, en: `Line ${line}: ${reason.en}` })

export const importGnss = async (device: DemoDevice, id: string, body: unknown): Promise<Draft<GnssDataImportResponse>> => {
  const dataset = requireDataset(device, id)
  const file = body instanceof FormData ? body.get('file') : null
  if (!(file instanceof Blob)) return failField({ ru: 'выберите файл', en: 'choose a file' })
  const errors: Text[] = []
  const parsed: Row[] = []
  let skipped = 0
  ;(await file.text()).split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    if (!line || line.startsWith('%')) return
    const row = parseLine(line)
    if (row) {
      parsed.push(row)
      return
    }
    skipped += 1
    if (errors.length < 20) errors.push(rowError(index + 1, line.split(/\s+/).length === 9 ? BAD_NUMBER : BAD_COLUMNS))
  })
  if (!parsed.length) fail(400, { errors: errors.length ? errors : [NO_ROWS] })
  const unique = new Map(parsed.map((row) => [row.time, row]))
  unique.forEach((row, time) => dataset.rows.set(time, row))
  dataset.updatedAt = Date.now()
  dataset.importedAt = Date.now()
  device.revision += 1
  const times = [...unique.keys()].sort((a, b) => a - b)
  return {
    dataset: view(dataset),
    parsed_rows: parsed.length,
    upserted_rows: unique.size,
    duplicate_rows: parsed.length - unique.size,
    skipped_rows: skipped,
    first_timestamp: isoTime(times[0]),
    last_timestamp: isoTime(times[times.length - 1]),
    errors,
  }
}

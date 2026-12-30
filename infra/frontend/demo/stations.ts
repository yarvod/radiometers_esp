/** Upper-air stations of the demo with their balloon archive, load and export jobs, schedule. */
import { round, seedOf } from './noise'
import {
  absoluteHumidity,
  columnMetrics,
  DAY,
  HOUR,
  KELVIN,
  soundingLevels,
  type Climate,
  type ColumnMetrics,
} from './physics'
import { fail, failField, isoTime, keepOwn, newId, say, type Label, type Text } from './support'

export type DemoStation = {
  id: string
  station_id: string
  name: Label
  lat: number | null
  lon: number | null
  src: string | null
  updated_at: string | null
  created_at: string
  climate: Climate
  /** Height of the launch site, m */
  ground: number
  /** Time span that the schedule has been collecting the regular launches for */
  archive: { from: number; to: number | null } | null
  /** Launches loaded by hand */
  loaded: Set<number>
}

const LAUNCH_STEP = 12 * HOUR
/** A launch appears in the archive this long after its nominal time. */
const PUBLISH_DELAY = 1.5 * HOUR
const ARCHIVE_START = Date.UTC(2025, 8, 1)

type ClimateInput = Omit<Climate, 'seed'>
const climate = (name: string, input: ClimateInput): Climate => ({ seed: seedOf(name) % 1_000_000, ...input })

/** Air that both a demo device and the station next to it are in. */
export const SITE_CLIMATES = {
  mountain: climate('mountain', {
    latitude: 43.5, longitude: 42.5, altitude: 2100, tempMean: 3.5, tempSwing: 9.5, humidity: 0.58, wind: 3.6, windDir: 240,
  }),
  tundra: climate('tundra', {
    latitude: 67, longitude: 72.5, altitude: 40, tempMean: -4.5, tempSwing: 18.5, humidity: 0.85, wind: 5.2, windDir: 200,
  }),
  coast: climate('coast', {
    latitude: 43, longitude: 132, altitude: 60, tempMean: 5, tempSwing: 14.5, humidity: 0.76, wind: 4.6, windDir: 330,
  }),
  roof: climate('roof', {
    latitude: 56, longitude: 44, altitude: 150, tempMean: 5.5, tempSwing: 13.5, humidity: 0.9, wind: 3, windDir: 220,
  }),
}

const station = (
  code: string,
  title: Text,
  lat: number,
  lon: number,
  ground: number,
  air: Climate,
  scheduled: boolean,
): DemoStation => ({
  id: `demo-station-${code}`,
  station_id: code,
  name: { ru: `Демо · ${title.ru}`, en: `Demo · ${title.en}` },
  lat,
  lon,
  src: 'DEMO',
  updated_at: isoTime(Math.floor(Date.now() / DAY) * DAY + 2 * HOUR - DAY),
  created_at: isoTime(ARCHIVE_START - 7 * DAY),
  climate: air,
  ground,
  archive: scheduled ? { from: ARCHIVE_START, to: null } : null,
  loaded: new Set(),
})

const remote = (
  code: string,
  title: Text,
  lat: number,
  lon: number,
  ground: number,
  tempMean: number,
  tempSwing: number,
) =>
  station(code, title, lat, lon, ground, climate(code, {
    latitude: lat, longitude: lon, altitude: ground, tempMean, tempSwing, humidity: 0.78, wind: 4, windDir: 250,
  }), false)

export const stations: DemoStation[] = [
  station('DM101', { ru: 'Предгорье', en: 'Foothills' }, 44, 43, 600, SITE_CLIMATES.mountain, true),
  station('DM102', { ru: 'Тундра', en: 'Tundra' }, 66.5, 71.5, 20, SITE_CLIMATES.tundra, true),
  station('DM103', { ru: 'Залив', en: 'Bay' }, 43.5, 131.5, 60, SITE_CLIMATES.coast, true),
  station('DM104', { ru: 'Средняя полоса', en: 'Central plain' }, 56.5, 43.5, 130, SITE_CLIMATES.roof, true),
  remote('DM105', { ru: 'Северные озёра', en: 'Northern lakes' }, 62, 34, 110, 3, 13),
  remote('DM106', { ru: 'Степь', en: 'Steppe' }, 51, 55, 90, 5, 17),
  remote('DM107', { ru: 'Уральский хребет', en: 'Ural ridge' }, 60, 59.5, 300, 1, 16),
  remote('DM108', { ru: 'Большая река', en: 'Great river' }, 61, 90, 60, -4, 20.5),
  remote('DM109', { ru: 'Плато', en: 'Plateau' }, 66, 100, 280, -11, 25),
  remote('DM110', { ru: 'Мерзлота', en: 'Permafrost' }, 62.5, 130, 100, -9, 28),
  remote('DM111', { ru: 'Забайкальские сопки', en: 'Transbaikal hills' }, 52, 114, 680, -2, 20),
  remote('DM112', { ru: 'Полуостров', en: 'Peninsula' }, 54.5, 159, 40, 1.5, 11),
  remote('DM113', { ru: 'Крайний восток', en: 'Far east' }, 65, 176, 60, -7, 17),
  remote('DM114', { ru: 'Арктическое побережье', en: 'Arctic coast' }, 71.5, 128.5, 10, -13, 20),
]

export const findStation = (code: string) => stations.find((item) => item.station_id === code.trim()) ?? null

const requireStation = (code: string) => findStation(code) ?? fail(400, { ru: 'Станция не найдена', en: 'Station not found' })

/** Launch times in the archive within the range, oldest first. */
export const launchTimes = (item: DemoStation, from: number, to: number) => {
  settleJobs()
  const times = new Set<number>()
  if (item.archive) {
    const start = Math.max(from, item.archive.from)
    const end = Math.min(to, item.archive.to ?? Infinity, Date.now() - PUBLISH_DELAY)
    for (let time = Math.ceil(start / LAUNCH_STEP) * LAUNCH_STEP; time <= end; time += LAUNCH_STEP) times.add(time)
  }
  for (const time of item.loaded) if (time >= from && time <= to) times.add(time)
  return [...times].sort((a, b) => a - b)
}

type LaunchMetrics = ColumnMetrics & { rowCount: number }
const metricsCache = new Map<string, LaunchMetrics | null>()

export const launchMetrics = (item: DemoStation, time: number, minHeight: number) => {
  const key = `${item.station_id}:${time}:${minHeight}`
  let value = metricsCache.get(key)
  if (value === undefined) {
    const levels = soundingLevels(item.climate, item.ground, time)
    const metrics = columnMetrics(levels, minHeight)
    value = metrics && { ...metrics, rowCount: levels.length }
    metricsCache.set(key, value)
  }
  return value
}

/** The nearest launch by time, or null when the archive has none within the gap. */
export const nearestLaunch = (item: DemoStation, time: number, gap: number, before = Infinity) => {
  let best: number | null = null
  const consider = (launch: number) => {
    if (launch >= before || Math.abs(launch - time) > gap) return
    if (best === null || Math.abs(launch - time) < Math.abs(best - time)) best = launch
  }
  const { archive } = item
  if (archive) {
    const newest = Math.min(archive.to ?? Infinity, Date.now() - PUBLISH_DELAY, before - 1)
    const last = Math.floor(newest / LAUNCH_STEP) * LAUNCH_STEP
    const first = Math.ceil(archive.from / LAUNCH_STEP) * LAUNCH_STEP
    if (first <= last) consider(Math.max(first, Math.min(last, Math.round(time / LAUNCH_STEP) * LAUNCH_STEP)))
  }
  item.loaded.forEach(consider)
  return best as number | null
}

// --- Soundings ---------------------------------------------------------------

const UNITS: Record<string, string> = {
  PRES: 'hPa', HGHT: 'm', TEMP: 'C', DWPT: 'C', RELH: '%', MIXR: 'g/kg',
  DRCT: 'deg', SKNT: 'knot', THTA: 'K', THTE: 'K', THTV: 'K', ABSH: 'g/m3',
}
const COLUMNS = Object.entries(UNITS).map(([name, unit]) => `${name},${unit}`)

const soundingRows = (item: DemoStation, time: number) =>
  soundingLevels(item.climate, item.ground, time).map((level) => {
    const kelvin = level.temp + KELVIN
    const vapour = (level.relh / 100) * 6.112 * Math.exp((17.67 * level.temp) / (level.temp + 243.5))
    const ratio = Math.log(vapour / 6.112)
    const dewPoint = (243.5 * ratio) / (17.67 - ratio)
    const mixing = (622 * vapour) / (level.pressure - vapour)
    const theta = kelvin * (1000 / level.pressure) ** 0.2854
    const condensation = 1 / (1 / (kelvin - 55) - Math.log(level.relh / 100) / 2840) + 55
    const thetaE = theta * Math.exp((3.376 / condensation - 0.00254) * mixing * (1 + 0.00081 * mixing))
    return [
      level.pressure,
      level.height,
      level.temp,
      round(dewPoint, 1),
      level.relh,
      round(mixing, 2),
      level.windDir,
      Math.round(level.windSpeed * 1.94384),
      round(theta, 1),
      round(thetaE, 1),
      round(theta * (1 + 0.00061 * mixing), 1),
      round(absoluteHumidity(level.relh, level.temp), 3),
    ]
  })

const soundingId = (item: DemoStation, time: number) => `${item.station_id}-${time / HOUR}`

const parseSoundingId = (id: string) => {
  const [code, hour] = id.split('-')
  const item = findStation(code || '')
  const time = Number(hour) * HOUR
  return item && launchTimes(item, time, time).length ? { item, time } : null
}

const soundingView = (item: DemoStation, time: number) => ({
  id: soundingId(item, time),
  station_id: item.id,
  sounding_time: isoTime(time),
  station_name: item.name,
  row_count: soundingLevels(item.climate, item.ground, time).length,
  fetched_at: isoTime(time + PUBLISH_DELAY),
})

export const listSoundings = (code: string, from: number, to: number, limit: number, offset: number) => {
  const item = findStation(code)
  const times = item ? launchTimes(item, from, to).reverse() : []
  return {
    items: item ? times.slice(offset, offset + limit).map((time) => soundingView(item, time)) : [],
    total: times.length,
    limit,
    offset,
  }
}

export const soundingDetail = (id: string) => {
  const found = parseSoundingId(id) ?? fail(404, 'not_found')
  const rows = soundingRows(found.item, found.time)
  const table = rows.map((row) => row.slice(0, -1).map((value) => String(value).padStart(7)).join(''))
  return {
    ...soundingView(found.item, found.time),
    columns: COLUMNS,
    rows,
    units: UNITS,
    raw_text: [Object.keys(UNITS).slice(0, -1).map((name) => name.padStart(7)).join(''), ...table].join('\n'),
  }
}

const selectedLaunches = (code: string, ids: unknown) => {
  const item = requireStation(code)
  const unique = [...new Set(Array.isArray(ids) ? ids.map(String) : [])]
  if (!unique.length) fail(400, { ru: 'Не выбрано ни одного зондирования', en: 'No soundings selected' })
  const found = unique.map(parseSoundingId)
  if (found.some((entry) => entry?.item !== item)) {
    fail(400, { ru: 'Часть зондирований не найдена на этой станции', en: 'Some of the soundings do not belong to this station' })
  }
  return { item, times: found.map((entry) => entry!.time).sort((a, b) => a - b) }
}

export const soundingsPwv = (code: string, ids: unknown, minHeight: number) => {
  const { item, times } = selectedLaunches(code, ids)
  return {
    items: times.map((time) => ({
      id: soundingId(item, time),
      sounding_time: isoTime(time),
      pwv: columnMetrics(soundingLevels(item.climate, item.ground, time), minHeight)?.pwv ?? null,
    })),
  }
}

// --- Jobs: progress is a function of the time passed since the start -----------

type Job = {
  id: string
  item: DemoStation
  startedAt: number
  total: number
  stepMs: number
  view: Record<string, unknown>
  finish: () => void
  finished: boolean
}

const loadJobs = new Map<string, Job>()
const exportJobs = new Map<string, Job & { times: number[] }>()
const START_DELAY = 700

const jobDone = (job: Job) => {
  const passed = Date.now() - job.startedAt - START_DELAY
  return Math.max(0, Math.min(job.total, Math.floor(passed / job.stepMs)))
}

function settleJobs() {
  for (const job of loadJobs.values()) {
    if (job.finished || jobDone(job) < job.total) continue
    job.finished = true
    job.finish()
  }
}

const jobView = (job: Job) => {
  const done = jobDone(job)
  const waiting = Date.now() - job.startedAt < START_DELAY
  return {
    id: job.id,
    station_id: job.item.id,
    status: waiting ? 'pending' : done < job.total ? 'running' : 'done',
    total: job.total,
    done,
    error: null,
    created_at: isoTime(job.startedAt),
    updated_at: isoTime(Date.now()),
    ...job.view,
  }
}

export const startLoad = (code: string, body: any) => {
  const item = requireStation(code)
  const start = Date.parse(body?.start_at)
  const end = Date.parse(body?.end_at)
  const step = Number(body?.step_hours ?? 3)
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    failField({ ru: 'проверьте даты начала и конца', en: 'check the start and end dates' })
  }
  if (!(step >= 1 && step <= 24)) failField({ ru: 'шаг должен быть от 1 до 24 часов', en: 'the step must be from 1 to 24 hours' })
  if (end < start) fail(400, { ru: 'Конец раньше начала', en: 'The end is before the start' })
  const total = Math.floor((end - start) / (step * HOUR)) + 1
  const job: Job = {
    id: newId('load'),
    item,
    startedAt: Date.now(),
    total,
    stepMs: Math.min(400, 9000 / total),
    view: { start_at: isoTime(start), end_at: isoTime(end), step_hours: step },
    finished: false,
    finish: () => {
      const published = Date.now() - PUBLISH_DELAY
      for (let i = 0; i < total; i += 1) {
        // Balloons fly at 00 and 12 UTC, a request in between brings nothing.
        const launch = Math.round((start + i * step * HOUR) / LAUNCH_STEP) * LAUNCH_STEP
        if (Math.abs(launch - (start + i * step * HOUR)) <= 1.5 * HOUR && launch <= published) item.loaded.add(launch)
      }
    },
  }
  loadJobs.set(job.id, job)
  return jobView(job)
}

export const loadJob = (id: string) => {
  settleJobs()
  return jobView(loadJobs.get(id) ?? fail(404, 'not_found'))
}

export const startExport = (code: string, ids: unknown) => {
  const { item, times } = selectedLaunches(code, ids)
  const id = newId('export')
  const job = {
    id,
    item,
    times,
    startedAt: Date.now(),
    total: times.length,
    stepMs: Math.min(300, 5000 / times.length),
    view: { sounding_ids: times.map((time) => soundingId(item, time)) },
    finish: () => {},
    finished: false,
  }
  exportJobs.set(id, job)
  return { ...jobView(job), file_name: null }
}

const exportFileName = ({ item, times }: { item: DemoStation; times: number[] }) => {
  const stamp = (time: number) => isoTime(time).slice(0, 13).replace(/[-T]/g, '_')
  const last = times[times.length - 1]
  return `${item.station_id}_${stamp(times[0])}${times.length > 1 ? `-${stamp(last)}` : ''}.csv`
}

export const exportJob = (id: string) => {
  const job = exportJobs.get(id) ?? fail(404, 'not_found')
  const view = jobView(job)
  return { ...view, file_name: view.status === 'done' ? exportFileName(job) : null }
}

/** One table for all chosen launches: the page saves the answer as text. */
export const exportFile = (id: string) => {
  const job = exportJobs.get(id)
  if (!job || jobDone(job) < job.total) return fail(404, 'not_found')
  const header = ['STATION', 'TIME,UTC', ...COLUMNS]
  const rows = job.times.flatMap((time) => soundingRows(job.item, time).map((row) => [job.item.station_id, isoTime(time), ...row]))
  return `${[header, ...rows].map((row) => row.join(';')).join('\n')}\n`
}

// --- Stations and schedule -----------------------------------------------------

const stationView = ({ climate: _climate, ground: _ground, archive: _archive, loaded: _loaded, ...view }: DemoStation) => view

export const listStations = (query: string, limit: number, offset: number) => {
  const needle = query.trim().toLowerCase()
  const found = stations.filter((item) => `${item.station_id}\n${say(item.name)}`.toLowerCase().includes(needle))
  return { items: found.slice(offset, offset + limit).map(stationView), total: found.length, limit, offset }
}

export const stationDetail = (code: string) => stationView(findStation(code) ?? fail(404, 'not_found'))

export const updateStation = (code: string, body: any) => {
  const item = findStation(code) ?? fail(404, 'not_found')
  if (typeof body?.name === 'string') item.name = keepOwn(item.name, body.name)
  if (typeof body?.src === 'string') item.src = body.src
  if (Number.isFinite(body?.lat)) item.lat = body.lat
  if (Number.isFinite(body?.lon)) item.lon = body.lon
  item.updated_at = isoTime(Date.now())
  return stationView(item)
}

export const refreshStations = (requestedAt: unknown) => {
  const now = isoTime(Date.now())
  stations.forEach((item) => { item.updated_at = now })
  return { datetime: typeof requestedAt === 'string' ? requestedAt : now, fetched: stations.length, updated: stations.length }
}

type ScheduleItem = { id: string; item: DemoStation; enabled: boolean; createdAt: number }

const scheduleItem = (code: string, enabled = true): ScheduleItem => ({
  id: `demo-schedule-${code}`,
  item: findStation(code)!,
  enabled,
  createdAt: ARCHIVE_START - 6 * DAY,
})

let schedule: ScheduleItem[] = [
  scheduleItem('DM101'),
  scheduleItem('DM102'),
  scheduleItem('DM103'),
  scheduleItem('DM104'),
  scheduleItem('DM108', false),
]
let scheduleConfig = { id: 1, interval_hours: 12, offset_hours: 2, updated_at: isoTime(ARCHIVE_START - 6 * DAY) }

const scheduleView = ({ id, item, enabled, createdAt }: ScheduleItem) => ({
  id,
  station_id: item.id,
  station_code: item.station_id,
  station_name: item.name,
  enabled,
  created_at: isoTime(createdAt),
})

/** Collected launches stay in the archive when the collection stops. */
const setCollecting = (item: DemoStation, enabled: boolean) => {
  if (enabled) item.archive = item.archive ? { ...item.archive, to: null } : { from: Date.now(), to: null }
  else if (item.archive && item.archive.to === null) item.archive.to = Date.now()
}

export const listSchedule = () => ({
  items: [...schedule].sort((a, b) => a.item.station_id.localeCompare(b.item.station_id)).map(scheduleView),
})

export const addSchedule = (code: unknown) => {
  const item = requireStation(String(code ?? ''))
  let entry = schedule.find((candidate) => candidate.item === item)
  if (!entry) {
    entry = { id: newId('schedule'), item, enabled: true, createdAt: Date.now() }
    schedule.push(entry)
    setCollecting(item, true)
  }
  return scheduleView(entry)
}

export const updateSchedule = (id: string, enabled: boolean) => {
  const entry = schedule.find((candidate) => candidate.id === id) ?? fail(404, { ru: 'Этой станции уже нет в расписании', en: 'This station is no longer in the schedule' })
  entry.enabled = enabled
  setCollecting(entry.item, enabled)
  return scheduleView(entry)
}

export const deleteSchedule = (id: string) => {
  const entry = schedule.find((candidate) => candidate.id === id)
  if (entry) setCollecting(entry.item, false)
  schedule = schedule.filter((candidate) => candidate !== entry)
  return { status: 'ok' }
}

export const getScheduleConfig = () => scheduleConfig

export const updateScheduleConfig = (body: any) => {
  const interval = body?.interval_hours ?? scheduleConfig.interval_hours
  const shift = body?.offset_hours ?? scheduleConfig.offset_hours
  if (!(interval >= 1 && interval <= 24)) failField({ ru: 'период должен быть от 1 до 24 часов', en: 'the interval must be from 1 to 24 hours' })
  if (!(shift >= 0 && shift <= 23)) failField({ ru: 'сдвиг должен быть от 0 до 23 часов', en: 'the offset must be from 0 to 23 hours' })
  scheduleConfig = { ...scheduleConfig, interval_hours: interval, offset_hours: shift, updated_at: isoTime(Date.now()) }
  return scheduleConfig
}

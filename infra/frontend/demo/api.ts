/** Answers the REST calls of the cabinet from the data in the browser, without any request. */
import {
  configView,
  devices,
  gpsView,
  listErrors,
  listView,
  requireDevice,
  runS3,
  s3View,
  setLocation,
  updateDevice,
  updateGps,
  updateS3,
  type DemoDevice,
} from './devices'
import { addCalibration, deleteCalibration, listCalibrations, updateCalibration } from './calibration'
import { createGnss, deleteGnss, gnssSeries, importGnss, listGnss, updateGnss } from './gnss'
import { coefficientDefaults, deviceHistory, meteoHistory } from './history'
import {
  addSchedule,
  deleteSchedule,
  exportFile,
  exportJob,
  getScheduleConfig,
  listSchedule,
  listSoundings,
  listStations,
  loadJob,
  refreshStations,
  soundingDetail,
  soundingsPwv,
  startExport,
  startLoad,
  stationDetail,
  updateSchedule,
  updateScheduleConfig,
  updateStation,
} from './stations'
import { DemoApiError, fail, localize } from './support'
import { createUser, currentUser, deleteUser, listUsers, updateUser } from './users'

type Request = { params: string[]; query: URLSearchParams; body: any }
type Handler = (request: Request) => unknown
type Route = { method: string; pattern: RegExp; handler: Handler }

const route = (method: string, path: string, handler: Handler): Route => ({
  method,
  pattern: new RegExp(`^/api${path.replace(/:id/g, '([^/]+)')}/?$`),
  handler,
})

/** Route of one device; the handler gets the device itself. */
const deviceRoute = (method: string, path: string, handler: (device: DemoDevice, request: Request) => unknown) =>
  route(method, `/devices/:id${path}`, (request) => handler(requireDevice(request.params[0]), request))

const page = (query: URLSearchParams, fallback: number) => ({
  limit: Math.max(1, Math.min(2000, Number(query.get('limit')) || fallback)),
  offset: Math.max(0, Number(query.get('offset')) || 0),
})

const timeParam = (query: URLSearchParams, name: string, fallback: number) => {
  const raw = query.get(name)
  if (!raw) return fallback
  const time = Date.parse(raw)
  return Number.isFinite(time) ? time : fail(422, { ru: 'Неверная дата', en: 'Invalid date' })
}

/** The first match wins, so fixed paths stand before those with an id in the same place. */
const routes: Route[] = [
  route('GET', '/auth/status', () => ({ has_users: true, user: currentUser() })),
  route('POST', '/auth/login', () => ({ access_token: 'demo' })),
  route('POST', '/auth/signup', () => fail(400, { ru: 'В демо регистрация не нужна', en: 'The demo needs no sign-up' })),
  route('POST', '/auth/logout', () => ({ status: 'ok' })),

  route('GET', '/users', listUsers),
  route('POST', '/users', ({ body }) => createUser(body)),
  route('PATCH', '/users/:id', ({ params, body }) => updateUser(params[0], body)),
  route('DELETE', '/users/:id', ({ params }) => deleteUser(params[0])),

  route('GET', '/devices', () => [...devices].sort((a, b) => a.id.localeCompare(b.id)).map(listView)),
  deviceRoute('GET', '', configView),
  deviceRoute('PATCH', '', (device, { body }) => updateDevice(device, body)),
  deviceRoute('PUT', '/location', (device, { body }) => setLocation(device, body)),
  deviceRoute('GET', '/history', (device, { query }) => deviceHistory(device, query)),
  deviceRoute('GET', '/atmosphere/coefficients', (device, { query }) => coefficientDefaults(device, query)),
  deviceRoute('GET', '/gps', gpsView),
  deviceRoute('PATCH', '/gps', (device, { body }) => updateGps(device, body)),
  deviceRoute('GET', '/errors', (device, { query }) => listErrors(device, query)),
  deviceRoute('GET', '/s3-sync', s3View),
  deviceRoute('PATCH', '/s3-sync', (device, { body }) => updateS3(device, body)),
  deviceRoute('POST', '/s3-sync/run', runS3),

  deviceRoute('GET', '/calibrations', (device, { query }) => {
    const { limit, offset } = page(query, 50)
    return listCalibrations(device, limit, offset)
  }),
  deviceRoute('POST', '/calibrations', (device, { body }) => addCalibration(device, body)),
  deviceRoute('PATCH', '/calibrations/:id', (device, { params, body }) => updateCalibration(device, params[1], body)),
  deviceRoute('DELETE', '/calibrations/:id', (device, { params }) => deleteCalibration(device, params[1])),

  deviceRoute('GET', '/gnss-data', listGnss),
  deviceRoute('POST', '/gnss-data', (device, { body }) => createGnss(device, body)),
  deviceRoute('GET', '/gnss-data/series', (device, { query }) => gnssSeries(device, query)),
  deviceRoute('PATCH', '/gnss-data/:id', (device, { params, body }) => updateGnss(device, params[1], body)),
  deviceRoute('DELETE', '/gnss-data/:id', (device, { params }) => deleteGnss(device, params[1])),
  deviceRoute('POST', '/gnss-data/:id/import', (device, { params, body }) => importGnss(device, params[1], body)),

  route('GET', '/meteo-readings', ({ query }) => meteoHistory(requireDevice(query.get('device_id') || ''), query)),

  route('GET', '/stations', ({ query }) => {
    const { limit, offset } = page(query, 200)
    return listStations(query.get('query') || '', limit, offset)
  }),
  route('POST', '/stations/refresh', ({ body }) => refreshStations(body?.datetime)),
  route('GET', '/stations/:id', ({ params }) => stationDetail(params[0])),
  route('PATCH', '/stations/:id', ({ params, body }) => updateStation(params[0], body)),
  route('GET', '/stations/:id/soundings', ({ params, query }) => {
    const { limit, offset } = page(query, 200)
    return listSoundings(params[0], timeParam(query, 'from', -Infinity), timeParam(query, 'to', Infinity), limit, offset)
  }),
  route('POST', '/stations/:id/soundings/load', ({ params, body }) => startLoad(params[0], body)),
  route('POST', '/stations/:id/soundings/export', ({ params, body }) => startExport(params[0], body?.ids)),
  route('POST', '/stations/:id/soundings/pwv', ({ params, body }) => soundingsPwv(params[0], body?.ids, Number(body?.min_height) || 0)),
  route('GET', '/stations/:id/soundings/:id', ({ params }) => soundingDetail(params[1])),

  route('GET', '/soundings/jobs/:id', ({ params }) => loadJob(params[0])),
  route('GET', '/soundings/exports/:id', ({ params }) => exportJob(params[0])),
  route('GET', '/soundings/exports/:id/download', ({ params }) => exportFile(params[0])),
  route('GET', '/soundings/schedule', listSchedule),
  route('POST', '/soundings/schedule', ({ body }) => addSchedule(body?.station_id)),
  route('GET', '/soundings/schedule/config', getScheduleConfig),
  route('PUT', '/soundings/schedule/config', ({ body }) => updateScheduleConfig(body)),
  route('PATCH', '/soundings/schedule/:id', ({ params, body }) => updateSchedule(params[0], !!body?.enabled)),
  route('DELETE', '/soundings/schedule/:id', ({ params }) => deleteSchedule(params[0])),
]

const readBody = (body: unknown) => (typeof body === 'string' ? JSON.parse(body) : body)

const respond = async (method: string, path: string, options: any) => {
  const url = new URL(path, 'http://demo.invalid')
  for (const [name, value] of Object.entries({ ...options.params, ...options.query })) {
    if (value === undefined || value === null) continue
    ;[value].flat().forEach((item) => url.searchParams.append(name, String(item)))
  }
  for (const { method: wanted, pattern, handler } of routes) {
    const match = wanted === method && pattern.exec(url.pathname)
    if (match) return handler({ params: match.slice(1).map(decodeURIComponent), query: url.searchParams, body: readBody(options.body) })
  }
  return fail(404, 'Not Found')
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function demoFetch<T>(path: string, options: any = {}): Promise<T> {
  const method = String(options.method || 'GET').toUpperCase()
  // As long as a nearby server would take, so the pages show their loading states.
  await pause(60 + 120 * Math.random())
  try {
    return localize(await respond(method, path, options)) as T
  } catch (error) {
    if (error instanceof DemoApiError) error.message = `[${method}] "${path}": ${error.message}`
    throw error
  }
}

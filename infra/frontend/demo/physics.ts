/**
 * The atmosphere above a demo site. PWV, surface weather, balloon profiles and sky
 * brightness all come from here, so every chart of the cabinet agrees with the others.
 * Formulas for absolute humidity, opacity and T_eff are those of the backend.
 */
import { clamp, gauss, round, wave } from './noise'

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const KELVIN = 273.15
export const COSMIC_K = 2.73

export type Climate = {
  seed: number
  latitude: number
  longitude: number
  /** Height that PWV and surface weather refer to, m */
  altitude: number
  /** Mean annual temperature and half of its seasonal swing, °C */
  tempMean: number
  tempSwing: number
  /** Mean relative humidity of the lower column, 0..1 */
  humidity: number
  /** Mean wind, m/s, and its prevailing direction, ° */
  wind: number
  windDir: number
}

export type Weather = { pwv: number; temp: number; freeTemp: number; inversion: number; cloud: number; synoptic: number }

const YEAR_DAYS = 365.2425
const MILLENNIUM = Date.UTC(2000, 0, 1)
/** Vapour of the lower column falls e-fold every 1.6 km. */
const VAPOUR_SCALE_KM = 1.6
const LAPSE_K_PER_KM = 6.5

const yearDay = (time: number) => ((time - MILLENNIUM) / DAY) % YEAR_DAYS
const rad = (degrees: number) => (degrees * Math.PI) / 180
const declination = (time: number) => rad(-23.44 * Math.cos((2 * Math.PI * (yearDay(time) + 10)) / YEAR_DAYS))
const solarHour = (climate: Climate, time: number) => (((time / HOUR + climate.longitude / 15) % 24) + 24) % 24

const sunSine = (climate: Climate, time: number) => {
  const lat = rad(climate.latitude)
  const dec = declination(time)
  const hourAngle = rad((solarHour(climate, time) - 12) * 15)
  return Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle)
}

/** Vapour density, g/m³, at a relative humidity in %. */
export const absoluteHumidity = (relh: number, tempC: number) =>
  (6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5)) * relh * 2.1674) / (KELVIN + tempC)

export const weatherAt = (climate: Climate, time: number): Weather => {
  const { seed } = climate
  const normal = climate.tempMean + climate.tempSwing * Math.cos((2 * Math.PI * (yearDay(time) - 200)) / YEAR_DAYS)
  const inversion = clamp(-normal / 4, 0, 7)
  const synoptic =
    0.6 * wave(seed, time, 4.6 * DAY) + 0.45 * wave(seed + 1, time, 2.1 * DAY) + 0.3 * wave(seed + 2, time, 20 * HOUR)
  const cloud = clamp(0.45 + 0.4 * synoptic + 0.25 * wave(seed + 3, time, 6 * HOUR), 0, 1)
  const noonSun = Math.max(0, Math.cos(rad(climate.latitude) - declination(time)))
  const hour = solarHour(climate, time)

  const freeTemp = normal + 3.5 * synoptic + 2 * wave(seed + 4, time, 3 * DAY)
  const warmth = (0.8 + 5 * noonSun * (1 - 0.6 * cloud)) * Math.cos((2 * Math.PI * (hour - 15)) / 24)
  const temp = freeTemp + warmth + 0.3 * wave(seed + 5, time, 50 * MINUTE)

  const usual = VAPOUR_SCALE_KM * climate.humidity * absoluteHumidity(100, normal + inversion)
  const pwv =
    usual *
    Math.exp(
      0.42 * synoptic +
        (0.02 + 0.06 * noonSun) * Math.cos((2 * Math.PI * (hour - 17)) / 24) +
        0.05 * wave(seed + 6, time, 5 * HOUR) +
        0.015 * wave(seed + 7, time, 40 * MINUTE),
    )
  return { pwv, temp, freeTemp, inversion, cloud, synoptic }
}

const standardPressure = (altitude: number) => 1013.25 * (1 - 2.25577e-5 * altitude) ** 5.2559

const pressureAt = (climate: Climate, altitude: number, time: number, synoptic: number) =>
  standardPressure(altitude) * (1 + (-6 * synoptic + 4 * wave(climate.seed + 10, time, 3.5 * DAY)) / 1013.25)

/** Rain collected since the UTC midnight, mm; the gauge does not see snow. */
const rainfall = (climate: Climate, time: number) => {
  const midnight = Math.floor(time / DAY) * DAY
  let total = 0
  for (let start = midnight; start < time; start += HOUR) {
    const { cloud, temp } = weatherAt(climate, start + HOUR / 2)
    if (temp < 1 || cloud < 0.85) continue
    total += (cloud - 0.85) * 12 * Math.min(1, (time - start) / HOUR)
  }
  return total
}

export type SurfaceWeather = {
  temp: number
  humidity: number
  pressure: number
  windSpeed: number
  gust: number
  windDir: number
  rainfall: number
  light: number
  uvi: number
}

export const surfaceWeather = (climate: Climate, time: number): SurfaceWeather => {
  const { seed } = climate
  const { pwv, temp, cloud, synoptic } = weatherAt(climate, time)
  const vapour = (pwv / VAPOUR_SCALE_KM) * (1 + 0.05 * wave(seed + 11, time, 3 * HOUR))
  const raw = (100 * vapour) / absoluteHumidity(100, temp)
  // Water vapour condenses, so the last percents before saturation are hard to reach.
  const humidity = raw <= 85 ? Math.max(12, raw) : 85 + 13 * (1 - Math.exp((85 - raw) / 13))

  const sun = sunSine(climate, time)
  const breeze = 0.25 * Math.max(0, sun)
  const windSpeed = Math.max(
    0.1,
    climate.wind *
      (1 +
        0.4 * wave(seed + 12, time, 1.5 * DAY) +
        0.25 * wave(seed + 13, time, 4 * HOUR) +
        0.2 * wave(seed + 14, time, 12 * MINUTE) +
        breeze),
  )
  const gust = windSpeed * (1.45 + 0.15 * wave(seed + 15, time, 7 * MINUTE)) + 0.3
  const direction = climate.windDir + 55 * wave(seed + 16, time, 1.2 * DAY) + 14 * wave(seed + 17, time, 15 * MINUTE)

  const elevation = (Math.asin(clamp(sun, -1, 1)) * 180) / Math.PI
  const daylight = sun > 0 ? 400 + 110000 * sun ** 1.15 : 400 * Math.exp(elevation / 1.5)
  return {
    temp,
    humidity,
    pressure: pressureAt(climate, climate.altitude, time, synoptic),
    windSpeed,
    gust,
    windDir: Math.round(((direction % 360) + 360) % 360) % 360,
    rainfall: rainfall(climate, time),
    light: daylight < 1 ? 0 : daylight * (1 - 0.7 * cloud * cloud),
    uvi: 11 * Math.max(0, sun) ** 2.4 * (1 - 0.6 * cloud) * (1 + climate.altitude / 10000),
  }
}

export type Level = { pressure: number; height: number; temp: number; relh: number; windDir: number; windSpeed: number }

const levelHeights = (ground: number, seed: number, launch: number) => {
  const heights = [ground]
  let above = 0
  while (above < 25000) {
    const step = above < 3000 ? 100 : above < 8000 ? 250 : above < 16000 ? 500 : 1000
    above += step * (1 + 0.12 * gauss(seed + 20, launch * 128 + heights.length))
    heights.push(ground + Math.round(above))
  }
  return heights
}

/**
 * Balloon profile over a station of the climate. Vapour above `climate.altitude`
 * adds up to the PWV of the moment, give or take what a real launch would differ by.
 */
export const soundingLevels = (climate: Climate, ground: number, time: number): Level[] => {
  const { seed } = climate
  const launch = Math.floor(time / HOUR)
  const weather = weatherAt(climate, time)
  const heights = levelHeights(ground, seed, launch)
  const groundFree = weather.freeTemp + (LAPSE_K_PER_KM * (climate.altitude - ground)) / 1000
  const seaLevel = groundFree + (LAPSE_K_PER_KM * ground) / 1000
  const tropopause = clamp(9.3 + 0.06 * seaLevel, 8, 12.5) * 1000

  const temps = heights.map((height, i) => {
    const above = height - ground
    const lapse = (LAPSE_K_PER_KM * (Math.min(height, tropopause) - ground)) / 1000
    const stratosphere = (Math.max(0, height - tropopause) / 1000) * 0.4
    const surface = (weather.temp - weather.freeTemp) * Math.exp(-above / 500)
    const inversion = weather.inversion * (1 - Math.exp(-above / 400))
    const layer = i ? 0.6 * wave(seed + 21 + launch, height, 900) : 0
    return round(groundFree - lapse + stratosphere + surface + inversion + layer, 1)
  })

  const shape = heights.map((height) => {
    const above = (height - ground) / 1000
    const layer = Math.max(0.35, 1 + 0.3 * wave(seed + 22 + launch, height, 700))
    return Math.exp(-above / VAPOUR_SCALE_KM - Math.max(0, above - 4) / 3) * layer
  })
  const saturation = temps.map((temp) => absoluteHumidity(100, temp))
  const base = Math.max(ground, climate.altitude)
  const target = weather.pwv * (1 + 0.03 * gauss(seed + 23, launch)) + 0.06 * gauss(seed + 24, launch)
  let scale = 1
  // Levels stop at saturation, so what they lose has to go to the others.
  for (let pass = 0; pass < 4; pass += 1) {
    let column = 0
    for (let i = 1; i < heights.length; i += 1) {
      if (heights[i - 1] < base) continue
      const low = Math.min(scale * shape[i - 1], 0.98 * saturation[i - 1])
      const high = Math.min(scale * shape[i], 0.98 * saturation[i])
      column += ((low + high) / 2) * ((heights[i] - heights[i - 1]) / 1000)
    }
    scale *= target / Math.max(column, 1e-6)
  }

  let pressure = pressureAt(climate, ground, time, weather.synoptic)
  const wind = surfaceWeather(climate, time)
  return heights.map((height, i) => {
    if (i) {
      const mean = (temps[i] + temps[i - 1]) / 2 + KELVIN
      pressure *= Math.exp((-9.80665 * (height - heights[i - 1])) / (287.05 * mean))
    }
    const above = (height - ground) / 1000
    const jet = 26 * Math.exp(-(((height / 1000 - 10) / 5) ** 2))
    const turn = clamp(above / 3, 0, 1)
    const westerly = ((270 - wind.windDir + 540) % 360) - 180
    return {
      pressure: round(pressure, 1),
      height,
      temp: temps[i],
      relh: clamp(Math.round((100 * scale * shape[i]) / saturation[i]), 1, 98),
      windDir: Math.round((wind.windDir + turn * westerly + 12 * wave(seed + 25 + launch, height, 1500) + 720) % 360),
      windSpeed: Math.max(0.5, wind.windSpeed + jet + 2 * wave(seed + 26 + launch, height, 1200)),
    }
  })
}

export type ColumnMetrics = { tEff: number; pwv: number }

/** Effective temperature, K, and PWV, mm, of a profile above a height. */
export const columnMetrics = (levels: Level[], minHeight: number): ColumnMetrics | null => {
  let weighted = 0
  let column = 0
  let previous: { height: number; temp: number; vapour: number } | null = null
  for (const level of levels) {
    if (level.height < minHeight) continue
    const current = { height: level.height, temp: level.temp + KELVIN, vapour: absoluteHumidity(level.relh, level.temp) }
    if (previous) {
      const dh = current.height - previous.height
      column += ((previous.vapour + current.vapour) / 2) * dh
      weighted += ((previous.temp * previous.vapour + current.temp * current.vapour) / 2) * dh
    }
    previous = current
  }
  return column > 0 ? { tEff: weighted / column, pwv: column / 1000 } : null
}

const LAUNCH_STEP = 12 * HOUR
const trueTeff = new Map<string, number>()

/** What the sky really radiates at; between launches it changes smoothly. */
const effectiveTemperature = (climate: Climate, time: number) => {
  const at = (index: number) => {
    const key = `${climate.seed}:${index}`
    let value = trueTeff.get(key)
    if (value === undefined) {
      value = columnMetrics(soundingLevels(climate, climate.altitude, index * LAUNCH_STEP), climate.altitude)?.tEff ?? 260
      trueTeff.set(key, value)
    }
    return value
  }
  const x = time / LAUNCH_STEP
  const index = Math.floor(x)
  return at(index) + (at(index + 1) - at(index)) * (x - index)
}

export type Season = 'summer' | 'winter'
export type Band = '2mm' | '3mm'
type Pair = [alpha: number, beta: number]

/** height, km → alpha, beta; same table as COEFFICIENTS of the backend. */
export const COEFFICIENTS: Record<Band, Array<{ height: number } & Record<Season, Pair>>> = {
  '3mm': [
    { height: 0, summer: [0.138, 0.011], winter: [0.129, 0.009] },
    { height: 1, summer: [0.132, 0.01], winter: [0.126, 0.009] },
    { height: 2, summer: [0.125, 0.009], winter: [0.122, 0.008] },
    { height: 3, summer: [0.119, 0.008], winter: [0.118, 0.007] },
    { height: 4, summer: [0.113, 0.007], winter: [0.113, 0.007] },
  ],
  '2mm': [
    { height: 0, summer: [0.082, 0.028], winter: [0.075, 0.024] },
    { height: 1, summer: [0.078, 0.026], winter: [0.074, 0.023] },
    { height: 2, summer: [0.075, 0.024], winter: [0.072, 0.021] },
    { height: 3, summer: [0.071, 0.022], winter: [0.07, 0.02] },
    { height: 4, summer: [0.067, 0.02], winter: [0.067, 0.018] },
  ],
}

export const seasonOf = (time: number): Season => {
  const month = new Date(time).getUTCMonth() + 1
  return month >= 5 && month <= 10 ? 'summer' : 'winter'
}

export const tableCoefficients = (band: Band, altitude: number, season: Season) => {
  const rows = COEFFICIENTS[band]
  const height = clamp(altitude / 1000, rows[0].height, rows[rows.length - 1].height)
  const index = Math.min(rows.length - 2, Math.floor(height))
  const k = height - rows[index].height
  const [a0, b0] = rows[index][season]
  const [a1, b1] = rows[index + 1][season]
  return { alpha: a0 + (a1 - a0) * k, beta: b0 + (b1 - b0) * k }
}

const ease = (x: number) => {
  const f = clamp(x, 0, 1)
  return f * f * (3 - 2 * f)
}

/** Nature changes seasons in weeks, not at midnight of May 1 like the table does. */
const trueCoefficients = (band: Band, altitude: number, time: number) => {
  const day = yearDay(time)
  const summer = ease((day - 100) / 40) * (1 - ease((day - 284) / 40))
  const s = tableCoefficients(band, altitude, 'summer')
  const w = tableCoefficients(band, altitude, 'winter')
  return { alpha: w.alpha + (s.alpha - w.alpha) * summer, beta: w.beta + (s.beta - w.beta) * summer }
}

export const SCALE_HEIGHT_M = 5300
export const dryOpacity = (alpha: number, altitude: number, scaleHeight = SCALE_HEIGHT_M) =>
  alpha * Math.exp(-altitude / scaleHeight)

export const brightnessOf = (opacity: number, tEff: number) => tEff - (tEff - COSMIC_K) * Math.exp(-opacity)

export const opacityOf = (brightness: number | null, tEff: number | null) => {
  if (brightness === null || tEff === null || tEff <= 0) return null
  const value = Math.log((COSMIC_K / tEff - 1) / (brightness / tEff - 1))
  return Number.isFinite(value) ? value : null
}

/** Zenith brightness temperature that a perfect receiver would see, K. */
export const skyBrightness = (climate: Climate, band: Band, time: number, pwv = weatherAt(climate, time).pwv) => {
  const { alpha, beta } = trueCoefficients(band, climate.altitude, time)
  return brightnessOf(dryOpacity(alpha, climate.altitude) + beta * pwv, effectiveTemperature(climate, time))
}

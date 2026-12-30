/**
 * A small zenith opacity model for the public page. It shows how water vapour
 * closes the millimetre windows; the measurements use the backend model instead.
 */
const COSMIC_BACKGROUND_K = 2.73
const EFFECTIVE_TEMPERATURE_K = 262

/** Dry opacity and opacity per mm of water for a site at about 2.5 km in summer. */
export const BANDS = {
  '2mm': { range: [121, 186], dry: 0.046, perMm: 0.023 },
  '3mm': { range: [65, 116], dry: 0.076, perMm: 0.0085 },
} as const

export type Band = keyof typeof BANDS

export const bandOpacity = (band: Band, pwv: number) => BANDS[band].dry + BANDS[band].perMm * pwv
export const bandTransmission = (band: Band, pwv: number) => Math.exp(-bandOpacity(band, pwv))
export const skyTemperature = (band: Band, pwv: number) => {
  const passed = bandTransmission(band, pwv)
  return EFFECTIVE_TEMPERATURE_K * (1 - passed) + COSMIC_BACKGROUND_K * passed
}

const pressureLine = (f: number, center: number, width: number) =>
  (f / center) ** 2 * (width / ((f - center) ** 2 + width ** 2) + width / ((f + center) ** 2 + width ** 2))

const oxygenOpacity = (f: number) => {
  const complex60 = 35 / (1 + ((f - 60) / 4) ** 4)
  const line118 = 2.9 * pressureLine(f, 118.75, 0.9)
  return complex60 + line118 + 0.02 * (f / 100)
}

const waterOpacityPerMm = (f: number) => 11 * pressureLine(f, 183.31, 2.2) + 0.013 * (f / 150) ** 2

/** Share of radiation that passes the atmosphere at the zenith, 0…1. */
export const transmission = (frequencyGhz: number, pwv: number) =>
  Math.exp(-(oxygenOpacity(frequencyGhz) + pwv * waterOpacityPerMm(frequencyGhz)))

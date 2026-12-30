/** Languages of the site. Russian lives at `/`, English at `/en`; other pages keep one address and remember the choice. */
export type Locale = 'ru' | 'en'

export const LOCALE_COOKIE = 'lang'

export const LANDING_PATHS: Record<Locale, string> = { ru: '/', en: '/en' }

const FORMATS: Record<Locale, string> = { ru: 'ru-RU', en: 'en-GB' }

const isLocale = (value: unknown): value is Locale => value === 'ru' || value === 'en'

const landingLocale = (path: string): Locale | null => {
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path
  return (Object.keys(LANDING_PATHS) as Locale[]).find((key) => LANDING_PATHS[key] === normalized) ?? null
}

/** Order: address of the public page, remembered choice, languages of the browser. */
export const resolveLocale = (path: string, remembered: unknown, preferred: readonly string[]): Locale =>
  landingLocale(path) ?? preferredLocale(remembered, preferred)

export const preferredLocale = (remembered: unknown, preferred: readonly string[]): Locale => {
  if (isLocale(remembered)) return remembered
  // A robot sends no languages and gets the main version.
  if (!preferred.length || preferred.some((tag) => tag.toLowerCase().startsWith('ru'))) return 'ru'
  return 'en'
}

export const isLandingPath = (path: string) => landingLocale(path) !== null

export const formatNumber = (locale: Locale, value: number, digits?: number) =>
  value.toLocaleString(FORMATS[locale], digits === undefined ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const localeFormat = (locale: Locale) => FORMATS[locale]

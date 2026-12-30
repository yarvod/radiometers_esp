import { formatNumber, isLandingPath, LANDING_PATHS, LOCALE_COOKIE, localeFormat, type Locale } from '~/utils/locale'

// One page has one language, so the browser needs a single ref. The server answers many visitors and keeps it per request.
const clientLocale = ref<Locale>('ru')
const localeRef = () => (import.meta.client ? clientLocale : useState<Locale>('locale', () => 'ru'))

/** Language for code outside components: stores, utils, chart callbacks. Reactive in the browser. */
export const currentLocale = (): Locale => localeRef().value
/** Tag for `toLocaleString` and `Intl`. */
export const currentFormat = () => localeFormat(currentLocale())

const COOKIE_AGE_S = 365 * 24 * 3600
export const useLocaleCookie = () =>
  useCookie<Locale | null>(LOCALE_COOKIE, { maxAge: COOKIE_AGE_S, sameSite: 'lax', path: '/', default: () => null })

export const useLocale = () => {
  const locale = localeRef()
  const cookie = useLocaleCookie()
  const route = useRoute()
  const router = useRouter()

  const setLocale = async (next: Locale) => {
    if (next === locale.value) return
    cookie.value = next
    const apply = async () => {
      locale.value = next
      if (isLandingPath(route.path)) await router.replace({ path: LANDING_PATHS[next], hash: route.hash, query: route.query })
      await nextTick()
    }
    const startViewTransition = (document as any).startViewTransition?.bind(document)
    if (!startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
    const transition = startViewTransition(apply)
    // A second quick switch skips the first animation; the language itself is always set.
    transition.ready.catch(() => {})
    await transition.finished.catch(() => {})
  }

  return {
    locale,
    setLocale,
    /** Address of the public page in the current language. */
    homePath: computed(() => LANDING_PATHS[locale.value]),
    num: (value: number, digits?: number) => formatNumber(locale.value, value, digits),
  }
}

/** Reports a phrase that exists in one language only. Development aid. */
const missingKeys = (a: any, b: any, path = ''): string[] => {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return []
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].flatMap((key) => (key in a && key in b ? missingKeys(a[key], b[key], `${path}${key}.`) : [`${path}${key}`]))
}

/**
 * Texts of one component in both languages:
 *   const t = useText({ ru: { title: 'Прибор' }, en: { title: 'Instrument' } })
 *   <h1>{{ t.title }}</h1>
 * Phrases with values are functions: `left: (n: number) => `${n} left``.
 */
export const useText = <T>(texts: Record<Locale, T>) => {
  if (import.meta.dev) {
    const missing = missingKeys(texts.ru, texts.en)
    if (missing.length) console.warn(`[text] only in one language: ${missing.join(', ')}`)
  }
  const locale = localeRef()
  return computed(() => texts[locale.value])
}

/** The same for code outside components. Call it when the text is needed, not at import. */
export const pickText = <T>(texts: Record<Locale, T>): T => texts[currentLocale()]

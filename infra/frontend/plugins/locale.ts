import { isLandingPath, resolveLocale } from '~/utils/locale'

export default defineNuxtPlugin({
  name: 'locale',
  enforce: 'pre',
  setup(nuxtApp) {
    const { locale } = useLocale()
    const cookie = useLocaleCookie()
    const path = import.meta.client ? window.location.pathname : useRequestURL().pathname

    if (import.meta.client && nuxtApp.payload.serverRendered) {
      // The server has already chosen; reading it back keeps the first render identical.
      locale.value = document.documentElement.lang === 'en' ? 'en' : 'ru'
    } else {
      const preferred = import.meta.client
        ? navigator.languages
        : (useRequestHeaders(['accept-language'])['accept-language'] ?? '').split(',').filter(Boolean)
      locale.value = resolveLocale(path, cookie.value, preferred)
    }

    useHead({ htmlAttrs: { lang: locale } })

    // From the public page to the login and the demo the language goes with the visitor.
    if (import.meta.client && !cookie.value && isLandingPath(path)) cookie.value = locale.value

    // Back and forward between `/` and `/en`.
    nuxtApp.hook('page:start', () => {
      const next = useRouter().currentRoute.value.path
      if (isLandingPath(next)) locale.value = resolveLocale(next, null, [])
    })
  },
})

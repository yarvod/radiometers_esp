import { LANDING_PATHS, preferredLocale } from '~/utils/locale'

/** `/` leads to the English page if the visitor chose English or their browser has no Russian. */
export default defineNuxtRouteMiddleware((to, from) => {
  if (to.path !== LANDING_PATHS.ru) return
  const remembered = useLocaleCookie().value
  // Inside the page only the switch leads to `/`, and it has just stored its choice.
  if (import.meta.client && from.matched.length && !remembered) return
  const preferred = import.meta.client
    ? navigator.languages
    : (useRequestHeaders(['accept-language'])['accept-language'] ?? '').split(',').filter(Boolean)
  if (preferredLocale(remembered, preferred) === 'en') return navigateTo({ path: LANDING_PATHS.en, query: to.query, hash: to.hash })
})

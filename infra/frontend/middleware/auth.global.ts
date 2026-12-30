import { areaOf } from '~/utils/area'

export default defineNuxtRouteMiddleware((to, from) => {
  const area = areaOf(to.path)

  // See utils/area.ts: another area means another page load.
  if (import.meta.client && from.matched.length && areaOf(from.path) !== area) {
    return navigateTo(to.fullPath, { external: true })
  }

  const token = useCookie('access_token')
  if (area === 'cabinet' && !token.value) return navigateTo('/login')
  if (to.path === '/login' && token.value) return navigateTo('/devices')
})

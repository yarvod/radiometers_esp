import { servedLocally } from '~/utils/area'

export const useApi = () => {
  const config = useRuntimeConfig()
  const token = useCookie('access_token')
  const { isDemo } = useCabinet()

  /**
   * Each public domain serves the API next to the page, so the address is relative there.
   * The configured one is for development, when the page and the API are on different ports.
   */
  const apiUrl = (path: string) => (servedLocally() ? `${config.public.apiBase.replace(/\/$/, '')}${path}` : path)

  const apiFetch = async <T>(path: string, options: any = {}): Promise<T> => {
    // The demo never talks to the server: its data lives in the browser.
    if (isDemo) {
      const { demoFetch } = await import('~/demo/api')
      return demoFetch<T>(path, options)
    }
    const headers: Record<string, string> = { ...(options.headers || {}) }
    if (token.value) {
      headers.Authorization = `Bearer ${token.value}`
    }
    try {
      return await $fetch<T>(apiUrl(path), {
        ...options,
        headers,
        credentials: 'include',
      })
    } catch (err: any) {
      const status = err?.response?.status
      if (status === 401) {
        token.value = null
        if (process.client) {
          await navigateTo('/login')
        }
      }
      throw err
    }
  }

  return { apiFetch, apiUrl, token }
}

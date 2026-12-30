const TEXTS = {
  ru: { server: (status: number) => `ошибка сервера (${status})`, unreachable: 'сервер не отвечает' },
  en: { server: (status: number) => `server error (${status})`, unreachable: 'the server is not responding' },
}

/**
 * Message for people: the raw ofetch text has a URL and "Failed to fetch" in it.
 * The text is in the current language: keep the error and call this when it is shown.
 */
export const apiErrorText = (error: any, fallback: string): string => {
  const texts = pickText(TEXTS)
  const response = error?.response
  const detail = error?.data?.detail ?? response?._data?.detail
  if (Array.isArray(detail)) {
    const text = detail.map((item) => item?.msg).filter(Boolean).join('; ')
    if (text) return `${fallback}: ${text}`
  }
  // `not_found` and the like are codes for programs.
  if (typeof detail === 'string' && detail && !/^[a-z_]+$/.test(detail)) return detail
  if (response) return response.status >= 500 ? `${fallback}: ${texts.server(response.status)}` : fallback
  if (error?.name === 'FetchError') return `${fallback}: ${texts.unreachable}`
  return error?.message || fallback
}

/** Small things that every demo module needs. */
import { pickText } from '~/composables/useLocale'

export type Text = { ru: string; en: string }
/** Our own text in two languages, or one that the visitor typed. */
export type Label = string | Text

export const say = (label: Label) => (typeof label === 'string' ? label : pickText(label))

/** An answer inside the demo: any of its strings may still be a text in two languages. */
export type Draft<T> = T extends string ? T | Text : T extends object ? { [Key in keyof T]: Draft<T[Key]> } : T

const isText = (value: object): value is Text => 'ru' in value && 'en' in value

/**
 * Copy of an answer for a page. Pages do not ask again after a language switch, so our texts become
 * getters: whatever shows one reads the current language and is redrawn with it.
 */
export const localize = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null) return value
  if (isText(value)) return say(value)
  const copy: any = Array.isArray(value) ? [] : {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'object' && item !== null && isText(item)) {
      Object.defineProperty(copy, key, {
        enumerable: true,
        configurable: true,
        get: () => say(item),
        set: (typed) => Object.defineProperty(copy, key, { value: typed, writable: true, enumerable: true, configurable: true }),
      })
    } else {
      copy[key] = localize(item)
    }
  }
  return copy
}

/** Forms send back every field, also untouched ones: a text equal to ours stays ours and follows the language. */
export const keepOwn = (current: Label | null | undefined, typed: string): Label =>
  current && typeof current === 'object' && (typed === current.ru || typed === current.en) ? current : typed

const REASONS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
}

/** Has the fields that pages read from errors of $fetch. */
export class DemoApiError extends Error {
  readonly statusCode: number
  readonly statusMessage: string

  constructor(readonly status: number, private readonly detail: unknown) {
    const reason = REASONS[status] || 'Error'
    super(`${status} ${reason}`)
    this.name = 'FetchError'
    this.statusCode = status
    this.statusMessage = reason
  }

  get data() {
    return localize({ detail: this.detail }) as { detail: unknown }
  }

  get response() {
    return { status: this.status, statusText: this.statusMessage, _data: this.data }
  }
}

export const fail = (status: number, detail: unknown): never => {
  throw new DemoApiError(status, detail)
}

/** A field that does not pass validation, as FastAPI reports it. */
export const failField = (message: Text): never => fail(422, [{ msg: message }])

export const isoTime = (time: number) => new Date(time).toISOString()

let lastId = 0
export const newId = (kind: string) => {
  lastId += 1
  return `demo-${kind}-${Date.now().toString(16)}${String(lastId).padStart(3, '0')}`
}

<template>
  <div class="card">
    <div class="card-head">
      <h3>{{ t.title }}</h3>
      <span class="badge">{{ total }}</span>
    </div>
    <form class="field-grid" novalidate @submit.prevent="apply">
      <label class="compact">{{ t.from }}
        <input type="datetime-local" v-model="filters.from" />
      </label>
      <label class="compact">{{ t.to }}
        <input type="datetime-local" v-model="filters.to" />
      </label>
      <label class="compact">{{ t.state }}
        <select v-model="filters.status">
          <option value="all">{{ t.all }}</option>
          <option value="active">{{ t.activeOnly }}</option>
          <option value="cleared">{{ t.clearedOnly }}</option>
        </select>
      </label>
      <label class="compact">{{ t.code }}
        <input type="text" v-model="filters.name" autocomplete="off" />
      </label>
      <label class="compact">{{ t.perPage }}
        <input type="number" min="20" max="1000" step="20" v-model.number="filters.limit" />
      </label>
      <div class="actions">
        <button class="btn primary" type="submit" :disabled="loading">{{ t.show }}</button>
        <button class="btn ghost" type="button" @click="reset" :disabled="loading">{{ t.reset }}</button>
      </div>
    </form>
    <UiState v-if="status" kind="error" retry @retry="load">{{ status() }}</UiState>
    <UiState v-else-if="loading && events.length === 0" kind="loading">{{ t.loading }}</UiState>
    <UiState v-else-if="events.length === 0" kind="empty">{{ t.empty }}</UiState>
    <ul v-else class="events" :aria-busy="loading">
      <li v-for="event in events" :key="event.id">
        <div class="event-head">
          <strong>{{ event.code }}</strong>
          <span class="chip" :class="severityClass(event.severity)">{{ severityLabel(event.severity) }}</span>
          <span class="chip" :class="event.active ? 'danger' : 'subtle'">{{ event.active ? t.active : t.cleared }}</span>
          <time class="muted">{{ formatErrorTime(event.timestamp, event.created_at) }}</time>
        </div>
        <p v-if="event.message">{{ event.message }}</p>
      </li>
    </ul>
    <div v-if="total > 0" class="pagination">
      <span class="muted">{{ rangeLabel }}</span>
      <div class="pager">
        <button class="btn ghost icon sm" type="button" :aria-label="t.previous" @click="goToPage(filters.page - 1)" :disabled="loading || filters.page <= 1"><UiIcon name="left" /></button>
        <input type="number" min="1" :max="pageCount" step="1" :value="filters.page" :aria-label="t.page" @change="onPageInput" />
        <span>{{ t.ofPages(pageCount) }}</span>
        <button class="btn ghost icon sm" type="button" :aria-label="t.next" @click="goToPage(filters.page + 1)" :disabled="loading || filters.page >= pageCount"><UiIcon name="right" /></button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ErrorEvent, ErrorEventsResponse } from '~/types/device'
import { apiErrorText } from '~/utils/apiError'
import { localInputToIso } from '~/utils/datetime'

const props = defineProps<{ deviceId: string }>()
const { apiFetch } = useApi()
const t = useText({
  ru: {
    title: 'Ошибки прибора', from: 'С', to: 'По', state: 'Состояние', all: 'Все', activeOnly: 'Активные', clearedOnly: 'Снятые',
    code: 'Код ошибки', perPage: 'На странице', show: 'Показать', reset: 'Сбросить',
    loading: 'Загружаем ошибки…', loadFailed: 'Не удалось загрузить ошибки', empty: 'Ошибок за этот период нет',
    active: 'активна', cleared: 'снята',
    severity: { critical: 'критическая', error: 'ошибка', warning: 'предупреждение', info: 'сообщение' } as Record<string, string>,
    previous: 'Предыдущая страница', next: 'Следующая страница', page: 'Страница',
    ofPages: (count: number) => `из ${count}`,
    range: (first: number, last: number, total: number) => `${first}–${last} из ${total}`,
  },
  en: {
    title: 'Instrument errors', from: 'From', to: 'To', state: 'State', all: 'All', activeOnly: 'Active', clearedOnly: 'Cleared',
    code: 'Error code', perPage: 'Per page', show: 'Show', reset: 'Reset',
    loading: 'Loading errors…', loadFailed: 'Could not load the errors', empty: 'No errors in this period',
    active: 'active', cleared: 'cleared',
    severity: { critical: 'critical', error: 'error', warning: 'warning', info: 'info' } as Record<string, string>,
    previous: 'Previous page', next: 'Next page', page: 'Page',
    ofPages: (count: number) => `of ${count}`,
    range: (first: number, last: number, total: number) => `${first}–${last} of ${total}`,
  },
})

const events = ref<ErrorEvent[]>([])
const loading = ref(true)
/** A function, so that the text follows a language switch. */
const status = ref<(() => string) | null>(null)
const total = ref(0)
const filters = reactive({ from: '', to: '', status: 'all', name: '', limit: 200, page: 1 })
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / filters.limit)))
const offset = computed(() => Math.max(0, (filters.page - 1) * filters.limit))
const rangeLabel = computed(() => {
  if (total.value === 0) return ''
  return t.value.range(offset.value + 1, offset.value + events.value.length, total.value)
})

let requestVersion = 0

const load = async () => {
  if (!props.deviceId) return
  const version = ++requestVersion
  loading.value = true
  status.value = null
  try {
    const params = new URLSearchParams({ limit: String(filters.limit), offset: String(offset.value) })
    const from = localInputToIso(filters.from)
    const to = localInputToIso(filters.to)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    if (filters.status !== 'all') params.set('status', filters.status)
    if (filters.name.trim()) params.set('name', filters.name.trim())
    const response = await apiFetch<ErrorEventsResponse>(`/api/devices/${props.deviceId}/errors?${params}`)
    if (version !== requestVersion) return
    events.value = response.items
    total.value = response.total
    filters.page = Math.min(filters.page, Math.max(1, Math.ceil(response.total / filters.limit)))
  } catch (error: any) {
    if (version === requestVersion) status.value = () => apiErrorText(error, t.value.loadFailed)
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

const apply = () => {
  filters.page = 1
  load()
}

const reset = () => {
  Object.assign(filters, { from: '', to: '', status: 'all', name: '', limit: 200, page: 1 })
  load()
}

const goToPage = (next: number) => {
  const page = Math.min(Math.max(next, 1), pageCount.value)
  if (page === filters.page) return
  filters.page = page
  load()
}

const onPageInput = (event: Event) => {
  const input = event.target as HTMLInputElement
  goToPage(Math.trunc(Number(input.value)) || 1)
  input.value = String(filters.page)
}

const severityLabel = (severity: string) => t.value.severity[severity.toLowerCase()] || severity
const severityClass = (severity: string) => {
  const level = severity.toLowerCase()
  if (level === 'critical' || level === 'error') return 'danger'
  if (level === 'warning') return 'warn'
  return 'cool'
}

const formatErrorTime = (timestamp: string, createdAt: string) => {
  const date = new Date(timestamp || createdAt)
  return Number.isNaN(date.getTime()) ? (timestamp || createdAt) : date.toLocaleString(currentFormat())
}

watch(() => props.deviceId, () => {
  requestVersion += 1
  events.value = []
  total.value = 0
  status.value = null
  filters.page = 1
  load()
})

let activationCount = 0
onMounted(load)
onActivated(() => {
  if (activationCount > 0) load()
  activationCount += 1
})
</script>

<style scoped>
.events { padding: 0; list-style: none; }
.events li { display: flex; flex-direction: column; gap: 4px; padding: 12px 0; border-top: 1px solid var(--border); }
.event-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.event-head strong { overflow-wrap: anywhere; }
.event-head time { margin-left: auto; font-variant-numeric: tabular-nums; }
.events p { overflow-wrap: anywhere; }
.pager input { width: 64px; min-height: 32px; padding: 4px 8px; font-size: 13px; }
</style>

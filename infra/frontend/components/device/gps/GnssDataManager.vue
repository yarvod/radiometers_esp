<template>
  <div class="card">
    <div class="card-head">
      <h3>{{ t.title }}</h3>
      <button class="btn ghost icon sm" type="button" :aria-label="t.refresh" :title="t.refresh" @click="load" :disabled="loading"><UiIcon name="refresh" /></button>
    </div>
    <div class="sources">
      <div class="source-list">
        <form class="field-actions" novalidate @submit.prevent="createDataset">
          <label class="compact grow">{{ t.newSource }}
            <input v-model="createName" :placeholder="t.example" />
          </label>
          <button class="btn" type="submit" :disabled="loading || !createName.trim()"><UiIcon name="plus" />{{ t.add }}</button>
        </form>
        <div v-if="datasets.length" class="source-items">
          <button
            v-for="item in datasets"
            :key="item.id"
            class="source-item"
            :class="{ selected: selectedId === item.id }"
            :aria-pressed="selectedId === item.id"
            type="button"
            @click="select(item.id)"
          >
            <span>{{ item.name }}</span>
            <span class="muted small">{{ t.pointCount(item.measurement_count) }}</span>
          </button>
        </div>
        <UiState v-else-if="loading" kind="loading">{{ t.loading }}</UiState>
        <UiState v-else-if="!statusFailed" kind="empty">{{ t.empty }}</UiState>
      </div>

      <div class="source-detail" v-if="selected">
        <label class="form-group">{{ t.name }}
          <input v-model="editForm.name" />
        </label>
        <label class="form-group">{{ t.description }}
          <textarea v-model="editForm.description" rows="3"></textarea>
        </label>
        <dl class="readout tiles">
          <div><dt>{{ t.points }}</dt><dd>{{ selected.measurement_count }}</dd></div>
          <div><dt>{{ t.start }}</dt><dd>{{ formatLocalDateTime(selected.start_at) }}</dd></div>
          <div><dt>{{ t.end }}</dt><dd>{{ formatLocalDateTime(selected.end_at) }}</dd></div>
        </dl>
        <div class="actions">
          <button class="btn primary" type="button" @click="updateDataset" :disabled="loading">{{ t.save }}</button>
          <button class="btn danger ghost" type="button" @click="deleteDataset" :disabled="loading">{{ t.remove }}</button>
        </div>
        <div class="control-group">
          <label class="form-group">{{ t.file }}
            <input ref="fileInput" type="file" accept=".txt,text/plain" @change="onFileChange" />
          </label>
          <div class="actions">
            <button class="btn" type="button" @click="importData" :disabled="importing || !importFile">
              <span v-if="importing" class="loading-spinner" aria-hidden="true"></span>
              {{ importing ? t.importing : t.import }}
            </button>
          </div>
        </div>
      </div>
    </div>
    <p v-if="status" :class="statusFailed ? 'note error' : 'muted'" role="status">{{ status() }}</p>
  </div>
</template>

<script setup lang="ts">
import type { GnssData, GnssDataImportResponse } from '~/types/device'
import { apiErrorText } from '~/utils/apiError'
import { formatLocalDateTime } from '~/utils/datetime'

const props = defineProps<{ deviceId: string }>()
const emit = defineEmits<{ changed: [] }>()
const { apiFetch } = useApi()
const t = useText({
  ru: {
    title: 'Источники GNSS для графиков PWV', refresh: 'Обновить список', newSource: 'Новый источник', example: 'Например, внешняя станция', add: 'Добавить',
    pointCount: (count: number) => `Точек: ${count}`, loading: 'Загружаем источники…', empty: 'Источников пока нет',
    name: 'Название', description: 'Описание', points: 'Точек', start: 'Начало', end: 'Конец', save: 'Сохранить', remove: 'Удалить источник',
    file: 'Добавить точки из текстового файла', import: 'Импортировать', importing: 'Загружаем…',
    loadFailed: 'Не удалось загрузить источники GNSS', added: 'Источник добавлен', addFailed: 'Не удалось добавить источник',
    saved: 'Источник сохранён', saveFailed: 'Не удалось сохранить источник',
    confirmRemove: (name: string) => `Удалить источник «${name}» вместе со всеми точками?`, removed: 'Источник удалён', removeFailed: 'Не удалось удалить источник',
    uploading: 'Загружаем файл…', importFailed: 'Не удалось импортировать файл',
    imported: (rows: number, duplicates: number, skipped: number) => `Файл загружен. Строк: ${rows}, дублей: ${duplicates}, пропущено: ${skipped}`,
  },
  en: {
    title: 'GNSS sources for the PWV charts', refresh: 'Refresh the list', newSource: 'New source', example: 'For example, external station', add: 'Add',
    pointCount: (count: number) => `Points: ${count}`, loading: 'Loading sources…', empty: 'No sources yet',
    name: 'Name', description: 'Description', points: 'Points', start: 'Start', end: 'End', save: 'Save', remove: 'Delete source',
    file: 'Add points from a text file', import: 'Import', importing: 'Importing…',
    loadFailed: 'Could not load the GNSS sources', added: 'Source added', addFailed: 'Could not add the source',
    saved: 'Source saved', saveFailed: 'Could not save the source',
    confirmRemove: (name: string) => `Delete the source ‘${name}’ and all its points?`, removed: 'Source deleted', removeFailed: 'Could not delete the source',
    uploading: 'Uploading the file…', importFailed: 'Could not import the file',
    imported: (rows: number, duplicates: number, skipped: number) => `File imported. Rows: ${rows}, duplicates: ${duplicates}, skipped: ${skipped}`,
  },
})

const datasets = ref<GnssData[]>([])
const selectedId = ref('')
const createName = ref('')
const editForm = reactive({ name: '', description: '' })
const importFile = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const loading = ref(false)
const importing = ref(false)
/** Messages are functions, so that they follow a language switch. */
type Message = (() => string) | null
const status = ref<Message>(null)
const statusFailed = ref(false)
const say = (text: Message, failed = false) => { status.value = text; statusFailed.value = failed }
const selected = computed(() => datasets.value.find((item) => item.id === selectedId.value) || null)
let requestVersion = 0

const seedEdit = (item: GnssData | null) => {
  editForm.name = item?.name || ''
  editForm.description = item?.description || ''
}

const select = (id: string) => {
  selectedId.value = id
  seedEdit(datasets.value.find((item) => item.id === id) || null)
  importFile.value = null
  if (fileInput.value) fileInput.value.value = ''
}

const load = async () => {
  if (!props.deviceId) return
  const version = ++requestVersion
  loading.value = true
  try {
    const items = await apiFetch<GnssData[]>(`/api/devices/${props.deviceId}/gnss-data`)
    if (version !== requestVersion) return
    datasets.value = items || []
    const available = new Set(datasets.value.map((item) => item.id))
    if (!selectedId.value || !available.has(selectedId.value)) selectedId.value = datasets.value[0]?.id || ''
    seedEdit(selected.value)
    say(null)
  } catch (error: any) {
    if (version === requestVersion) say(() => apiErrorText(error, t.value.loadFailed), true)
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

const createDataset = async () => {
  const name = createName.value.trim()
  if (!name || !props.deviceId) return
  loading.value = true
  try {
    const item = await apiFetch<GnssData>(`/api/devices/${props.deviceId}/gnss-data`, {
      method: 'POST', body: { name },
    })
    datasets.value = [...datasets.value, item]
    createName.value = ''
    select(item.id)
    say(() => t.value.added)
    emit('changed')
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.addFailed), true)
  } finally {
    loading.value = false
  }
}

const updateDataset = async () => {
  if (!selected.value) return
  loading.value = true
  try {
    const item = await apiFetch<GnssData>(`/api/devices/${props.deviceId}/gnss-data/${selected.value.id}`, {
      method: 'PATCH', body: { name: editForm.name, description: editForm.description || null },
    })
    datasets.value = datasets.value.map((existing) => existing.id === item.id ? item : existing)
    seedEdit(item)
    say(() => t.value.saved)
    emit('changed')
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.saveFailed), true)
  } finally {
    loading.value = false
  }
}

const deleteDataset = async () => {
  const item = selected.value
  if (!item) return
  if (import.meta.client && !window.confirm(t.value.confirmRemove(item.name))) return
  loading.value = true
  try {
    await apiFetch(`/api/devices/${props.deviceId}/gnss-data/${item.id}`, { method: 'DELETE' })
    datasets.value = datasets.value.filter((existing) => existing.id !== item.id)
    select(datasets.value[0]?.id || '')
    say(() => t.value.removed)
    emit('changed')
  } catch (error: any) {
    say(() => apiErrorText(error, t.value.removeFailed), true)
  } finally {
    loading.value = false
  }
}

const onFileChange = (event: Event) => {
  importFile.value = (event.target as HTMLInputElement).files?.[0] || null
}

const importData = async () => {
  if (!selected.value || !importFile.value) return
  importing.value = true
  say(() => t.value.uploading)
  try {
    const form = new FormData()
    form.append('file', importFile.value)
    const response = await apiFetch<GnssDataImportResponse>(
      `/api/devices/${props.deviceId}/gnss-data/${selected.value.id}/import`,
      { method: 'POST', body: form },
    )
    await load()
    select(response.dataset.id)
    say(() => t.value.imported(response.upserted_rows, response.duplicate_rows, response.skipped_rows))
    importFile.value = null
    if (fileInput.value) fileInput.value.value = ''
    emit('changed')
  } catch (error: any) {
    const detail = error?.data?.detail
    say(() => (Array.isArray(detail?.errors) ? detail.errors.join('; ') : apiErrorText(error, t.value.importFailed)), true)
  } finally {
    importing.value = false
  }
}

watch(() => props.deviceId, () => {
  requestVersion += 1
  datasets.value = []
  selectedId.value = ''
  say(null)
  load()
})

onMounted(load)
</script>

<style scoped>
.card { container-type: inline-size; }
.sources { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); gap: 20px 28px; align-items: start; }
.source-list, .source-detail, .control-group { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.source-items { display: flex; flex-direction: column; gap: 4px; max-height: 420px; overflow-y: auto; }
.source-item { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 9px 12px; border-radius: var(--radius-sm); color: var(--text-strong); font-weight: 500; text-align: left; }
.source-item > :first-child { min-width: 0; overflow-wrap: anywhere; }
.source-item > :last-child { flex: none; font-variant-numeric: tabular-nums; }
.source-item:hover { background: var(--surface-2); }
.source-item.selected { background: var(--accent-soft); color: var(--accent-strong); }
@container (max-width: 700px) {
  .sources { grid-template-columns: minmax(0, 1fr); }
}
</style>

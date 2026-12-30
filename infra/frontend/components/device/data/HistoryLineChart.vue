<template>
  <div class="chart-box">
    <div class="chart-head">
      <div class="chart-title-row">
        <h4>{{ definition.title }}</h4>
        <slot name="controls" />
      </div>
      <div class="axis-controls">
        <label class="checkbox"><input v-model="axis.auto" type="checkbox" /> <span>{{ t.autoY }}</span></label>
        <label class="compact">min<input v-model.number="axis.min" type="number" step="any" :disabled="axis.auto" /></label>
        <label class="compact">max<input v-model.number="axis.max" type="number" step="any" :disabled="axis.auto" /></label>
        <button class="btn ghost sm" type="button" @click="resetAxis">{{ t.reset }}</button>
        <button class="btn ghost sm chart-csv" type="button" :title="t.download" :aria-label="t.download" :disabled="!hasData" @click="downloadCsv">CSV</button>
      </div>
      <slot name="before" />
      <div v-if="axisError" class="axis-error">{{ axisError }}</div>
    </div>
    <div class="chart-body">
      <canvas ref="canvas"></canvas>
      <p v-if="!hasData" class="chart-empty muted">{{ t.empty }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { HistoryChartDefinition } from '~/types/charts'
import { downloadCsvFile, historyChartCsvFilename, historyChartToCsv } from '~/utils/chartCsv'
import { lineChartOptions, loadChartCtor, paintDatasets, repaintChart } from '~/utils/chartTheme'

const props = defineProps<{ definition: HistoryChartDefinition }>()
const { theme } = useTheme()
const t = useText({
  ru: { autoY: 'Авто Y', reset: 'Сброс', download: 'Скачать CSV', empty: 'Нет данных за этот период', badRange: 'min должен быть меньше max' },
  en: { autoY: 'Auto Y', reset: 'Reset', download: 'Download CSV', empty: 'No data in this period', badRange: 'min must be less than max' },
})
const canvas = ref<HTMLCanvasElement | null>(null)
const axis = reactive<{ auto: boolean; min: number | ''; max: number | '' }>({ auto: true, min: '', max: '' })
let ChartCtor: any = null
let chart: any = null
const hasData = computed(() => props.definition.datetimes.length > 0 && props.definition.datasets.length > 0)

const axisNumber = (value: number | '') => value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value)
const axisError = computed(() => {
  if (axis.auto) return ''
  const min = axisNumber(axis.min); const max = axisNumber(axis.max)
  return min !== undefined && max !== undefined && min >= max ? t.value.badRange : ''
})
const yScale = () => {
  const result: Record<string, any> = {}
  if (!axis.auto && !axisError.value) {
    const min = axisNumber(axis.min); const max = axisNumber(axis.max)
    if (min !== undefined) result.min = min
    if (max !== undefined) result.max = max
  }
  return result
}
const options = () => lineChartOptions({ y: yScale() })
// A label may change (raw <-> corrected, another language) while the series stays the same
const seriesId = (dataset: Record<string, any>) => String(dataset.seriesKey ?? dataset.csvLabel ?? dataset.label)
const render = async () => {
  if (!ChartCtor || !canvas.value) return
  await nextTick()
  const datasets: Array<Record<string, any>> = paintDatasets(props.definition.datasets.map((dataset) => ({
    ...dataset,
    data: Array.isArray(dataset.data) ? [...dataset.data] : dataset.data,
  })))
  if (!chart) {
    chart = new ChartCtor(canvas.value, { type: 'line', data: { labels: props.definition.labels, datasets }, options: options() })
    return
  }
  const hidden = new Map<string, boolean>()
  chart.data.datasets.forEach((dataset: any, index: number) => {
    if (dataset?.label) hidden.set(seriesId(dataset), !chart.isDatasetVisible(index))
  })
  datasets.forEach((dataset) => { if (hidden.has(seriesId(dataset))) dataset.hidden = hidden.get(seriesId(dataset)) })
  chart.data.labels = props.definition.labels
  chart.data.datasets = datasets
  repaintChart(chart, options())
}
const resetAxis = () => Object.assign(axis, { auto: true, min: '', max: '' })
const downloadCsv = () => {
  if (!hasData.value) return
  downloadCsvFile(historyChartToCsv(props.definition), historyChartCsvFilename(props.definition))
}
watch(() => props.definition, render, { deep: true })
watch(axis, render, { deep: true })
watch(theme, () => { if (chart) repaintChart(chart, options()) })
onMounted(async () => { ChartCtor = await loadChartCtor(); render() })
onBeforeUnmount(() => { chart?.destroy(); chart = null })
</script>

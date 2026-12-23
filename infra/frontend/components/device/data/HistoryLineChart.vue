<template>
  <div class="chart-box">
    <div class="chart-head">
      <div class="chart-title-row">
        <h4>{{ definition.title }}</h4>
        <slot name="controls" />
      </div>
      <div class="axis-controls">
        <label class="checkbox"><input v-model="axis.auto" type="checkbox" /> <span>Авто Y</span></label>
        <label class="compact">min<input v-model.number="axis.min" type="number" step="any" :disabled="axis.auto" /></label>
        <label class="compact">max<input v-model.number="axis.max" type="number" step="any" :disabled="axis.auto" /></label>
        <button class="btn ghost sm" type="button" @click="resetAxis">Сброс</button>
        <button class="btn ghost sm chart-csv" type="button" title="Скачать CSV" aria-label="Скачать CSV" :disabled="!hasData" @click="downloadCsv">CSV</button>
      </div>
      <slot name="before" />
      <div v-if="axisError" class="axis-error">{{ axisError }}</div>
    </div>
    <div class="chart-body">
      <canvas ref="canvas"></canvas>
      <p v-if="!hasData" class="chart-empty muted">Нет данных</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { HistoryChartDefinition } from '~/types/charts'
import { downloadCsvFile, historyChartCsvFilename, historyChartToCsv } from '~/utils/chartCsv'

const props = defineProps<{ definition: HistoryChartDefinition }>()
const canvas = ref<HTMLCanvasElement | null>(null)
const axis = reactive<{ auto: boolean; min: number | ''; max: number | '' }>({ auto: true, min: '', max: '' })
let ChartCtor: any = null
let chart: any = null
const hasData = computed(() => props.definition.datetimes.length > 0 && props.definition.datasets.length > 0)

const axisNumber = (value: number | '') => value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value)
const axisError = computed(() => {
  if (axis.auto) return ''
  const min = axisNumber(axis.min); const max = axisNumber(axis.max)
  return min !== undefined && max !== undefined && min >= max ? 'min должен быть меньше max' : ''
})
const yScale = () => {
  const result: Record<string, any> = { ticks: { maxTicksLimit: 6 } }
  if (!axis.auto && !axisError.value) {
    const min = axisNumber(axis.min); const max = axisNumber(axis.max)
    if (min !== undefined) result.min = min
    if (max !== undefined) result.max = max
  }
  return result
}
// Date above time: a one-line label is too wide for a half-width chart
function twoLineTick(this: any, value: number | string) { return String(this.getLabelForValue(value)).split(', ') }
const options = () => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  normalized: true,
  interaction: { mode: 'index', intersect: false },
  plugins: { legend: { position: 'top', align: 'start', labels: { boxWidth: 10, boxHeight: 7, padding: 12, usePointStyle: true } } },
  layout: { padding: { top: 4, right: 8, bottom: 4, left: 4 } },
  scales: { x: { ticks: { maxTicksLimit: 6, autoSkip: true, autoSkipPadding: 40, maxRotation: 0, minRotation: 0, callback: twoLineTick }, grid: { display: false } }, y: yScale() },
})
// A label may change (raw <-> corrected) while the series stays the same
const seriesId = (dataset: Record<string, any>) => String(dataset.seriesKey ?? dataset.label)
const render = async () => {
  if (!ChartCtor || !canvas.value) return
  await nextTick()
  const datasets: Array<Record<string, any>> = props.definition.datasets.map((dataset) => ({
    ...dataset,
    data: Array.isArray(dataset.data) ? [...dataset.data] : dataset.data,
  }))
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
  chart.options.scales.y = yScale()
  chart.update('none')
}
const resetAxis = () => Object.assign(axis, { auto: true, min: '', max: '' })
const downloadCsv = () => {
  if (!hasData.value) return
  downloadCsvFile(historyChartToCsv(props.definition), historyChartCsvFilename(props.definition))
}
watch(() => props.definition, render, { deep: true })
watch(axis, render, { deep: true })
onMounted(async () => { const module: any = await import('chart.js/auto'); ChartCtor = module?.Chart || module?.default || module; render() })
onBeforeUnmount(() => { chart?.destroy(); chart = null })
</script>

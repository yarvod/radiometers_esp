<template>
  <section class="correction-panel" :class="{ 'is-loading': loading }" :aria-busy="loading">
    <h4>Коррекция калибровки</h4>

    <div class="correction-controls">
      <label class="checkbox">
        <input
          type="checkbox"
          :checked="enabled && correction?.available !== false"
          :disabled="!correction?.available"
          @change="emit('update:enabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>Автокоррекция Tk, τ и PWV</span>
      </label>
      <button class="btn ghost sm" type="button" :disabled="!dirty || saving" @click="emit('save')">
        {{ saving ? 'Сохраняю…' : 'Сохранить для устройства' }}
      </button>
      <span v-if="status" class="muted" role="status">{{ status }}</span>
    </div>
    <p v-if="unavailableHint" class="note warn">{{ unavailableHint }}</p>

    <p v-if="!points.length" class="muted">{{ loading ? 'Загружаю измерения…' : 'Нет измерений за выбранный период.' }}</p>
    <template v-else-if="correction?.available">
      <p v-if="!channelCards.length" class="muted">Нет данных каналов 2 и 3 за выбранный период.</p>
      <div v-else class="channel-cards">
        <article v-for="card in channelCards" :key="card.channel" class="channel-card">
          <div class="channel-title">
            <span class="swatch" :style="{ background: card.color }" aria-hidden="true"></span>
            <strong>{{ card.label }}</strong>
          </div>
          <template v-if="card.refined">
            <p class="channel-calibration">
              <span>a {{ card.refined.slope }}</span> · <span>b {{ card.refined.intercept }}</span>
            </p>
            <p class="muted">{{ card.refined.source }}</p>
          </template>
          <p class="channel-count">{{ card.count }}</p>
          <ul v-if="card.reasons.length" class="reason-list">
            <li v-for="reason in card.reasons" :key="reason">{{ reason }}</li>
          </ul>
          <p v-for="warning in card.warnings" :key="warning" class="note warn">{{ warning }}</p>
        </article>
      </div>

      <button
        v-if="channelCards.length"
        class="btn ghost sm analytics-toggle"
        type="button"
        :aria-expanded="analyticsOpen"
        @click="analyticsOpen = !analyticsOpen"
      >
        {{ analyticsOpen ? '▾' : '▸' }} Аналитика коррекции
      </button>

      <div v-if="analyticsOpen && channelCards.length" class="analytics">
        <div class="quality">
          <h5>PWV до и после: сравнение с GNSS и зондами</h5>
          <p v-if="qualityMessage" class="muted">{{ qualityMessage }}</p>
          <template v-else>
            <table class="quality-table">
              <thead>
                <tr>
                  <th scope="col">Канал</th>
                  <th scope="col">Эталон</th>
                  <th scope="col" class="num">Пары</th>
                  <th scope="col" class="num">Дни</th>
                  <th scope="col" class="num">Сдвиг, мм</th>
                  <th scope="col" class="num">Ошибка, мм</th>
                  <th scope="col" class="num">PWV &lt; 0</th>
                  <th scope="col">Итог</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in qualityRows" :key="row.key">
                  <td data-label="Канал">{{ row.channel }}</td>
                  <td data-label="Эталон">{{ row.reference }}</td>
                  <td data-label="Пары" class="num">{{ row.pairs }}</td>
                  <td data-label="Дни" class="num">{{ row.days }}</td>
                  <td data-label="Сдвиг, мм" class="num">{{ row.difference }}</td>
                  <td data-label="Ошибка, мм" class="num">{{ row.error }}</td>
                  <td data-label="PWV &lt; 0" class="num">{{ row.negative }}</td>
                  <td data-label="Итог"><span class="verdict" :class="row.verdict">{{ row.verdictLabel }}</span></td>
                </tr>
              </tbody>
            </table>
            <p v-if="missingPairs" class="muted">{{ missingPairs }}</p>
            <p class="note">
              Каждый день исправлен только по предыдущим дням, поэтому это проверка прогноза, а не подгонка. Но проверка не
              полностью независимая: по этим же GNSS и зондам калибровка и уточняется.
            </p>
            <p class="muted">
              Везде «до → после» на одних и тех же парах. Сдвиг — медиана разности «радиометр − эталон», ошибка — медиана
              её модуля. Пара: GNSS не дальше 40 минут, зонд не дальше 3 часов. Не учтены облачные точки (τ &gt; 1) и точки
              без исправленного значения. «Лучше» или «хуже» — если ошибка изменилась хотя бы на 10 % и на 0.1 мм и есть
              не меньше 3 дней.
            </p>
          </template>
        </div>

        <p v-if="referenceNote" class="note">{{ referenceNote }}</p>
        <div class="chart-grid">
          <HistoryLineChart v-for="chart in charts" :key="chart.definition.key" :definition="chart.definition">
            <template v-if="chart.note" #before><p class="muted chart-note">{{ chart.note }}</p></template>
          </HistoryLineChart>
        </div>
        <p v-if="uncorrectedNote" class="muted">{{ uncorrectedNote }}</p>

        <details class="explain">
          <summary>Как это работает</summary>
          <p class="formula">Tb = a · U + b</p>
          <ul>
            <li>a и b — калибровка устройства. С неё всё начинается, в базе она не меняется.</li>
            <li>α и β, по которым считается PWV, берутся из настроек устройства и тоже не меняются.</li>
            <li>
              Коррекция каждый день уточняет a и b по двум точкам, как при обычной калибровке. Первая — нагрузка с
              известной температурой. Вторая — небо: его Tk считается по PWV привязанных GNSS и зондов. Берутся медианы за
              предыдущие {{ correction.window_days }} дней, сам день не участвует.
            </li>
          </ul>
          <p>
            Если GNSS есть хотя бы за {{ correction.min_days }} из этих дней, берётся только он, иначе — GNSS вместе с
            зондами. Из исправленной Tk заново считаются τ и PWV.
          </p>
          <p><strong>Ограничения</strong></p>
          <ul>
            <li>Коррекция повторяет эталон: если ошибается он, ошибётся и она.</li>
            <li>GNSS рядом с прибором надёжнее далёких зондов.</li>
            <li>Без свежих данных GNSS или зондов коррекции нет.</li>
            <li>Убирается медленный сдвиг. Быстрый разброс почти не меняется.</li>
            <li>Облака и дождь (τ &gt; 1) для уточнения не используются.</li>
          </ul>
        </details>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import HistoryLineChart from './HistoryLineChart.vue'
import type { HistoryChartDefinition, HistoryChartKey } from '~/types/charts'
import type { GnssDataSeries } from '~/types/device'
import type { AtmosphereResponse, CorrectionInfo, CorrectionReference, MeasurementPoint } from '~/types/device-data'
import {
  buildComparison,
  buildReferences,
  channelHasData,
  channelSamples,
  channelState,
  CORRECTED_SUFFIX,
  correctedChannels,
  CORRECTION_CHANNELS,
  referenceChanges,
  refinedDays,
  type ChannelSample,
  type ChannelState,
  type ComparisonVerdict,
  type CorrectionChannel,
  type ReferenceSeries,
  type RefinedDay,
} from '~/utils/correctionStats'

const props = defineProps<{
  enabled: boolean
  correction: CorrectionInfo | null
  points: MeasurementPoint[]
  atmosphere: AtmosphereResponse | null
  gnssSeries: GnssDataSeries[]
  adcLabels: Record<string, string>
  loading: boolean
  saving: boolean
  dirty: boolean
  /** Result of the last save. */
  status?: string
}>()
const emit = defineEmits<{
  'update:enabled': [value: boolean]
  save: []
}>()

// The page draws Tk and PWV of one channel in different colours; keep both pairs.
const TK_COLORS: Record<CorrectionChannel, string> = { 2: '#c0392b', 3: '#8e44ad' }
const PWV_COLORS: Record<CorrectionChannel, string> = { 2: '#ff7f0e', 3: '#2ca02c' }
const SOUNDING_COLORS = ['#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf']
const GNSS_COLORS = ['#111827', '#0f766e', '#b45309', '#be123c', '#4338ca', '#047857']
const ZERO_LINE_COLOR = '#5f6368'
const MAX_LISTED_CHANGES = 3

const UNAVAILABLE_HINTS: Record<NonNullable<CorrectionInfo['reason']>, string> = {
  no_stations: 'Привяжите станцию зондирования в настройках: без неё не посчитать τ и PWV.',
  no_calibration: 'Добавьте калибровку каналов 2 и 3 на вкладке «Калибровка».',
}
const REFERENCE_LABELS: Record<CorrectionReference, string> = {
  gnss: 'по GNSS',
  mixed: 'по GNSS и зондам',
  soundings: 'по зондам',
}
const VERDICT_LABELS: Record<ComparisonVerdict, string> = {
  better: 'лучше',
  worse: 'хуже',
  same: 'без изменений',
  few: 'мало данных',
}

const analyticsOpen = ref(false)

const unavailableHint = computed(() => {
  if (!props.correction || props.correction.available) return ''
  const hint = props.correction.reason ? UNAVAILABLE_HINTS[props.correction.reason] : ''
  return `Коррекция недоступна. ${hint}`.trim()
})

// The correction works by UTC days; the local date could be a day off.
const utcDateFormat = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const dateTimeFormat = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})
const formatUtcDate = (value: string) => utcDateFormat.format(new Date(value))
const dayPlural = new Intl.PluralRules('ru-RU')
const formatDays = (count: number) => {
  const form = dayPlural.select(count)
  return `${count} ${form === 'one' ? 'день' : form === 'few' ? 'дня' : 'дней'}`
}
const formatNumber = (value: number | null, digits: number) => {
  if (value === null) return '—'
  const text = Math.abs(value).toFixed(digits)
  return value < 0 && Number(text) !== 0 ? `−${text}` : text
}
const formatChange = (before: number | null, after: number | null, digits: number) => (
  `${formatNumber(before, digits)} → ${formatNumber(after, digits)}`
)
const formatShare = (value: number | null) => (value === null ? '—' : `${formatNumber(value * 100, 0)} %`)

const channelLabel = (channel: CorrectionChannel) => {
  const label = (key: string) => props.adcLabels[key] || key.toUpperCase()
  const own = label(`adc${channel}`)
  return label('adc2') === label('adc3') ? `${own} (ADC${channel})` : own
}

const samplesByChannel = computed(() => {
  const result = new Map<CorrectionChannel, ChannelSample[]>()
  CORRECTION_CHANNELS.forEach((channel) => {
    const samples = channelSamples(props.points, props.atmosphere, channel)
    if (channelHasData(samples)) result.set(channel, samples)
  })
  return result
})
const channelEntries = computed(() => Array.from(samplesByChannel.value.entries()))
const correctedEntries = computed(() => {
  const corrected = correctedChannels(props.points)
  return channelEntries.value.filter(([channel]) => corrected.has(channel))
})
const channelDays = (channel: CorrectionChannel) => props.correction?.days[`adc${channel}`] ?? []

const channelReasons = (state: ChannelState) => {
  const { min_days: minimum = 0, window_days: period = 0 } = props.correction ?? {}
  const withoutData = state.total - state.corrected - state.noReference
  const reasons: string[] = []
  if (state.noReference) {
    reasons.push(`${state.noReference} — нет GNSS или зондов хотя бы за ${minimum} из предыдущих ${period} дней`)
  }
  if (withoutData) reasons.push(`${withoutData} — нет исходных данных`)
  return reasons
}
const channelWarnings = (state: ChannelState) => {
  const warnings: string[] = []
  if (state.highOpacity) {
    warnings.push(`Облака или дождь (τ > 1): PWV здесь ненадёжен (точек: ${state.highOpacity}).`)
  }
  if (state.opacityUndefined) {
    warnings.push(`Tk не ниже T_eff: τ и PWV не определены (точек: ${state.opacityUndefined}).`)
  }
  if (state.unphysical) {
    warnings.push(`После коррекции PWV < 0 или Tk ниже фона 2.73 K: таким точкам верить нельзя (точек: ${state.unphysical}).`)
  }
  return warnings
}
const describeRefined = (day: RefinedDay) => {
  const source = `На ${formatUtcDate(day.date)} ${REFERENCE_LABELS[day.reference]}: ${formatDays(day.reference_days)} из последних ${props.correction?.window_days}.`
  return {
    slope: formatChange(day.calibration_slope, day.slope, 1),
    intercept: formatChange(day.calibration_intercept, day.intercept, 1),
    source: day.load_error === null ? `${source} Данных нагрузки нет, уточнён только b.` : source,
  }
}
const channelCards = computed(() => channelEntries.value.map(([channel, samples]) => {
  const state = channelState(samples)
  const latest = refinedDays(channelDays(channel)).at(-1)
  return {
    channel,
    label: channelLabel(channel),
    color: TK_COLORS[channel],
    refined: latest ? describeRefined(latest) : null,
    count: state.corrected
      ? `Исправлено точек: ${state.corrected} из ${state.total}`
      : 'Исправленных точек нет, на графиках исходные значения.',
    reasons: channelReasons(state),
    warnings: channelWarnings(state),
  }
}))

const references = computed(() => buildReferences(props.gnssSeries, props.atmosphere))
const referenceLabel = (reference: ReferenceSeries) => (
  reference.kind === 'gnss' ? `GNSS ${reference.label}` : `Зонд ${reference.label}`
)
const comparison = computed(() => buildComparison(samplesByChannel.value, references.value))
const comparableRows = computed(() => comparison.value.filter((row) => row.pairs > 0))

const qualityMessage = computed(() => {
  if (!references.value.some((reference) => reference.times.length)) return 'Сравнить не с чем: за этот период нет данных GNSS и зондов.'
  return comparableRows.value.length ? '' : 'Нет исправленных точек, близких по времени к GNSS или зондам.'
})
const qualityRows = computed(() => comparableRows.value.map((row) => ({
  key: `${row.channel}:${row.reference.key}`,
  channel: channelLabel(row.channel),
  reference: referenceLabel(row.reference),
  pairs: row.pairs,
  days: row.days,
  difference: formatChange(row.before.medianDifference, row.after.medianDifference, 2),
  error: formatChange(row.before.medianAbsDifference, row.after.medianAbsDifference, 2),
  negative: `${formatShare(row.before.negativeShare)} → ${formatShare(row.after.negativeShare)}`,
  verdict: row.verdict,
  verdictLabel: VERDICT_LABELS[row.verdict],
})))
const missingPairs = computed(() => {
  const parts = correctedEntries.value.flatMap(([channel]) => {
    const labels = comparison.value
      .filter((row) => row.channel === channel && !row.pairs)
      .map((row) => referenceLabel(row.reference))
    return labels.length ? [`${channelLabel(channel)} — ${labels.join(', ')}`] : []
  })
  return parts.length ? `Нет общих точек: ${parts.join('; ')}.` : ''
})
// Both channels usually change on the same days: say it once.
const referenceNote = computed(() => {
  const labelsByText = new Map<string, string[]>()
  channelEntries.value.forEach(([channel]) => {
    const changes = referenceChanges(refinedDays(channelDays(channel)))
    if (!changes.length) return
    const text = changes.slice(-MAX_LISTED_CHANGES)
      .map((day) => `с ${formatUtcDate(day.date)} ${REFERENCE_LABELS[day.reference]}`)
      .join(', ')
    const prefix = changes.length > MAX_LISTED_CHANGES ? `всего ${changes.length}, последние: ` : ''
    labelsByText.set(prefix + text, [...(labelsByText.get(prefix + text) ?? []), channelLabel(channel)])
  })
  if (!labelsByText.size) return ''
  const parts = Array.from(labelsByText, ([text, labels]) => `${labels.join(', ')} — ${text}`)
  return `Эталон менялся, в эти дни возможен скачок: ${parts.join('; ')}.`
})

type ChartDataset = HistoryChartDefinition['datasets'][number]
type ChartView = { definition: HistoryChartDefinition; note?: string }

const lineDataset = (label: string, data: Array<number | null>, color: string, extra: ChartDataset = {}): ChartDataset => ({
  label,
  data,
  borderColor: color,
  backgroundColor: color,
  borderWidth: 2,
  tension: 0,
  pointRadius: 0,
  ...extra,
})
const beforeAfterDatasets = (
  name: string,
  before: Array<number | null>,
  after: Array<number | null>,
  color: string,
  extra: ChartDataset = {},
): ChartDataset[] => [
  lineDataset(`${name}${CORRECTED_SUFFIX}`, after, color, extra),
  lineDataset(`${name} (исх.)`, before, `${color}80`, { borderWidth: 1.5, borderDash: [5, 4], ...extra }),
]
const timeAxis = (times: readonly number[]) => ({
  labels: times.map((time) => dateTimeFormat.format(time)),
  datetimes: times.map((time) => new Date(time).toISOString()),
})
const pointAxis = computed(() => timeAxis(channelEntries.value[0]?.[1].map((sample) => sample.time) ?? []))
// Radiometer, GNSS and soundings have different times: one shared sorted axis.
const pwvAxis = computed(() => {
  const times = new Set<number>()
  channelEntries.value.forEach(([, samples]) => samples.forEach((sample) => times.add(sample.time)))
  references.value.forEach((reference) => reference.times.forEach((time) => times.add(time)))
  const sorted = Array.from(times).sort((left, right) => left - right)
  return { ...timeAxis(sorted), indexByTime: new Map(sorted.map((time, index) => [time, index])) }
})
const onPwvAxis = (times: readonly number[], values: ReadonlyArray<number | null>) => {
  const { labels, indexByTime } = pwvAxis.value
  const data: Array<number | null> = Array(labels.length).fill(null)
  times.forEach((time, index) => { data[indexByTime.get(time)!] = values[index] })
  return data
}
const referenceDatasets = computed(() => references.value.filter((reference) => reference.times.length).map((reference) => {
  const palette = reference.kind === 'gnss' ? GNSS_COLORS : SOUNDING_COLORS
  const style: ChartDataset = reference.kind === 'gnss'
    ? { borderWidth: 1.5, spanGaps: true }
    : { showLine: false, pointStyle: 'rectRot', pointRadius: 3.5, borderWidth: 1 }
  return lineDataset(
    referenceLabel(reference),
    onPwvAxis(reference.times, reference.values),
    palette[reference.index % palette.length],
    style,
  )
}))

const uncorrectedNote = computed(() => {
  const corrected = new Set(correctedEntries.value.map(([channel]) => channel))
  const labels = channelEntries.value.filter(([channel]) => !corrected.has(channel)).map(([channel]) => channelLabel(channel))
  return labels.length ? `${labels.join(', ')}: исправленных значений за этот период нет, графиков «до и после» тоже.` : ''
})

// One point per day, unlike the other charts: the errors are daily values.
const dailyErrorChart = (
  key: HistoryChartKey,
  title: string,
  field: 'sky_error' | 'load_error',
): HistoryChartDefinition => {
  const byChannel = channelEntries.value.map(([channel]) => ({
    channel,
    errors: new Map(channelDays(channel).map((day) => [day.date, day[field]])),
  }))
  const dates = Array.from(new Set(byChannel.flatMap(({ errors }) => Array.from(errors.keys())))).sort()
  const datasets = byChannel
    .map(({ channel, errors }) => lineDataset(
      channelLabel(channel),
      dates.map((date) => errors.get(date) ?? null),
      TK_COLORS[channel],
      { pointRadius: 2 },
    ))
    .filter((dataset) => dataset.data.some((value: number | null) => value !== null))
  if (datasets.length) {
    datasets.push(lineDataset('Ноль', dates.map(() => 0), ZERO_LINE_COLOR, { borderWidth: 1.5, borderDash: [6, 4] }))
  }
  return { key, title, labels: dates.map(formatUtcDate), datetimes: dates.map((date) => `${date}T00:00:00.000Z`), datasets }
}
const charts = computed<ChartView[]>(() => {
  const period = `медиана за ${props.correction?.window_days} дней до даты. У точной калибровки — ноль.`
  const views: ChartView[] = [
    {
      definition: dailyErrorChart('correctionSkyError', 'Ошибка калибровки на небе, K', 'sky_error'),
      note: `Tk неба по калибровке устройства минус по PWV эталона, ${period}`,
    },
    {
      definition: dailyErrorChart('correctionLoadError', 'Ошибка калибровки на нагрузке, K', 'load_error'),
      note: `Температура нагрузки по калибровке устройства минус по датчику, ${period}`,
    },
    ...correctedEntries.value.map(([channel, samples]): ChartView => ({
      definition: {
        key: `correctionTk${channel}`,
        title: `Tk ${channelLabel(channel)} до и после, K`,
        ...pointAxis.value,
        datasets: beforeAfterDatasets(
          `${channelLabel(channel)} Tk`,
          samples.map((sample) => sample.tbRaw),
          samples.map((sample) => sample.tbCorrected),
          TK_COLORS[channel],
        ),
      },
    })),
    ...correctedEntries.value
      .filter(([, samples]) => samples.some((sample) => sample.pwvCorrected !== null))
      .map(([channel, samples]): ChartView => {
        const times = samples.map((sample) => sample.time)
        return {
          definition: {
            key: `correctionPwv${channel}`,
            title: `PWV ${channelLabel(channel)} до и после, мм`,
            labels: pwvAxis.value.labels,
            datetimes: pwvAxis.value.datetimes,
            datasets: [
              ...referenceDatasets.value,
              ...beforeAfterDatasets(
                `${channelLabel(channel)} PWV`,
                onPwvAxis(times, samples.map((sample) => sample.pwvRaw)),
                onPwvAxis(times, samples.map((sample) => sample.pwvCorrected)),
                PWV_COLORS[channel],
                { spanGaps: true },
              ),
            ],
          },
        }
      }),
  ]
  return views.filter((view) => view.definition.datasets.length)
})
</script>

<style scoped>
/* No size container here: .chart-grid must follow the card, like the main charts below. */
.correction-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  background: #fff;
}
.correction-panel p { margin: 0; }
.correction-panel > h4 { margin: 0; font-size: 16px; color: var(--color-text); }
.correction-controls { display: flex; align-items: center; gap: 12px 20px; flex-wrap: wrap; }
.btn:disabled { opacity: 0.5; cursor: default; }
.checkbox:has(input:disabled) { color: var(--muted); }

.note { font-size: 13px; border-left: 3px solid var(--border); padding: 6px 10px; background: #f8fafc; }
.note.warn { border-left-color: #e0a33e; background: #fff8ec; color: #7a4300; }

.channel-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 12px; }
.channel-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  background: #f8fafc;
}
.channel-title { display: flex; align-items: center; gap: 8px; font-size: 15px; }
.swatch { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.channel-calibration { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.channel-calibration span { white-space: nowrap; }
.channel-count { font-size: 14px; font-weight: 600; }
.reason-list { margin: 0; padding-left: 18px; font-size: 13px; color: var(--muted); }

.analytics-toggle { align-self: flex-start; }
.analytics { display: flex; flex-direction: column; gap: 20px; transition: opacity 0.15s ease; }
.is-loading .analytics, .is-loading .channel-cards { opacity: 0.55; }
.quality { container: correction-quality / inline-size; display: flex; flex-direction: column; gap: 10px; }
.quality h5 { margin: 0; font-size: 15px; }
.chart-note { font-size: 12px; }

table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { font-size: 12px; color: var(--muted); font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }

.verdict { display: inline-block; padding: 2px 8px; border-radius: 999px; font-weight: 600; white-space: nowrap; background: #eef0f2; color: #4a5568; }
.verdict.better { background: #e6f8ed; color: #1f6b41; }
.verdict.worse { background: #ffe8e6; color: #b42318; }

.explain { border-top: 1px solid var(--border); padding-top: 12px; font-size: 14px; }
.explain summary { cursor: pointer; font-weight: 600; }
.correction-panel .explain > :not(summary) { margin: 10px 0 0; }
.explain p, .explain ul, .explain ol { max-width: 80ch; }
.explain ul, .explain ol { padding-left: 20px; }
.explain .formula { font-size: 16px; font-weight: 600; }

@container correction-quality (max-width: 680px) {
  .quality-table, .quality-table tbody { display: block; }
  .quality-table thead { display: none; }
  .quality-table tr {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 20px;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 6px 10px;
  }
  .quality-table tr + tr { margin-top: 8px; }
  .quality-table td { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border: none; text-align: right; }
  .quality-table td::before { content: attr(data-label); color: var(--muted); white-space: nowrap; }
}
@container correction-quality (max-width: 430px) {
  .quality-table tr { grid-template-columns: 1fr; }
}
</style>

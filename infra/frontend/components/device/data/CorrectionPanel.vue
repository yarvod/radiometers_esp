<template>
  <section class="correction-panel" :class="{ 'is-loading': loading }" :aria-busy="loading">
    <h4>{{ t.title }}</h4>

    <div class="correction-controls">
      <label class="checkbox">
        <input
          type="checkbox"
          :checked="enabled && correction?.available !== false"
          :disabled="!correction?.available"
          @change="emit('update:enabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t.automatic }}</span>
      </label>
      <button class="btn ghost sm" type="button" :disabled="!dirty || saving" @click="emit('save')">
        {{ saving ? t.saving : t.save }}
      </button>
      <span v-if="status" class="muted" role="status">{{ status }}</span>
    </div>
    <p v-if="unavailableHint" class="note warn">{{ unavailableHint }}</p>

    <p v-if="!points.length" class="muted">{{ loading ? t.loading : t.noPoints }}</p>
    <template v-else-if="correction?.available">
      <p v-if="!channelCards.length" class="muted">{{ t.noChannels }}</p>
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
            <p v-if="card.refined.drift" class="muted">{{ card.refined.drift }}</p>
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
        <UiIcon :name="analyticsOpen ? 'down' : 'right'" />{{ t.analytics }}
      </button>

      <div v-if="analyticsOpen && channelCards.length" class="analytics">
        <div class="quality">
          <h5>{{ t.comparison }}</h5>
          <p v-if="qualityMessage" class="muted">{{ qualityMessage }}</p>
          <template v-else>
            <table class="quality-table">
              <thead>
                <tr>
                  <th scope="col">{{ t.table.channel }}</th>
                  <th scope="col">{{ t.table.reference }}</th>
                  <th scope="col" class="num">{{ t.table.pairs }}</th>
                  <th scope="col" class="num">{{ t.table.days }}</th>
                  <th scope="col" class="num">{{ t.table.bias }}</th>
                  <th scope="col" class="num">{{ t.table.error }}</th>
                  <th scope="col" class="num">PWV &lt; 0</th>
                  <th scope="col">{{ t.table.verdict }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in qualityRows" :key="row.key">
                  <td :data-label="t.table.channel">{{ row.channel }}</td>
                  <td :data-label="t.table.reference">{{ row.reference }}</td>
                  <td :data-label="t.table.pairs" class="num">{{ row.pairs }}</td>
                  <td :data-label="t.table.days" class="num">{{ row.days }}</td>
                  <td :data-label="t.table.bias" class="num">{{ row.difference }}</td>
                  <td :data-label="t.table.error" class="num">{{ row.error }}</td>
                  <td data-label="PWV &lt; 0" class="num">{{ row.negative }}</td>
                  <td :data-label="t.table.verdict"><span class="verdict" :class="row.verdict">{{ row.verdictLabel }}</span></td>
                </tr>
              </tbody>
            </table>
            <p v-if="missingPairs" class="muted">{{ missingPairs }}</p>
            <p class="note">{{ t.forecastNote }}</p>
            <p class="muted">{{ t.tableNote }}</p>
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
          <summary>{{ t.howItWorks }}</summary>
          <p class="formula">Tb = a · U + b</p>
          <ul>
            <li v-for="item in t.steps(correction.window_days)" :key="item">{{ item }}</li>
          </ul>
          <p>{{ t.referenceChoice(correction.min_days) }}</p>
          <p><strong>{{ t.limits }}</strong></p>
          <ul>
            <li v-for="item in t.limitList" :key="item">{{ item }}</li>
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
  correctedSuffix,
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
import { BAND_CSS_COLORS, gnssStyle, soundingStyle, type ChartTone, type ToneStyle } from '~/utils/chartTheme'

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

const CHANNEL_TONES: Record<CorrectionChannel, ChartTone> = { 2: 'band2mm', 3: 'band3mm' }
const MAX_LISTED_CHANGES = 3
/** Weaker influence of the module temperature is not worth a line, K/°C. */
const MIN_SHOWN_DRIFT = 0.1

const dayPlural = new Intl.PluralRules('ru-RU')
const formatDays = (count: number) => {
  const form = dayPlural.select(count)
  return `${count} ${form === 'one' ? 'день' : form === 'few' ? 'дня' : 'дней'}`
}
type Hints = Record<NonNullable<CorrectionInfo['reason']>, string>
type References = Record<CorrectionReference, string>
type Verdicts = Record<ComparisonVerdict, string>
const texts = {
  ru: {
    title: 'Коррекция калибровки', automatic: 'Автокоррекция Tk, τ и PWV', save: 'Сохранить для устройства', saving: 'Сохраняю…',
    loading: 'Загружаю измерения…', noPoints: 'Нет измерений за выбранный период.', noChannels: 'Нет данных каналов 2 и 3 за выбранный период.',
    unavailable: 'Коррекция недоступна.',
    hints: {
      no_stations: 'Привяжите станцию зондирования в настройках: без неё не посчитать τ и PWV.',
      no_calibration: 'Добавьте калибровку каналов 2 и 3 на вкладке «Калибровка».',
    } as Hints,
    percent: (value: string) => `${value} %`,

    noReference: (count: number, minimum: number, period: number) => `${count} — нет GNSS или зондов хотя бы за ${minimum} из предыдущих ${period} дней`,
    noSource: (count: number) => `${count} — нет исходных данных`,
    highOpacity: (count: number) => `Облака или дождь (τ > 1): PWV здесь ненадёжен (точек: ${count}).`,
    opacityUndefined: (count: number) => `Tk не ниже T_eff: τ и PWV не определены (точек: ${count}).`,
    unphysical: (count: number) => `После коррекции PWV < 0 или Tk ниже фона 2.73 K: таким точкам верить нельзя (точек: ${count}).`,
    references: { gnss: 'по GNSS', mixed: 'по GNSS и зондам', soundings: 'по зондам' } as References,
    refined: (date: string, reference: string, days: number, period?: number) => `На ${date} ${reference}: ${formatDays(days)} из последних ${period}.`,
    noLoad: 'Данных нагрузки нет, уточнён только b.',
    drift: (shift: string, temperature: string) => `Нагрев модуля на 1 °C сдвигает Tk на ${shift} K, это учтено (от ${temperature} °C).`,
    corrected: (count: number, total: number) => `Исправлено точек: ${count} из ${total}`,
    notCorrected: 'Исправленных точек нет, на графиках исходные значения.',

    analytics: 'Аналитика коррекции', comparison: 'PWV до и после: сравнение с GNSS и зондами',
    table: { channel: 'Канал', reference: 'Эталон', pairs: 'Пары', days: 'Дни', bias: 'Сдвиг, мм', error: 'Ошибка, мм', verdict: 'Итог' },
    verdicts: { better: 'лучше', worse: 'хуже', same: 'без изменений', few: 'мало данных' } as Verdicts,
    noReferences: 'Сравнить не с чем: за этот период нет данных GNSS и зондов.',
    noPairs: 'Нет исправленных точек, близких по времени к GNSS или зондам.',
    missingFor: (channel: string, references: string) => `${channel} — ${references}`,
    missing: (list: string) => `Нет общих точек: ${list}.`,
    forecastNote: 'Каждый день исправлен только по предыдущим дням, поэтому это проверка прогноза, а не подгонка. Но проверка не полностью независимая: по этим же GNSS и зондам калибровка и уточняется.',
    tableNote: 'Везде «до → после» на одних и тех же парах. Сдвиг — медиана разности «радиометр − эталон», ошибка — медиана её модуля. Пара: GNSS не дальше 40 минут, зонд не дальше 3 часов. Не учтены облачные точки (τ > 1) и точки без исправленного значения. «Лучше» или «хуже» — если ошибка изменилась хотя бы на 10 % и на 0.1 мм и есть не меньше 3 дней.',
    change: (date: string, reference: CorrectionReference): string => `с ${date} ${texts.ru.references[reference]}`,
    latestChanges: (total: number) => `всего ${total}, последние: `,
    changesFor: (channels: string, changes: string) => `${channels} — ${changes}`,
    referenceChanged: (list: string) => `Эталон менялся, в эти дни возможен скачок: ${list}.`,
    uncorrected: (channels: string) => `${channels}: исправленных значений за этот период нет, графиков «до и после» тоже.`,

    series: { sounding: (station: string) => `Зонд ${station}`, raw: (name: string) => `${name} (исх.)`, zero: 'Ноль' },
    charts: {
      skyError: 'Ошибка калибровки на небе, K', loadError: 'Ошибка калибровки на нагрузке, K',
      skyNote: (days?: number) => `Tk неба по калибровке устройства минус по PWV эталона, медиана за ${days} дней до даты. У точной калибровки — ноль.`,
      loadNote: (days?: number) => `Температура нагрузки по калибровке устройства минус по датчику, медиана за ${days} дней до даты. У точной калибровки — ноль.`,
      tk: (channel: string) => `Tk ${channel} до и после, K`, pwv: (channel: string) => `PWV ${channel} до и после, мм`,
    },

    howItWorks: 'Как это работает',
    steps: (days: number) => [
      'a и b — калибровка устройства. С неё всё начинается, в базе она не меняется.',
      'α и β, по которым считается PWV, берутся из настроек устройства и тоже не меняются.',
      `Коррекция каждый день уточняет a и b по двум точкам, как при обычной калибровке. Первая — нагрузка с известной температурой. Вторая — небо: его Tk считается по PWV привязанных GNSS и зондов. Берутся медианы за предыдущие ${days} дней, сам день не участвует.`,
      'Сигнал зависит и от температуры приёмного модуля. Насколько, видно по часовым изменениям за те же дни. Каждая точка приводится к обычной температуре модуля.',
    ],
    referenceChoice: (days: number) => `Если GNSS есть хотя бы за ${days} из этих дней, берётся только он, иначе — GNSS вместе с зондами. Из исправленной Tk заново считаются τ и PWV.`,
    limits: 'Ограничения',
    limitList: [
      'Коррекция повторяет эталон: если ошибается он, ошибётся и она.',
      'GNSS рядом с прибором надёжнее далёких зондов.',
      'Без свежих данных GNSS или зондов коррекции нет.',
      'Убирается медленный сдвиг и влияние температуры модуля. Остальной быстрый разброс не меняется.',
      'Если канал реагирует на влажность сильнее или слабее эталона, коррекция это не исправит: проверьте β.',
      'Облака и дождь (τ > 1) для уточнения не используются.',
    ],
  },
  en: {
    title: 'Calibration correction', automatic: 'Correct Tk, τ and PWV automatically', save: 'Save for this instrument', saving: 'Saving…',
    loading: 'Loading measurements…', noPoints: 'No measurements in this period.', noChannels: 'No data from channels 2 and 3 in this period.',
    unavailable: 'Correction is not available.',
    hints: {
      no_stations: 'Add a sounding station in the settings: τ and PWV cannot be calculated without one.',
      no_calibration: 'Add a calibration of channels 2 and 3 on the Calibration tab.',
    } as Hints,
    percent: (value: string) => `${value}%`,

    noReference: (count: number, minimum: number, period: number) => `${count}: GNSS or soundings cover fewer than ${minimum} of the previous ${period} days`,
    noSource: (count: number) => `${count}: no raw data`,
    highOpacity: (count: number) => `Clouds or rain (τ > 1): PWV is unreliable here (points: ${count}).`,
    opacityUndefined: (count: number) => `Tk is not below T_eff: τ and PWV are undefined (points: ${count}).`,
    unphysical: (count: number) => `After the correction PWV < 0 or Tk is below the 2.73 K background: do not trust these points (points: ${count}).`,
    references: { gnss: 'GNSS', mixed: 'GNSS and soundings', soundings: 'soundings' } as References,
    refined: (date: string, reference: string, days: number, period?: number) => `As of ${date}, from ${reference}: ${days} of the last ${period} days.`,
    noLoad: 'No load data, only b is refined.',
    drift: (shift: string, temperature: string) => `Warming the module by 1 °C shifts Tk by ${shift} K; this is taken out (relative to ${temperature} °C).`,
    corrected: (count: number, total: number) => `Points corrected: ${count} of ${total}`,
    notCorrected: 'No points corrected, the charts show raw values.',

    analytics: 'Correction analysis', comparison: 'PWV before and after, compared with GNSS and soundings',
    table: { channel: 'Channel', reference: 'Reference', pairs: 'Pairs', days: 'Days', bias: 'Bias, mm', error: 'Error, mm', verdict: 'Result' },
    verdicts: { better: 'better', worse: 'worse', same: 'no change', few: 'too little data' } as Verdicts,
    noReferences: 'Nothing to compare with: no GNSS or sounding data in this period.',
    noPairs: 'No corrected points close in time to GNSS or soundings.',
    missingFor: (channel: string, references: string) => `${channel} with ${references}`,
    missing: (list: string) => `No points in common: ${list}.`,
    forecastNote: 'Each day is corrected from earlier days only, so this tests a forecast, not a fit. The test is not fully independent, though: the calibration is refined from the same GNSS and soundings.',
    tableNote: 'Values read ‘before → after’ for the same pairs. Bias is the median of radiometer minus reference, error is the median of its absolute value. A pair needs GNSS within 40 minutes or a sounding within 3 hours. Cloudy points (τ > 1) and points without a corrected value are left out. ‘Better’ or ‘worse’ means that the error changed by at least 10% and 0.1 mm, with at least 3 days of data.',
    change: (date: string, reference: CorrectionReference): string => `${texts.en.references[reference]} from ${date}`,
    latestChanges: (total: number) => `${total} in total, the latest: `,
    changesFor: (channels: string, changes: string) => `${channels}: ${changes}`,
    referenceChanged: (list: string) => `The reference changed, a jump is possible on these days. ${list}.`,
    uncorrected: (channels: string) => `${channels}: no corrected values in this period, so there are no ‘before and after’ charts.`,

    series: { sounding: (station: string) => `Sounding ${station}`, raw: (name: string) => `${name} (raw)`, zero: 'Zero' },
    charts: {
      skyError: 'Calibration error on the sky, K', loadError: 'Calibration error on the load, K',
      skyNote: (days?: number) => `Sky Tk from the instrument calibration minus Tk from the reference PWV, median over the ${days} days before the date. An exact calibration gives zero.`,
      loadNote: (days?: number) => `Load temperature from the instrument calibration minus the sensor reading, median over the ${days} days before the date. An exact calibration gives zero.`,
      tk: (channel: string) => `Tk ${channel} before and after, K`, pwv: (channel: string) => `PWV ${channel} before and after, mm`,
    },

    howItWorks: 'How it works',
    steps: (days: number) => [
      'a and b are the instrument calibration. Everything starts from it, and it never changes in the database.',
      'α and β, used to calculate PWV, come from the instrument settings and do not change either.',
      `Every day the correction refines a and b from two points, as in an ordinary calibration. The first is the load at a known temperature. The second is the sky: its Tk is calculated from the PWV of the linked GNSS sources and soundings. Medians over the previous ${days} days are used, without the day itself.`,
      'The signal also depends on the temperature of the receiver module. Hourly changes over the same days show by how much, and every point is reduced to the usual module temperature.',
    ],
    referenceChoice: (days: number) => `If GNSS covers at least ${days} of these days, only GNSS is used, otherwise GNSS and soundings together. τ and PWV are then recalculated from the corrected Tk.`,
    limits: 'Limitations',
    limitList: [
      'The correction follows the reference: if the reference is wrong, so is the correction.',
      'GNSS next to the instrument is more reliable than distant soundings.',
      'There is no correction without recent GNSS or sounding data.',
      'It removes the slow drift and the effect of the module temperature. Other fast scatter stays.',
      'If a channel responds to humidity more or less strongly than the reference, the correction will not fix it: check β.',
      'Clouds and rain (τ > 1) are not used to refine the calibration.',
    ],
  },
}
const t = useText(texts)
/** CSV files keep these column names in both languages: other programs find columns by name. */
const csvSeries = texts.ru.series

const analyticsOpen = ref(false)

const unavailableHint = computed(() => {
  if (!props.correction || props.correction.available) return ''
  const hint = props.correction.reason ? t.value.hints[props.correction.reason] : ''
  return `${t.value.unavailable} ${hint}`.trim()
})

// The correction works by UTC days; the local date could be a day off.
const utcDateFormat = computed(() => new Intl.DateTimeFormat(currentFormat(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }))
const dateTimeFormat = computed(() => new Intl.DateTimeFormat(currentFormat(), {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}))
const formatUtcDate = (value: string) => utcDateFormat.value.format(new Date(value))
const formatNumber = (value: number | null, digits: number) => {
  if (value === null) return '—'
  const text = Math.abs(value).toFixed(digits)
  return value < 0 && Number(text) !== 0 ? `−${text}` : text
}
const formatChange = (before: number | null, after: number | null, digits: number) => (
  `${formatNumber(before, digits)} → ${formatNumber(after, digits)}`
)
const formatShare = (value: number | null) => (value === null ? '—' : t.value.percent(formatNumber(value * 100, 0)))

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
    reasons.push(t.value.noReference(state.noReference, minimum, period))
  }
  if (withoutData) reasons.push(t.value.noSource(withoutData))
  return reasons
}
const channelWarnings = (state: ChannelState) => {
  const warnings: string[] = []
  if (state.highOpacity) {
    warnings.push(t.value.highOpacity(state.highOpacity))
  }
  if (state.opacityUndefined) {
    warnings.push(t.value.opacityUndefined(state.opacityUndefined))
  }
  if (state.unphysical) {
    warnings.push(t.value.unphysical(state.unphysical))
  }
  return warnings
}
const describeRefined = (day: RefinedDay) => {
  const source = t.value.refined(formatUtcDate(day.date), t.value.references[day.reference], day.reference_days, props.correction?.window_days)
  return {
    slope: formatChange(day.calibration_slope, day.slope, 1),
    intercept: formatChange(day.calibration_intercept, day.intercept, 1),
    source: day.load_error === null ? `${source} ${t.value.noLoad}` : source,
    drift: day.module_temp !== null && Math.abs(day.temp_drift) >= MIN_SHOWN_DRIFT
      ? t.value.drift(formatNumber(day.temp_drift, 1), formatNumber(day.module_temp, 1))
      : '',
  }
}
const channelCards = computed(() => channelEntries.value.map(([channel, samples]) => {
  const state = channelState(samples)
  const latest = refinedDays(channelDays(channel)).at(-1)
  return {
    channel,
    label: channelLabel(channel),
    color: BAND_CSS_COLORS[channel],
    refined: latest ? describeRefined(latest) : null,
    count: state.corrected
      ? t.value.corrected(state.corrected, state.total)
      : t.value.notCorrected,
    reasons: channelReasons(state),
    warnings: channelWarnings(state),
  }
}))

const references = computed(() => buildReferences(props.gnssSeries, props.atmosphere))
const referenceLabel = (reference: ReferenceSeries, names = t.value.series) => (
  reference.kind === 'gnss' ? `GNSS ${reference.label}` : names.sounding(reference.label)
)
const comparison = computed(() => buildComparison(samplesByChannel.value, references.value))
const comparableRows = computed(() => comparison.value.filter((row) => row.pairs > 0))

const qualityMessage = computed(() => {
  if (!references.value.some((reference) => reference.times.length)) return t.value.noReferences
  return comparableRows.value.length ? '' : t.value.noPairs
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
  verdictLabel: t.value.verdicts[row.verdict],
})))
const missingPairs = computed(() => {
  const parts = correctedEntries.value.flatMap(([channel]) => {
    const labels = comparison.value
      .filter((row) => row.channel === channel && !row.pairs)
      .map((row) => referenceLabel(row.reference))
    return labels.length ? [t.value.missingFor(channelLabel(channel), labels.join(', '))] : []
  })
  return parts.length ? t.value.missing(parts.join('; ')) : ''
})
// Both channels usually change on the same days: say it once.
const referenceNote = computed(() => {
  const labelsByText = new Map<string, string[]>()
  channelEntries.value.forEach(([channel]) => {
    const changes = referenceChanges(refinedDays(channelDays(channel)))
    if (!changes.length) return
    const text = changes.slice(-MAX_LISTED_CHANGES)
      .map((day) => t.value.change(formatUtcDate(day.date), day.reference))
      .join(', ')
    const prefix = changes.length > MAX_LISTED_CHANGES ? t.value.latestChanges(changes.length) : ''
    labelsByText.set(prefix + text, [...(labelsByText.get(prefix + text) ?? []), channelLabel(channel)])
  })
  if (!labelsByText.size) return ''
  const parts = Array.from(labelsByText, ([text, labels]) => t.value.changesFor(labels.join(', '), text))
  return t.value.referenceChanged(parts.join('; '))
})

type ChartDataset = HistoryChartDefinition['datasets'][number]
type ChartView = { definition: HistoryChartDefinition; note?: string }

const lineDataset = (label: string, data: Array<number | null>, style: ToneStyle, extra: ChartDataset = {}): ChartDataset => ({
  label,
  data,
  ...style,
  borderWidth: 2,
  tension: 0,
  pointRadius: 0,
  ...extra,
})
const beforeAfterDatasets = (
  name: string,
  before: Array<number | null>,
  after: Array<number | null>,
  tone: ChartTone,
  extra: ChartDataset = {},
): ChartDataset[] => [
  lineDataset(`${name}${correctedSuffix()}`, after, { tone }, { csvLabel: `${name}${CORRECTED_SUFFIX}`, ...extra }),
  lineDataset(t.value.series.raw(name), before, { tone }, { csvLabel: csvSeries.raw(name), faded: true, borderWidth: 1.5, borderDash: [5, 4], ...extra }),
]
const timeAxis = (times: readonly number[]) => ({
  labels: times.map((time) => dateTimeFormat.value.format(time)),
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
  const look = reference.kind === 'gnss' ? gnssStyle : soundingStyle
  const extra: ChartDataset = reference.kind === 'gnss'
    ? { borderWidth: 1.5, spanGaps: true }
    : { showLine: false, pointStyle: 'rectRot', pointRadius: 3.5, borderWidth: 1 }
  return lineDataset(
    referenceLabel(reference),
    onPwvAxis(reference.times, reference.values),
    look(reference.index),
    { csvLabel: referenceLabel(reference, csvSeries), ...extra },
  )
}))

const uncorrectedNote = computed(() => {
  const corrected = new Set(correctedEntries.value.map(([channel]) => channel))
  const labels = channelEntries.value.filter(([channel]) => !corrected.has(channel)).map(([channel]) => channelLabel(channel))
  return labels.length ? t.value.uncorrected(labels.join(', ')) : ''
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
      { tone: CHANNEL_TONES[channel] },
      { pointRadius: 2 },
    ))
    .filter((dataset) => dataset.data.some((value: number | null) => value !== null))
  if (datasets.length) {
    datasets.push(lineDataset(t.value.series.zero, dates.map(() => 0), { tone: 'zero', borderDash: [6, 4] }, { csvLabel: csvSeries.zero, borderWidth: 1.5 }))
  }
  return { key, title, labels: dates.map(formatUtcDate), datetimes: dates.map((date) => `${date}T00:00:00.000Z`), datasets }
}
const charts = computed<ChartView[]>(() => {
  const { charts: names } = t.value
  const period = props.correction?.window_days
  const views: ChartView[] = [
    {
      definition: dailyErrorChart('correctionSkyError', names.skyError, 'sky_error'),
      note: names.skyNote(period),
    },
    {
      definition: dailyErrorChart('correctionLoadError', names.loadError, 'load_error'),
      note: names.loadNote(period),
    },
    ...correctedEntries.value.map(([channel, samples]): ChartView => ({
      definition: {
        key: `correctionTk${channel}`,
        title: names.tk(channelLabel(channel)),
        ...pointAxis.value,
        datasets: beforeAfterDatasets(
          `${channelLabel(channel)} Tk`,
          samples.map((sample) => sample.tbRaw),
          samples.map((sample) => sample.tbCorrected),
          CHANNEL_TONES[channel],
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
            title: names.pwv(channelLabel(channel)),
            labels: pwvAxis.value.labels,
            datetimes: pwvAxis.value.datetimes,
            datasets: [
              ...referenceDatasets.value,
              ...beforeAfterDatasets(
                `${channelLabel(channel)} PWV`,
                onPwvAxis(times, samples.map((sample) => sample.pwvRaw)),
                onPwvAxis(times, samples.map((sample) => sample.pwvCorrected)),
                CHANNEL_TONES[channel],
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
  border-radius: var(--radius-sm);
  padding: 14px;
  background: var(--surface-2);
}
.correction-panel p { margin: 0; }
.correction-controls { display: flex; align-items: center; gap: 12px 20px; flex-wrap: wrap; }
.checkbox:has(input:disabled) { color: var(--muted); }


.channel-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 12px; }
.channel-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 14px;
  background: var(--surface);
}
.channel-title { display: flex; align-items: center; gap: 8px; font-size: 15px; }
.swatch { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
.channel-calibration { color: var(--text-strong); font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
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

.verdict { display: inline-block; padding: 2px 8px; border-radius: 999px; font-weight: 600; white-space: nowrap; background: var(--surface-3); color: var(--text); }
.verdict.better { background: var(--ok-soft); color: var(--ok); }
.verdict.worse { background: var(--danger-soft); color: var(--danger); }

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
    border-radius: var(--radius-sm);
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
